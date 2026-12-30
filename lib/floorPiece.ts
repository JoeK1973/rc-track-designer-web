// Pieces that lie flat on the carpet, which cars drive over without feeling them:
// the low white straight ("low-straight": 100 mm wide, 1 mm high, any length) and
// bot dots ("orange-dot", "green-dot": discs whose `length` is how wide they are,
// 0.25 or 0.3 m). A curve of 250 mm dots ("orange-dots", "green-dots") is drawn
// through points like a flexible barrier (lib/flexPiece), with its dots 10 mm
// apart. The game's scripts/floor_piece.gd is a port: keep the two the same.
//
// They mark the edge of the track: computer drivers keep off them, and a lap that
// goes the wrong side of them is cut, as with a flexible barrier.

export type DotType = "orange-dot" | "green-dot";
export type DotsType = "orange-dots" | "green-dots";
export type FlatType = "low-straight" | DotType | DotsType;
type Point = { x: number; y: number };

export const LOW_WIDE = 0.1;
export const LOW_HIGH = 0.001;
export const DOT_HIGH = 0.002;
/** The dots a curve is made of, and the gap between their edges (m). */
export const CURVE_DOT = 0.25;
export const DOT_GAP = 0.01;
const MOST_DOTS = 1000;

export const isLow = (type: unknown): type is "low-straight" => type === "low-straight";
/** A single dot. */
export const isDot = (type: unknown): type is DotType => type === "orange-dot" || type === "green-dot";
/** A curve of them. */
export const isDots = (type: unknown): type is DotsType => type === "orange-dots" || type === "green-dots";
export const isFlat = (type: unknown): type is FlatType => isLow(type) || isDot(type) || isDots(type);
export const dotColour = (type: string): "orange" | "green" => (type.startsWith("green") ? "green" : "orange");
export const dotSize = (length: unknown) => (typeof length === "number" && length > 0.275 ? 0.3 : 0.25);
/** What the picking list and the track sets call a dot. */
export const dotLabel = (type: string, length: number) => `${Math.round(dotSize(length) * 1000)}mm ${dotColour(type) === "green" ? "Green" : "Orange"} dot`;

/**
 * Where the dots of a curve go along its line: the first at its start, then each
 * just DOT_GAP from the one before. One that would lie on another is left out
 * (where the curve crosses itself, or comes back round to its start).
 */
export function dotsAlong(line: Point[]): Point[] {
  if (line.length === 0) return [];
  const apart = CURVE_DOT + DOT_GAP;
  let last = line[0];
  const out = [last];
  let i = 0;
  while (i + 1 < line.length && out.length < MOST_DOTS) {
    const ax = line[i].x - last.x;
    const ay = line[i].y - last.y;
    const dx = line[i + 1].x - line[i].x;
    const dy = line[i + 1].y - line[i].y;
    // Where this bit of the line leaves the circle that far round the last one.
    const a = dx * dx + dy * dy;
    const b = ax * dx + ay * dy;
    const c = ax * ax + ay * ay - apart * apart;
    const t = a > 1e-12 ? (-b + Math.sqrt(Math.max(0, b * b - a * c))) / a : 2;
    if (t > 1) {
      i += 1;
      continue;
    }
    last = { x: line[i].x + dx * t, y: line[i].y + dy * t };
    const { x, y } = last;
    if (out.every((o) => (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y) >= CURVE_DOT * CURVE_DOT)) out.push(last);
  }
  return out;
}
