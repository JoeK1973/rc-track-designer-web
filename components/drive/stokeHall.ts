// The sports hall the Stoke Radio Control Model Car Club races in, worked out from the club's
// own photos and the sizes it gave (40 x 18 m, with a 25 x 16 m track): grey painted brick with
// black columns, tall pale sound panels down both long walls, black lattice trusses under pale
// decking, and a maple floor. The drivers stand along a long wall. The pits are at the end on
// their left, under the cricket nets, and the climbing wall's at the other.
// scripts/stoke_hall.gd in the Godot game is the same thing: keep them so.
//
// The trusses go from the drivers' wall to the far one. Places here are mostly given as x along
// from the drivers' left and y out from their wall (see `at`), in the real hall's metres; other
// sizes stretch the shell, and leave out what no longer fits. The roof's height, how deep the
// trusses are, and the ends of the long walls are estimates. The banners in the photos are left out.

import * as THREE from "three";
import type { ClubHallTools, Frame, Pair, Triple, WallName } from "./clubHall";
import { offCarpet, type FloorLine } from "./floorLines";
import { hallFittings, shade } from "./hallFittings";

/** The real hall: from the drivers' wall to the far one, and across (m). */
const REAL_LONG = 18.17;
const REAL_ACROSS = 40;
const BAY = 5.714;
const END_BAY = 4.54;
/** Up the walls: the grey beam round the hall, the foot of the panels (the short ones' too), the top of the brickwork, and the decking. */
const BEAM: Pair = [2.2, 2.46];
const PANEL_FOOT = 2.85;
const PANEL_SHORT = 4.13;
const BRICK_TOP = 8.15;
const DECK = 10.4;
const TRUSS_FOOT = 8.7;
const LAMP_UP = 8.45;
const DOORS_HIGH = 2.09;

const STEEL_BLACK = 0x1b1c1f;
const BEAM_GREY = 0x8c979c;
const PANEL = 0xe6e6e2;
const PANEL_EDGE = 0x8b8a86;
const PALE_DECK = 0xb6b9ba;
const CLAD = 0xa3a5a3;
const GRILLE = 0x7d807e;
const GLASS_DARK = 0x22262b;
const NIGHT_BLUE = 0x141d35;
const NET_GREEN = 0x105c46;
const NET_WHITE = 0xf0ece0;
const HOOP_BLUE = 0x2458b4;
const GREY_DOOR = 0x3e4246;
const MAT_BLUE = 0x1c1f8c;
const BLACK = 0x17181a;
const WHITE = 0xe8e8e4;
const STAINLESS = 0xb4b9be;
const GREEN = 0x146b3c;

/** The sound panels: from, to, and whether it's a short one, along from the drivers' left. */
type Panel = [number, number, boolean?];
const DRIVERS_PANELS: Panel[] = [[1.5, 3.5], [4.9, 6.1], [7.35, 9.35], [10.6, 11.95, true], [13.2, 15.1], [16.4, 17.7], [18.9, 20.9], [22.1, 23.5], [24.7, 26.7], [27.9, 29.2, true], [30.4, 32.4], [33.6, 34.9], [36.4, 38.4]];
const FAR_PANELS: Panel[] = [[1.6, 3.6], [5.1, 6.3], [7.6, 9.6], [10.8, 12.1, true], [13.3, 15.3], [16.5, 17.8], [19, 21], [22.3, 23.5], [24.8, 26.8], [28, 29.3, true], [30.6, 32.6], [33.8, 35.1], [36.3, 38.5]];

/** How much light the roof gets back off the floor. */
export const STOKE_GLOW = 0.41;
/** Pale decking with ribs across the hall. */
export const STOKE_ROOF = `
if (vKind > 0.75) diffuseColor.rgb *= (1.0 - 0.45 * lines(vAlong.x, 0.2, 0.09)) * (1.0 - 0.06 * lines(vAlong.y, 1.1, 0.01));
`;

export const stokeRidge = () => DECK;

export function stokeBays(width: number) {
  const n = Math.max(1, Math.round(width / BAY));
  return Array.from({ length: n + 1 }, (_, i) => (width * i) / n);
}

/** Grey painted brick; vLight.x is how much darker than the palest. */
export const STOKE_WALL = `
  vec2 p = vAlong;
  vec2 size = vec2(0.225, 0.075);
  vec2 g = p / size;
  float row = floor(g.y);
  g.x += mod(row, 2.0) * 0.5;
  vec2 id = vec2(floor(g.x), row + vWallId * 131.0);
  vec2 w = max(max(fwidth(p), vec2(1e-5)) / size, vec2(1e-4));
  vec2 halfJoint = vec2(0.0075) / size;
  float mortar = max(joint(g.x, w.x, halfJoint.x), joint(g.y, w.y, halfJoint.y));
  float h1 = blockHash(id);
  float big = texture2D(macroNoise, p / 11.0 + vWallId * 0.37).r;
  vec3 colour = vec3(0.59, 0.625, 0.61) * (0.955 + 0.05 * h1 + 0.05 * (big - 0.5)) * (1.0 - 0.05 * mortar);
#ifndef PLAIN
  vec2 c = fract(g) - 0.5;
  vec2 toEdge = (0.5 - abs(c)) * size;
  vec2 lip = (1.0 - smoothstep(vec2(0.006), vec2(0.012), toEdge)) * smoothstep(vec2(0.002), vec2(0.006), toEdge);
  blockTilt = sign(c) * lip * 0.28 * (1.0 - smoothstep(0.05, 0.3, w.y));
#endif
  colour *= 1.0 - vLight.x;
  return colour;
`;

/**
 * The courts painted on the floor: basketball in black across the whole hall, handball in blue
 * and red round it, and badminton in white. Only what's outside the carpet. bounds: the hall;
 * ahead: the way the drivers look; carpet: from, to (x, z).
 */
export function stokeLines(bounds: { minX: number; maxX: number; minZ: number; maxZ: number }, ahead: Pair, carpet: [number, number, number, number]): FloorLine[] {
  const [W, B, R, K, Y] = [0xeceeee, 0x2c50a8, 0xb02c30, 0x24262a, 0xe4d03c];
  type Mark = [number, number, number, number, number]; // from (x, y), to, and its colour
  const right: Pair = [-ahead[1], ahead[0]];
  const size: Pair = [bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ];
  const whole = Math.abs(right[0] * size[0] + right[1] * size[1]);
  const deep = Math.abs(ahead[0] * size[0] + ahead[1] * size[1]);
  const corner = [0, 1].map((i) => (i === 0 ? bounds.minX + bounds.maxX : bounds.minZ + bounds.maxZ) / 2 - (ahead[i] * deep) / 2 - (right[i] * whole) / 2);
  const plan: Mark[] = [];
  for (const [colour, ax, ay] of [[R, 1.2, 0.75], [K, 1.75, 0.95], [B, 2.3, 1.15]]) {
    // Round the hall, one inside another.
    const [bx, by] = [REAL_ACROSS - ax, REAL_LONG - ay];
    plan.push([ax, ay, bx, ay, colour], [ax, by, bx, by, colour], [ax, ay, ax, by, colour], [bx, ay, bx, by, colour]);
  }
  for (const x0 of [2.6, 11, 22.9, 31.3]) {
    // The badminton courts, across the hall.
    for (const e of [0, 0.46, 5.64, 6.1]) plan.push([x0 + e, 2.4, x0 + e, 15.8, W]);
    for (const y of [2.4, 3.16, 7.12, 11.08, 15.04, 15.8]) plan.push([x0, y, x0 + 6.1, y, W]);
  }
  for (const s of [0, 1]) {
    // Curves at each end, and the free throw lanes.
    for (const [colour, radius, from] of [[K, 6.75, 1.75], [R, 5, 1.2], [Y, 6, 1.2], [B, 7.6, 2.3]]) {
      const round = (n: number): Pair => {
        const turn = -Math.PI / 2 + (Math.PI * n) / 16;
        return [Math.abs(s * REAL_ACROSS - from - Math.cos(turn) * radius), REAL_LONG / 2 + Math.sin(turn) * radius];
      };
      for (let i = 0; i < 16; i += 1) plan.push([...round(i), ...round(i + 1), colour]);
    }
    const [near, far] = [Math.abs(s * REAL_ACROSS - 1.75), Math.abs(s * REAL_ACROSS - 7.55)];
    for (const y of [-2.45, 2.45]) plan.push([near, REAL_LONG / 2 + y, far, REAL_LONG / 2 + y, K]);
    plan.push([far, REAL_LONG / 2 - 2.45, far, REAL_LONG / 2 + 2.45, K]);
  }
  const place = (x: number, y: number): Pair => {
    const [u, v] = [(x * whole) / REAL_ACROSS, (y * deep) / REAL_LONG];
    return [corner[0] + right[0] * u + ahead[0] * v, corner[1] + right[1] * u + ahead[1] * v];
  };
  return plan.flatMap(([x0, y0, x1, y1, colour]) => offCarpet([place(x0, y0), place(x1, y1), 0.05, colour], carpet));
}

/** Everything in it, into the hall's batches. */
export function buildStokeHall(tools: ClubHallTools, gaps: Record<WallName, number>) {
  const { walls, length, width, bays, keepClear, noBoards, box, bar, disc } = tools;
  const { poly, room, frameRound, exitBox, curtain, clearBoard } = hallFittings(tools, DOORS_HIGH + 0.05);
  const { a, b, c, d } = walls;
  const { lerp, clamp } = THREE.MathUtils;
  /** Near enough the real one's size for the things that need all of it. */
  const big = width > REAL_ACROSS * 0.8 && length > REAL_LONG * 0.8;
  /** The real hall's x and y in this one. */
  const across = (x: number) => (x * width) / REAL_ACROSS;
  const out = (y: number) => (y * length) / REAL_LONG;
  /** x along from the drivers' left, up, and y out from their wall, as that wall's own. */
  const at = (x: number, up: number, y: number): Triple => [width - x, up, y];
  const roofBox = (frame: Frame, colour: number, pos: Triple, dims: Triple) => box("roof", frame, colour, pos, dims, true);
  const roofBar = (colour: number, from: Triple, to: Triple, dims: Pair, frame = c) => bar("roof", frame, colour, from, to, dims, true);

  // The shell --------------------------------------------------------------------

  /** Brickwork the length of a wall, from here to there up it, this much darker than the palest. */
  const brick = (name: WallName, long: number, low: number, high: number, darker: number) => {
    const points: Pair[] = [[0, low], [long, low], [long, high], [0, high]];
    poly("wall", walls[name], points.map(([x, y]): Triple => [x, y, 0]), [0, 0, 1], 0xffffff, false, points, [0, darker, 0, "abcd".indexOf(name)]);
  };

  /** Above the brickwork of a long wall: pale boarding with a small dark window in each bay, and black struts leaning out from the columns' heads. */
  const clerestory = (side: Frame) => {
    const high = DECK - BRICK_TOP;
    poly("roof", side, [[0, BRICK_TOP, 0], [width, BRICK_TOP, 0], [width, DECK, 0], [0, DECK, 0]], [0, 0, 1], CLAD, true);
    roofBox(side, shade(BEAM_GREY, 0.15), [width / 2, BRICK_TOP + 0.03, 0.06], [width, 0.1, 0.12]);
    for (let i = 0; i < bays.length - 1; i += 1) {
      const wide = bays[i + 1] - bays[i];
      const mid = bays[i] + wide / 2;
      roofBox(side, STEEL_BLACK, [mid, BRICK_TOP + 0.95, 0.01], [1.05, 1.3, 0.03]);
      roofBox(side, NIGHT_BLUE, [mid, BRICK_TOP + 0.95, 0.02], [0.93, 1.18, 0.03]);
      for (const [from, to] of [[0, 0.27], [1, 0.73]]) roofBar(STEEL_BLACK, [bays[i] + wide * from, BRICK_TOP + 0.15, 0.12], [bays[i] + wide * to, DECK - 0.15, 0.12], [0.12, 0.12], side);
    }
    for (const x of bays) roofBox(side, STEEL_BLACK, [clamp(x, 0.12, width - 0.12), BRICK_TOP + high / 2, 0.1], [0.22, high, 0.2]);
  };

  /** A sound panel, in sheets with thin joins. */
  const panel = (name: "a" | "c", [from, to, short]: Panel) => {
    const foot = short ? PANEL_SHORT : PANEL_FOOT;
    const u = name === "a" ? across((from + to) / 2) : width - across((from + to) / 2);
    const wide = across(to - from);
    box("matte", walls[name], PANEL_EDGE, [u, (foot + BRICK_TOP) / 2 - 0.02, 0.045], [wide + 0.02, BRICK_TOP - foot - 0.02, 0.09]);
    for (let y = foot; y < BRICK_TOP - 0.1; ) {
      const top = Math.min(y + 1.35, BRICK_TOP - 0.03);
      box("matte", walls[name], PANEL, [u, (y + top) / 2, 0.055], [wide, top - y - 0.012, 0.09]);
      y = top;
    }
  };

  const buildWalls = () => {
    const ends = Math.max(1, Math.round(length / END_BAY));
    for (const name of ["a", "b", "c", "d"] as const) {
      const side = walls[name];
      const end = name === "b" || name === "d";
      const long = end ? length : width;
      const top = end ? DECK : BRICK_TOP;
      brick(name, long, 0, BEAM[0], 0);
      brick(name, long, BEAM[0], top, end ? 0.12 : 0.38);
      if (end) box("matte", side, STEEL_BLACK, [long / 2, BRICK_TOP + 0.35, 0.02], [long, 0.07, 0.04]);
      else clerestory(side);
      for (const u of end ? Array.from({ length: ends - 1 }, (_, i) => (length * (i + 1)) / ends) : bays.slice(1, -1)) box("matte", side, STEEL_BLACK, [u, top / 2, 0.006], [0.2, top, 0.02]);
      box("matte", side, BEAM_GREY, [long / 2, (BEAM[0] + BEAM[1]) / 2, 0.07], [long, BEAM[1] - BEAM[0], 0.14]);
    }
    FAR_PANELS.forEach((p) => panel("a", p));
    DRIVERS_PANELS.forEach((p) => panel("c", p));
  };

  /** A black truss from the drivers' wall to the far one. */
  const truss = (x: number) => {
    const top = DECK - 0.3;
    for (const y of [TRUSS_FOOT, top]) roofBar(STEEL_BLACK, at(x, y, 0.05), at(x, y, length - 0.05), [0.2, 0.17]);
    const n = Math.max(2, Math.round(length / 2.27));
    const step = length / n;
    for (let i = 0; i < n; i += 1) {
      const from = step * i;
      const foot = at(x, TRUSS_FOOT, from + step / 2);
      roofBar(STEEL_BLACK, at(x, top, from), foot, [0.1, 0.1]);
      roofBar(STEEL_BLACK, foot, at(x, top, from + step), [0.1, 0.1]);
      roofBar(STEEL_BLACK, foot, at(x, top, from + step / 2), [0.07, 0.07]);
    }
    // (down to the columns' heads)
    for (const [y, to] of [[0.1, 1.1], [length - 0.1, length - 1.1]]) roofBar(STEEL_BLACK, at(x, BRICK_TOP - 0.1, y), at(x, TRUSS_FOOT, to), [0.12, 0.12]);
  };

  const lamp = (x: number, y: number) => {
    const t = c.clone().multiply(new THREE.Matrix4().makeTranslation(...at(x, LAMP_UP, y)));
    tools.lampAt(t);
    roofBox(t, WHITE, [0, 0.08, 0], [0.62, 0.12, 0.4]);
    box("glow", t, 0xfffaed, [0, 0, 0], [0.56, 0.04, 0.34], true, 5);
  };

  /** The white rails the nets run on, hung under the trusses. */
  const netRails = () => {
    const UP = 7.75;
    const [from, to] = [across(8), across(37)];
    for (const y of [out(6), out(12.1)]) {
      roofBar(WHITE, at(from, UP, y), at(to, UP, y), [0.07, 0.1]);
      for (const x of bays) if (x > from && x < to) roofBar(WHITE, at(x, UP, y), at(x, TRUSS_FOOT, y), [0.03, 0.03]);
    }
    for (const x of [22.6, 28.5]) roofBar(WHITE, at(across(x), UP, 0.15), at(across(x), UP, length - 0.15), [0.07, 0.1]);
  };

  const buildRoof = () => {
    poly("roof", c, [at(0, DECK, 0), at(width, DECK, 0), at(width, DECK, length), at(0, DECK, length)], [0, -1, 0], PALE_DECK, true, [[0, 0], [0, width], [length, width], [length, 0]], [1, 0, 0, 0]);
    for (const x of bays) truss(clamp(x, 0.3, width - 0.3));
    // Purlins along the hall, over the trusses.
    const rows = Math.max(2, Math.round(length / 2.27));
    for (let i = 1; i < rows; i += 1) roofBar(STEEL_BLACK, at(0.1, DECK - 0.1, (length * i) / rows), at(width - 0.1, DECK - 0.1, (length * i) / rows), [0.09, 0.18]);
    netRails();
    // The lamps, in four rows along the hall, each on its conduit.
    const lines = Math.max(1, Math.round(length / END_BAY));
    for (let k = 0; k < lines; k += 1) {
      const y = (length * (k + 0.5)) / lines;
      roofBar(STAINLESS, at(0.4, LAMP_UP + 0.22, y), at(width - 0.4, LAMP_UP + 0.22, y), [0.05, 0.05]);
      for (let i = 0; i < bays.length - 1; i += 1) lamp((bays[i] + bays[i + 1]) / 2, y);
    }
  };

  // What's on the walls ------------------------------------------------------------

  /** White pipes along the wall, just over the beam. */
  const pipes = (side: Frame, from: number, to: number) => {
    for (const y of [2.58, 2.74]) bar("satin", side, WHITE, [from, y, 0.12], [to, y, 0.12], [0.075, 0.075]);
    const n = Math.max(1, Math.round((to - from) / 3));
    for (let i = 0; i <= n; i += 1) box("satin", side, STAINLESS, [lerp(from + 0.1, to - 0.1, i / n), 2.65, 0.08], [0.06, 0.32, 0.12]);
  };

  /** A pair of grilles, one near the floor and one under the beam. */
  const grilles = (side: Frame, u: number) => {
    for (const y of [0.34, 1.96]) {
      box("matte", side, GRILLE, [u, y, 0.012], [1.05, 0.22, 0.024]);
      for (let i = 0; i < 4; i += 1) box("matte", side, shade(GRILLE, -0.35), [u, y - 0.075 + i * 0.05, 0.022], [0.99, 0.014, 0.01]);
    }
  };

  /** Dark grey fire doors with push bars, and a lit sign over them. */
  const fireDoors = (name: WallName, u: number, wide: number) => {
    const side = walls[name];
    if (!room(name, u, wide + 0.2, true)) return;
    frameRound(side, u, wide + 0.1, STEEL_BLACK);
    for (const s of [-1, 1]) {
      const cu = u + (s * wide) / 4;
      box("satin", side, GREY_DOOR, [cu, DOORS_HIGH / 2, 0.02], [wide / 2 - 0.02, DOORS_HIGH - 0.03, 0.03]);
      box("metal", side, STAINLESS, [cu, 1.03, 0.09], [wide / 2 - 0.14, 0.05, 0.04]);
      box("matte", side, GREEN, [cu, 1.22, 0.036], [0.34, 0.07, 0.005]);
    }
    exitBox(side, u, 2.62);
  };

  /** Black double doors with steel kick plates. slots: how wide each leaf's window is (0: none). */
  const blackDoors = (name: WallName, u: number, wide: number, slots = 0) => {
    const side = walls[name];
    if (!room(name, u, wide + 0.15, true)) return;
    frameRound(side, u, wide + 0.1, BLACK);
    for (const s of [-1, 1]) {
      const cu = u + (s * wide) / 4;
      box("satin", side, STEEL_BLACK, [cu, DOORS_HIGH / 2, 0.02], [wide / 2 - 0.012, DOORS_HIGH - 0.03, 0.03]);
      box("metal", side, STAINLESS, [cu, 0.1, 0.034], [wide / 2 - 0.03, 0.18, 0.01]);
      disc(side, STAINLESS, [u + s * 0.1, 1.05, 0.036], 0.035, 0.012, "metal");
      if (slots > 0) box("satin", side, 0x8d8a82, [cu, 1.15, 0.032], [slots, 1.45, 0.01]);
    }
  };

  /** Glazed doors in a black frame, in this many panes: the lit passage shows through one. */
  const glassDoors = (name: WallName, u: number, wide: number, panes: number) => {
    const side = walls[name];
    if (!room(name, u, wide + 0.1, true)) return;
    frameRound(side, u, wide, BLACK);
    const each = (wide - 0.1) / panes;
    for (let i = 0; i < panes; i += 1) {
      const cu = u - wide / 2 + 0.05 + each * (i + 0.5);
      box("satin", side, panes < 3 && i === 0 ? 0x9a9b96 : GLASS_DARK, [cu, DOORS_HIGH / 2, 0.012], [each, DOORS_HIGH, 0.02]);
      for (const s of [-1, 1]) box("satin", side, BLACK, [cu + s * (each / 2 - 0.03), DOORS_HIGH / 2, 0.02], [0.06, DOORS_HIGH, 0.035]);
      box("satin", side, BLACK, [cu, 0.06, 0.02], [each, 0.12, 0.035]);
    }
    box("metal", side, STAINLESS, [panes > 1 ? u - 0.02 : u + wide / 2 - 0.16, 1.05, 0.07], [0.03, 0.4, 0.03]);
  };

  /** The climbing wall: ledges and holds on the bricks of the corner bay, over a dark line. */
  const climbingWall = (side: Frame, from: number, to: number) => {
    for (const y of [2.86, 6.2]) box("matte", side, STEEL_BLACK, [(from + to) / 2, y, 0.004], [to - from, 0.025, 0.008]);
    let seed = 41;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 95; i += 1)
      box("matte", side, i % 3 ? 0x555858 : 0x333537, [lerp(from + 0.25, to - 0.2, random()), lerp(3, 7.9, random()), 0.03], [lerp(0.1, 0.24, random()), lerp(0.04, 0.09, random()), 0.06]);
    // (cracks to climb)
    for (const [part, low, high] of [[0.42, 3.4, 0.65], [0.66, 3.5, 0.6], [0.76, 3.5, 1.3], [0.93, 3.5, 1.35]]) box("matte", side, STEEL_BLACK, [lerp(from, to, part), low + high / 2, 0.012], [0.07, high, 0.024]);
  };

  /** A five-a-side goal standing against the wall, with its net. */
  const goal = (name: WallName, from: number, wide: number) => {
    const [HIGH, DEEP] = [2, 0.9];
    const side = walls[name];
    const place: Pair = [from - 0.1, from + wide + 0.1];
    noBoards[name].push(place);
    if (gaps[name] < DEEP + 0.15) return;
    keepClear[name].push(place);
    for (const u of [from, from + wide]) {
      bar("satin", side, WHITE, [u, 0, DEEP], [u, HIGH, DEEP], [0.08, 0.08]);
      bar("satin", side, WHITE, [u, 0.04, DEEP], [u, 0.04, 0.08], [0.05, 0.05]);
      bar("satin", side, WHITE, [u, HIGH, DEEP], [u, 0.04, 0.08], [0.04, 0.04]);
    }
    bar("satin", side, WHITE, [from, HIGH, DEEP], [from + wide, HIGH, DEEP], [0.08, 0.08]);
    bar("satin", side, WHITE, [from, 0.04, 0.08], [from + wide, 0.04, 0.08], [0.05, 0.05]);
    const strands = Math.round(wide / 0.16);
    for (let i = 1; i < strands; i += 1) {
      const u = from + (wide * i) / strands;
      bar("matte", side, NET_WHITE, [u, HIGH, DEEP], [u, 0.05, 0.08], [0.008, 0.008]);
    }
    for (let i = 1; i < 12; i += 1) {
      const z = lerp(0.08, DEEP, i / 12);
      bar("matte", side, NET_WHITE, [from, (HIGH * i) / 12, z], [from + wide, (HIGH * i) / 12, z], [0.008, 0.008]);
    }
  };

  /** The match hoop, swung back flat on its white rails. way: which side of the board (1: right) the frame's on. */
  const foldedHoop = (side: Frame, u: number, way: number) => {
    const Z = 0.5;
    const [LOW, HIGH] = [3.2, 5.6];
    const inside = (x: number) => clamp(x, 0.2, length - 0.2);
    for (const y of [LOW, HIGH]) bar("satin", side, WHITE, [inside(u - way * 1.8), y, 0.08], [inside(u + way * 6.2), y, 0.08], [0.1, 0.12]);
    for (const [s, top] of [[2.7, 0.2], [3.9, 0.8]]) {
      const x = u + way * s;
      box("satin", side, WHITE, [x, (LOW + HIGH) / 2, 0.17], [0.08, HIGH - LOW, 0.08]);
      bar("satin", side, WHITE, [x, HIGH - 0.05, 0.2], [u + way * top, 3.75, Z - 0.04], [0.06, 0.06]);
      bar("satin", side, WHITE, [x, 3.85, 0.2], [u + way * 0.6, 3.75, Z - 0.04], [0.05, 0.05]);
    }
    clearBoard(side, u, Z);
    // (its blue pads)
    for (const s of [-1, 1]) box("satin", side, HOOP_BLUE, [u + s * 0.9, 3.05, Z + 0.01], [0.09, 0.36, 0.08]);
    box("satin", side, HOOP_BLUE, [u, 2.89, Z + 0.01], [1.88, 0.09, 0.08]);
  };

  /** Netting hung in loops from a rail high up, gathered at each hanger and falling to the mat. */
  const cricketNets = (side: Frame, from: number, to: number) => {
    const [HIGH, DROP, OUT] = [6.7, 0.95, 0.55];
    bar("satin", side, WHITE, [from, HIGH + 0.12, OUT], [to, HIGH + 0.12, OUT], [0.06, 0.08]);
    const loops = Math.max(1, Math.round((to - from) / 2.7));
    const wide = (to - from) / loops;
    for (let i = 0; i <= loops; i += 1) {
      const u = from + wide * i;
      curtain(side, Math.max(u - 0.22, from - 0.05), Math.min(u + 0.22, to), 1.8, HIGH, OUT, NET_WHITE, 0.92);
    }
    const hung = (s: number) => HIGH - DROP * 4 * s * (1 - s);
    for (let i = 0; i < loops; i += 1) {
      const u = from + wide * i;
      for (let k = 0; k < 12; k += 1) bar("matte", side, NET_WHITE, [u + (wide * k) / 12, hung(k / 12) - 0.06, OUT], [u + (wide * (k + 1)) / 12, hung((k + 1) / 12) - 0.06, OUT], [0.12, 0.4]);
      // The thin net below: you can see the wall through it.
      for (let k = 1; k < 24; k += 1) bar("matte", side, NET_WHITE, [u + (wide * k) / 24, 1.8, OUT - 0.05], [u + (wide * k) / 24, hung(k / 24), OUT - 0.05], [0.022, 0.01]);
    }
  };

  /** The far wall: two pairs of fire doors. */
  const buildWallA = () => {
    for (const x of [8, 31.5]) fireDoors("a", across(x), 1.72);
  };

  /** The end on the drivers' right: the climbing wall, a goal, the hoop folded back on its rails, and black doors in the corner by the drivers. */
  const buildWallB = () => {
    if (!big) return;
    climbingWall(b, 0.35, out(4.42));
    goal("b", out(0.35), 2.9);
    foldedHoop(b, out(11.2), -1);
    for (const u of [5.7, 12.3]) grilles(b, out(u));
    pipes(b, out(6.6), length - 0.2);
    blackDoors("b", out(15.9), 1.85);
    exitBox(b, out(15.9), 2.33);
  };

  /** Behind the drivers: glazed doors, a store's black ones, the pipes along the beam, and the green net gathered up beside the rostrum. */
  const buildWallC = () => {
    const u = (x: number) => width - across(x);
    for (const [x, wide, panes] of [[2.6, 2.6, 3], [8.3, 1, 1], [14, 1.1, 1], [19.6, 1.15, 1], [25.65, 1.95, 2]]) glassDoors("c", u(x), wide, panes);
    blackDoors("c", u(31.4), 2);
    if (!big) return;
    for (const x of [27.8, 29.35]) grilles(c, u(x));
    pipes(c, 0.3, width - 0.3);
    const net = u(22.4);
    curtain(c, net - 0.3, net + 0.3, 2.5, 7.7, 0.3, NET_GREEN, 0.85);
    curtain(c, net - 0.36, net + 0.36, 1.05, 2.5, 0.28, shade(NET_GREEN, -0.15), 0.8);
  };

  /** The pit end: two pairs of black doors, the other hoop, and the white cricket nets looped up over a long blue mat. */
  const buildWallD = () => {
    blackDoors("d", out(3.5), 1.4, 0.11);
    blackDoors("d", out(6.3), 1.62);
    if (!big) return;
    foldedHoop(d, out(7.2), 1);
    grilles(d, out(9.75));
    const [from, to] = [out(9.9), length - 0.25];
    curtain(d, from, to, 0.85, 1.75, 0.32, shade(MAT_BLUE, -0.1), 0.8);
    box("satin", d, STAINLESS, [(from + to) / 2, 1.78, 0.32], [to - from, 0.03, 0.03]);
    noBoards.d.push([from, to]);
    cricketNets(d, from, to);
  };

  buildWalls();
  buildRoof();
  buildWallA();
  buildWallB();
  buildWallC();
  buildWallD();
}
