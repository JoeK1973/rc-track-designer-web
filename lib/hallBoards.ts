// The race information board and the TV on an indoor track's walls: whether
// the track has them and where (scripts/hall_boards.gd in the Godot game is
// the same thing). Saved with a track as
//   hallBoards: {info: {on: true, side: "right", at: 0.7}, tv: {...}}
// side: the wall, as hallMargins; at: how far along it (0 to 1, along the
// track's x or y). Tracks that don't say have both, on the drivers' right.
//
// A track can have a timing board as well, in a corner of the hall and turned to
// face the rostrum:
//   hallBoards: {..., timing: {on: true, corner: "top right"}}
// Those that don't say have none, and older versions leave it out.

import { type HallKind } from "@/lib/hallKind";
import { effectiveMargins, HALL_SIDES, OPPOSITE, RIGHT_OF, WALL_DEPTH, type HallMargins, type HallSide } from "@/lib/hallMargins";

export const BOARD_KEYS = ["info", "tv"] as const;
export type BoardKey = (typeof BOARD_KEYS)[number];
export type HallBoard = { on: boolean; side: HallSide; at: number };
export const CORNERS = ["top left", "top right", "bottom left", "bottom right"] as const;
export type Corner = (typeof CORNERS)[number];
/** corner "": the usual one. */
export type HallBoards = Record<BoardKey, HallBoard> & { timing: { on: boolean; corner: Corner | "" } };
/** Where the timing board goes; facing: radians, towards the rostrum. */
export type CornerSpot = { corner: Corner; x: number; y: number; facing: number };
export type HallBounds = { minX: number; maxX: number; minZ: number; maxZ: number };
/** Where a board really hangs; facing: radians, into the room. */
export type BoardSpot = { side: HallSide; along: number; x: number; y: number; facing: number };
type Zone = [number, number];

export const BOARD_LABELS: Record<BoardKey, string> = { info: "Race information board", tv: "TV" };
/** Width and height (m). The TV is a 75 inch one. */
export const BOARD_SIZES: Record<BoardKey, [number, number]> = { info: [0.95, 1], tv: [1.7, 0.98] };
/** Height of their centres: about head height. */
export const BOARD_CENTRE = 1.8;
/** The timing board's width and height, and how thick it is. */
export const TIMING_SIZE: [number, number] = [0.95, 1.9];
const TIMING_DEEP = 0.1;
/** Its tripod's feet are this far out, so it stands at least this far from the walls. */
export const TRIPOD = 0.5;
/** The post they spread from is this far behind the board's face. */
export const TRIPOD_BACK = 0.1;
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
  return { info: { on: true, side, at: info }, tv: { on: true, side, at: Math.min(1, Math.max(0, tv)) }, timing: { on: false, corner: "" } };
}

/** The timing board's corner: the drivers' far right unless the track says. */
export function cornerOf(boards: HallBoards | null | undefined, rostrum: HallSide): Corner {
  if (boards?.timing?.corner) return boards.timing.corner;
  const sides = [OPPOSITE[rostrum], RIGHT_OF[rostrum]];
  return `${sides.includes("top") ? "top" : "bottom"} ${sides.includes("left") ? "left" : "right"}`;
}

/**
 * The corners it can stand in: the hall's, but at the Rug Racers', who stand it on
 * the track itself, the track's (inside the pipe round it).
 */
export function cornerBounds(hall: HallKind, bounds: HallBounds, trackLength: number, trackWidth: number): HallBounds {
  const pipe = 0.1;
  return hall === "rugracers" ? { minX: pipe, maxX: trackLength - pipe, minZ: pipe, maxZ: trackWidth - pipe } : bounds;
}

/** Its tripod's feet, for the cars to hit. */
export function boardFeet(spot: CornerSpot): Array<{ x: number; y: number }> {
  return [0, (Math.PI * 2) / 3, (-Math.PI * 2) / 3].map((turn) => ({
    x: spot.x - Math.cos(spot.facing) * TRIPOD_BACK + Math.cos(spot.facing + turn) * (TRIPOD - 0.035),
    y: spot.y - Math.sin(spot.facing) * TRIPOD_BACK + Math.sin(spot.facing + turn) * (TRIPOD - 0.035),
  }));
}

/**
 * Where the timing board goes, null if the track has none: as near its corner as
 * it can be and turned to face aim (the rostrum's middle).
 */
export function cornerSpot(boards: HallBoards | null | undefined, rostrum: HallSide, bounds: HallBounds, aim: { x: number; y: number }): CornerSpot | null {
  if (!boards?.timing?.on) return null;
  const corner = cornerOf(boards, rostrum);
  const left = corner.endsWith("left");
  const top = corner.startsWith("top");
  const x = left ? bounds.minX : bounds.maxX;
  const y = top ? bounds.minZ : bounds.maxZ;
  const facing = Math.atan2(aim.y - y, aim.x - x);
  const [sin, cos] = [Math.abs(Math.sin(facing)), Math.abs(Math.cos(facing))];
  const awayX = Math.max(TRIPOD + 0.06, (TIMING_SIZE[0] * sin + TIMING_DEEP * cos) / 2 + 0.15);
  const awayY = Math.max(TRIPOD + 0.06, (TIMING_SIZE[0] * cos + TIMING_DEEP * sin) / 2 + 0.15);
  return { corner, x: x + (left ? awayX : -awayX), y: y + (top ? awayY : -awayY), facing };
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
  const t = ((value as Record<string, unknown>).timing ?? {}) as Partial<HallBoards["timing"]>;
  return { info: tidy("info"), tv: tidy("tv"), timing: { on: t.on === true, corner: CORNERS.includes(t.corner as Corner) ? (t.corner as Corner) : "" } };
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
