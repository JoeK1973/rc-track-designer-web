// Lap records: each driver's best lap on a website track in a car class (by
// its board's name: boardOf in carPhysics.ts)
// (lapRecords/{trackId}_{speedClass}_{uid}, see firestore.rules), shared with
// the Godot game (scripts/firebase_client.gd). Written only when a driver
// beats their own.

import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { boardOf } from "@/components/drive/carPhysics";
import { db } from "@/lib/firestore";

export type LapRecord = { uid: string; name: string; speedClass: string; time: number; setupName: string };

/** Everyone's records on a track, in every class, fastest first. */
export async function listLapRecords(trackId: string): Promise<LapRecord[]> {
  const snap = await getDocs(query(collection(db, "lapRecords"), where("trackId", "==", trackId), limit(500)));
  return snap.docs
    .map((d) => d.data())
    .filter((d) => typeof d.time === "number")
    .map((d) => ({ uid: String(d.uid ?? ""), name: String(d.name ?? "?"), speedClass: String(d.speedClass ?? ""), time: d.time, setupName: String(d.setupName ?? "") }))
    .sort((a, b) => a.time - b.time);
}

/** Looks after your records on one track while you drive. */
export class RecordKeeper {
  /** Your best in each class, once it's been looked up. */
  private best = new Map<string, number>();
  private work: Promise<void> = Promise.resolve();

  constructor(
    private readonly track: { id: string; name: string },
    private readonly uid: string,
    private readonly driver: () => Promise<string>,
    private readonly saved: (time: number) => void
  ) {}

  private ref(speedClass: string) {
    return doc(db, "lapRecords", `${this.track.id}_${boardOf(speedClass)}_${this.uid}`);
  }

  private async look(speedClass: string) {
    const snap = await getDoc(this.ref(speedClass));
    const time = snap.data()?.time;
    this.best.set(speedClass, typeof time === "number" ? time : Infinity);
  }

  /** A counted lap: saves it if it's your fastest yet. One at a time, in order. */
  lap(speedClass: string, time: number, setupName: string) {
    if (time >= (this.best.get(speedClass) ?? Infinity)) return;
    this.work = this.work.then(async () => {
      try {
        if (!this.best.has(speedClass)) await this.look(speedClass);
        if (time >= this.best.get(speedClass)!) return;
        await setDoc(this.ref(speedClass), {
          trackId: this.track.id,
          trackName: this.track.name.slice(0, 80),
          speedClass: boardOf(speedClass),
          uid: this.uid,
          name: (await this.driver()).slice(0, 40),
          time,
          setupName: setupName.slice(0, 60),
          from: "website",
          updatedAt: serverTimestamp(),
        });
        this.best.set(speedClass, time);
        this.saved(time);
      } catch (error) {
        // Refused: there's a faster one, set somewhere else. Look again next time.
        this.best.delete(speedClass);
        console.warn("Couldn't save the lap record", error);
      }
    });
  }
}
