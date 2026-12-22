// Recording a session and playing it back: where every car was, 20 times a
// second, and their laps. The Godot game's scripts/replay.gd does the same.
// Nothing here knows about the screen, so tools/replayCheck.mjs can test it.

import { finishesRace } from "@/lib/raceEnd";
import type { RoomTrack } from "@/lib/online/room";

export const REPLAY_HZ = 20;
/** Each car in each frame: position x y z, quaternion x y z w, steering, wheel spin, 1 if it's there. */
export const REPLAY_STRIDE = 10;
/** How long before the start signal it begins (the wait on the grid is left out). */
export const REPLAY_LEAD = 5;
/** Open practice goes on for as long as you like: this much of the end is kept. */
export const REPLAY_LONGEST = 30 * 60;
/** Less driving than this (metres) isn't worth keeping. */
const LEAST_DRIVING = 5;

export type ReplayCar = { id: string; car: number; name: string; livery: string; you: boolean };
/** As a car crosses the line. t: seconds into the replay; cross: on the race clock; time: the lap just done, and best so far (-1: none or not known). */
export type ReplayLap = { t: number; car: number; laps: number; cross: number; time: number; best: number };
export type Replay = {
  id: string;
  /** When it was driven (ms). */
  at: number;
  what: string;
  track: RoomTrack;
  speedClass: string;
  /** Seconds into the replay of the start signal (before it, for a long practice whose start was dropped). */
  start: number;
  /** A race's length: minutes, or laps (0: neither). */
  minutes: number;
  laps: number;
  seconds: number;
  cars: ReplayCar[];
  events: ReplayLap[];
  frames: Float32Array;
};
export type ReplayInfo = Pick<Replay, "what" | "track" | "speedClass" | "minutes" | "laps" | "cars">;

/** One car between two moments dt seconds apart (f: 0 to 1), into out. A car put back on the track jumps there. */
function mix(a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number, f: number, dt: number, out: number[] | Float32Array, o: number) {
  const far = Math.hypot(b[bi] - a[ai], b[bi + 1] - a[ai + 1], b[bi + 2] - a[ai + 2]);
  if (far > 0.1 + dt * 40 || a[ai + 9] !== b[bi + 9]) {
    const [from, i] = f < 0.5 ? [a, ai] : [b, bi];
    for (let k = 0; k < REPLAY_STRIDE; k += 1) out[o + k] = from[i + k];
    return;
  }
  for (const k of [0, 1, 2, 7, 8]) out[o + k] = a[ai + k] + (b[bi + k] - a[ai + k]) * f;
  let dot = 0;
  for (let k = 3; k < 7; k += 1) dot += a[ai + k] * b[bi + k];
  const sign = dot < 0 ? -1 : 1;
  let size = 0;
  for (let k = 3; k < 7; k += 1) {
    out[o + k] = a[ai + k] + (sign * b[bi + k] - a[ai + k]) * f;
    size += out[o + k] ** 2;
  }
  size = Math.sqrt(size) || 1;
  for (let k = 3; k < 7; k += 1) out[o + k] /= size;
  out[o + 9] = a[ai + 9];
}

const CHUNK = REPLAY_HZ * 60;

export class ReplayRecorder {
  private info: ReplayInfo | null = null;
  private id = "";
  private at = 0;
  private chunks: Float32Array[] = [];
  private count = 0; // frames ever taken
  private dropped = 0;
  private longest = 0;
  private from = 0; // the clock at the first frame
  private startAt = 0;
  private events: ReplayLap[] = [];
  private last: { t: number; poses: number[] } | null = null;
  private driven = 0;

  get on() {
    return this.info !== null;
  }

  /** Enough to be worth watching? */
  get worthIt() {
    return this.on && this.driven >= LEAST_DRIVING;
  }

  /** longest: only the last so many seconds are kept (0: all of it). */
  begin(info: ReplayInfo, longest = 0) {
    this.info = info;
    this.at = Date.now();
    this.id = `${this.at}-${Math.floor(Math.random() * 1e6)}`;
    this.chunks = [];
    this.count = this.dropped = this.driven = 0;
    this.longest = longest;
    this.events = [];
    this.last = null;
    this.startAt = 0;
  }

  /** The clock at the start signal. */
  setStart(clock: number) {
    this.startAt = clock;
  }

  /** Every frame: the clock (seconds) and every car, in the order of the info's cars. */
  sample(clock: number, poses: number[]) {
    if (!this.info) return;
    const last = this.last;
    if (!last) {
      this.from = clock;
      this.put(poses);
    } else {
      if (clock <= last.t) return;
      const dt = clock - last.t;
      for (let next = this.from + this.count / REPLAY_HZ; next <= clock; next = this.from + this.count / REPLAY_HZ) {
        const frame: number[] = [];
        for (let i = 0; i < poses.length; i += REPLAY_STRIDE) mix(last.poses, i, poses, i, (next - last.t) / dt, dt, frame, i);
        this.put(frame);
      }
      let most = 0;
      for (let i = 0; i < poses.length; i += REPLAY_STRIDE) {
        const far = Math.hypot(poses[i] - last.poses[i], poses[i + 2] - last.poses[i + 2]);
        if (far <= 0.1 + dt * 40) most = Math.max(most, far);
      }
      this.driven += most;
    }
    this.last = { t: clock, poses };
  }

  private put(frame: number[]) {
    const at = this.count % CHUNK;
    if (at === 0) {
      this.chunks.push(new Float32Array(CHUNK * frame.length));
      if (this.longest && (this.chunks.length - 2) * 60 >= this.longest) {
        this.chunks.shift();
        this.dropped += CHUNK;
      }
    }
    this.chunks[this.chunks.length - 1].set(frame, at * frame.length);
    this.count += 1;
  }

  /** A car crossed the line. */
  lap(clock: number, car: number, laps: number, cross: number, time: number, best: number) {
    if (this.info) this.events.push({ t: clock, car, laps, cross, time, best });
  }

  /** What there is so far (null: nothing worth watching). It carries on recording. */
  soFar(): Replay | null {
    if (!this.info || !this.worthIt) return null;
    const size = this.info.cars.length * REPLAY_STRIDE;
    const kept = this.count - this.dropped;
    const frames = new Float32Array(kept * size);
    this.chunks.forEach((chunk, i) => {
      const n = Math.min(CHUNK, kept - i * CHUNK);
      if (n > 0) frames.set(chunk.subarray(0, n * size), i * CHUNK * size);
    });
    const from = this.from + this.dropped / REPLAY_HZ;
    const seconds = (kept - 1) / REPLAY_HZ;
    return {
      ...this.info,
      id: this.id,
      at: this.at,
      start: this.startAt - from,
      seconds,
      // (the last lap ends it, just after the last frame)
      events: this.events.map((e) => ({ ...e, t: Math.min(e.t - from, seconds) })),
      frames,
    };
  }

  finish(): Replay | null {
    const out = this.soFar();
    this.info = null;
    this.chunks = [];
    return out;
  }
}

/** Where a car is at t seconds (see REPLAY_STRIDE), into out. */
export function replayPose(replay: Replay, car: number, t: number, out: number[]) {
  const size = replay.cars.length * REPLAY_STRIDE;
  const last = replay.frames.length / size - 1;
  const at = Math.min(Math.max(t * REPLAY_HZ, 0), last);
  const i = Math.min(Math.floor(at), Math.max(0, last - 1));
  const j = Math.min(i + 1, last);
  mix(replay.frames, i * size + car * REPLAY_STRIDE, replay.frames, j * size + car * REPLAY_STRIDE, at - i, 1 / REPLAY_HZ, out, 0);
  return out;
}

/** How fast a car is going at t, in m/s. */
export function replaySpeed(replay: Replay, car: number, t: number) {
  const from = Math.max(0, t - 0.05);
  const to = Math.min(replay.seconds, t + 0.05);
  if (to <= from) return 0;
  const a = replayPose(replay, car, from, []);
  const b = replayPose(replay, car, to, []);
  const speed = Math.hypot(b[0] - a[0], b[2] - a[2]) / (to - from);
  return speed > 45 ? 0 : speed; // (put back on the track)
}

export type ReplayPlace = {
  /** Its place in the replay's cars. */
  index: number;
  laps: number;
  cross: number;
  best: number;
  finished: boolean;
  /** The lap before, and when this one began (-1: not known). */
  last: number;
  lapFrom: number;
};

/** The cars in race order at t seconds. */
export function replayPlaces(replay: Replay, t: number): ReplayPlace[] {
  const places: ReplayPlace[] = replay.cars.map((_, index) => ({ index, laps: 0, cross: -1, best: -1, finished: false, last: -1, lapFrom: -1 }));
  // The winner's time: the others finish at their next crossing.
  const wins = replay.laps > 0 ? replay.events.filter((e) => e.laps >= replay.laps).map((e) => e.cross) : [];
  const flag = wins.length ? Math.min(...wins) : -1;
  for (const e of replay.events) {
    const p = places[e.car];
    if (e.t > t || !p || p.finished) continue;
    p.laps = e.laps;
    p.cross = e.cross;
    p.best = e.best;
    p.lapFrom = e.t;
    if (e.time > 0) p.last = e.time;
    p.finished = replay.laps > 0 ? finishesRace(e.laps, e.cross, replay.laps, flag) : replay.minutes > 0 && e.cross >= replay.minutes * 60;
  }
  return places.sort((a, b) => b.laps - a.laps || (a.laps > 0 ? a.cross - b.cross : a.index - b.index));
}
