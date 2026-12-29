// Where the track designer puts a new pit table.

import { rostrumPlacement, STEPS_RUN } from "@/components/drive/trackGeometry";
import type { HallKind } from "@/lib/hallKind";
import { effectiveMargins, HALL_SIDES, type HallMargins, type HallSide } from "@/lib/hallMargins";
import { LANDING, MOST_TABLES, placedTables, TABLE_DEEP, TABLE_LONG, tableHalf, underRostrum, type PitTable } from "@/lib/pitTables";

/** To the nearest step, without stray decimals. */
export const round = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(3));

/**
 * With another pit table in the first free place against a wall (the
 * rostrum's last), or null when there's no room for one. The Godot game's
 * design_model.gd add_pit_table puts it in the same place.
 */
export function addPitTable(tables: PitTable[], margins: HallMargins | null, rostrum: HallSide, length: number, width: number, hall: HallKind = ""): PitTable[] | null {
  if (tables.length >= MOST_TABLES) return null;
  const real = effectiveMargins(margins, rostrum);
  const now = placedTables(tables, margins, rostrum, length, width);
  const stand = rostrumPlacement(rostrum, length, width, margins, tables, hall);
  const on = (side: HallSide, clearOfRostrum: boolean): PitTable[] | null => {
    const { gap } = real[side];
    if (gap < TABLE_DEEP) return null;
    const level = side === "top" || side === "bottom";
    const long = level ? length : width;
    const out = gap - TABLE_DEEP / 2;
    const across = round(side === "top" || side === "left" ? -out : (level ? width : length) + out, 0.001);
    const places = Math.floor(Math.max(0, long - TABLE_LONG) / 0.1 + 1e-6) + 1;
    for (let i = 0; i < places; i += 1) {
      const along = round(TABLE_LONG / 2 + i * 0.1, 0.001);
      const t: PitTable = level ? { x: along, y: across, turn: 0 } : { x: across, y: along, turn: 90 };
      if (clearOfRostrum && underRostrum(t, stand, STEPS_RUN + LANDING)) continue;
      const h = tableHalf(t);
      if (now.some((o) => Math.abs(o.x - t.x) < h.x + tableHalf(o).x + 0.049 && Math.abs(o.y - t.y) < h.y + tableHalf(o).y + 0.049)) continue;
      const next = [...tables, t];
      const moved = rostrumPlacement(rostrum, length, width, margins, next, hall);
      if (next.some((o) => underRostrum(o, moved, STEPS_RUN))) continue;
      return next;
    }
    return null;
  };
  const others = HALL_SIDES.filter((side) => side !== rostrum);
  for (const row of [false, true]) // (best away from a whole row of them)
    for (const side of others) {
      const next = real[side].pitTables === row ? on(side, true) : null;
      if (next) return next;
    }
  // By the rostrum, which makes room if it has to.
  return on(rostrum, true) ?? on(rostrum, false);
}
