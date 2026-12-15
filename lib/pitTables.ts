// Folding pit tables put round an indoor track one at a time, besides the
// rows of them hallMargins has along a wall (scripts/pit_tables.gd in the
// Godot game is the same thing). Saved with a track as `pitTables`.

import { effectiveMargins, type HallMargins, type HallSide } from "@/lib/hallMargins";

/** x, y: its middle in metres from the track's top left corner; turn: 0 for along the track's length, 90 for along its width. */
export type PitTable = { x: number; y: number; turn: 0 | 90 };

export const TABLE_LONG = 1.8;
export const TABLE_DEEP = 0.75;
export const MOST_TABLES = 40;
/** Clear floor kept past the rostrum's steps, to get off them. */
export const LANDING = 0.7;
/** The rostrum's depth, either side of its middle. */
export const ROSTRUM_HALF = 0.665;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** A saved value tidied up. */
export function normalisePitTables(value: unknown): PitTable[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v) => v && Number.isFinite(v.x) && Number.isFinite(v.y))
    .slice(0, MOST_TABLES)
    .map((v) => ({ x: v.x, y: v.y, turn: v.turn === 90 ? 90 : 0 }));
}

/** Half a table's size along x and y. */
export const tableHalf = (table: PitTable) =>
  table.turn === 90 ? { x: TABLE_DEEP / 2, y: TABLE_LONG / 2 } : { x: TABLE_LONG / 2, y: TABLE_DEEP / 2 };

/**
 * Where a table really goes: the nearest place to its own inside the hall and
 * off the track; null when it fits nowhere.
 */
export function fitTable(table: PitTable, margins: HallMargins | null, rostrum: HallSide, length: number, width: number): PitTable | null {
  const m = effectiveMargins(margins, rostrum);
  const h = tableHalf(table);
  const lo = { x: -m.left.gap + h.x, y: -m.top.gap + h.y };
  const hi = { x: length + m.right.gap - h.x, y: width + m.bottom.gap - h.y };
  if (hi.x < lo.x || hi.y < lo.y) return null;
  let x = clamp(table.x, lo.x, hi.x);
  let y = clamp(table.y, lo.y, hi.y);
  if (x + h.x > 1e-6 && x - h.x < length - 1e-6 && y + h.y > 1e-6 && y - h.y < width - 1e-6) {
    let best = Infinity;
    let at = [0, 0];
    for (const [px, py] of [[-h.x, y], [length + h.x, y], [x, -h.y], [x, width + h.y]]) {
      if (px < lo.x - 1e-6 || px > hi.x + 1e-6 || py < lo.y - 1e-6 || py > hi.y + 1e-6) continue;
      const far = Math.abs(px - x) + Math.abs(py - y);
      if (far < best - 1e-9) {
        best = far;
        at = [px, py];
      }
    }
    if (best === Infinity) return null;
    [x, y] = at;
  }
  return { x, y, turn: table.turn };
}

/** Every table that fits, where it goes. */
export const placedTables = (tables: PitTable[], margins: HallMargins | null, rostrum: HallSide, length: number, width: number) =>
  tables.map((t) => fitTable(t, margins, rostrum, length, width)).filter((t): t is PitTable => t !== null);

/**
 * Is the table where the rostrum is? (It moves out of the way if it can.)
 * steps: how far those at its ends run.
 */
export function underRostrum(table: PitTable, placement: { x: number; y: number; facing: number; span: number }, steps: number) {
  const h = tableHalf(table);
  const reach = placement.span / 2 + steps;
  const upright = Math.abs(Math.cos(placement.facing)) > 0.5;
  const [keepX, keepY] = upright ? [ROSTRUM_HALF, reach] : [reach, ROSTRUM_HALF];
  return Math.abs(table.x - placement.x) < h.x + keepX - 1e-6 && Math.abs(table.y - placement.y) < h.y + keepY - 1e-6;
}

/**
 * Where the rostrum goes along its side so there's a clear landing past the
 * steps at both ends. shift: towards the drivers' right; taken: the stretches
 * with tables; right and left: how far the walls are from the middle. It
 * moves over rather than get shorter, as little as will do. With no room for
 * it anywhere it stays put.
 */
export function makeRoom(shift: number, span: number, left: number, right: number, taken: Array<[number, number]>, steps: number) {
  const zones = [...taken].sort((a, b) => a[0] - b[0]);
  zones.push([right + LANDING, right + LANDING]);
  let best = { shift, span };
  let cost = Infinity;
  let from = -left;
  for (const [start, stop] of zones) {
    const to = start - LANDING;
    const size = Math.min(span, to - from - 2 * steps);
    if (size >= Math.min(span, 1.2) - 1e-9) {
      const reach = size / 2 + steps;
      const at = clamp(shift, from + reach, Math.max(from + reach, to - reach));
      const c = Math.abs(at - shift) + (span - size);
      if (c < cost - 1e-9) {
        cost = c;
        best = { shift: at, span: size };
      }
    }
    from = Math.max(from, stop + LANDING);
  }
  return best;
}
