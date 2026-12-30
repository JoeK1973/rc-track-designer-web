// The rooms open now, for the session browser on the Multiplayer page (the
// game's scripts/online/room_list.gd is the same: change both together).
//
// They're the rooms' own documents, without their tracks. A host says every
// minute that it's still there (seenAt, by the database's clock), and what's
// going on, so a room whose host has gone soon drops off the list.

import { classNameOf } from "@/lib/online/raceEvent";

export const FIELDS = ["hostUid", "hostName", "trackName", "outdoor", "players", "state", "locked", "classes", "seenAt", "createdAt"];
/** A room's gone from the list when its host hasn't been heard from for this long. */
export const GONE_MS = 150000;
export const STATES: Record<string, string> = {
  lobby: "In the lobby",
  practice: "Timed practice",
  racing: "Racing",
  results: "Race just finished",
  setup: "Race meeting: setting up",
  seeding: "Race meeting: seeding",
  qualifying: "Race meeting: qualifying",
  break: "Race meeting: break",
  finals: "Race meeting: finals",
  done: "Race meeting: finished",
};
export const MOST_PASSWORD = 40;

/** What a host says about its room. */
export type Listing = { hostName: string; trackName: string; outdoor: boolean; players: number; state: string; classes: string[] };

export type OpenRoom = {
  code: string;
  host: string;
  track: string;
  outdoor: boolean;
  players: number;
  state: string;
  locked: boolean;
  classes: string[];
  mine: boolean;
  made: number;
};

/** data: the document's fields; at: the database's time (ms) when it was read. */
export type RoomRow = { code: string; data: Record<string, unknown>; at: number };

/** Newest first. ms: a stored time in ms (0: none). */
export function readRooms(rows: RoomRow[], uid: string, ms: (value: unknown) => number): OpenRoom[] {
  const out: OpenRoom[] = [];
  for (const { code, data: d, at } of rows) {
    const seen = ms(d.seenAt);
    if (seen <= 0 || at - seen > GONE_MS) continue;
    out.push({
      code,
      host: String(d.hostName ?? "Host").slice(0, 24),
      track: String(d.trackName ?? "").trim().slice(0, 60) || "Unnamed track",
      outdoor: d.outdoor === true,
      players: typeof d.players === "number" ? Math.max(1, Math.trunc(d.players)) : 1,
      state: STATES[String(d.state)] ?? STATES.lobby,
      locked: d.locked === true,
      classes: Array.isArray(d.classes) ? d.classes.slice(0, 12).map(String) : [],
      mine: d.hostUid === uid,
      made: ms(d.createdAt),
    });
  }
  return out.sort((a, b) => b.made - a.made || (a.code < b.code ? -1 : 1));
}

export const tidyPassword = (raw: string) => raw.trim().slice(0, MOST_PASSWORD);

/**
 * What a guest shows the host instead of the password itself, which never
 * leaves either computer. It's only good for that guest and that room.
 */
export async function passwordProof(code: string, uid: string, password: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${code}:${uid}:${tidyPassword(password)}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** "Joe's room" */
export const roomName = (host: string) => `${host}${host.toLowerCase().endsWith("s") ? "'" : "'s"} room`;

/** "Tibshelf · Racing · Club, Frontie" */
export const roomLine = (room: OpenRoom) =>
  [room.track, room.state, room.classes.map(classNameOf).filter(Boolean).join(", ")].filter(Boolean).join(" · ");

type RestValue = Record<string, unknown> & { arrayValue?: { values?: RestValue[] } };
function plain(v: RestValue): unknown {
  if ("integerValue" in v) return Number(v.integerValue);
  if ("arrayValue" in v) return (v.arrayValue?.values ?? []).map(plain);
  return v.stringValue ?? v.booleanValue ?? v.doubleValue ?? v.timestampValue ?? null;
}

/** Reads them (without their tracks, which the website's own Firestore library can't leave out). */
export async function fetchRooms(uid: string, token: string): Promise<OpenRoom[]> {
  const base = process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === "1" ? "http://127.0.0.1:8080" : "https://firestore.googleapis.com";
  const response = await fetch(`${base}/v1/projects/${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID}/databases/(default)/documents:runQuery`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        select: { fields: FIELDS.map((fieldPath) => ({ fieldPath })) },
        from: [{ collectionId: "rooms" }],
        where: { fieldFilter: { field: { fieldPath: "expiresAt" }, op: "GREATER_THAN", value: { timestampValue: new Date().toISOString() } } },
        orderBy: [{ field: { fieldPath: "expiresAt" }, direction: "DESCENDING" }],
        limit: 60,
      },
    }),
  });
  if (!response.ok) throw new Error(`Couldn't load the rooms (${response.status}).`);
  const found = (await response.json()) as Array<{ document?: { name: string; fields?: Record<string, RestValue> }; readTime?: string }>;
  const rows = found.flatMap(({ document, readTime }) =>
    document
      ? [{ code: document.name.split("/").pop()!, at: Date.parse(readTime ?? ""), data: Object.fromEntries(Object.entries(document.fields ?? {}).map(([k, v]) => [k, plain(v)])) }]
      : []
  );
  return readRooms(rows, uid, (v) => (typeof v === "string" ? Date.parse(v) || 0 : 0));
}
