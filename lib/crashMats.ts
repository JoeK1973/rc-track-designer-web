// The Frome club's two crash mats (no other hall has them): side by side against the wall at the end of the
// straight, behind the perimeter (scripts/crash_mats.gd in the Godot game is
// the same thing).

import type { HallKind } from "@/lib/hallKind";
import { effectiveMargins, OPPOSITE, type HallMargins, type HallSide } from "@/lib/hallMargins";
import { placedTables, ROSTRUM_HALF, tableHalf, underRostrum, type PitTable } from "@/lib/pitTables";

type Vec2 = { x: number; y: number };

export const MAT_LONG = 2;
export const MAT_HIGH = 1.2;
export const MAT_THICK = 0.2;
/** Between them. */
export const MAT_SPARE = 0.04;
/** They lean back on the wall this much (radians). */
export const MAT_LEAN = 0.12;
/** How far they come out from where the gap ends (the steel columns). */
export const MATS_DEEP = 0.35;

/** at: their middle along the wall, as the track's x or y. */
export type CrashMats = { side: HallSide; at: number; count: number };

/**
 * The wall at the end of the straight: the one cars head for over the start
 * line (dir), or the one opposite the rostrum when that's the rostrum's own
 * or there's no start line. Null in a hall that has no mats.
 */
export function matsSide(rostrum: HallSide, dir: Vec2 | null, hall: HallKind = ""): HallSide | null {
  if (hall) return null;
  if (!dir) return OPPOSITE[rostrum];
  const ahead: HallSide =
    Math.abs(dir.x) >= Math.abs(dir.y) - 1e-9 ? (dir.x > 0 ? "right" : "left") : dir.y > 0 ? "bottom" : "top";
  return ahead === rostrum ? OPPOSITE[rostrum] : ahead;
}

const isLevel = (side: HallSide) => side === "top" || side === "bottom";
const faceOf = (side: HallSide, m: HallMargins, length: number, width: number) =>
  ({ top: -m.top.gap, bottom: width + m.bottom.gap, left: -m.left.gap, right: length + m.right.gap })[side];

/**
 * Where they stand: level with the start line's middle, or as near as they go
 * in the hall and clear of pit tables and the rostrum. One mat where there's
 * no room for two, and null without room for that. margins: with room for the
 * mats (marginsWithMats); stand: the rostrum's placement; steps: how far its
 * steps run.
 */
export function placeMats(
  side: HallSide,
  centre: Vec2 | null,
  margins: HallMargins | null,
  rostrum: HallSide,
  length: number,
  width: number,
  stand: { x: number; y: number; facing: number; span: number },
  tables: PitTable[],
  steps: number
): CrashMats | null {
  const m = effectiveMargins(margins, rostrum);
  const level = isLevel(side);
  const lo = -(level ? m.left.gap : m.top.gap);
  const hi = level ? length + m.right.gap : width + m.bottom.gap;
  const face = faceOf(side, m, length, width);
  // What's in the way: [from, to] along the wall.
  const taken: Array<[number, number]> = [];
  const block = (at: Vec2, half: Vec2) => {
    const out = Math.abs((level ? at.y : at.x) - face) - (level ? half.y : half.x);
    if (out >= MATS_DEEP) return;
    const mid = level ? at.x : at.y;
    const h = level ? half.x : half.y;
    taken.push([mid - h, mid + h]);
  };
  for (const t of placedTables(tables, margins, rostrum, length, width)) if (!underRostrum(t, stand, steps)) block(t, tableHalf(t));
  const along = stand.span / 2 + steps + 0.1;
  block(stand, isLevel(rostrum) ? { x: along, y: ROSTRUM_HALF } : { x: ROSTRUM_HALF, y: along });
  const want = centre ? (level ? centre.x : centre.y) : (level ? length : width) / 2;
  for (const count of [2, 1]) {
    const half = (count * MAT_LONG + (count - 1) * MAT_SPARE) / 2;
    if (hi - lo < half * 2) continue;
    const from = Math.min(Math.max(want, lo + half), hi - half);
    for (let i = 0; i <= Math.floor((hi - lo) / 0.05); i += 1) {
      for (const at of [from - i * 0.05, from + i * 0.05]) {
        if (at < lo + half - 1e-6 || at > hi - half + 1e-6) continue;
        if (!taken.some(([a, b]) => at + half > a + 1e-4 && at - half < b - 1e-4)) return { side, at, count };
      }
    }
  }
  return null;
}

/** Their outside (front and both ends), for the colliders: walls r either side of these lines. */
export function matsOutline(mats: CrashMats, margins: HallMargins | null, rostrum: HallSide, length: number, width: number, r: number) {
  const half = (mats.count * MAT_LONG + (mats.count - 1) * MAT_SPARE) / 2 - r;
  const face = faceOf(mats.side, effectiveMargins(margins, rostrum), length, width);
  const front = face + (MATS_DEEP - r) * (mats.side === "top" || mats.side === "left" ? 1 : -1);
  const corner = (along: number, out: number): Vec2 => (isLevel(mats.side) ? { x: along, y: out } : { x: out, y: along });
  const p = [corner(mats.at - half, face), corner(mats.at - half, front), corner(mats.at + half, front), corner(mats.at + half, face)];
  return [0, 1, 2].map((i) => ({ a: p[i], b: p[i + 1] }));
}
