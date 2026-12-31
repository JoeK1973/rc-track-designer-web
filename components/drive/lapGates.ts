// Gates, so that a lap has to go all the way round. They stand across the lane every
// few metres along the racing line, and a lap only counts once the car has driven
// through every one of them in order. Miss one and the lap's cut, until the car goes
// back for it: the marshal puts it on the racing line at the last gate it did pass.
//
// A gate reaches out to the barriers either side, or on open carpet a little way past
// a flexible barrier, which cars ride over. It never reaches into another part of the lap.
//
// A port of the game's scripts/lap_gates.gd (its outdoor tracks and sector times are
// left out): keep the same. tools/lapGatesCheck.mjs compares the two.

import type { DistanceField } from "./laneLine";
import type { RacingLine } from "./racingLine";
import type { BuiltTrack, Vec2 } from "./trackGeometry";

/** How far apart they are, about (m). */
const EVERY = 2.5;
/** None closer than this to the start line, which is the last gate. */
const START_CLEAR = 1.2;
const STEP = 0.05;
/** The furthest a gate goes either side of the line (m). */
const REACH = 11;
/** Past a flexible barrier: on the inside of a bend, on a straight, and outside. */
const INSIDE = 0.7 * 0.4;
const STRAIGHT = 1 * 0.4;
const OUTSIDE = 2.5 * 0.4;
/** 1/m: straighter than this is a straight. */
const BEND = 0.08;
/** A car that's moved further than this in a step (m) was put there. */
const MOST_STEP = 0.5;

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const distSq = (a: Vec2, b: Vec2) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** Where a to b crosses c to d: how far along a to b (0 to 1), or null. */
function crossing(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const cross = rx * sy - ry * sx;
  if (Math.abs(cross) < 1e-12) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / cross;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / cross;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

function offSegment(p: Vec2, a: Vec2, b: Vec2) {
  const lx = b.x - a.x;
  const ly = b.y - a.y;
  const l = lx * lx + ly * ly;
  const t = l > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * lx + (p.y - a.y) * ly) / l)) : 0;
  return Math.hypot(p.x - a.x - lx * t, p.y - a.y - ly * t);
}

type Wall = { a: Vec2; b: Vec2 };
export type LapGate = {
  /** Its point on the racing line. */
  at: number;
  /** Its two ends, left then right. */
  left: Vec2;
  right: Vec2;
  /** The way the race goes through it. */
  way: Vec2;
};

export class LapGates {
  /** False where there's no racing line: then every lap counts, as before. */
  ok = false;
  gates: LapGate[] = [];
  /** The lap so far: how many gates the car's been through, and whether it's gone through a later one without the next. */
  done = 0;
  cut = false;

  private points: Vec2[] = [];
  /** The line's first point past the start line. */
  private start = 0;
  /** How far round the lap each point is from the start line (m). */
  private along: number[] = [];
  private length = 0;
  private walls: Wall[] = [];
  private field: DistanceField;

  constructor(line: RacingLine | null, field: DistanceField, track: Pick<BuiltTrack, "segments" | "startLine">) {
    this.field = field;
    if (!line || !track.startLine || line.points.length < 20) return;
    this.points = line.points;
    this.walls = track.segments;
    const n = this.points.length;
    this.start = this.startPoint(track.startLine.centre, track.startLine.dir);
    let gone = 0;
    for (let k = 0; k < n; k += 1) {
      const i = (this.start + k) % n;
      this.along[i] = gone;
      gone += dist(this.points[i], this.points[(i + 1) % n]);
    }
    this.length = gone;
    // (in threes because the game times sectors at them)
    const count = 3 * Math.max(2, Math.round(gone / EVERY / 3));
    const apart = gone / count;
    let next = 1;
    for (let k = 0; k < n && next < count; k += 1) {
      const i = (this.start + k) % n;
      if (this.along[i] < next * apart) continue;
      next += 1;
      if (this.along[i] < START_CLEAR || gone - this.along[i] < START_CLEAR) continue;
      const way = this.way(i);
      const left = { x: way.y, y: -way.x };
      const right = { x: -left.x, y: -left.y };
      const bend = this.bend(i);
      const from = this.points[i];
      const end = (dir: Vec2, inside: boolean, outside: boolean) => {
        const r = this.reach(i, dir, inside ? INSIDE : outside ? OUTSIDE : STRAIGHT);
        return { x: from.x + dir.x * r, y: from.y + dir.y * r };
      };
      this.gates.push({ at: i, way, left: end(left, bend < -BEND, bend > BEND), right: end(right, bend > BEND, bend < -BEND) });
    }
    this.ok = this.gates.length >= 3;
  }

  /** The line's first point past the start line, where it goes through it. */
  private startPoint(c: Vec2, d: Vec2) {
    const n = this.points.length;
    const side = (p: Vec2) => (p.x - c.x) * d.x + (p.y - c.y) * d.y;
    let best = 0;
    let nearest = Infinity;
    for (let i = 0; i < n; i += 1) {
      if (side(this.points[i]) >= 0 && side(this.points[(i - 1 + n) % n]) < 0) {
        const off = distSq(this.points[i], c);
        if (off < nearest) {
          nearest = off;
          best = i;
        }
      }
    }
    return best;
  }

  private way(i: number): Vec2 {
    const n = this.points.length;
    const a = this.points[(i - 2 + n) % n];
    const b = this.points[(i + 2) % n];
    const l = dist(a, b) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  }

  /** How tightly the line bends about there (1/m): right (+) or left (-). */
  private bend(i: number) {
    const n = this.points.length;
    let k = 1;
    let span = 0;
    while (span < 0.6 && k < Math.floor(n / 8)) {
      span += dist(this.points[(i + k - 1) % n], this.points[(i + k) % n]);
      k += 1;
    }
    const a = this.way((i - k + n) % n);
    const b = this.way((i + k) % n);
    return Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y) / Math.max(0.1, 2 * span);
  }

  /** How far a gate goes from the line that way: spare is how far past a flexible barrier. */
  private reach(i: number, dir: Vec2, spare: number) {
    const from = this.points[i];
    const near = this.walls.filter((w) => offSegment(from, w.a, w.b) < REACH * 2);
    const far = { x: from.x + dir.x * REACH, y: from.y + dir.y * REACH };
    let wall = Infinity; // how far it is to the first barrier
    for (const w of near) {
      const t = crossing(from, far, w.a, w.b);
      if (t !== null) wall = Math.min(wall, t * REACH);
    }
    let r = STEP;
    let over = 0; // how far it's gone past a flexible barrier
    while (r < REACH && r < wall) {
      const p = { x: from.x + dir.x * r, y: from.y + dir.y * r };
      if (this.field.at(p.x, p.y) <= 0 || over > 0) {
        over += STEP;
        if (over > spare) break;
      }
      if (!this.ours(i, p, r, near)) break;
      r += STEP;
    }
    return Math.max(r, 0.15);
  }

  /** Whether this part of the lap is still the nearest one to p, r from the line. Another lane doesn't matter, however near, if there's a barrier before it. */
  private ours(i: number, p: Vec2, r: number, near: Wall[]) {
    const closer = r * r * 0.98;
    for (let k = 0; k < this.points.length; k += 3) {
      if (distSq(this.points[k], p) >= closer) continue;
      const gap = Math.abs(this.along[k] - this.along[i]);
      if (Math.min(gap, this.length - gap) > r * 1.7 + 0.5 && !this.between(p, this.points[k], near)) return false;
    }
    return true;
  }

  private between(a: Vec2, b: Vec2, near: Wall[]) {
    if (this.field.at(a.x, a.y) > 0) {
      const steps = Math.ceil(dist(a, b) / 0.1);
      for (let s = 1; s < steps; s += 1) {
        if (this.field.at(a.x + ((b.x - a.x) * s) / steps, a.y + ((b.y - a.y) * s) / steps) <= 0) return true;
      }
    }
    return near.some((w) => crossing(a, b, w.a, w.b) !== null);
  }

  // The lap ----------------------------------------------------------------

  /** A lap begins at the start line. */
  begin() {
    this.done = 0;
    this.cut = false;
  }

  /** Or somewhere past it (a grid's front rows): the gates behind the car are taken as done. */
  beginAt(p: Vec2) {
    this.begin();
    if (!this.ok) return;
    const gone = this.along[this.nearest(p)];
    while (this.done < this.gates.length && this.along[this.gates[this.done].at] <= gone) this.done += 1;
  }

  /** The car's moved from one place to another. True when that's just cut the lap. */
  moved(from: Vec2, to: Vec2) {
    if (!this.ok || distSq(from, to) > MOST_STEP * MOST_STEP) return false;
    const count = this.gates.length;
    while (this.done < count && this.through(this.done, from, to)) {
      this.done += 1;
      this.cut = false;
    }
    if (this.cut) return false;
    // Through a later one? (Not one from the end of the lap: that's just behind the line.)
    const last = Math.min(count, this.done + 1 + Math.max(2, Math.floor((count * 2) / 3)));
    for (let k = this.done + 1; k < last; k += 1) {
      if (this.through(k, from, to)) {
        this.cut = true;
        return true;
      }
    }
    return false;
  }

  /** Whether the car's been all the way round. */
  round() {
    return !this.ok || this.done >= this.gates.length;
  }

  /**
   * Where the marshal puts a car that would otherwise go back to p: null if that's
   * between the gates it's between (or a bit behind), else the last gate it passed.
   */
  backTo(p: Vec2): { x: number; y: number; heading: number } | null {
    if (!this.ok) return null;
    const count = this.gates.length;
    if (!this.cut) {
      const from = this.done === 0 ? 0 : this.along[this.gates[this.done - 1].at];
      const to = this.done >= count ? this.length : this.along[this.gates[this.done].at];
      const gone = (((this.along[this.nearest(p)] - from) % this.length) + this.length) % this.length;
      if (gone <= to - from + 0.2 || gone > this.length - (2 * this.length) / (count + 1)) return null;
    }
    // (just past it, so it isn't there to do again)
    const i = ((this.done === 0 ? this.start : this.gates[this.done - 1].at) + 2) % this.points.length;
    const way = this.way(i);
    return { x: this.points[i].x, y: this.points[i].y, heading: Math.atan2(way.y, way.x) };
  }

  /**
   * The marshal's put the car down at p. If that's just past the next gate, it's been
   * through it (or it'd be one it had missed).
   */
  putAt(p: Vec2) {
    if (!this.ok || this.cut || this.done >= this.gates.length) return;
    const { at, way } = this.gates[this.done];
    const on = this.points[at];
    if ((p.x - on.x) * way.x + (p.y - on.y) * way.y > -0.02 && Math.hypot(p.x - on.x, p.y - on.y) < 0.6) this.done += 1;
  }

  private through(k: number, from: Vec2, to: Vec2) {
    const { left: a, right: b, way } = this.gates[k];
    const before = (from.x - a.x) * way.x + (from.y - a.y) * way.y;
    const after = (to.x - a.x) * way.x + (to.y - a.y) * way.y;
    if (before > 0 || after <= 0) return false; // (it has to start behind the gate and finish past it)
    const t = before / (before - after);
    const px = from.x + (to.x - from.x) * t - a.x;
    const py = from.y + (to.y - from.y) * t - a.y;
    const across = (px * (b.x - a.x) + py * (b.y - a.y)) / distSq(a, b);
    return across >= 0 && across <= 1;
  }

  private nearest(p: Vec2) {
    let best = 0;
    let off = Infinity;
    this.points.forEach((q, i) => {
      const d = distSq(q, p);
      if (d < off) {
        off = d;
        best = i;
      }
    });
    return best;
  }
}
