// Race control's voice: decides what is said and beeped, and when. Fed the
// race's state every frame, it answers with what to play now; raceVoice.ts
// plays it. The Godot game's scripts/online/announcer.gd is the same: change
// both together (its tools/race_board_test.gd writes the cases
// tools/raceBoardCheck.mjs checks).

/** Heats: the cars are called this far apart (s). */
const RELEASE = 1;

export type Announcement = {
  /** The race's own id. */
  id: string;
  name: string;
  kind: "heat" | "final" | "solo";
  /** The gap before it (s). */
  gap: number;
  /** Seconds to its start, or null. */
  left: number | null;
  /** Seconds since its start signal, or null. */
  since: number | null;
  minutes: number;
  /** Car numbers in start order, in race order, and those that have finished. */
  order: number[];
  standings: number[];
  finished: number[];
  over: { id: string; order: number[] } | null;
};

/** say: now drops what's still being said, next only what's waiting to be said. */
export type VoiceEvent = { say: string; now: boolean; next?: boolean } | { beep: "tick" | "start" };

/** "2 minutes", "1 minute 30 seconds" */
export function duration(seconds: number) {
  const parts: string[] = [];
  const m = Math.floor(seconds / 60);
  if (m > 0) parts.push(`${m} minute${m === 1 ? "" : "s"}`);
  if (seconds % 60 > 0) parts.push(`${seconds % 60} seconds`);
  return parts.join(" ");
}

export class Announcer {
  private id = "";
  private left = Infinity;
  private beeped = 99;
  private called = 0;
  private started = false;
  private two = false;
  private finished = new Set<number>();
  private over = "";

  tick(i: Announcement): VoiceEvent[] {
    const out: VoiceEvent[] = [];
    if (i.over && i.over.id === this.id && this.over !== this.id) {
      this.over = this.id;
      // (straight away: the finishing order says the rest)
      out.push({ say: `Race over${i.over.order.length ? `. The finishing order was ${i.over.order.join(", ")}` : ""}`, now: false, next: true });
    }
    if (i.id !== this.id) {
      this.id = i.id;
      this.left = Infinity;
      this.beeped = 99;
      this.called = 0;
      this.started = false;
      this.two = false;
      this.finished.clear();
    }
    if (i.left !== null) {
      const left = i.left;
      for (const mark of [i.gap, 120, 60, 30]) {
        if (this.left > mark && left <= mark && left > mark - 2) {
          out.push({ say: `${duration(Math.trunc(mark))} to the start of ${i.name}`, now: false });
          break;
        }
      }
      const n = Math.ceil(left);
      if (n <= 10 && n >= (i.kind === "final" ? 3 : 1) && n < this.beeped) {
        if (this.beeped > 10) out.push({ say: "", now: true }); // quiet for the beeps
        out.push({ beep: "tick" });
        this.beeped = n;
      }
      this.left = left;
    }
    if (i.since === null || i.since < 0) return out;
    const since = i.since;
    if (i.kind === "final") {
      if (!this.started && since < 2) out.push({ beep: "start" });
      this.started = true;
    } else {
      while (this.called < i.order.length && since >= this.called * RELEASE) {
        // (not the ones missed)
        if (since < (this.called + 1) * RELEASE + 0.5) out.push({ say: i.kind === "solo" ? "Go" : String(i.order[this.called]), now: true });
        this.called += 1;
      }
    }
    if (i.over) return out;
    const two = i.minutes * 60 - 120;
    if (two > 0 && since >= two && !this.two) {
      this.two = true;
      if (since < two + 5) out.push({ say: `2 minutes left${i.kind !== "solo" ? `. The order is ${i.standings.join(", ")}` : ""}`, now: false });
    }
    this.finishers(i.finished, out);
    return out;
  }

  private finishers(cars: number[], out: VoiceEvent[]) {
    for (const car of cars) {
      if (this.finished.has(car)) continue;
      this.finished.add(car);
      out.push({ say: `Car ${car} finished`, now: false });
    }
  }
}
