// Converts a Track Designer layout into simple 2D collision shapes and
// start/finish information for the driving simulator.
//
// Coordinate system (matches the designer, in metres):
//   x: 0 → trackLength, left → right
//   y: 0 → trackWidth, top → bottom
// The 3D scene maps x → world X and y → world Z (Y is up).

import { effectiveMargins, marginsWithMats, MIN_HALL, OPPOSITE, RIGHT_OF, type HallMargins, type HallSide } from "@/lib/hallMargins";
import { rostrumOut, rostrumSpot, type HallKind } from "@/lib/hallKind";
import { matsOutline, matsSide, placeMats, type CrashMats } from "@/lib/crashMats";
import { arcPoints, cleanBend } from "@/lib/arcPiece";
import { flexDots, flexPath, isFlexType, isTape } from "@/lib/flexPiece";
import { CURVE_DOT, dotColour, dotSize, isDot, isDots, isLow, type FlatType } from "@/lib/floorPiece";
import { boardFeet, cornerBounds, cornerSpot, type HallBoards } from "@/lib/hallBoards";
import { makeRoom, placedTables, ROSTRUM_HALF, tableHalf, type PitTable } from "@/lib/pitTables";

export type DrivePieceType = "straight" | "oval" | "arc" | "flex" | "tape" | "orange-tape" | FlatType | "yellow-marker" | "red-marker";

export type DrivePiece = {
  type: DrivePieceType;
  length: number;
  /** Centre as a percentage of the track length (0–100). */
  x: number;
  /** Centre as a percentage of the track width (0–100). */
  y: number;
  rotation: number;
  /** A curve's bend (see lib/arcPiece). */
  bend?: number;
  /** A flexible barrier's, strip of tape's or curve of dots' points (see lib/flexPiece). */
  pts?: number[];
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
  /** Where qualifying cars line up, in metres back from the line (a track's own line); absent: found by startSpots. */
  release?: number;
};

/** A track's own start / timing line, as saved: metres. Cars cross it heading to the left of a -> b (on the plan, y down). */
export type DriveStartLine = { a: Vec2; b: Vec2 };

/** A saved start line, or null if it isn't a usable one. */
export function cleanStartLine(value: unknown): DriveStartLine | null {
  const v = value as { a?: { x?: unknown; y?: unknown }; b?: { x?: unknown; y?: unknown } } | null | undefined;
  if (!v || !v.a || !v.b) return null;
  const a = { x: Number(v.a.x), y: Number(v.a.y) };
  const b = { x: Number(v.b.x), y: Number(v.b.y) };
  if (![a.x, a.y, b.x, b.y].every(Number.isFinite) || Math.hypot(b.x - a.x, b.y - a.y) < 0.2) return null;
  return { a, b };
}

/**
 * A place on a track's own finals grid, as saved (pole first): x and y
 * (metres) are the middle of the car, rotation (degrees) the way it faces.
 */
export type DriveGridPosition = { x: number; y: number; rotation: number };

export const MAX_GRID = 12;

/** Saved grid positions, without any that aren't usable. */
export function cleanGrid(value: unknown): DriveGridPosition[] {
  if (!Array.isArray(value)) return [];
  const grid = value
    .map((item) => {
      const g = (item ?? {}) as { x?: unknown; y?: unknown; rotation?: unknown };
      return { x: Number(g.x ?? NaN), y: Number(g.y ?? NaN), rotation: Number(g.rotation ?? 0) };
    })
    .filter((g) => Number.isFinite(g.x) && Number.isFinite(g.y) && Number.isFinite(g.rotation))
    .slice(0, MAX_GRID);
  return gridOrder(grid).map((i) => grid[i]);
}

/**
 * The order a grid's positions count in, as indices into it: whichever is
 * furthest forward is pole, then the next one back, however they were placed.
 * Ones level with each other (within 5 cm) keep the order they were in, and so
 * does a grid that doesn't all face roughly one way: it has no one "forward".
 */
export function gridOrder(grid: DriveGridPosition[]): number[] {
  const order = grid.map((_, i) => i);
  const facing = grid.map((g) => ({ x: Math.cos((g.rotation * Math.PI) / 180), y: Math.sin((g.rotation * Math.PI) / 180) }));
  const fx = facing.reduce((sum, f) => sum + f.x, 0);
  const fy = facing.reduce((sum, f) => sum + f.y, 0);
  const size = Math.sqrt(fx * fx + fy * fy);
  if (size < 0.001 || facing.some((f) => (f.x * fx + f.y * fy) / size < 0.5)) return order;
  const ahead = grid.map((g) => Math.round(((g.x * fx + g.y * fy) / size) * 1000));
  order.sort((a, b) => ahead[b] - ahead[a] || a - b);
  const out: number[] = [];
  let level: number[] = [];
  for (const i of order) {
    if (level.length > 0 && ahead[level[0]] - ahead[i] > 50) {
      out.push(...level.sort((a, b) => a - b));
      level = [];
    }
    level.push(i);
  }
  return [...out, ...level.sort((a, b) => a - b)];
}

/**
 * The marking painted for a grid position: a 30 cm bar just ahead of the
 * car's nose, with a short leg back down each side. Three rectangles of
 * [x0, x1, y0, y1], metres from the middle of the car, x the way it faces.
 */
export const GRID_MARK: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.215, 0.241, -0.15, 0.15],
  [0.186, 0.215, -0.15, -0.11],
  [0.186, 0.215, 0.11, 0.15],
];

/** The way cars cross a start line (a unit vector). */
export function startLineDirection(line: DriveStartLine): Vec2 {
  const len = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
  return { x: -(line.b.y - line.a.y) / len, y: (line.b.x - line.a.x) / len };
}

/** Practice starts in the middle of the front row: its nose 10 cm behind the line (startSpots' FRONT_ROW_GAP + CAR_LENGTH / 2). */
const FRONT_ROW_BACK = 0.1 + 0.41 / 2;

export type BuiltTrack = {
  segments: SegmentCollider[];
  circles: CircleCollider[];
  /** The flexible barriers, which cars ride over: x1, y1, x2, y2 for each short piece of them (stepCar's strips). */
  strips: number[];
  /** Pieces in metres, for rendering. */
  /** A curve is several, one after another, with the same `curve` number, and a flexible barrier the same with a `flex` one. */
  pipes: Array<{ a: Vec2; b: Vec2; oval: boolean; length: number; curve?: number; flex?: number }>;
  /** Tape on the floor (rendering only), masking and orange: the points of each strip. */
  tapes: Vec2[][];
  orangeTapes: Vec2[][];
  /** Low white straights, and bot dots, a curve's among them. Cars don't feel either; a careful driver keeps off them. */
  lows: Array<{ a: Vec2; b: Vec2 }>;
  dots: Array<{ c: Vec2; r: number; colour: "orange" | "green" }>;
  /** Corner markers (rendering, and bumps for the physics). */
  markers: Array<{ c: Vec2; colour: "yellow" | "red" }>;
  /** The markers' centres as x, y pairs (stepCar's markerBumps). */
  bumps: number[];
  start: { x: number; y: number; heading: number };
  startLine: StartLine | null;
  /** The wall the crash mats are at, and where (null: no room). */
  matsSide: HallSide | null;
  mats: CrashMats | null;
  /** The finals grid placed in the designer, pole first (empty: startSpots finds one). */
  grid: Array<{ x: number; y: number; heading: number }>;
};

/** Half-width of the square taped foam beam used for straight/oval pieces. */
export const PIPE_RADIUS = 0.033;
/** Radius of the strap loop ("woggle") on the end of an oval piece. */
export const OVAL_LOOP_RADIUS = 0.075;
/** Markers are 30 cm diameter in the designer. */
export const MARKER_RADIUS = 0.15;
/** Each foot of the timing board's tripod, where it stands on the track. */
const FOOT_RADIUS = 0.035;
/** The perimeter is 100 mm square downpipe, its outside along the track's edges. */
const FENCE_RADIUS = 0.05;
/** The hall's walls: solid for cars that get over the perimeter (carPhysics.ts knows them by this radius). */
const WALL_RADIUS = 0.04;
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

/** Where the race starts and which way it goes; null: the track doesn't say. */
export function raceStart(line: unknown, arrow: DriveDirectionArrow | null, trackLength: number, trackWidth: number): { centre: Vec2; dir: Vec2 } | null {
  const own = cleanStartLine(line);
  if (own) return { centre: { x: (own.a.x + own.b.x) / 2, y: (own.a.y + own.b.y) / 2 }, dir: startLineDirection(own) };
  if (!arrow) return null;
  const h = deg(arrow.rotation);
  return { centre: { x: (arrow.x / 100) * trackLength, y: (arrow.y / 100) * trackWidth }, dir: { x: Math.cos(h), y: Math.sin(h) } };
}

export function buildTrack(
  pieces: DrivePiece[],
  trackLength: number,
  trackWidth: number,
  directionArrow: DriveDirectionArrow | null,
  margins: HallMargins | null = null,
  rostrum: RostrumSide = "bottom",
  ownLine: DriveStartLine | null = null,
  gridPositions: DriveGridPosition[] = [],
  pitTables: PitTable[] = [],
  /** Which hall it's in: only the club's has crash mats. */
  hall: HallKind = "",
  /** The track's hallBoards: a timing board that stands on the track can be hit. */
  boards: HallBoards | null = null
): BuiltTrack {
  const race = raceStart(ownLine, directionArrow, trackLength, trackWidth);
  const wallOfMats = matsSide(rostrum, race?.dir ?? null, hall);
  margins = marginsWithMats(margins, wallOfMats);
  const segments: SegmentCollider[] = [];
  const circles: CircleCollider[] = [];
  const pipes: BuiltTrack["pipes"] = [];
  const markers: BuiltTrack["markers"] = [];
  const tapes: BuiltTrack["tapes"] = [];
  const orangeTapes: BuiltTrack["orangeTapes"] = [];
  const lows: BuiltTrack["lows"] = [];
  const dots: BuiltTrack["dots"] = [];
  const strips: number[] = [];
  let curves = 0;

  for (const piece of pieces) {
    const cx = (piece.x / 100) * trackLength;
    const cy = (piece.y / 100) * trackWidth;

    if (piece.type === "yellow-marker" || piece.type === "red-marker") {
      // Rubber dishes on the carpet that cars drive over (bumps, not barriers).
      markers.push({ c: { x: cx, y: cy }, colour: piece.type === "yellow-marker" ? "yellow" : "red" });
      continue;
    }

    if (isDot(piece.type)) {
      dots.push({ c: { x: cx, y: cy }, r: dotSize(piece.length) / 2, colour: dotColour(piece.type) });
      continue;
    }
    if (isDots(piece.type)) {
      const colour = dotColour(piece.type);
      for (const c of flexDots(piece, trackLength, trackWidth)) dots.push({ c, r: CURVE_DOT / 2, colour });
      continue;
    }

    if (isFlexType(piece.type)) {
      // (both lie on the floor: nothing to hit, though cars feel the barrier)
      const line = flexPath(piece, trackLength, trackWidth);
      curves += 1;
      if (isTape(piece.type)) {
        if (line.length > 1) (piece.type === "tape" ? tapes : orangeTapes).push(line);
        continue;
      }
      for (let i = 1; i < line.length; i += 1) {
        const [from, to] = [line[i - 1], line[i]];
        strips.push(from.x, from.y, to.x, to.y);
        pipes.push({ a: from, b: to, oval: false, length: Math.hypot(to.x - from.x, to.y - from.y), flex: curves });
      }
      continue;
    }

    const angle = deg(piece.rotation);
    const half = Number(piece.length || 0) / 2;
    const dx = Math.cos(angle) * half;
    const dy = Math.sin(angle) * half;
    const a = { x: cx - dx, y: cy - dy };
    const b = { x: cx + dx, y: cy + dy };

    if (isLow(piece.type)) {
      lows.push({ a, b });
      continue;
    }

    if (piece.type === "arc") {
      const points = arcPoints(a, b, cleanBend(piece.bend, piece.length));
      curves += 1;
      for (let i = 1; i < points.length; i += 1) {
        const [from, to] = [points[i - 1], points[i]];
        segments.push({ a: from, b: to, r: PIPE_RADIUS });
        pipes.push({ a: from, b: to, oval: false, length: Math.hypot(to.x - from.x, to.y - from.y), curve: curves });
      }
      continue;
    }

    segments.push({ a, b, r: PIPE_RADIUS });
    pipes.push({ a, b, oval: piece.type === "oval", length: piece.length });

    if (piece.type === "oval") {
      // The oval/hairpin loop sits around the "end" endpoint.
      circles.push({ c: b, r: OVAL_LOOP_RADIUS + PIPE_RADIUS });
    }
  }

  if (hall === "rugracers") {
    const stand = rostrumPlacement(rostrum, trackLength, trackWidth, margins, pitTables, hall);
    const nowhere = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }; // (it's the track's corners there)
    const board = cornerSpot(boards, rostrum, cornerBounds(hall, nowhere, trackLength, trackWidth), stand);
    if (board) for (const c of boardFeet(board)) circles.push({ c, r: FOOT_RADIUS });
  }

  // The downpipe perimeter along the edges, and the walls round it.
  const ring = (x0: number, y0: number, x1: number, y1: number, r: number) => {
    const corners = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    corners.forEach((a, i) => segments.push({ a, b: corners[(i + 1) % 4], r }));
  };
  const m = effectiveMargins(margins, rostrum);
  ring(FENCE_RADIUS, FENCE_RADIUS, trackLength - FENCE_RADIUS, trackWidth - FENCE_RADIUS, FENCE_RADIUS);
  ring(-m.left.gap - WALL_RADIUS, -m.top.gap - WALL_RADIUS, trackLength + m.right.gap + WALL_RADIUS, trackWidth + m.bottom.gap + WALL_RADIUS, WALL_RADIUS);

  let start: BuiltTrack["start"];
  let startLine: StartLine | null = null;

  const drawn = cleanStartLine(ownLine);
  if (drawn) {
    // The track's own line, as drawn: across the lane its middle is in, up to
    // the barriers (a short way past its ends at most).
    const mid = { x: (drawn.a.x + drawn.b.x) / 2, y: (drawn.a.y + drawn.b.y) / 2 };
    const length = Math.hypot(drawn.b.x - drawn.a.x, drawn.b.y - drawn.a.y);
    const u = { x: (drawn.b.x - drawn.a.x) / length, y: (drawn.b.y - drawn.a.y) / length };
    const dir = startLineDirection(drawn);
    const toA = raycast(mid, { x: -u.x, y: -u.y }, length / 2 + 0.15, segments, circles);
    const toB = raycast(mid, u, length / 2 + 0.15, segments, circles);
    const a = { x: mid.x - u.x * toA, y: mid.y - u.y * toA };
    const b = { x: mid.x + u.x * toB, y: mid.y + u.y * toB };
    const centre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    startLine = { a, b, dir, centre, release: 0 };
    const room = raycast(centre, { x: -dir.x, y: -dir.y }, 1, segments, circles) - 0.25;
    const back = Math.min(FRONT_ROW_BACK, Math.max(0, room));
    start = { x: centre.x - dir.x * back, y: centre.y - dir.y * back, heading: Math.atan2(dir.y, dir.x) };
  } else if (directionArrow) {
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

  // The crash mats, as solid as the walls.
  const stand = rostrumPlacement(rostrum, trackLength, trackWidth, margins, pitTables, hall);
  const mats = wallOfMats && placeMats(wallOfMats, race?.centre ?? null, margins, rostrum, trackLength, trackWidth, stand, pitTables, STEPS_RUN);
  if (mats) for (const wall of matsOutline(mats, margins, rostrum, trackLength, trackWidth, WALL_RADIUS)) segments.push({ ...wall, r: WALL_RADIUS });

  const bumps = markers.flatMap((m) => [m.c.x, m.c.y]);
  return { segments, circles, strips, pipes, tapes, orangeTapes, lows, dots, markers, bumps, start, startLine, matsSide: wallOfMats, mats, grid: cleanGrid(gridPositions).map((g) => ({ x: g.x, y: g.y, heading: deg(g.rotation) })) };
}

/**
 * Where the rostrum (driver stand) sits, in track metres. With little room
 * behind it, it moves up to the track; and it moves along, or gets shorter,
 * to leave a way off it past any pit tables.
 */
export function rostrumPlacement(
  side: RostrumSide,
  trackLength: number,
  trackWidth: number,
  margins: HallMargins | null = null,
  tables: PitTable[] = [],
  hall: HallKind = ""
) {
  const m = effectiveMargins(margins, side);
  const offset = rostrumOut(hall, Math.min(1.3, m[side].gap - 0.685), m[side].gap);
  const across = side === "left" || side === "right" ? trackWidth : trackLength;
  let span = Math.min(6, across * 0.6);
  let shift = 0;
  let right = across / 2 + m[RIGHT_OF[side]].gap;
  let left = across / 2 + m[OPPOSITE[RIGHT_OF[side]]].gap;
  if (margins) {
    // There are steps at both ends. Where the walls leave no room for them the
    // rostrum moves over, then gets shorter.
    const narrow = Math.max(0, MIN_HALL - left - right) / 2;
    left += narrow;
    right += narrow;
    span = Math.max(0.9, Math.min(span, left + right - 2 * STEPS_ROOM));
    shift = Math.max(0, span / 2 + STEPS_ROOM - right) - Math.max(0, span / 2 + STEPS_ROOM - left);
  }
  ({ shift, span } = rostrumSpot(hall, shift, span, right, left, STEPS_ROOM));
  const taken: Array<[number, number]> = [];
  for (const t of placedTables(tables, margins, side, trackLength, trackWidth)) {
    const h = tableHalf(t);
    // How far out from the track it is, and how far to the drivers' right.
    const out = { top: -t.y, bottom: t.y - trackWidth, left: -t.x, right: t.x - trackLength }[side];
    const along = { top: t.x - across / 2, bottom: across / 2 - t.x, left: across / 2 - t.y, right: t.y - across / 2 }[side];
    const [hOut, hAlong] = side === "left" || side === "right" ? [h.x, h.y] : [h.y, h.x];
    if (Math.abs(out - offset) < hOut + ROSTRUM_HALF - 1e-6) taken.push([along - hAlong, along + hAlong]);
  }
  if (taken.length) ({ shift, span } = makeRoom(shift, span, left, right, taken, STEPS_ROOM));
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

/** One person's width on the rostrum (m), and how close to its ends you can stand. */
export const STAND_STEP = 0.55;
export const STAND_END = 0.4;

/** Where the at-th of count drivers stands: metres to the right of the rostrum's middle (the game's main.gd stand_place). */
export function standPlace(at: number, count: number, limit: number) {
  if (at < 0 || count < 2) return 0;
  return (at - (count - 1) / 2) * Math.min(STAND_STEP * 1.3, (2 * limit) / (count - 1));
}
