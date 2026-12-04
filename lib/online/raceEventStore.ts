// Race events in Firestore (raceEvents/{id}, see firestore.rules): saved by the
// host after qualifying and at the end, read by everyone signed in (the
// Results page and the Godot game's Multiplayer -> Results).

import { collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, Timestamp } from "firebase/firestore";
import { db } from "@/lib/firestore";
import { eventFromDoc, eventToDoc, type RaceEvent } from "./raceEvent";

export type StoredEvent = RaceEvent & {
  id: string;
  hostUid: string;
  hostName: string;
  roomCode: string;
  updatedAt: Date | null;
};

const saved = new Set<string>();

/** Saves an event you're hosting (the first save creates it). */
export async function saveEvent(ev: RaceEvent, host: { uid: string; name: string }, roomCode: string) {
  if (!ev.id) return;
  const first = !saved.has(ev.id);
  const data: Record<string, unknown> = {
    ...eventToDoc(ev),
    hostUid: host.uid,
    hostName: host.name,
    roomCode,
    updatedAt: serverTimestamp(),
  };
  if (first) data.createdAt = serverTimestamp();
  await setDoc(doc(db, "raceEvents", ev.id), data, { merge: !first });
  saved.add(ev.id);
}

function fromSnapshot(id: string, data: Record<string, unknown>): StoredEvent {
  const ev = eventFromDoc(data);
  const updated = data.updatedAt instanceof Timestamp ? data.updatedAt.toDate() : null;
  return {
    ...ev,
    id,
    hostUid: String(data.hostUid ?? ""),
    hostName: String(data.hostName ?? ""),
    roomCode: String(data.roomCode ?? ""),
    trackName: String(data.trackName ?? ""),
    updatedAt: updated,
  };
}

/** The latest events, newest first. */
export async function listEvents(count = 40): Promise<StoredEvent[]> {
  const snap = await getDocs(query(collection(db, "raceEvents"), orderBy("updatedAt", "desc"), limit(count)));
  return snap.docs.map((d) => fromSnapshot(d.id, d.data()));
}

export async function loadEvent(id: string): Promise<StoredEvent | null> {
  const snap = await getDoc(doc(db, "raceEvents", id));
  return snap.exists() ? fromSnapshot(snap.id, snap.data()) : null;
}
