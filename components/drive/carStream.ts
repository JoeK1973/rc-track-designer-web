// Another player's car, drawn smoothly from the packets their game sends (the
// game's scripts/online/car_stream.gd is the same: change both together).
//
// Each packet says when it was sent, by the sender's own clock, so cars move as
// they really did however unevenly the packets arrive: held up together, out
// of order, or read a frame late. They're drawn a little in the past, so there's
// a packet either side: as little as the connection allows (LEAST to MOST). When
// packets stop coming a car carries on as it was going for a moment, and is
// eased back to its place when they return.
//
// node tools/netcodeCheck.mjs checks it against the game's.

import type { CarPose } from "./onlineRace";

const INTERVAL = 1000 / 30; // ms between packets
const LEAST = 75; // ms drawn in the past, more than the quickest packets take
const MOST = 260;
const KEEP = 40; // packets
const WINDOW = 60; // packets whose lateness counts (2 s)
const GUESS = 250; // ms a car carries on for without packets
const EASE = 90; // ms to be eased back
const TURN = ["heading", "roll"] as const;
const STRAIGHT = ["vx", "vy", "yawRate", "steer", "wheelSpin", "z", "pitch"] as const;

export type StreamSample = CarPose & { laps: number; lastCross: number; finishTime: number };
type Timed = StreamSample & { at: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const turnBy = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class CarStream {
  /** Our clock, when the last packet came. */
  heard = -Infinity;
  delay = LEAST;

  /** In the order they were sent; at: the sender's clock (ms). */
  private list: Timed[] = [];
  /** Our clock less the sender's, for the packets that come quickest. */
  private quickest = Infinity;
  /** How much longer than that each of the last ones took. */
  private late: number[] = [];
  /** The sender's clock at what's drawn, and our clock then. */
  private play = NaN;
  private seen = NaN;
  /** The packet we carried on from, last frame. */
  private guessed: Timed | null = null;
  /** What's left to ease back. */
  private off = { x: 0, y: 0, heading: 0 };

  /** Its newest packet. */
  latest(): StreamSample | undefined {
    return this.list[this.list.length - 1];
  }

  /** sent: the sender's clock in ms (below 0: an older version, which doesn't say). */
  add(sample: StreamSample, sent: number, now: number) {
    this.heard = now;
    const newest = this.list.length > 0 ? this.list[this.list.length - 1].at : NaN;
    if (sent < 0) {
      // About evenly apart, following when they come.
      sent = now;
      const off = now - newest - INTERVAL;
      if (Math.abs(off) < 150) sent = newest + INTERVAL + off * 0.2;
    } else if (Math.abs(sent - newest) > 10000) this.forget(); // (their clock's started again)
    let i = this.list.length;
    while (i > 0 && this.list[i - 1].at > sent) i -= 1;
    if (i > 0 && this.list[i - 1].at === sent) return;
    this.list.splice(i, 0, { ...sample, at: sent });
    if (this.list.length > KEEP) this.list.shift();
    const took = now - sent;
    // (creeping up, for clocks that don't quite agree and routes that change)
    this.quickest = took < this.quickest ? took : this.quickest + Math.min((took - this.quickest) * 0.01, 0.5);
    this.late.push(took - this.quickest);
    if (this.late.length > WINDOW) this.late.shift();
    const order = [...this.late].sort((a, b) => a - b);
    // (all but the odd one: those are carried over)
    this.delay = clamp(order[Math.trunc((order.length - 1) * 0.96)] + INTERVAL * 1.5, LEAST, MOST);
  }

  forget() {
    this.list = [];
    this.late = [];
    this.quickest = Infinity;
    this.play = NaN;
    this.guessed = null;
    this.off = { x: 0, y: 0, heading: 0 };
  }

  /** The car as it should be drawn at `now` (null: nothing's come yet). */
  pose(now: number): StreamSample | null {
    if (this.list.length === 0) return null;
    const due = now - this.quickest - this.delay;
    let dt = now - this.seen;
    if (Number.isNaN(this.play) || dt < 0 || Math.abs(due - this.play - dt) > 500) {
      this.play = due;
      this.guessed = null;
      this.off = { x: 0, y: 0, heading: 0 };
      dt = 0;
    } else {
      // Time runs evenly, up to a tenth fast or slow to get to where it should be.
      this.play += dt + clamp(due - this.play - dt, -0.1 * dt, 0.1 * dt);
    }
    this.seen = now;
    const last = this.list[this.list.length - 1];
    const carried = this.play >= last.at;
    const out = this.at(this.play);
    if (this.guessed && last !== this.guessed) {
      const was = this.carryOn(this.guessed, this.play);
      this.off.x += was.x - out.x;
      this.off.y += was.y - out.y;
      this.off.heading += turnBy(out.heading, was.heading);
      if (Math.hypot(this.off.x, this.off.y) > 1) this.off = { x: 0, y: 0, heading: 0 }; // (it's been put somewhere else)
    }
    this.guessed = carried ? last : null;
    const left = Math.exp(-dt / EASE);
    this.off.x *= left;
    this.off.y *= left;
    this.off.heading *= left;
    out.x += this.off.x;
    out.y += this.off.y;
    out.heading += this.off.heading;
    return out;
  }

  private at(t: number): StreamSample {
    const last = this.list[this.list.length - 1];
    if (t >= last.at) return this.carryOn(last, t);
    let i = this.list.length - 1;
    while (i > 0 && this.list[i - 1].at > t) i -= 1;
    return i === 0 ? { ...this.list[0] } : between(this.list[i - 1], this.list[i], t);
  }

  /** Past a packet: on as it was going, still gaining or losing speed as it was. */
  private carryOn(s: Timed, t: number): StreamSample {
    let secs = clamp(t - s.at, 0, GUESS) / 1000;
    let ax = 0;
    let ay = 0;
    const before = this.list[this.list.indexOf(s) - 1];
    if (before && s.at - before.at < 150) {
      ax = (s.vx - before.vx) / ((s.at - before.at) / 1000);
      ay = (s.vy - before.vy) / ((s.at - before.at) / 1000);
      const cut = Math.min(1, 12 / Math.max(1e-9, Math.hypot(ax, ay))); // (a knock isn't)
      ax *= cut;
      ay *= cut;
    }
    const along = ax * s.vx + ay * s.vy;
    if (along < 0) secs = Math.min(secs, Math.max(0, -(s.vx * s.vx + s.vy * s.vy) / along)); // (slowing down: never backwards)
    return {
      ...s,
      x: s.x + s.vx * secs + ax * 0.5 * secs * secs,
      y: s.y + s.vy * secs + ay * 0.5 * secs * secs,
      heading: s.heading + s.yawRate * secs,
    };
  }
}

/** From a to b, leaving and arriving at the speeds they say. */
function between(a: Timed, b: Timed, t: number): StreamSample {
  const ms = b.at - a.at;
  const u = (t - a.at) / ms;
  const secs = ms / 1000;
  const far = Math.hypot(b.x - a.x, b.y - a.y);
  if (far > Math.max(Math.hypot(a.vx, a.vy), Math.hypot(b.vx, b.vy)) * secs * 1.5 + 0.25) return { ...a }; // (picked up and put down: no sliding across)
  const out: StreamSample = { ...a };
  if (ms > 400) {
    out.x = a.x + (b.x - a.x) * u;
    out.y = a.y + (b.y - a.y) * u;
  } else {
    // (any faster than this and it would back up first: a car let go just before b)
    const most = 3 * far;
    const cut = (v: Timed) => Math.min(1, most / Math.max(1e-9, Math.hypot(v.vx, v.vy) * secs)) * secs;
    const [ca, cb] = [cut(a), cut(b)];
    const u2 = u * u;
    const u3 = u2 * u;
    const curve = (pa: number, pb: number, ta: number, tb: number) => pa * (2 * u3 - 3 * u2 + 1) + ta * (u3 - 2 * u2 + u) + pb * (3 * u2 - 2 * u3) + tb * (u3 - u2);
    out.x = curve(a.x, b.x, a.vx * ca, b.vx * cb);
    out.y = curve(a.y, b.y, a.vy * ca, b.vy * cb);
  }
  for (const k of TURN) out[k] = a[k] + turnBy(a[k], b[k]) * u;
  for (const k of STRAIGHT) out[k] = a[k] + (b[k] - a[k]) * u;
  return out;
}
