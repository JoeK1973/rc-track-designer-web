// Converts a Track Designer layout into simple 2D collision shapes and
// start/finish information for the driving simulator.
//
// Coordinate system (matches the designer, in metres):
//   x: 0 → trackLength, left → right
//   y: 0 → trackWidth, top → bottom
// The 3D scene maps x → world X and y → world Z (Y is up).

import { effectiveMargins, MIN_HALL, OPPOSITE, RIGHT_OF, type HallMargins } from "@/lib/hallMargins";

export type DrivePieceType = "straight" | "oval" | "yellow-marker" | "red-marker";

export type DrivePiece = {
  type: DrivePieceType;
  length: number;
  /** Centre as a percentage of the track length (0–100). */
  x: number;
  /** Centre as a percentage of the track width (0–100). */
  y: number;
  rotation: number;
};

export type DriveDirectionArrow = { x: number; y: number; rotation: number };

export type RostrumSide = "top" | "bottom" | "left" | "right";

export type Vec2 = { x: number; y: number };

export type SegmentCollider = { a: Vec2; b: Vec2; r: number };
export type CircleCollider = { c: Vec2; r: number };

export type StartLine = {
  a: Vec2;
  b: Vec2;
  /** Unit vector pointing in the race direction. */
  dir: Vec2;
  centre: Vec2;
};

export type BuiltTrack = {
  segments: SegmentCollider[];
  circles: CircleCollider[];
  /** Pieces in metres, for rendering. */
  pipes: Array<{ a: Vec2; b: Vec2; oval: boolean; length: number }>;
  /** Corner markers (rendering, and bumps for the physics). */
  markers: Array<{ c: Vec2; colour: "yellow" | "red" }>;
  /** The markers' centres as x, y pairs (stepCar's markerBumps). */
  bumps: number[];
  start: { x: number; y: number; heading: number };
  startLine: StartLine | null;
};

/** Half-width of the square taped foam beam used for straight/oval pieces. */
export const PIPE_RADIUS = 0.033;
/** Radius of the strap loop ("woggle") on the end of an oval piece. */
export const OVAL_LOOP_RADIUS = 0.075;
/** Markers are 30 cm diameter in the designer. */
export const MARKER_RADIUS = 0.15;
/** Perimeter fence offset outside the track area. */
const FENCE_OFFSET = 0.25;
const FENCE_RADIUS = 0.05;
/** The steps at each end of the rostrum: how far they run, and the room they need. */
export const STEPS_RUN = 1;
export const STEPS_ROOM = 1.05;

const deg = (d: number) => (d * Math.PI) / 180;

export function closestPointOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-12) return { x: a.x, y: a.y };
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return { x: a.x + abx * t, y: a.y + aby * t };
}

function clearanceAt(p: Vec2, segments: SegmentCollider[], circles: CircleCollider[]) {
  let best = Infinity;
  for (const s of segments) {
    const q = closestPointOnSegment(p, s.a, s.b);
    best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y) - s.r);
  }
  for (const c of circles) {
    best = Math.min(best, Math.hypot(p.x - c.c.x, p.y - c.c.y) - c.r);
  }
  return best;
}

/** Distance along a ray to the first collider (approximate: shapes are inflated circles/capsules). */
export function raycast(
  origin: Vec2,
  dir: Vec2,
  maxDistance: number,
  segments: SegmentCollider[],
  circles: CircleCollider[]
) {
  const step = 0.02;
  for (let d = 0; d <= maxDistance; d += step) {
    const p = { x: origin.x + dir.x * d, y: origin.y + dir.y * d };
    if (clearanceAt(p, segments, circles) <= 0) return d;
  }
  return maxDistance;
}

export function buildTrack(
  pieces: DrivePiece[],
  trackLength: number,
  trackWidth: number,
  directionArrow: DriveDirectionArrow | null,
  margins: HallMargins | null = null,
  rostrum: RostrumSide = "bottom"
): BuiltTrack {
  const segments: SegmentCollider[] = [];
  const circles: CircleCollider[] = [];
  const pipes: BuiltTrack["pipes"] = [];
  const markers: BuiltTrack["markers"] = [];

  for (const piece of pieces) {
    const cx = (piece.x / 100) * trackLength;
    const cy = (piece.y / 100) * trackWidth;

    if (piece.type === "yellow-marker" || piece.type === "red-marker") {
      // Rubber dishes on the carpet that cars drive over (bumps, not barriers).
      markers.push({ c: { x: cx, y: cy }, colour: piece.type === "yellow-marker" ? "yellow" : "red" });
      continue;
    }

    const angle = deg(piece.rotation);
    const half = Number(piece.length || 0) / 2;
    const dx = Math.cos(angle) * half;
    const dy = Math.sin(angle) * half;
    const a = { x: cx - dx, y: cy - dy };
    const b = { x: cx + dx, y: cy + dy };

    segments.push({ a, b, r: PIPE_RADIUS });
    pipes.push({ a, b, oval: piece.type === "oval", length: piece.length });

    if (piece.type === "oval") {
      // The oval/hairpin loop sits around the "end" endpoint.
      circles.push({ c: b, r: OVAL_LOOP_RADIUS + PIPE_RADIUS });
    }
  }

  // Perimeter fence just outside the track area, or the hall's wall where
  // that is closer.
  const m = effectiveMargins(margins, rostrum);
  const o = (side: RostrumSide) => Math.min(FENCE_OFFSET, m[side].gap + FENCE_RADIUS);
  const corners = [
    { x: -o("left"), y: -o("top") },
    { x: trackLength + o("right"), y: -o("top") },
    { x: trackLength + o("right"), y: trackWidth + o("bottom") },
    { x: -o("left"), y: trackWidth + o("bottom") },
  ];
  for (let i = 0; i < 4; i += 1) {
    segments.push({ a: corners[i], b: corners[(i + 1) % 4], r: FENCE_RADIUS });
  }

  let start: BuiltTrack["start"];
  let startLine: StartLine | null = null;

  if (directionArrow) {
    const centre = {
      x: (directionArrow.x / 100) * trackLength,
      y: (directionArrow.y / 100) * trackWidth,
    };
    const heading = deg(directionArrow.rotation);
    const dir = { x: Math.cos(heading), y: Math.sin(heading) };
    const normal = { x: -dir.y, y: dir.x };

    const left = raycast(centre, { x: -normal.x, y: -normal.y }, 6, segments, circles);
    const right = raycast(centre, normal, 6, segments, circles);

    startLine = {
      a: { x: centre.x - normal.x * left, y: centre.y - normal.y * left },
      b: { x: centre.x + normal.x * right, y: centre.y + normal.y * right },
      dir,
      centre,
    };

    // Grid the car up just behind the start/finish line so the first
    // crossing starts the clock.
    const back = Math.min(0.7, raycast(centre, { x: -dir.x, y: -dir.y }, 1, segments, circles) - 0.25);
    start = {
      x: centre.x - dir.x * Math.max(0, back),
      y: centre.y - dir.y * Math.max(0, back),
      heading,
    };
  } else {
    // No race-direction arrow: find the most open spot and point the car
    // down the longest clear direction.
    let bestPoint = { x: trackLength / 2, y: trackWidth / 2 };
    let bestClearance = -Infinity;
    const stepsX = Math.max(4, Math.round(trackLength / 0.25));
    const stepsY = Math.max(4, Math.round(trackWidth / 0.25));
    for (let i = 1; i < stepsX; i += 1) {
      for (let j = 1; j < stepsY; j += 1) {
        const p = { x: (i / stepsX) * trackLength, y: (j / stepsY) * trackWidth };
        const c = clearanceAt(p, segments, circles);
        if (c > bestClearance) {
          bestClearance = c;
          bestPoint = p;
        }
      }
    }
    let bestHeading = 0;
    let bestRun = -1;
    for (let k = 0; k < 16; k += 1) {
      const h = (k / 16) * Math.PI * 2;
      const run = raycast(bestPoint, { x: Math.cos(h), y: Math.sin(h) }, 20, segments, circles);
      if (run > bestRun) {
        bestRun = run;
        bestHeading = h;
      }
    }
    start = { ...bestPoint, heading: bestHeading };
  }

  const bumps = markers.flatMap((m) => [m.c.x, m.c.y]);
  return { segments, circles, pipes, markers, bumps, start, startLine };
}

/**
 * Where the rostrum (driver stand) sits, in track metres. With little room
 * behind it, it moves up to the track.
 */
export function rostrumPlacement(
  side: RostrumSide,
  trackLength: number,
  trackWidth: number,
  margins: HallMargins | null = null
) {
  const m = effectiveMargins(margins, side);
  const offset = Math.min(1.3, m[side].gap - 0.685);
  const across = side === "left" || side === "right" ? trackWidth : trackLength;
  let span = Math.min(6, across * 0.6);
  let shift = 0;
  if (margins) {
    // There are steps at both ends. Where the walls leave no room for them the
    // rostrum moves over, then gets shorter.
    let right = across / 2 + m[RIGHT_OF[side]].gap;
    let left = across / 2 + m[OPPOSITE[RIGHT_OF[side]]].gap;
    const narrow = Math.max(0, MIN_HALL - left - right) / 2;
    left += narrow;
    right += narrow;
    span = Math.max(0.9, Math.min(span, left + right - 2 * STEPS_ROOM));
    shift = Math.max(0, span / 2 + STEPS_ROOM - right) - Math.max(0, span / 2 + STEPS_ROOM - left);
  }
  switch (side) {
    case "top":
      return { x: trackLength / 2 + shift, y: -offset, facing: Math.PI / 2, span };
    case "left":
      return { x: -offset, y: trackWidth / 2 - shift, facing: 0, span };
    case "right":
      return { x: trackLength + offset, y: trackWidth / 2 + shift, facing: Math.PI, span };
    case "bottom":
    default:
      return { x: trackLength / 2 - shift, y: trackWidth + offset, facing: -Math.PI / 2, span };
  }
}
