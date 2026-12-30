// The curved barrier piece ("arc"): a straight line between two points, bent
// by a third. The game's scripts/arc_piece.gd is a port: keep the two the same.
//
// Saved like a straight (x, y: the middle of the line between its ends;
// rotation: that line's angle; length: that line's length) plus `bend`: how
// far the curve's middle, its apex, stands off the line, in metres. Positive
// is to the right of the way from its start to its end (on the plan, y down).
// The most it can bend is a half circle.

import { flexForRoom, flexPath, flexPoints, isFlexType } from "@/lib/flexPiece";

export const ARC_MIN_LENGTH = 0.3;
/** A bend smaller than this is a straight line. */
const FLAT = 0.001;
/** The curve is made of short straight barriers: each turns this much at most (degrees), and is this long at most (m). */
const STEP_ANGLE = 6;
const STEP_LENGTH = 0.5;
/** How near the smooth bend (in line with the piece it joins) snaps to it (m). */
export const SMOOTH_SNAP = 0.06;

type Point = { x: number; y: number };
type Piece = { type: string; length: number; x: number; y: number; rotation: number; bend?: number; pts?: number[] };

export function cleanBend(bend: unknown, length: number): number {
  if (typeof bend !== "number" || !Number.isFinite(bend)) return 0;
  const most = Math.abs(length) / 2;
  return Math.min(most, Math.max(-most, bend));
}

/** Half the angle the curve turns through (radians). */
function halfTurn(length: number, bend: number): number {
  return length > 0 ? 2 * Math.atan(Math.abs(bend) / (length / 2)) : 0;
}

/** Its length along the curve. */
export function arcLength(length: number, bend: number): number {
  bend = cleanBend(bend, length);
  if (Math.abs(bend) < FLAT) return length;
  const h = length / 2;
  const s = Math.abs(bend);
  return (2 * halfTurn(length, bend) * (h * h + s * s)) / (2 * s);
}

/** Points along the curve from a to b (metres). */
export function arcPoints(a: Point, b: Point, bend: number): Point[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.sqrt(dx * dx + dy * dy);
  bend = cleanBend(bend, length);
  if (length <= 0 || Math.abs(bend) < FLAT) return [a, b];
  const ux = dx / length;
  const uy = dy / length;
  const h = length / 2;
  const s = Math.abs(bend);
  const side = bend > 0 ? 1 : -1;
  const radius = (h * h + s * s) / (2 * s);
  const half = halfTurn(length, bend);
  const steps = Math.max(2, Math.ceil((half * 2 * 180) / Math.PI / STEP_ANGLE - 1e-6), Math.ceil((2 * half * radius) / STEP_LENGTH - 1e-6));
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const out = [a];
  for (let i = 1; i < steps; i += 1) {
    const t = -half + (2 * half * i) / steps;
    const along = radius * Math.sin(t);
    const across = side * (radius * Math.cos(t) - (radius - s));
    out.push({ x: cx + ux * along - uy * across, y: cy + uy * along + ux * across });
  }
  out.push(b);
  return out;
}

/** Which way the curve leaves its start (or its end), into the curve. */
export function arcInward(a: Point, b: Point, bend: number, atEnd: boolean): Point {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const turn = halfTurn(length, cleanBend(bend, length)) * Math.sign(bend);
  const along = atEnd ? -Math.cos(turn) : Math.cos(turn);
  return { x: u.x * along - u.y * Math.sin(turn), y: u.y * along + u.x * Math.sin(turn) };
}

/** The bend that takes the curve from a to b through p. */
export function bendThrough(a: Point, b: Point, p: Point): number {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const v = { x: a.x - p.x, y: a.y - p.y };
  const w = { x: b.x - p.x, y: b.y - p.y };
  const angle = Math.atan2(Math.abs(v.x * w.y - v.y * w.x), v.x * w.x + v.y * w.y);
  const side = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= 0 ? 1 : -1;
  return cleanBend(((side * length) / 2) * Math.tan(Math.min((Math.PI - angle) / 2, Math.PI / 4)), length);
}

/**
 * The bend that makes the curve carry straight on from the piece it joins at
 * its start (or its end); `into` is the way that piece leaves the join. NaN:
 * it would take more than a half circle.
 */
export function smoothBend(a: Point, b: Point, into: Point, atEnd: boolean): number {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const along = into.x * u.x + into.y * u.y;
  const turn = Math.atan2(into.x * u.y - into.y * u.x, atEnd ? along : -along);
  if (Math.abs(turn) > Math.PI / 2 + 1e-4) return NaN;
  return cleanBend((length / 2) * Math.tan(turn / 2), length);
}

/** The two ends of a piece in metres (a marker isn't one of these). */
export function pieceEnds(p: Omit<Piece, "type"> & { type?: string }, trackLength: number, trackWidth: number): [Point, Point] {
  if (p.type && isFlexType(p.type)) {
    const points = flexPoints(p, trackLength, trackWidth);
    if (points.length > 0) return [points[0], points[points.length - 1]];
  }
  const cx = (p.x / 100) * trackLength;
  const cy = (p.y / 100) * trackWidth;
  const angle = (p.rotation * Math.PI) / 180;
  const dx = (Math.cos(angle) * Number(p.length || 0)) / 2;
  const dy = (Math.sin(angle) * Number(p.length || 0)) / 2;
  return [{ x: cx - dx, y: cy - dy }, { x: cx + dx, y: cy + dy }];
}

/** A piece's centre line in metres: two points, or those along a curve. */
export function piecePath(p: Piece, trackLength: number, trackWidth: number): Point[] {
  const [a, b] = pieceEnds(p, trackLength, trackWidth);
  if (isFlexType(p.type)) {
    const line = flexPath(p, trackLength, trackWidth);
    return line.length > 0 ? line : [a, b];
  }
  return p.type === "arc" ? arcPoints(a, b, cleanBend(p.bend, p.length)) : [a, b];
}

/** How long a piece is: along the curve, to the nearest cm, for a curve. */
export function pieceLength(p: { type: string; length: number; bend?: number }): number {
  return p.type === "arc" ? Math.round(arcLength(p.length, p.bend ?? 0) * 100) / 100 : p.length;
}

/** The middle of a curve, and the way out from it. */
export function arcApex(p: Omit<Piece, "type">, trackLength: number, trackWidth: number): { at: Point; out: Point } {
  const angle = (p.rotation * Math.PI) / 180;
  const n = { x: -Math.sin(angle), y: Math.cos(angle) };
  const bend = p.bend ?? 0;
  const side = bend >= 0 ? 1 : -1;
  return {
    at: { x: (p.x / 100) * trackLength + n.x * bend, y: (p.y / 100) * trackWidth + n.y * bend },
    out: { x: n.x * side, y: n.y * side },
  };
}

type RoomPiece = Piece & { arc?: Piece | true; flex?: Piece | true };

/**
 * A track's pieces as an online room carries them. A curve goes as the short
 * straights it's made of, so versions from before curves have the same
 * barriers; the first of them also carries the curve itself. Flexible barriers
 * go the same way, and masking tape by itself (tapeForRoom).
 */
export function piecesForRoom<T extends Piece>(pieces: T[], trackLength: number, trackWidth: number): T[] {
  return pieces.flatMap((p): RoomPiece[] => {
    const plain: Piece = { type: p.type, length: p.length, x: p.x, y: p.y, rotation: p.rotation };
    if (p.type === "tape") return [];
    if (p.type === "flex") return flexForRoom(p, trackLength, trackWidth);
    if (p.type !== "arc") return [plain];
    plain.bend = cleanBend(p.bend, p.length);
    const points = piecePath(plain, trackLength, trackWidth);
    return points.slice(1).map((b, i) => {
      const a = points[i];
      return {
        type: "straight",
        length: Math.hypot(b.x - a.x, b.y - a.y),
        x: ((a.x + b.x) / 2 / trackLength) * 100,
        y: ((a.y + b.y) / 2 / trackWidth) * 100,
        rotation: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
        arc: i === 0 ? plain : true,
      };
    });
  }) as unknown as T[];
}

/** Undoes piecesForRoom. tape: the room's own list of it, if it has one. */
export function piecesFromRoom<T>(pieces: T[], tape?: unknown): T[] {
  const isTape = (p: unknown) => (p as { type?: unknown } | null)?.type === "tape";
  const out = pieces.flatMap((p) => {
    const sent = p as { arc?: unknown; flex?: unknown } | null;
    const whole = sent?.arc ?? sent?.flex;
    if (whole === true) return [];
    return [whole && typeof whole === "object" ? (whole as T) : p];
  });
  return Array.isArray(tape) && !out.some(isTape) ? [...out, ...(tape.filter(isTape) as T[])] : out;
}
