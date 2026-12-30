// The "marshal": puts a crashed car back in the middle of the lane, facing the
// way it was travelling.
//
// A distance field (how far each point is from the nearest barrier) is built
// over the track once. To marshal, we find the barrier nearest the car and
// the barrier on the opposite side of the lane, put the car midway between
// them, and line it up with the lane (at right angles to the line joining the
// two barriers), pointing in the direction the car had been travelling.

import { FLEX_WIDE } from "@/lib/flexPiece";
import { LOW_WIDE } from "@/lib/floorPiece";
import { closestPointOnSegment, type BuiltTrack, type Vec2 } from "./trackGeometry";

const CELL = 0.05;
/** Wider than this (m) and it isn't a lane, just open carpet. */
const MAX_LANE_WIDTH = 2.4;

export type DistanceField = {
  /** Distance (m) to the nearest barrier surface; ≤ 0 inside a barrier. */
  at: (x: number, y: number) => number;
  /** The area the field covers (m): it reads -1 outside. */
  bounds?: { x0: number; y0: number; x1: number; y1: number };
};

export function buildDistanceField(track: BuiltTrack, trackLength: number, trackWidth: number): DistanceField {
  const x0 = -0.3;
  const y0 = -0.3;
  const nx = Math.ceil((trackLength + 0.6) / CELL) + 1;
  const ny = Math.ceil((trackWidth + 0.6) / CELL) + 1;
  const grid = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const p = { x: x0 + i * CELL, y: y0 + j * CELL };
      let best = Infinity;
      for (const s of track.segments) {
        const q = closestPointOnSegment(p, s.a, s.b);
        const d = Math.hypot(p.x - q.x, p.y - q.y) - s.r;
        if (d < best) best = d;
      }
      // (a careful driver keeps off the flexible barriers too, though a car can ride over them)
      for (let k = 0; k < track.strips.length; k += 4) {
        const q = closestPointOnSegment(p, { x: track.strips[k], y: track.strips[k + 1] }, { x: track.strips[k + 2], y: track.strips[k + 3] });
        const d = Math.hypot(p.x - q.x, p.y - q.y) - FLEX_WIDE / 2;
        if (d < best) best = d;
      }
      // (and off the low straights and dots, which mark the track's edge)
      for (const l of track.lows) {
        const q = closestPointOnSegment(p, l.a, l.b);
        const d = Math.hypot(p.x - q.x, p.y - q.y) - LOW_WIDE / 2;
        if (d < best) best = d;
      }
      for (const c of track.dots) {
        const d = Math.hypot(p.x - c.c.x, p.y - c.c.y) - c.r;
        if (d < best) best = d;
      }
      for (const c of track.circles) {
        const d = Math.hypot(p.x - c.c.x, p.y - c.c.y) - c.r;
        if (d < best) best = d;
      }
      grid[j * nx + i] = best;
    }
  }
  const at = (x: number, y: number) => {
    const fx = (x - x0) / CELL;
    const fy = (y - y0) / CELL;
    if (fx < 0 || fy < 0 || fx >= nx - 1 || fy >= ny - 1) return -1;
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const v00 = grid[j * nx + i];
    const v10 = grid[j * nx + i + 1];
    const v01 = grid[(j + 1) * nx + i];
    const v11 = grid[(j + 1) * nx + i + 1];
    return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
  };
  return { at, bounds: { x0, y0, x1: x0 + (nx - 1) * CELL, y1: y0 + (ny - 1) * CELL } };
}

/** Unit vector pointing away from the nearest barrier. */
function awayFromBarrier(field: DistanceField, p: Vec2): Vec2 | null {
  const h = 0.03;
  const gx = field.at(p.x + h, p.y) - field.at(p.x - h, p.y);
  const gy = field.at(p.x, p.y + h) - field.at(p.x, p.y - h);
  const l = Math.hypot(gx, gy);
  return l < 1e-6 ? null : { x: gx / l, y: gy / l };
}

/** One centring step: midway between the nearest barrier and the one opposite. */
function centreStep(field: DistanceField, p: Vec2) {
  const away = awayFromBarrier(field, p);
  if (!away) return null;
  const d = field.at(p.x, p.y);
  const near = { x: p.x - away.x * d, y: p.y - away.y * d };
  let reach = 0;
  while (reach < MAX_LANE_WIDTH && field.at(p.x + away.x * reach, p.y + away.y * reach) > 0.01) reach += 0.02;
  const far = { x: p.x + away.x * reach, y: p.y + away.y * reach };
  let centre = { x: (near.x + far.x) / 2, y: (near.y + far.y) / 2 };
  // In a wide-open area there's no lane to centre in: just move clear of the barrier.
  if (reach >= MAX_LANE_WIDTH) {
    const clearance = Math.max(d, 0.6);
    centre = { x: near.x + away.x * clearance, y: near.y + away.y * clearance };
  }
  return { centre, across: away };
}

/**
 * Where a marshal puts the car: in the middle of the lane, lined up with it,
 * facing the way it was travelling (`travel`, e.g. its movement over the last
 * second or two).
 */
export function marshalPose(
  field: DistanceField,
  car: { x: number; y: number; heading: number },
  travel: Vec2 | null
): { x: number; y: number; heading: number } {
  let p: Vec2 = { x: car.x, y: car.y };
  // If the car is in (or over) a barrier, step it out first.
  for (let i = 0; i < 10 && field.at(p.x, p.y) < 0.12; i += 1) {
    const away = awayFromBarrier(field, p);
    if (!away) break;
    p = { x: p.x + away.x * 0.05, y: p.y + away.y * 0.05 };
  }
  // One step, straight across from the barrier the car is nearest to.
  let across: Vec2 | null = null;
  const step = centreStep(field, p);
  if (step) {
    p = step.centre;
    across = step.across;
  }
  const wanted = travel && Math.hypot(travel.x, travel.y) > 0.05 ? travel : { x: Math.cos(car.heading), y: Math.sin(car.heading) };
  if (!across) return { x: p.x, y: p.y, heading: Math.atan2(wanted.y, wanted.x) };
  // Along the lane = at right angles to the line between the two barriers.
  let along = { x: -across.y, y: across.x };
  const alignment = along.x * wanted.x + along.y * wanted.y;
  if (Math.abs(alignment) > 0.3) {
    if (alignment < 0) along = { x: -along.x, y: -along.y };
  } else {
    // The car hit a wall head-on, so its travel doesn't say which way the
    // lane goes: pick the way with more open track ahead.
    const run = (dir: Vec2) => {
      let d = 0;
      while (d < 4 && field.at(p.x + dir.x * d, p.y + dir.y * d) > 0.1) d += 0.05;
      return d;
    };
    if (run({ x: -along.x, y: -along.y }) > run(along)) along = { x: -along.x, y: -along.y };
  }
  return { x: p.x, y: p.y, heading: Math.atan2(along.y, along.x) };
}

/** Is there nothing but track between a and b? */
function open(field: DistanceField, a: Vec2, b: Vec2) {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.025));
  for (let i = 0; i <= steps; i += 1) {
    if (field.at(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps) < 0.02) return false;
  }
  return true;
}

/** The nearest point of the line to p (with inSight, no barrier between), or -1. */
function nearestOn(field: DistanceField, points: Vec2[], p: Vec2, inSight: boolean) {
  let best = Infinity;
  let found = -1;
  points.forEach((q, i) => {
    const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (d < best && (!inSight || open(field, p, q))) {
      best = d;
      found = i;
    }
  });
  return found;
}

/**
 * Where a marshal puts the car on a track with a racing line (points, a closed
 * loop in race order): in the middle of the lane as marshalPose, but always
 * facing the way the race goes, towards the line a little way ahead. Somewhere
 * the line can't be reached from (over the perimeter, or in a corner the track
 * doesn't use) it's put on the line itself.
 */
export function marshalToLine(field: DistanceField, car: { x: number; y: number; heading: number }, points: Vec2[]) {
  const n = points.length;
  const pose = marshalPose(field, car, null);
  let i = nearestOn(field, points, pose, true);
  const reached = i >= 0;
  if (!reached) i = nearestOn(field, points, car, false);
  const [from, to] = [points[(i - 3 + n) % n], points[(i + 3) % n]];
  const along = { x: to.x - from.x, y: to.y - from.y };
  const heading = Math.atan2(along.y, along.x);
  if (!reached) return { x: points[i].x, y: points[i].y, heading };
  for (const ahead of [1.2, 0.9, 0.6]) {
    let k = i;
    for (let gone = 0; gone < ahead; k = (k + 1) % n) gone += Math.hypot(points[(k + 1) % n].x - points[k].x, points[(k + 1) % n].y - points[k].y);
    const aim = { x: points[k].x - pose.x, y: points[k].y - pose.y };
    if (Math.hypot(aim.x, aim.y) > 0.3 && aim.x * along.x + aim.y * along.y > 0 && open(field, pose, points[k])) {
      return { ...pose, heading: Math.atan2(aim.y, aim.x) };
    }
  }
  return { ...pose, heading };
}
