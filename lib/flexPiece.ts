// Pieces drawn through as many points as wanted: the flexible red and white
// strip ("flex"), a smooth curve through its points and a low bump to cars, and
// tape stuck to the floor: masking tape ("tape"), straight between them, and
// orange tape ("orange-tape"), which curves like the barrier. Curves of bot dots
// ("orange-dots", "green-dots": lib/floorPiece) are drawn the same way. The game's
// scripts/flex_piece.gd is a port: keep the two the same.
//
// Saved like any piece (x, y: % of the track; rotation: degrees) plus `pts`: its
// points as x1, y1, x2, y2, ... in metres from (x, y), before it's turned.
// `length` is how long it is, along the curve.

import { dotsAlong, isDots, isFlat, type DotsType } from "@/lib/floorPiece";

export type FlexType = "flex" | "tape" | "orange-tape" | DotsType;
type Point = { x: number; y: number };
type Piece = { type: string; length: number; x: number; y: number; rotation: number; pts?: number[] };

export const MOST_POINTS = 60;
/** Points nearer than this to the one before are left out (m). */
const NEAREST = 0.02;
/** No point is further than this from the middle (m). */
const FURTHEST = 60;
export const FLEX_WIDE = 0.085;
export const TAPE_WIDE = 0.05;
export const ORANGE_WIDE = 0.045; // (as the Rug Racers' round the edge)
/** The curve is made of short straight barriers: each turns about this much at most (degrees), and is this long at most (m). */
const STEP_ANGLE = 8;
const STEP_LENGTH = 0.5;

export const isFlexType = (type: unknown): type is FlexType => type === "flex" || isTape(type) || isDots(type);
/** Tape, of either kind: only seen, never felt. */
export const isTape = (type: unknown): type is "tape" | "orange-tape" => type === "tape" || type === "orange-tape";

const long = (x: number, y: number) => Math.sqrt(x * x + y * y);
const tidy = (v: number, by: number) => Math.floor(v * by + 0.5) / by;

/** The points as they may be used: numbers only, in range, none on top of the last. Fewer than two: there's no piece. */
export function cleanPoints(value: unknown): Point[] {
  const out: Point[] = [];
  if (!Array.isArray(value)) return out;
  const keep = (v: number) => Math.min(FURTHEST, Math.max(-FURTHEST, v));
  for (let i = 0; i + 1 < value.length && out.length < MOST_POINTS; i += 2) {
    if (!Number.isFinite(value[i]) || !Number.isFinite(value[i + 1])) continue;
    const p = { x: keep(value[i]), y: keep(value[i + 1]) };
    const last = out[out.length - 1];
    if (last && long(p.x - last.x, p.y - last.y) < NEAREST) continue;
    out.push(p);
  }
  return out.length >= 2 ? out : [];
}

/**
 * The line through these points: the points themselves for masking tape, a
 * smooth curve for the others. At each point it runs the way from the point before to the one
 * after; evenly spaced points on a circle make that circle.
 */
export function runThrough(type: string, pts: Point[]): Point[] {
  const n = pts.length;
  if (type === "tape" || n < 3) return pts;
  // The way along at each point (the ends are worked out below).
  const ways = pts.map((p, i) => {
    if (i === 0 || i === n - 1) return { x: 0, y: 0 };
    let x = pts[i + 1].x - pts[i - 1].x;
    let y = pts[i + 1].y - pts[i - 1].y;
    if (long(x, y) < 1e-6) {
      // there and straight back: round the end of it
      x = -(p.y - pts[i - 1].y);
      y = p.x - pts[i - 1].x;
    }
    const far = long(x, y);
    return { x: x / far, y: y / far };
  });
  const out = [pts[0]];
  for (let i = 0; i < n - 1; i += 1) {
    const [a, b, u, v] = [pts[i], pts[i + 1], ways[i], ways[i + 1]];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const chord = long(dx, dy);
    // How fast it goes at each end: what makes a circle's arc of it.
    const pull = (w: Point) => chord / Math.max((1 + (w.x * dx + w.y * dy) / chord) / 2, 0.25);
    let ma = { x: u.x * pull(u), y: u.y * pull(u) };
    let mb = { x: v.x * pull(v), y: v.y * pull(v) };
    // A loose end lies as it likes.
    if (i === 0) ma = { x: (3 * dx - mb.x) / 2, y: (3 * dy - mb.y) / 2 };
    else if (i === n - 2) mb = { x: (3 * dx - ma.x) / 2, y: (3 * dy - ma.y) / 2 };
    const turn = Math.abs(Math.atan2(ma.x * dy - ma.y * dx, ma.x * dx + ma.y * dy)) + Math.abs(Math.atan2(dx * mb.y - dy * mb.x, dx * mb.x + dy * mb.y));
    const steps = Math.max(1, Math.ceil((turn * 180) / Math.PI / STEP_ANGLE - 1e-6), Math.ceil(chord / STEP_LENGTH - 1e-6));
    for (let k = 1; k < steps; k += 1) {
      const t = k / steps;
      const h1 = t * t * (3 - 2 * t);
      const g0 = t * (1 - t) * (1 - t);
      const g1 = t * t * (t - 1);
      out.push({ x: a.x + dx * h1 + ma.x * g0 + mb.x * g1, y: a.y + dy * h1 + ma.y * g0 + mb.y * g1 });
    }
    out.push(b);
  }
  return out;
}

/** How long a line of points is, to the nearest cm. */
export function lineLength(line: Point[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i += 1) total += long(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
  return tidy(total, 100);
}

/** A piece's own points, in metres on the track. */
export function flexPoints(piece: Omit<Piece, "type" | "length">, trackLength: number, trackWidth: number): Point[] {
  const angle = (piece.rotation * Math.PI) / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const cx = (piece.x / 100) * trackLength;
  const cy = (piece.y / 100) * trackWidth;
  return cleanPoints(piece.pts).map((p) => ({ x: cx + p.x * c - p.y * s, y: cy + p.x * s + p.y * c }));
}

/** Its line, in metres on the track (empty: it has too few points to be one). */
export function flexPath(piece: Omit<Piece, "length">, trackLength: number, trackWidth: number): Point[] {
  return runThrough(piece.type, flexPoints(piece, trackLength, trackWidth));
}

/**
 * What a piece through these points (metres on the track) is saved as: its middle,
 * its points about it and its length. Null: too few points.
 */
export function savedFlex(type: FlexType, at: Point[], trackLength: number, trackWidth: number) {
  at = cleanPoints(at.flatMap((p) => [p.x, p.y]));
  if (at.length === 0) return null;
  const xs = at.map((p) => p.x);
  const ys = at.map((p) => p.y);
  const cx = tidy((Math.min(...xs) + Math.max(...xs)) / 2, 1000);
  const cy = tidy((Math.min(...ys) + Math.max(...ys)) / 2, 1000);
  const pts = at.flatMap((p) => [tidy(p.x - cx, 1000), tidy(p.y - cy, 1000)]);
  return { x: (cx / trackLength) * 100, y: (cy / trackWidth) * 100, rotation: 0, pts, length: lineLength(runThrough(type, cleanPoints(pts))) };
}

/**
 * Halfway along the line between each point and the next, where a new point can
 * be pulled out: the one after point i goes in at i + 1.
 */
export function middlesOf(type: string, pts: Point[]): Point[] {
  const line = runThrough(type, pts);
  const out: Point[] = [];
  let from = 0;
  for (let i = 1; i < line.length && out.length < pts.length - 1; i += 1) {
    if (line[i] !== pts[out.length + 1]) continue;
    const a = line[Math.floor((from + i) / 2)];
    const b = line[Math.ceil((from + i) / 2)];
    out.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    from = i;
  }
  return out;
}

/** Only what's saved of it. */
export function plainFlex(p: Piece): Piece {
  const plain: Piece = { type: p.type, length: p.length, x: p.x, y: p.y, rotation: p.rotation };
  if (isFlexType(p.type)) plain.pts = cleanPoints(p.pts).flatMap((q) => [q.x, q.y]);
  return plain;
}

/** Whether a piece goes in a room's `laid` list: anything that isn't solid, but for the corner markers. */
export const isLaid = (type: unknown) => isFlexType(type) || isFlat(type);

/** Where a curve's dots are, in metres on the track. */
export function flexDots(piece: Omit<Piece, "length">, trackLength: number, trackWidth: number): Point[] {
  return dotsAlong(flexPath(piece, trackLength, trackWidth));
}

/**
 * The flexible barriers, tape, low straights and dots on a track, for a room's own `laid`
 * list. Older versions ignore it: cars ride over them all, so nothing they'd hit is missing.
 */
export function laidForRoom<T extends Piece>(pieces: T[]): T[] {
  return pieces.filter((p) => (isFlexType(p.type) ? cleanPoints(p.pts).length > 0 : isLaid(p.type))).map((p) => plainFlex(p) as T);
}
