// Where marshals and spectators stand round a track, put there in the
// designer: places to watch from when not racing, and for replays
// (scripts/view_points.gd in the Godot game is the same thing). Saved with a
// track as `viewPoints`.

import { ROSTRUM_HALF } from "@/lib/pitTables";

export const POINT_KINDS = ["marshal", "spectator"] as const;
export type PointKind = (typeof POINT_KINDS)[number];
/** x, y: metres from the track's top left corner (it may be off the track). */
export type ViewPoint = { x: number; y: number; kind: PointKind };

export const MOST_POINTS = 20;
/** Eye height of someone standing there, in metres. */
export const POINT_EYE = 1.65;
export const POINT_COLOURS: Record<PointKind, string> = { marshal: "#ff8a1f", spectator: "#2f9bff" };

/** Room kept from the walls (and their thickness), and round the rostrum. */
const FROM_WALL = 0.4;
const FROM_STAND = 0.25;

type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number };
type Stand = { x: number; y: number; facing: number; span: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** A saved value tidied up. */
export function normaliseViewPoints(value: unknown): ViewPoint[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v) => v && Number.isFinite(v.x) && Number.isFinite(v.y))
    .slice(0, MOST_POINTS)
    .map((v) => ({ x: v.x, y: v.y, kind: v.kind === "spectator" ? "spectator" : "marshal" }));
}

/** "Marshal 1", "Spectator 1", "Marshal 2"... in the order they were added. */
export function pointLabels(points: ViewPoint[]) {
  const count = { marshal: 0, spectator: 0 };
  return points.map((p) => `${p.kind === "marshal" ? "Marshal" : "Spectator"} ${++count[p.kind]}`);
}

/**
 * Where a point really is: the nearest place inside the hall (see hallBounds)
 * and off the rostrum. steps: how far the rostrum's steps run at its ends.
 */
export function fitViewPoint(point: ViewPoint, hall: Bounds, stand: Stand, steps: number): ViewPoint {
  const lo = { x: hall.minX + FROM_WALL, y: hall.minZ + FROM_WALL };
  const hi = { x: Math.max(lo.x, hall.maxX - FROM_WALL), y: Math.max(lo.y, hall.maxZ - FROM_WALL) };
  let x = clamp(point.x, lo.x, hi.x);
  let y = clamp(point.y, lo.y, hi.y);
  const reach = stand.span / 2 + steps + FROM_STAND;
  const deep = ROSTRUM_HALF + FROM_STAND;
  const upright = Math.abs(Math.cos(stand.facing)) > 0.5;
  const [kx, ky] = upright ? [deep, reach] : [reach, deep];
  if (Math.abs(x - stand.x) < kx - 1e-6 && Math.abs(y - stand.y) < ky - 1e-6) {
    let best = Infinity;
    let at = [x, y];
    for (const [px, py] of [[stand.x - kx, y], [stand.x + kx, y], [x, stand.y - ky], [x, stand.y + ky]]) {
      if (px < lo.x - 1e-6 || px > hi.x + 1e-6 || py < lo.y - 1e-6 || py > hi.y + 1e-6) continue;
      const far = Math.abs(px - x) + Math.abs(py - y);
      if (far < best - 1e-9) {
        best = far;
        at = [px, py];
      }
    }
    [x, y] = at;
  }
  return { x, y, kind: point.kind };
}
