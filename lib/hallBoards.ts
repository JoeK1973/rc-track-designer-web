// The race information board and the TV on an indoor track's walls: whether
// the track has them and where (scripts/hall_boards.gd in the Godot game is
// the same thing). Saved with a track as
//   hallBoards: {info: {on: true, side: "right", at: 0.7}, tv: {...}}
// side: the wall, as hallMargins; at: how far along it (0 to 1, along the
// track's x or y). Tracks that don't say have both, on the drivers' right.

import { effectiveMargins, HALL_SIDES, RIGHT_OF, WALL_DEPTH, type HallMargins, type HallSide } from "@/lib/hallMargins";

export const BOARD_KEYS = ["info", "tv"] as const;
export type BoardKey = (typeof BOARD_KEYS)[number];
export type HallBoard = { on: boolean; side: HallSide; at: number };
export type HallBoards = Record<BoardKey, HallBoard>;
export type HallBounds = { minX: number; maxX: number; minZ: number; maxZ: number };
/** Where a board really hangs; facing: radians, into the room. */
export type BoardSpot = { side: HallSide; along: number; x: number; y: number; facing: number };
type Zone = [number, number];

export const BOARD_LABELS: Record<BoardKey, string> = { info: "Race information board", tv: "TV" };
/** Width and height (m). The TV is a 75 inch one. */
export const BOARD_SIZES: Record<BoardKey, [number, number]> = { info: [0.95, 1], tv: [1.7, 0.98] };
/** Height of their centres: about head height. */
export const BOARD_CENTRE = 1.8;
/** Kept clear either side of them. */
const SPARE = 0.08;

const isLevel = (side: HallSide) => side === "top" || side === "bottom";

/** The hall round a track (but a track without margins of its own may get a bigger one). */
export function hallBounds(margins: HallMargins | null, rostrum: HallSide, trackLength: number, trackWidth: number): HallBounds {
  const m = effectiveMargins(margins, rostrum);
  return {
    minX: -m.left.gap - WALL_DEPTH,
    maxX: trackLength + m.right.gap + WALL_DEPTH,
    minZ: -m.top.gap - WALL_DEPTH,
    maxZ: trackWidth + m.bottom.gap + WALL_DEPTH,
  };
}

/**
 * Where they go unless the track says: beside each other on the drivers'
 * right, the board the nearer of the two to the drivers.
 */
export function standardBoards(rostrum: HallSide, bounds: HallBounds): HallBoards {
  const side = RIGHT_OF[rostrum];
  const long = isLevel(side) ? bounds.maxX - bounds.minX : bounds.maxZ - bounds.minZ;
  const near = rostrum === "bottom" || rostrum === "right"; // the drivers are at the far end of the wall
  const info = near ? 0.7 : 0.3;
  const apart = ((BOARD_SIZES.info[0] + BOARD_SIZES.tv[0]) / 2 + 0.3) / long;
  const tv = Math.round((near ? info - apart : info + apart) * 1000) / 1000;
  return { info: { on: true, side, at: info }, tv: { on: true, side, at: Math.min(1, Math.max(0, tv)) } };
}

/** A saved value tidied up, or null when there isn't one. */
export function normaliseBoards(value: unknown): HallBoards | null {
  if (!value || typeof value !== "object") return null;
  const tidy = (key: BoardKey): HallBoard => {
    const v = ((value as Record<string, unknown>)[key] ?? {}) as Partial<HallBoard>;
    return {
      on: v.on === true,
      side: HALL_SIDES.includes(v.side as HallSide) ? (v.side as HallSide) : "right",
      at: typeof v.at === "number" && Number.isFinite(v.at) ? Math.min(1, Math.max(0, v.at)) : 0.5,
    };
  };
  return { info: tidy("info"), tv: tidy("tv") };
}

const FACING: Record<HallSide, number> = { top: Math.PI / 2, bottom: -Math.PI / 2, left: 0, right: Math.PI };

/**
 * Where each one really hangs, without the ones that are off or don't fit.
 * clear: stretches of wall to keep off (doors) along x or y; each board moves
 * to the nearest place that's free.
 */
export function placeBoards(
  boards: HallBoards | null | undefined,
  rostrum: HallSide,
  bounds: HallBounds,
  clear: Partial<Record<HallSide, Zone[]>>
): Partial<Record<BoardKey, BoardSpot>> {
  const b = boards ?? standardBoards(rostrum, bounds);
  const out: Partial<Record<BoardKey, BoardSpot>> = {};
  const taken: Record<HallSide, Zone[]> = { top: [], right: [], bottom: [], left: [] };
  for (const key of BOARD_KEYS) {
    if (!b[key].on) continue;
    const { side, at } = b[key];
    const level = isLevel(side);
    const lo = level ? bounds.minX : bounds.minZ;
    const hi = level ? bounds.maxX : bounds.maxZ;
    const half = BOARD_SIZES[key][0] / 2 + SPARE;
    if (hi - lo < half * 2) continue;
    const wanted = Math.min(hi - half, Math.max(lo + half, lo + (hi - lo) * at));
    const along =
      nearest(wanted, half, lo, hi, [...taken[side], ...(clear[side] ?? [])]) ??
      nearest(wanted, half, lo, hi, taken[side]); // all doors: better over one than nowhere
    if (along === null) continue;
    taken[side].push([along - half, along + half]);
    out[key] = {
      side,
      along,
      x: level ? along : side === "left" ? bounds.minX : bounds.maxX,
      y: level ? (side === "top" ? bounds.minZ : bounds.maxZ) : along,
      facing: FACING[side],
    };
  }
  return out;
}

function nearest(wanted: number, half: number, lo: number, hi: number, zones: Zone[]): number | null {
  let best: number | null = null;
  for (const c of [wanted, ...zones.flatMap((z) => [z[0] - half, z[1] + half])]) {
    if (c < lo + half - 1e-6 || c > hi - half + 1e-6) continue;
    if (zones.some((z) => c + half > z[0] + 1e-6 && c - half < z[1] - 1e-6)) continue;
    if (best === null || Math.abs(c - wanted) < Math.abs(best - wanted) - 1e-9) best = c;
  }
  return best;
}
