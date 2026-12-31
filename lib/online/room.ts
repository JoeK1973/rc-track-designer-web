// Online rooms: Firestore introduces the players, then they race over
// direct browser-to-browser WebRTC links.
//
// Layout: a star. The host keeps one link to each guest and passes each
// player's car state on to the others. Every link has two data channels:
//   "state"  unreliable and unordered (a late car position is useless): car state packets
//   "ctl"    reliable and ordered: lobby, start, finish and other control messages
//
// Firestore (see firestore.rules):
//   rooms/{code}                  host, track snapshot, expiry, and what the
//                                 session browser lists (roomList.ts)
//   rooms/{code}/peers/{guestUid} the guest's offer, the host's answer
// Offers and answers carry their ICE candidates (gathered before writing),
// so each side writes once.
//
// A room can have a password. Only the host's computer knows it: a guest's offer
// comes with a proof that they do too, and without the right one the host's
// answer is REFUSED + why.

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firestore";

import type { HallMargins } from "@/lib/hallMargins";
import type { HallBoards } from "@/lib/hallBoards";
import { piecesFromRoom } from "@/lib/arcPiece";
import { passwordProof, tidyPassword, type Listing } from "@/lib/online/roomList";
import { needsTheGame, outdoorName } from "@/lib/online/outdoorRoom";
import type { PitTable } from "@/lib/pitTables";
import type { ViewPoint } from "@/lib/viewPoints";

export type RoomTrack = {
  name: string;
  trackLength: number;
  trackWidth: number;
  rostrum: string;
  /** How high the rostrum is (m; not given: the standard one). */
  rostrumHeight?: number;
  /** Which hall it's in (hallKind.ts; not given: the club hall). */
  hall?: string;
  /** The drivers stand across it from where the club has them (absent: they don't). */
  hallTurned?: boolean;
  hallMargins?: HallMargins | null;
  hallBoards?: HallBoards | null;
  pitTables?: PitTable[];
  /** Marshal and spectator points to watch from (older rooms: absent). */
  viewPoints?: ViewPoint[];
  directionArrow: { x: number; y: number; rotation: number } | null;
  /** The designer's start / timing line, in metres (older rooms: absent). */
  startLine?: { a: { x: number; y: number }; b: { x: number; y: number } } | null;
  /** The designer's finals grid, pole first (older rooms: absent). */
  gridPositions?: Array<{ x: number; y: number; rotation: number }>;
  pieces: Array<{ type: string; length: number; x: number; y: number; rotation: number }>;
  /** Flexible barriers, tape, low straights and bot dots (laidForRoom in lib/flexPiece), by themselves so that older versions leave them out. Absent: none. */
  laid?: Array<{ type: string; length: number; x: number; y: number; rotation: number; pts?: number[] }>;
  /** Only in rooms on the game's outdoor tracks, which we can't join (outdoorRoom.ts). */
  outdoor?: unknown;
};

export type RoomInfo = { code: string; hostUid: string; hostName: string; track: RoomTrack; locked: boolean };

/** The host didn't let us in (it wants a password, or that wasn't it). */
export class PasswordNeeded extends Error {}

const STUN_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];

/** STUN, plus a TURN relay when the site has one set up (see app/api/turn/route.ts). */
let iceCache: { at: number; servers: RTCIceServer[]; relay: boolean } | null = null;
async function iceServers() {
  if (iceCache && Date.now() - iceCache.at < 60 * 60 * 1000) return iceCache;
  let relayServers: RTCIceServer[] = [];
  try {
    const response = await fetch("/api/turn", { cache: "no-store" });
    const data = (await response.json()) as { iceServers?: RTCIceServer[] };
    relayServers = Array.isArray(data.iceServers) ? data.iceServers : [];
  } catch {
    /* no relay: direct connections only */
  }
  iceCache = { at: Date.now(), servers: [...STUN_SERVERS, ...relayServers], relay: relayServers.length > 0 };
  console.info(`[room] relay ${iceCache.relay ? "available" : "not set up"}`);
  return iceCache;
}
/** Give up on a link that hasn't connected after this long. */
const CONNECT_TIMEOUT_MS = 20000;
/** How long a guest waits for the host to answer. */
const ANSWER_TIMEOUT_MS = 25000;
const REFUSED = "refused:";
/** Wrong passwords from one player. */
const MOST_TRIES = 10;

/** Which kinds of route a description offers: host (local network), srflx (internet via STUN), relay (TURN). */
function candidateKinds(sdp: string) {
  const kinds = new Set<string>();
  for (const match of sdp.matchAll(/a=candidate:\S+ \d+ \S+ \d+ \S+ \d+ typ (\w+)/g)) kinds.add(match[1]);
  return [...kinds].sort().join("+") || "none";
}
/** Rooms are ignored (and may be reused) after this long. */
const ROOM_LIFETIME_MS = 8 * 60 * 60 * 1000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normaliseRoomCode(raw: string | null | undefined) {
  const code = (raw ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  return code.length === 6 ? code : null;
}

function makeCode() {
  let code = "";
  const random = new Uint32Array(6);
  crypto.getRandomValues(random);
  for (const value of random) code += CODE_ALPHABET[value % CODE_ALPHABET.length];
  return code;
}

export async function loadRoom(code: string): Promise<RoomInfo | null> {
  const snapshot = await getDoc(doc(db, "rooms", code));
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  const expires = (data.expiresAt as Timestamp | undefined)?.toMillis() ?? 0;
  if (expires < Date.now()) return null;
  return { code, hostUid: data.hostUid, hostName: String(data.hostName ?? "Host").slice(0, 24), locked: data.locked === true, track: { ...(data.track as RoomTrack), pieces: piecesFromRoom((data.track as RoomTrack).pieces ?? [], (data.track as RoomTrack).laid) } };
}

/** Waits until the connection has gathered its ICE candidates (or a short timeout). */
function gathered(pc: RTCPeerConnection, timeoutMs = 4000) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", check);
      clearTimeout(timer);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

export type ConnectionEvents = {
  /** A link to `peerId` is open (for a guest, the host's id). */
  onOpen: (peerId: string) => void;
  onClose: (peerId: string) => void;
  onControl: (fromId: string, message: unknown) => void;
  /** A car state packet; `fromId` is the car it describes (the host passes others' on). */
  onState: (fromId: string, packet: ArrayBuffer) => void;
  onError?: (message: string) => void;
  /** How a link is getting on, for the panel: `name` is the guest's name when known. */
  onStatus?: (peerId: string, status: LinkStatus, name?: string) => void;
};

export type LinkStatus = "waiting" | "answering" | "connecting" | "connected" | "failed";

type Link = {
  peerId: string;
  pc: RTCPeerConnection;
  state: RTCDataChannel | null;
  ctl: RTCDataChannel | null;
  offerSdp: string;
};

/**
 * One player's connection to a room. The host relays state packets: each one
 * it receives from a guest goes on to every other guest, prefixed with the
 * sender's index so receivers know whose car it is.
 */
export class RoomConnection {
  readonly code: string;
  readonly role: "host" | "guest";
  readonly selfId: string;
  private links = new Map<string, Link>();
  private unsubscribers: Unsubscribe[] = [];
  private closed = false;
  /** Whose room it is. */
  hostName = "Host";
  /** Host: what guests need to come in ("": nothing). */
  password = "";
  /** Host: wrong passwords so far, and the offers turned away. */
  private wrong = new Map<string, number>();
  private turnedAway = new Map<string, string>();
  /** Ids by short index (state packets carry the index, not the id). */
  private indexOf = new Map<string, number>();
  private idAt = new Map<number, string>();

  private constructor(code: string, role: "host" | "guest", selfId: string, private events: ConnectionEvents) {
    this.code = code;
    this.role = role;
    this.selfId = selfId;
  }

  /** Creates a room for `track` and waits for guests. */
  static async host(selfId: string, hostName: string, track: RoomTrack, events: ConnectionEvents, password = "") {
    let code = makeCode();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const existing = await getDoc(doc(db, "rooms", code)).catch(() => null);
      const expires = (existing?.data()?.expiresAt as Timestamp | undefined)?.toMillis() ?? 0;
      if (!existing?.exists() || expires < Date.now() || existing.data()?.hostUid === selfId) break;
      code = makeCode();
    }
    await setDoc(doc(db, "rooms", code), {
      hostUid: selfId,
      hostName,
      track,
      locked: tidyPassword(password) !== "",
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + ROOM_LIFETIME_MS),
    });
    const connection = new RoomConnection(code, "host", selfId, events);
    connection.hostName = hostName;
    connection.password = tidyPassword(password);
    connection.assignIndex(selfId);
    connection.listenForGuests();
    return connection;
  }

  /** Host: we're still here, and this is what's going on (roomList.ts). A room that's in use doesn't run out. */
  async announce(what: Listing) {
    if (this.closed) return;
    await updateDoc(doc(db, "rooms", this.code), {
      ...what,
      locked: this.password !== "",
      seenAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + ROOM_LIFETIME_MS),
    }).catch(() => undefined); // (it's said again in a minute)
  }

  /** Host: the room is on another track from now on (one write; whoever joins later reads it as they do). */
  async changeTrack(track: RoomTrack) {
    await updateDoc(doc(db, "rooms", this.code), { track });
  }

  /** The room as it is now (its track may have changed since we joined). */
  reload() {
    return loadRoom(this.code);
  }

  /** Joins an existing room as a guest, once the host has let us in. */
  static async join(code: string, selfId: string, name: string, events: ConnectionEvents, password = "") {
    const connection = new RoomConnection(code, "guest", selfId, events);
    try {
      await connection.connectToHost(name, password);
    } catch (error) {
      await connection.close();
      throw error;
    }
    return connection;
  }

  // --- indices -------------------------------------------------------------

  /** The host numbers the players; guests learn the numbers from the roster. */
  assignIndex(peerId: string) {
    if (!this.indexOf.has(peerId)) {
      let index = 0;
      while (this.idAt.has(index)) index += 1;
      this.indexOf.set(peerId, index);
      this.idAt.set(index, peerId);
    }
    return this.indexOf.get(peerId)!;
  }

  /** Host: that number's free again (a computer driver who isn't in the next race). */
  freeIndex(peerId: string) {
    const index = this.indexOf.get(peerId);
    if (index !== undefined) this.idAt.delete(index);
    this.indexOf.delete(peerId);
  }

  setIndices(entries: Array<{ id: string; index: number }>) {
    this.indexOf.clear();
    this.idAt.clear();
    for (const { id, index } of entries) {
      this.indexOf.set(id, index);
      this.idAt.set(index, id);
    }
  }

  indexFor(peerId: string) {
    return this.indexOf.get(peerId);
  }

  // --- host --------------------------------------------------------------------

  private listenForGuests() {
    const peers = collection(db, "rooms", this.code, "peers");
    this.unsubscribers.push(
      onSnapshot(
        peers,
        (snapshot) => {
          for (const change of snapshot.docChanges()) {
            if (change.type === "removed") continue;
            const data = change.doc.data();
            const guestId = change.doc.id;
            if (typeof data.offer !== "string" || data.answer) continue;
            const existing = this.links.get(guestId);
            if ((existing && existing.offerSdp === data.offer) || this.turnedAway.get(guestId) === data.offer) continue;
            void this.meetGuest(guestId, data.offer, typeof data.name === "string" ? data.name : "A driver", data.pass);
          }
        },
        (error) => this.events.onError?.(error.message)
      )
    );
  }

  private async meetGuest(guestId: string, offer: string, name: string, shown: unknown) {
    try {
      if (this.password !== "" && !(await this.knowsPassword(guestId, shown))) {
        this.turnedAway.set(guestId, offer);
        await updateDoc(doc(db, "rooms", this.code, "peers", guestId), { answer: `${REFUSED}password` });
        return;
      }
      this.events.onStatus?.(guestId, "answering", name);
      await this.answerGuest(guestId, offer);
    } catch (error) {
      this.events.onStatus?.(guestId, "failed", name);
      this.events.onError?.(`Couldn't answer ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async knowsPassword(guestId: string, shown: unknown) {
    const tries = this.wrong.get(guestId) ?? 0;
    if (tries >= MOST_TRIES) return false;
    if (shown === (await passwordProof(this.code, guestId, this.password))) return true;
    this.wrong.set(guestId, tries + 1);
    return false;
  }

  private async answerGuest(guestId: string, offerSdp: string) {
    this.dropLink(guestId);
    const pc = new RTCPeerConnection({ iceServers: (await iceServers()).servers });
    const link: Link = { peerId: guestId, pc, state: null, ctl: null, offerSdp };
    this.links.set(guestId, link);
    pc.ondatachannel = (event) => this.attachChannel(link, event.channel);
    this.watchConnection(link);
    await pc.setRemoteDescription({ type: "offer", sdp: offerSdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    if (this.closed || this.links.get(guestId) !== link) return;
    const answer = pc.localDescription?.sdp ?? "";
    console.info(`[room] answering ${guestId.slice(0, 6)}: guest offers ${candidateKinds(offerSdp)}, we offer ${candidateKinds(answer)}`);
    await updateDoc(doc(db, "rooms", this.code, "peers", guestId), { answer });
    this.events.onStatus?.(guestId, "connecting");
  }

  // --- guest -------------------------------------------------------------------

  private async connectToHost(name: string, password: string) {
    const room = await loadRoom(this.code);
    if (!room) throw new Error("That room has closed.");
    if (room.hostUid === this.selfId) {
      throw new Error(
        "You're signed in as this room's host. Each driver needs their own account: sign in with a different one to join."
      );
    }
    const outdoors = outdoorName(room.track);
    if (outdoors) throw new Error(needsTheGame(outdoors));
    if (room.locked && tidyPassword(password) === "") throw new PasswordNeeded("This room needs a password.");
    this.hostName = room.hostName;
    const hostId = room.hostUid;
    const pc = new RTCPeerConnection({ iceServers: (await iceServers()).servers });
    const link: Link = { peerId: hostId, pc, state: null, ctl: null, offerSdp: "" };
    this.links.set(hostId, link);
    this.attachChannel(link, pc.createDataChannel("state", { ordered: false, maxRetransmits: 0 }));
    this.attachChannel(link, pc.createDataChannel("ctl", { ordered: true }));
    this.watchConnection(link);
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    link.offerSdp = pc.localDescription?.sdp ?? "";
    const peerDoc = doc(db, "rooms", this.code, "peers", this.selfId);
    console.info(`[room] joining ${this.code}: we offer ${candidateKinds(link.offerSdp)}`);
    await setDoc(peerDoc, {
      name,
      offer: link.offerSdp,
      answer: null,
      createdAt: serverTimestamp(),
      ...(room.locked ? { pass: await passwordProof(this.code, this.selfId, password) } : {}),
    });
    this.events.onStatus?.(hostId, "waiting");
    await new Promise<void>((letIn, turnAway) => {
      const timer = setTimeout(() => turnAway(new Error("The host isn't answering. They may have closed the game.")), ANSWER_TIMEOUT_MS);
    this.unsubscribers.push(
      onSnapshot(
        peerDoc,
        (snapshot) => {
          const answer = snapshot.data()?.answer;
          if (typeof answer === "string" && answer.startsWith(REFUSED)) {
            clearTimeout(timer);
            turnAway(answer === `${REFUSED}password` ? new PasswordNeeded("That password isn't right.") : new Error("The host has turned you away."));
          } else if (typeof answer === "string" && answer && !pc.currentRemoteDescription) {
            clearTimeout(timer);
            letIn();
            console.info(`[room] host answered, offering ${candidateKinds(answer)}`);
            this.events.onStatus?.(hostId, "connecting");
            void pc.setRemoteDescription({ type: "answer", sdp: answer }).catch((error) =>
              this.events.onError?.(String(error))
            );
          }
        },
        (error) => this.events.onError?.(error.message)
      )
    );
    });
  }

  // --- links -------------------------------------------------------------------

  private watchConnection(link: Link) {
    const fail = (why: string) => {
      if (this.closed || this.links.get(link.peerId) !== link) return;
      console.warn(`[room] link to ${link.peerId.slice(0, 6)} failed: ${why}`);
      this.events.onStatus?.(link.peerId, "failed");
      this.events.onError?.(
        iceCache?.relay
          ? "Couldn't connect, even through the relay. Check both of you are online and try again."
          : "Couldn't make a direct connection between you (one of your networks is blocking it). " +
              "Try both being on home Wi-Fi rather than mobile data or a work network."
      );
      this.dropLink(link.peerId);
    };
    // Only start the clock once there's something to connect to.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const armTimer = () => {
      if (!timer) timer = setTimeout(() => fail("timed out"), CONNECT_TIMEOUT_MS);
    };
    if (this.role === "host") armTimer();
    link.pc.onsignalingstatechange = () => {
      if (link.pc.signalingState === "stable") armTimer();
    };
    link.pc.oniceconnectionstatechange = () => console.info(`[room] ice ${link.pc.iceConnectionState}`);
    link.pc.onconnectionstatechange = () => {
      const state = link.pc.connectionState;
      if (state === "connected") {
        if (timer) clearTimeout(timer);
        this.events.onStatus?.(link.peerId, "connected");
      } else if (state === "failed") {
        if (timer) clearTimeout(timer);
        fail("ICE failed");
      } else if (state === "closed") {
        if (timer) clearTimeout(timer);
        if (this.links.get(link.peerId) === link) this.dropLink(link.peerId);
      }
    };
  }

  private attachChannel(link: Link, channel: RTCDataChannel) {
    channel.binaryType = "arraybuffer";
    if (channel.label === "state") link.state = channel;
    else link.ctl = channel;
    channel.onopen = () => {
      if (link.state?.readyState === "open" && link.ctl?.readyState === "open") this.events.onOpen(link.peerId);
    };
    channel.onclose = () => {
      if (this.links.get(link.peerId) === link) this.dropLink(link.peerId);
    };
    channel.onmessage = (event) => {
      if (channel.label === "state") this.receiveState(link, event.data as ArrayBuffer);
      else {
        try {
          this.events.onControl(link.peerId, JSON.parse(String(event.data)));
        } catch {
          /* ignore malformed */
        }
      }
    };
  }

  private receiveState(link: Link, data: ArrayBuffer) {
    if (!(data instanceof ArrayBuffer) || data.byteLength < 2) return;
    const view = new DataView(data);
    const index = view.getUint8(0);
    if (this.role === "host") {
      // A guest only ever describes its own car.
      const senderIndex = this.indexOf.get(link.peerId);
      if (senderIndex === undefined) return;
      view.setUint8(0, senderIndex);
      this.events.onState(link.peerId, data);
      for (const other of this.links.values()) {
        if (other !== link && other.state?.readyState === "open") other.state.send(data);
      }
      return;
    }
    const fromId = this.idAt.get(index);
    if (fromId && fromId !== this.selfId) this.events.onState(fromId, data);
  }

  private dropLink(peerId: string) {
    const link = this.links.get(peerId);
    if (!link) return;
    this.links.delete(peerId);
    try {
      link.pc.close();
    } catch {
      /* already closed */
    }
    if (!this.closed) this.events.onClose(peerId);
  }

  /** Sends this player's own car state (first byte: this player's index). */
  sendState(packet: ArrayBuffer) {
    for (const link of this.links.values()) {
      if (link.state?.readyState === "open" && link.state.bufferedAmount < 64 * 1024) link.state.send(packet);
    }
  }

  /** Sends a control message to one peer, or to everyone (`to` omitted). */
  sendControl(message: unknown, to?: string) {
    const text = JSON.stringify(message);
    for (const link of this.links.values()) {
      if ((to === undefined || link.peerId === to) && link.ctl?.readyState === "open") link.ctl.send(text);
    }
  }

  /** Host: closes the link to a guest. */
  drop(peerId: string) {
    this.dropLink(peerId);
  }

  connectedPeers() {
    return [...this.links.values()].filter((l) => l.ctl?.readyState === "open").map((l) => l.peerId);
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribers.forEach((stop) => stop());
    for (const peerId of [...this.links.keys()]) {
      const link = this.links.get(peerId)!;
      try {
        link.pc.close();
      } catch {
        /* ignore */
      }
    }
    this.links.clear();
    try {
      if (this.role === "host") await deleteDoc(doc(db, "rooms", this.code));
      else await deleteDoc(doc(db, "rooms", this.code, "peers", this.selfId));
    } catch {
      /* the room may already be gone */
    }
  }
}
