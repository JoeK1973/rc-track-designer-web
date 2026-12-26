// Where cars start, as at a real club meeting (the same rules as the Godot
// game's start_spots.gd):
//   - Qualifying (and seeding), open practice and timed sessions: a heat
//     (up to 6) lines up in rows of three behind the start line the track's
//     designer drew (or, on older tracks with only an arrow, a release line
//     at the exit of the corner before the timing line): the front row
//     10 cm behind it, the next 10 cm behind them. Cars are sent off one at a time; each car's own run starts
//     when it first crosses the timing line.
//   - Finals (and every other race): the grid placed in the designer.
//     Without one, a grid past the timing line, each car 1.5 m behind the
//     one ahead, alternating sides, the back of the grid just past the line
//     and pole furthest forward.
// Both follow the lane the timing line sits in, by walking along the middle
// of it in the barrier distance field, so they work on any track.

import { marshalPose, type DistanceField } from "./laneLine";
import type { StartLine, Vec2 } from "./trackGeometry";

export type Pose = { x: number; y: number; heading: number };

const STEP = 0.05; // m, the lane walk's step
const CAR_LENGTH = 0.41;
const BIG_LENGTH = 0.95; // the 1:5 car, nose to wing
const ROW_SIZE = 3; // qualifying cars side by side
const FRONT_ROW_GAP = 0.1; // m from the release line to the front row's noses
const ROW_GAP = 0.1; // m between qualifying rows
const GRID_GAP = 1.5; // m between grid slots along the straight
const GRID_MIN_GAP = 0.6;
const GRID_BACK = 0.9; // m past the timing line for the last grid slot
/** Between cars leaving the qualifying queue. */
export const RELEASE_MS = 1000;

type Step = { p: Vec2; d: Vec2 };

/** The middle of the lane from start along dir: up to length metres, or until it gets too tight. One step every STEP. */
export function lanePath(field: DistanceField, start: Vec2, dir: Vec2, length: number): Step[] {
  let p = start;
  const len = Math.hypot(dir.x, dir.y);
  let d = { x: dir.x / len, y: dir.y / len };
  const out: Step[] = [{ p, d }];
  const e = 0.04;
  for (let travelled = 0; travelled < length; travelled += STEP) {
    let q = { x: p.x + d.x * STEP, y: p.y + d.y * STEP };
    // Drift toward the middle of the lane (up the distance field's slope,
    // across the way we're going), which also turns the walk round bends.
    const gx = (field.at(q.x + e, q.y) - field.at(q.x - e, q.y)) / (2 * e);
    const gy = (field.at(q.x, q.y + e) - field.at(q.x, q.y - e)) / (2 * e);
    const n = { x: -d.y, y: d.x };
    const drift = Math.max(-0.02, Math.min(0.02, (gx * n.x + gy * n.y) * 0.02));
    q = { x: q.x + n.x * drift, y: q.y + n.y * drift };
    if (field.at(q.x, q.y) < 0.12) break;
    const m = Math.hypot(q.x - p.x, q.y - p.y);
    d = { x: (q.x - p.x) / m, y: (q.y - p.y) / m };
    p = q;
    out.push({ p, d });
  }
  return out;
}

/** How far along path before it has turned more than maxTurn (radians) from its first direction. */
function straightLength(path: Step[], maxTurn: number): number {
  const d0 = path[0].d;
  for (let i = 0; i < path.length; i += 1) {
    const d = path[i].d;
    if (Math.abs(Math.atan2(d0.x * d.y - d0.y * d.x, d0.x * d.x + d0.y * d.y)) > maxTurn) return i * STEP;
  }
  return (path.length - 1) * STEP;
}

const stepAt = (path: Step[], s: number) => path[Math.max(0, Math.min(path.length - 1, Math.round(s / STEP)))];
const lineCentre = (line: StartLine): Vec2 => ({ x: (line.a.x + line.b.x) / 2, y: (line.a.y + line.b.y) / 2 });
const deg = (a: number) => (a * Math.PI) / 180;

/** Qualifying: count poses in rows of three, in the order they're sent off (front row first).
 * big: 1:5 cars, in pairs, or one behind another where the lane's too narrow for that. */
export function queuePoses(field: DistanceField, line: StartLine, count: number, big = false, abreast = 2): Pose[] {
  const size = big ? abreast : ROW_SIZE;
  const carLength = big ? BIG_LENGTH : CAR_LENGTH;
  const rows = Math.ceil(count / size);
  const back = lanePath(field, lineCentre(line), { x: -line.dir.x, y: -line.dir.y }, 3 + rows * (carLength + ROW_GAP));
  const length = (back.length - 1) * STEP;
  // The release line: the track's own start line, or where the lane comes out
  // of the corner before the timing line, 1 to 2.5 m back.
  const release =
    line.release !== undefined
      ? Math.min(line.release, length)
      : Math.max(Math.min(1, length), Math.min(2.5, straightLength(back, deg(25)) - 0.3));
  const out: Pose[] = [];
  for (let i = 0; i < count; i += 1) {
    const row = Math.floor(i / size);
    const s = release + FRONT_ROW_GAP + carLength / 2 + row * (carLength + ROW_GAP);
    const { p, d } = stepAt(back, s);
    const heading = Math.atan2(-d.y, -d.x);
    const n = { x: d.y, y: -d.x }; // across, for the car facing -d
    const across = !big ? [1, 0, -1][i % ROW_SIZE] : abreast === 2 ? [1, -1][i % 2] : 0;
    let pose: Pose | null = null;
    for (const spacing of big ? [0.3, 0.25] : [0.26, 0.22]) {
      const q = { x: p.x + n.x * across * spacing, y: p.y + n.y * across * spacing };
      if (field.at(q.x, q.y) > (big ? 0.22 : 0.11)) {
        pose = { x: q.x, y: q.y, heading };
        break;
      }
    }
    if (!pose && big && abreast === 2) return queuePoses(field, line, count, true, 1);
    // Too tight for three abreast here: as close as the barriers allow.
    out.push(pose ?? marshalPose(field, { x: p.x, y: p.y, heading }, { x: -d.x, y: -d.y }));
  }
  return out;
}

/**
 * Straight on from start along dir, turning only where a barrier is coming up
 * (lanePath heads for the middle of the lane, which a grid off to one side
 * shouldn't). As lanePath's: up to length metres, or until it's too tight.
 */
function pathBack(field: DistanceField, start: Vec2, dir: Vec2, length: number): Step[] {
  const rotated = (v: Vec2, a: number) => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) });
  const room = (from: Vec2, v: Vec2) => field.at(from.x + v.x * 0.5, from.y + v.y * 0.5);
  let p: Vec2 = { x: start.x, y: start.y };
  let d = dir;
  const out: Step[] = [{ p, d }];
  for (let i = 0; i < Math.floor(length / STEP); i += 1) {
    if (room(p, d) < 0.3) d = rotated(d, room(p, rotated(d, 0.4)) > room(p, rotated(d, -0.4)) ? 0.1 : -0.1);
    p = { x: p.x + d.x * STEP, y: p.y + d.y * STEP };
    if (field.at(p.x, p.y) < 0.12) break;
    out.push({ p, d });
  }
  return out;
}

/**
 * The designer's grid positions, pole first. With more cars than positions
 * the rest line up behind the last one, as far apart as the last two are;
 * fewer poses than count if there's no room for that.
 */
function placedPoses(field: DistanceField, marks: Pose[], count: number): Pose[] {
  const out: Pose[] = marks.slice(0, count).map((g) =>
    field.at(g.x, g.y) > 0.09 ? { ...g } : marshalPose(field, g, { x: Math.cos(g.heading), y: Math.sin(g.heading) }) // on top of a barrier
  );
  if (count <= marks.length) return out;
  const last = out[out.length - 1];
  const before = out[out.length - 2];
  const gap = before ? Math.max(GRID_MIN_GAP, Math.min(GRID_GAP, Math.hypot(last.x - before.x, last.y - before.y))) : GRID_GAP;
  const back = pathBack(field, last, { x: -Math.cos(last.heading), y: -Math.sin(last.heading) }, (count - out.length) * gap + STEP);
  for (let k = 1; k <= count - marks.length && k * gap <= (back.length - 1) * STEP; k += 1) {
    const { p, d } = stepAt(back, k * gap);
    out.push({ x: p.x, y: p.y, heading: Math.atan2(-d.y, -d.x) });
  }
  return out;
}

/** A finals grid for count cars just past the timing line; empty if the straight is too short for one (the caller then grids behind the line). */
export function gridPoses(field: DistanceField, line: StartLine, count: number, placed: Pose[] = []): Pose[] {
  if (placed.length > 0) {
    const own = placedPoses(field, placed, count);
    if (own.length === count) return own;
  }
  const path = lanePath(field, lineCentre(line), line.dir, 10);
  const usable = straightLength(path, deg(20)) - 0.5;
  if (usable < 1.2) return [];
  const pole = Math.min(usable, GRID_BACK + (count - 1) * GRID_GAP);
  const gap = count < 2 ? 0 : Math.min(GRID_GAP, (pole - GRID_BACK) / (count - 1));
  if (count > 1 && gap < GRID_MIN_GAP) return [];
  const out: Pose[] = [];
  for (let i = 0; i < count; i += 1) {
    const { p, d } = stepAt(path, pole - i * gap);
    const heading = Math.atan2(d.y, d.x);
    const n = { x: -d.y, y: d.x };
    const side = i % 2 === 0 ? 1 : -1;
    let pose: Pose | null = null;
    for (const lateral of [0.3, 0.2, 0.12]) {
      const q = { x: p.x + n.x * side * lateral, y: p.y + n.y * side * lateral };
      if (field.at(q.x, q.y) > 0.13) {
        pose = { x: q.x, y: q.y, heading };
        break;
      }
    }
    if (!pose) pose = field.at(p.x, p.y) > 0.11 ? { x: p.x, y: p.y, heading } : marshalPose(field, { x: p.x, y: p.y, heading }, d);
    out.push(pose);
  }
  return out;
}
