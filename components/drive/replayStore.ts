// Replays kept in this browser (IndexedDB: they're too big for localStorage).
// Every session is saved by itself; the last few are there to watch, and the
// ones you choose to keep stay until you delete them.

import type { Replay } from "./replay";

/** How many are there besides the ones kept. */
export const RECENT_REPLAYS = 10;

export type ReplayEntry = { id: string; at: number; what: string; track: string; seconds: number; cars: number; kept: boolean };

let opened: Promise<IDBDatabase> | null = null;
function database() {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("rc-sim-replays", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("list", { keyPath: "id" });
      request.result.createObjectStore("replays", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opened = null;
    throw error;
  });
  return opened;
}

const answer = <T,>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function change(work: (list: IDBObjectStore, replays: IDBObjectStore) => void | Promise<void>) {
  const db = await database();
  const tx = db.transaction(["list", "replays"], "readwrite");
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
  await work(tx.objectStore("list"), tx.objectStore("replays"));
  await done;
}

/** Newest first. */
export async function listReplays(): Promise<ReplayEntry[]> {
  const db = await database();
  const all = await answer(db.transaction("list").objectStore("list").getAll() as IDBRequest<ReplayEntry[]>);
  return all.sort((a, b) => b.at - a.at);
}

export async function loadReplay(id: string): Promise<Replay | null> {
  const db = await database();
  return (await answer(db.transaction("replays").objectStore("replays").get(id) as IDBRequest<Replay | undefined>)) ?? null;
}

export async function saveReplay(replay: Replay) {
  await change(async (list, replays) => {
    const all = await answer(list.getAll() as IDBRequest<ReplayEntry[]>);
    const kept = all.find((e) => e.id === replay.id)?.kept ?? false;
    const entry: ReplayEntry = {
      id: replay.id,
      at: replay.at,
      what: replay.what,
      track: replay.track.name,
      seconds: replay.seconds,
      cars: replay.cars.length,
      kept,
    };
    list.put(entry);
    replays.put(replay);
    const old = [...all.filter((e) => e.id !== replay.id), entry].filter((e) => !e.kept).sort((a, b) => b.at - a.at);
    for (const e of old.slice(RECENT_REPLAYS)) {
      list.delete(e.id);
      replays.delete(e.id);
    }
  });
}

/** Keep it until it's deleted, or let it go when there are enough newer ones. */
export async function keepReplay(id: string, kept: boolean) {
  await change(async (list) => {
    const entry = await answer(list.get(id) as IDBRequest<ReplayEntry | undefined>);
    if (entry) list.put({ ...entry, kept });
  });
}

export async function deleteReplay(id: string) {
  await change((list, replays) => {
    list.delete(id);
    replays.delete(id);
  });
}
