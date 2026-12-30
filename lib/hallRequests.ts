/**
 * Clubs' requests to have their hall made. The pictures and the rest are kept
 * by the Worker in tools/hall_requests_server, on Cloudflare: what's needed,
 * and the limits, are there as well, so keep the two the same.
 */
const SERVER = process.env.NEXT_PUBLIC_HALL_REQUESTS_URL || "https://rc-hall-requests.rc-shared-replays.workers.dev";

export type SlotId = "rostrum" | "rostrumWall" | "walls" | "ceiling" | "floor" | "board";

export type Slot = { id: SlotId; title: string; hint: string; least: number; most: number };

export const SLOTS: Slot[] = [
  { id: "rostrum", title: "The rostrum", hint: "Close enough to see how it's made, with its steps.", least: 1, most: 4 },
  { id: "rostrumWall", title: "The whole of the rostrum wall", hint: "From the far side of the hall, from one corner to the other.", least: 1, most: 4 },
  { id: "walls", title: "The other walls", hint: "All three of them. Two pictures at least: one taken from a corner can show two walls.", least: 2, most: 8 },
  { id: "ceiling", title: "The ceiling", hint: "With the lights and any beams.", least: 1, most: 4 },
  { id: "floor", title: "The floor underneath the carpet", hint: "Any court lines help.", least: 0, most: 4 },
  { id: "board", title: "The timing board", hint: "The screen or board that shows the times.", least: 0, most: 4 },
];

export const MOST_ONE = 15_000_000;
export const MOST_EACH = 100_000_000;
export const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type HallDetails = {
  name: string;
  club: string;
  email: string;
  trackLength: number;
  trackWidth: number;
  hallLength: number | null;
  hallWidth: number | null;
  carpet: string;
  tape: "under" | "over";
  loop: string;
  start: string;
  facebook: string;
};

export type HallPhoto = { n: number; slot: SlotId; name: string; type: string; bytes: number };
export type HallRequest = { id: string; created: number; bytes: number; details: HallDetails; photos: HallPhoto[] };

export const megabytes = (bytes: number) => `${Math.round(bytes / 1e5) / 10} MB`;

async function ask(path: string, init: RequestInit = {}): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(SERVER + path, init);
  } catch {
    throw new Error("Couldn't reach the server. Check your internet connection and try again.");
  }
  if (!r.ok) {
    const said = await r.json().catch(() => null);
    throw new Error(said?.error || "Something went wrong. Please try again in a few minutes.");
  }
  return r;
}

/** One being sent: kept so that trying again carries on from the picture it had got to. */
export type Sending = { id: string; secret: string; sent: number };

export async function beginRequest(details: HallDetails, photos: { slot: SlotId; file: File }[]): Promise<Sending> {
  const r = await ask("/requests", {
    method: "POST",
    body: JSON.stringify({ details, photos: photos.map(({ slot, file }) => ({ slot, name: file.name, type: file.type, bytes: file.size })) }),
  });
  return { ...(await r.json()), sent: 0 };
}

export async function sendPhoto(to: Sending, n: number, file: File) {
  await ask(`/requests/${to.id}/photos/${n}`, { method: "PUT", headers: { "X-Secret": to.secret }, body: file });
}

export async function finishRequest(to: Sending) {
  await ask(`/requests/${to.id}/done`, { method: "POST", headers: { "X-Secret": to.secret } });
}

// --- For administrators (token: their Firebase ID token) --------------------

const as = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function listRequests(token: string): Promise<{ requests: HallRequest[]; used: number; most: number }> {
  return (await ask("/requests", { headers: as(token) })).json();
}

export async function fetchPhoto(token: string, id: string, n: number): Promise<Blob> {
  return (await ask(`/requests/${id}/photos/${n}`, { headers: as(token) })).blob();
}

export async function deleteRequest(token: string, id: string) {
  await ask(`/requests/${id}`, { method: "DELETE", headers: as(token) });
}

/** What was said, in order, for the page and the text file in the download. */
export function detailRows(d: HallDetails): [string, string][] {
  const size = (l: number | null, w: number | null) =>
    l === null && w === null ? "Not given" : `${l === null ? "?" : `${l} m`} long × ${w === null ? "?" : `${w} m`} wide`;
  return [
    ["Name", d.name],
    ["Club", d.club],
    ["Email", d.email || "Not given"],
    ["Facebook page", d.facebook || "Not given"],
    ["Track size", size(d.trackLength, d.trackWidth)],
    ["Hall size", size(d.hallLength, d.hallWidth)],
    ["Carpet", d.carpet],
    ["Carpet tape", d.tape === "under" ? "Underneath the carpet" : "On top of the carpet"],
    ["Timing loop", d.loop],
    ["Heat start", d.start],
  ];
}

/** Safe as a file's name on Windows. */
const fileName = (text: string) => text.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).replace(/[. ]+$/, "") || "request";

export function photoFileName(request: HallRequest, photo: HallPhoto): string {
  const same = request.photos.filter((p) => p.slot === photo.slot);
  const title = SLOTS.find((s) => s.id === photo.slot)?.title.replace(/^The /, "") ?? photo.slot;
  const number = same.length > 1 ? ` ${same.indexOf(photo) + 1}` : "";
  const ending = photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg";
  return fileName(title.charAt(0).toUpperCase() + title.slice(1) + number) + `.${ending}`;
}

/** Every picture and what was said, in one zip. */
export async function zipRequest(request: HallRequest, pictures: Blob[]): Promise<{ name: string; file: Blob }> {
  const { zip, strToU8 } = await import("fflate");
  const text = detailRows(request.details).map(([k, v]) => `${k}: ${v}`).join("\n");
  const sent = new Date(request.created).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" });
  const files: Record<string, Uint8Array> = { "Details.txt": strToU8(`${text}\nSent: ${sent}\n`.replace(/\n/g, "\r\n")) };
  for (let i = 0; i < pictures.length; i++) files[photoFileName(request, request.photos[i])] = new Uint8Array(await pictures[i].arrayBuffer());
  // (level 0: pictures don't get any smaller)
  const zipped = await new Promise<Uint8Array>((done, failed) => zip(files, { level: 0 }, (e, data) => (e ? failed(e) : done(data))));
  return { name: `${fileName(request.details.club)} - hall pictures.zip`, file: new Blob([zipped as Uint8Array<ArrayBuffer>], { type: "application/zip" }) };
}
