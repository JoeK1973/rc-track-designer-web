// The ghost car in practice: your best lap on this layout (and car class),
// replayed as a see-through car from the moment you cross the line. Every lap
// is recorded; a faster counted lap replaces the ghost, which is kept in this
// browser so it's there next time. The Godot game's scripts/ghost.gd does the
// same with files of its own.

const PREFIX = "rc-sim-ghost:";
const RATE = 30; // samples a second
const FIELDS = 5; // t, x, y, heading, steer
/** Laps longer than this aren't kept (s). */
const LONGEST = 600;

type Saved = { time: number; saved: number; samples: number[] };
export type GhostPose = { x: number; y: number; heading: number; steer: number };

/** A short name for a layout: change the track and it's a different one, with no ghost yet. */
export function layoutKey(layout: unknown): string {
  // (cyrb53, a small string hash)
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const ch of JSON.stringify(layout)) {
    const c = ch.codePointAt(0)!;
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Keeps a ghost, making room for it by dropping the oldest ones if the browser's storage is full. */
function store(key: string, ghost: Saved) {
  const text = JSON.stringify(ghost);
  for (;;) {
    try {
      window.localStorage.setItem(key, text);
      return;
    } catch {
      let oldest = "";
      let when = Infinity;
      try {
        for (const k of Object.keys(window.localStorage)) {
          if (!k.startsWith(PREFIX) || k === key) continue;
          const at = Number(JSON.parse(window.localStorage.getItem(k) ?? "{}").saved) || 0;
          if (at < when) [oldest, when] = [k, at];
        }
        if (!oldest) return;
        window.localStorage.removeItem(oldest);
      } catch {
        return; // no storage: it lasts until the sim closes
      }
    }
  }
}

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;

export class Ghost {
  private key = "";
  private best: number[] = [];
  private recording: number[] = [];
  private next = 0;
  bestTime = Infinity;

  /** Brings back the ghost for a layout and car class, if there is one. */
  open(layout: string, speedClass: string) {
    this.key = `${PREFIX}${layout}:${speedClass}`;
    this.best = [];
    this.bestTime = Infinity;
    this.beginLap();
    try {
      const saved = JSON.parse(window.localStorage.getItem(this.key) ?? "null") as Saved | null;
      if (saved && saved.time > 0 && Array.isArray(saved.samples) && saved.samples.every(Number.isFinite)) {
        this.best = saved.samples;
        this.bestTime = saved.time;
      }
    } catch {
      /* storage unavailable, or not a ghost */
    }
  }

  /** A new lap started: record from here. */
  beginLap() {
    this.recording = [];
    this.next = 0;
  }

  /** Every physics step, with the time into the lap. */
  record(t: number, car: GhostPose) {
    if (t < this.next || t > LONGEST) return;
    this.next = t + 1 / RATE;
    this.recording.push(round(t, 3), round(car.x, 3), round(car.y, 3), round(car.heading, 3), round(car.steer, 2));
  }

  /** The lap is done. True if it's the new ghost. */
  endLap(time: number, counted: boolean): boolean {
    const samples = this.recording;
    this.beginLap();
    if (!counted || time >= this.bestTime || time > LONGEST || samples.length < 2 * FIELDS) return false;
    this.best = samples;
    this.bestTime = time;
    store(this.key, { time, saved: Date.now(), samples });
    return true;
  }

  /** Where the ghost is this long into its lap, or null (none, or it has finished). */
  poseAt(t: number): GhostPose | null {
    const s = this.best;
    const n = Math.floor(s.length / FIELDS);
    if (n < 2 || t < 0 || t > s[(n - 1) * FIELDS]) return null;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (s[mid * FIELDS] <= t) lo = mid;
      else hi = mid;
    }
    const a = lo * FIELDS;
    const b = hi * FIELDS;
    const k = s[b] > s[a] ? Math.min(1, Math.max(0, (t - s[a]) / (s[b] - s[a]))) : 0;
    const at = (i: number) => s[a + i] + (s[b + i] - s[a + i]) * k;
    const turn = s[b + 3] - s[a + 3];
    return { x: at(1), y: at(2), heading: s[a + 3] + Math.atan2(Math.sin(turn), Math.cos(turn)) * k, steer: at(4) };
  }
}
