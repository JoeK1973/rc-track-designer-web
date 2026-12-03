// Private online rooms: Firestore introduces the players, then they race over
// direct browser-to-browser WebRTC links.
//
// Layout: a star. The host keeps one link to each guest and passes each
// player's car state on to the others. Every link has two data channels:
//   "state"  unreliable and unordered (a late car position is useless): car state packets
//   "ctl"    reliable and ordered: lobby, start, finish and other control messages
//
// Firestore (see firestore.rules):
//   rooms/{code}                  host, track snapshot, expiry
//   rooms/{code}/peers/{guestUid} the guest's offer, the host's answer
// Offers and answers carry their ICE candidates (gathered before writing),
// so each side writes once.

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

export type RoomTrack = {
  name: string;
  trackLength: number;
  trackWidth: number;
  rostrum: string;
  directionArrow: { x: number; y: number; rotation: number } | null;
  pieces: Array<{ type: string; length: number; x: number; y: number; rotation: number }>;
};

export type RoomInfo = { code: string; hostUid: string; hostName: string; track: RoomTrack };

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];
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
  return { code, hostUid: data.hostUid, hostName: data.hostName ?? "Host", track: data.track as RoomTrack };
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
};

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
  /** Ids by short index (state packets carry the index, not the id). */
  private indexOf = new Map<string, number>();
  private idAt = new Map<number, string>();

  private constructor(code: string, role: "host" | "guest", selfId: string, private events: ConnectionEvents) {
    this.code = code;
    this.role = role;
    this.selfId = selfId;
  }

  /** Creates a room for `track` and waits for guests. */
  static async host(selfId: string, hostName: string, track: RoomTrack, events: ConnectionEvents) {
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
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + ROOM_LIFETIME_MS),
    });
    const connection = new RoomConnection(code, "host", selfId, events);
    connection.assignIndex(selfId);
    connection.listenForGuests();
    return connection;
  }

  /** Joins an existing room as a guest. */
  static async join(code: string, selfId: string, name: string, events: ConnectionEvents) {
    const connection = new RoomConnection(code, "guest", selfId, events);
    await connection.connectToHost(name);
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
            if (existing && existing.offerSdp === data.offer) continue;
            void this.answerGuest(guestId, data.offer);
          }
        },
        (error) => this.events.onError?.(error.message)
      )
    );
  }

  private async answerGuest(guestId: string, offerSdp: string) {
    this.dropLink(guestId);
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const link: Link = { peerId: guestId, pc, state: null, ctl: null, offerSdp };
    this.links.set(guestId, link);
    pc.ondatachannel = (event) => this.attachChannel(link, event.channel);
    this.watchConnection(link);
    await pc.setRemoteDescription({ type: "offer", sdp: offerSdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    if (this.closed || this.links.get(guestId) !== link) return;
    await updateDoc(doc(db, "rooms", this.code, "peers", guestId), { answer: pc.localDescription?.sdp ?? "" });
  }

  // --- guest -------------------------------------------------------------------

  private async connectToHost(name: string) {
    const room = await loadRoom(this.code);
    if (!room) throw new Error("That room doesn't exist or has closed.");
    const hostId = room.hostUid;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const link: Link = { peerId: hostId, pc, state: null, ctl: null, offerSdp: "" };
    this.links.set(hostId, link);
    this.attachChannel(link, pc.createDataChannel("state", { ordered: false, maxRetransmits: 0 }));
    this.attachChannel(link, pc.createDataChannel("ctl", { ordered: true }));
    this.watchConnection(link);
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    link.offerSdp = pc.localDescription?.sdp ?? "";
    const peerDoc = doc(db, "rooms", this.code, "peers", this.selfId);
    await setDoc(peerDoc, { name, offer: link.offerSdp, answer: null, createdAt: serverTimestamp() });
    this.unsubscribers.push(
      onSnapshot(
        peerDoc,
        (snapshot) => {
          const answer = snapshot.data()?.answer;
          if (typeof answer === "string" && answer && !pc.currentRemoteDescription) {
            void pc.setRemoteDescription({ type: "answer", sdp: answer }).catch((error) =>
              this.events.onError?.(String(error))
            );
          }
        },
        (error) => this.events.onError?.(error.message)
      )
    );
  }

  // --- links -------------------------------------------------------------------

  private watchConnection(link: Link) {
    link.pc.onconnectionstatechange = () => {
      const state = link.pc.connectionState;
      if (state === "failed" || state === "closed") {
        if (state === "failed") {
          this.events.onError?.(
            "Couldn't connect directly to that player (a strict network can block it). Try another network or Wi-Fi."
          );
        }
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
