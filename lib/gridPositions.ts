// Editing a track's finals grid (the same rules as the Godot game's
// design_model.gd). Positions are known by their index; place 1 is pole.

import { MAX_GRID, startLineDirection, type DriveGridPosition, type DriveStartLine } from "@/components/drive/trackGeometry";

type Size = { length: number; width: number };
type Point = { x: number; y: number };

const turn = (degrees: number) => ((degrees % 360) + 360) % 360;
const mm = (v: number) => Math.round(v * 1000) / 1000;
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** The way new positions face (degrees): as the cars cross the start line, or along the race direction arrow. */
export function gridRotation(line: DriveStartLine | null, arrow: { rotation: number } | null): number {
  if (!line) return arrow?.rotation ?? 0;
  // A line drawn by hand is rarely quite straight: the grid should be.
  const d = startLineDirection(line);
  const r = (Math.atan2(d.y, d.x) * 180) / Math.PI;
  const straight = Math.round(r / 22.5) * 22.5;
  return turn(Math.abs(r - straight) <= 4 ? straight : r);
}

/** Where count positions would go: the first at a point, the rest behind it, spacing metres apart. Only those on the track, and MAX_GRID in all. */
export function gridRow(placed: number, at: Point, rotation: number, count: number, spacing: number, size: Size): DriveGridPosition[] {
  const a = (rotation * Math.PI) / 180;
  const out: DriveGridPosition[] = [];
  for (let i = 0; i < Math.min(count, MAX_GRID - placed); i += 1) {
    const p = { x: at.x - Math.cos(a) * spacing * i, y: at.y - Math.sin(a) * spacing * i };
    if (p.x < 0 || p.y < 0 || p.x > size.length || p.y > size.width) break;
    out.push({ x: mm(p.x), y: mm(p.y), rotation });
  }
  return out;
}

/** Moves positions together, as far as the track's edges let all of them. */
export function moveGrid(grid: DriveGridPosition[], ids: number[], dx: number, dy: number, size: Size): DriveGridPosition[] {
  for (const i of ids) {
    dx = clamp(dx, -grid[i].x, size.length - grid[i].x);
    dy = clamp(dy, -grid[i].y, size.width - grid[i].y);
  }
  return grid.map((g, i) => (ids.includes(i) ? { ...g, x: mm(clamp(g.x + dx, 0, size.length)), y: mm(clamp(g.y + dy, 0, size.width)) } : g));
}

/** Turns positions as one block about their middle. */
export function rotateGrid(grid: DriveGridPosition[], ids: number[], degrees: number, size: Size): DriveGridPosition[] {
  if (ids.length === 0) return grid;
  const cx = ids.reduce((sum, i) => sum + grid[i].x, 0) / ids.length;
  const cy = ids.reduce((sum, i) => sum + grid[i].y, 0) / ids.length;
  const c = Math.cos((degrees * Math.PI) / 180);
  const s = Math.sin((degrees * Math.PI) / 180);
  const turned = grid.map((g, i) =>
    ids.includes(i)
      ? { x: cx + (g.x - cx) * c - (g.y - cy) * s, y: cy + (g.x - cx) * s + (g.y - cy) * c, rotation: turn(g.rotation + degrees) }
      : g
  );
  return moveGrid(turned, ids, 0, 0, size);
}

/** For racing the other way: every position turns round where it is, and the order reverses, so pole is at the front again. */
export function flipGrid(grid: DriveGridPosition[], ids: number[]): DriveGridPosition[] {
  const order = [...ids].sort((a, b) => a - b);
  const out = [...grid];
  order.forEach((i, k) => {
    const g = grid[order[order.length - 1 - k]];
    out[i] = { ...g, rotation: turn(g.rotation + 180) };
  });
  return out;
}
