// The gaps between an indoor track and the hall's walls, and which of them
// have pit tables (scripts/hall_margins.gd in the Godot game is the same
// thing). Saved with a track as `hallMargins`, with gaps in metres, 0 for
// none. Tracks from before this existed have no hallMargins and keep the
// roomy hall they always had.

export const HALL_SIDES = ["top", "right", "bottom", "left"] as const;
export type HallSide = (typeof HALL_SIDES)[number];
export type HallMargin = { gap: number; pitTables: boolean };
export type HallMargins = Record<HallSide, HallMargin>;

export const MAX_GAP = 20;
/**
 * What the rostrum needs between the track and the wall. Its side of the hall
 * is never tighter than this, whatever the gap says: 40 cm of floor between
 * the track and the rostrum's front, and its own depth.
 */
export const ROSTRUM_ROOM = 1.77;
/** What the crash mats need, at the end of the straight (see crashMats.ts). */
export const MATS_ROOM = 0.4;
/** The least gap pit tables and their chairs fit in. */
export const TABLE_ROOM = 1.5;
/** A hall is never smaller than this, or the rostrum and its steps wouldn't fit. */
export const MIN_HALL = 3;
/** The walls stand this far back from where the gap ends (doors and so on stick out of them). */
export const WALL_DEPTH = 0.15;

export const OPPOSITE: Record<HallSide, HallSide> = { top: "bottom", bottom: "top", left: "right", right: "left" };
/** Which side of the track is on the right of drivers on a rostrum there. */
export const RIGHT_OF: Record<HallSide, HallSide> = { top: "left", bottom: "right", left: "bottom", right: "top" };

const each = (margin: (side: HallSide) => HallMargin) =>
  Object.fromEntries(HALL_SIDES.map((side) => [side, margin(side)])) as HallMargins;

export const noMargins = () => each(() => ({ gap: 0, pitTables: false }));

/** The hall of a track that doesn't say. */
export const standardMargins = (rostrum: HallSide) =>
  each((side) => ({ gap: side === rostrum ? 3.9 : 3.2, pitTables: side === OPPOSITE[rostrum] }));

/** A saved value tidied up, or null when there isn't one. */
export function normaliseMargins(value: unknown): HallMargins | null {
  if (!value || typeof value !== "object") return null;
  return each((side) => {
    const v = (value as Record<string, Partial<HallMargin> | undefined>)[side];
    const gap = Number(v?.gap);
    return { gap: Number.isFinite(gap) ? Math.min(MAX_GAP, Math.max(0, gap)) : 0, pitTables: v?.pitTables === true };
  });
}

/**
 * Margins (or null) as they end up in the hall: room made for the rostrum,
 * and no tables where they don't fit.
 */
export function effectiveMargins(margins: HallMargins | null | undefined, rostrum: HallSide): HallMargins {
  const from = margins ?? standardMargins(rostrum);
  return each((side) => {
    const gap = side === rostrum ? Math.max(from[side].gap, ROSTRUM_ROOM) : from[side].gap;
    return { gap, pitTables: from[side].pitTables && gap >= TABLE_ROOM - 0.001 };
  });
}

/** Margins (or null) with room for the crash mats on their side (null: none). */
export const marginsWithMats = (margins: HallMargins | null, side: HallSide | null): HallMargins | null =>
  !margins || !side || margins[side].gap >= MATS_ROOM ? margins : { ...margins, [side]: { ...margins[side], gap: MATS_ROOM } };
