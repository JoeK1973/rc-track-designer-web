// The sports hall at Crewe that the LMP Nationals and Mini Masters are run in, worked out
// from Jon's photos: brown brick over a blue-grey painted band, a blue sports floor, white
// lattice trusses under dark ribbed decking, pale panels sloping up to it from the two long
// walls, and a spectators' balcony across the end on the drivers' left. The pits are behind
// the drivers. scripts/crewe_hall.gd in the Godot game is the same thing: keep them so.
//
// The trusses go from the drivers' wall to the far one. Places here are mostly given as x
// along from the drivers' left and y out from their wall (see `at`), in the real hall's
// metres; other sizes stretch the shell, and leave out what no longer fits. The makers'
// banners in the photos are left out.

import * as THREE from "three";
import type { ClubHallTools, Frame, Pair, Triple, WallName } from "./clubHall";
import type { Rolls } from "./fodHall";
import { offCarpet, type FloorLine } from "./floorLines";
import { hallFittings, shade } from "./hallFittings";

/** The real hall: from the drivers' wall to the far one, and across (m). */
const REAL_LONG = 24.45;
const REAL_ACROSS = 34.05;
const WALL_HEAD = 6.35;
/** Where the sloping side panels meet the decking: this far in from the long walls, and this high. */
const SHOULDER: Pair = [2, 8];
const DECK_TOP = 8.4;
const TRUSS_STEP = 4.86;
const CHORD = 6.5;
const DADO = 2.05;
const LINE_AT = 0.87;
/** The balcony: the top of its front, its floor, how far it goes back, and where along the end wall it is (from the drivers' wall). */
const BALCONY_SILL = 3.85;
const BALCONY_FLOOR = 3.3;
const BALCONY_DEEP = 3.2;
const BALCONY_SPAN: Pair = [0.8, 22.9];
const DOOR_HEAD = 2.1;

const TRUSS_WHITE = 0xddd6c4;
const DECKING = 0x35373a;
const SIDE_PANELS = 0xd0d3d4;
const DARK_JOINT = 0x3a2f28;
const PALE_LINE = 0xc4ccc6;
const MAT_BLUE = 0x1c1f8c;
const NET_GREEN = 0x0d5a42;
const RIM_ORANGE = 0xe04a2c;
const GREY_DOOR = 0x3e4246;
const DARK_RAIL = 0x4a4e52;
const PALE_OAK = 0xc88f4a;
const CLUB_BLUE = 0x1a469c;
const SILVER = 0xc6c8c8;
const BLACK = 0x17181a;
const WHITE = 0xe8e8e4;
const PLASTIC = 0xd9d6ca;
const STAINLESS = 0xb4b9be;
const RED = 0xb82226;
const GREEN = 0x146b3c;

/** Black, in 2 m rolls along the hall from the drivers' edge, with grey tape. */
export const CREWE_ROLLS: Rolls = { wide: 2, shades: 0.05, tape: [0.13, 0.135, 0.14] };
/** The floor: smooth blue vinyl. */
export const CREWE_FLOOR: Triple = [0.061, 0.347, 0.645];
/** How much light the roof gets back off the floor. */
export const CREWE_GLOW = 0.42;
/** Dark decking with deep ribs along the hall. */
export const CREWE_ROOF = `
if (vKind > 0.75) diffuseColor.rgb *= (1.0 - 0.5 * lines(vAlong.x, 0.2, 0.1)) * (1.0 - 0.06 * lines(vAlong.y, 1.1, 0.01));
`;

export const creweRidge = () => DECK_TOP;

export function creweBays(width: number) {
  const n = Math.max(1, Math.round(width / TRUSS_STEP));
  return Array.from({ length: n + 1 }, (_, i) => (width * i) / n);
}

/** Brown brick over a blue-grey painted band; vLight.x is how much in shadow. */
export const CREWE_WALL = `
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
#ifdef PLAIN
  float h2 = fract(h1 * 57.31);
  float h3 = fract(h1 * 131.7);
  float mid = 0.5;
#else
  float h2 = blockHash(id + 17.3);
  float h3 = blockHash(id + 41.9);
  float mid = textureGrad(macroNoise, p / 1.3 + vec2(0.37, 0.71) + h1, dFdx(p) / 1.3, dFdy(p) / 1.3).r;
#endif
  vec3 brick = mix(vec3(0.225, 0.165, 0.108), vec3(0.400, 0.305, 0.195), clamp(h1 * 0.75 + (big - 0.5) * 0.9 + 0.08, 0.0, 1.0));
  brick = mix(brick, vec3(0.265, 0.212, 0.130), h2 * 0.5);
  brick = mix(brick, vec3(0.330, 0.195, 0.120), step(0.965, h3) * 0.5); // the odd reddish one
  brick *= 0.84 + 0.22 * mid;
  brick = mix(brick, vec3(0.62, 0.55, 0.43), mortar) * vec3(0.88, 0.71, 0.69);
  vec3 band = vec3(0.185, 0.245, 0.36) * (0.955 + 0.05 * h1 + 0.05 * (big - 0.5)) * (1.0 - 0.07 * mortar);
  vec3 colour = mix(band, brick, step(${DADO.toFixed(2)}, p.y));
  // This sim's tone mapping keeps colours stronger than the game's does.
  colour = mix(vec3(dot(colour, vec3(0.2126, 0.7152, 0.0722))), colour, 0.9);
#ifndef PLAIN
  vec2 c = fract(g) - 0.5;
  vec2 toEdge = (0.5 - abs(c)) * size;
  vec2 lip = (1.0 - smoothstep(vec2(0.006), vec2(0.012), toEdge)) * smoothstep(vec2(0.002), vec2(0.006), toEdge);
  blockTilt = sign(c) * lip * 0.4 * (1.0 - smoothstep(0.05, 0.3, w.y));
#endif
  colour *= 1.0 - vLight.x;
  return colour;
`;

// What's written, drawn on one picture: 200 dots to the metre ---------------------

const DOTS = 200;
const SHEET_WIDE = 512;
const SHEET_HIGH = 256;
/** Where each is on it: x, y, wide, high (dots). */
const CELLS: Record<string, [number, number, number, number]> = { score: [4, 4, 320, 220], "5": [360, 60, 40, 60] };

/** The scoreboard, telling the time in red, and the number of a goal. */
export function creweSigns(anisotropy: number) {
  const element = document.createElement("canvas");
  element.width = SHEET_WIDE;
  element.height = SHEET_HIGH;
  const ctx = element.getContext("2d")!;
  const css = (colour: number) => `#${colour.toString(16).padStart(6, "0")}`;
  ctx.textAlign = "center";
  /** Capitals this high (m) with their middle at x, y (dots). */
  const write = (text: string, x: number, y: number, high: number, colour: number) => {
    ctx.fillStyle = css(colour);
    ctx.font = `bold ${(high * DOTS) / 0.72}px "Arial Narrow", Arial, Helvetica, sans-serif`;
    ctx.fillText(text, x, y + (high * DOTS) / 2);
  };
  const [x, y, w, h] = CELLS.score;
  ctx.fillStyle = css(BLACK);
  ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
  const [cx, cy] = [x + w / 2, y + h / 2];
  write("18:12", cx + 0.05 * DOTS, cy, 0.22, 0xff3050);
  for (const [u, v, text] of [[-0.45, 0.35, "188"], [0.35, 0.35, "8-8"], [-0.45, -0.36, "8"], [0.45, -0.36, "8"]] as const) write(text, cx + u * DOTS, cy - v * DOTS, 0.14, 0x3a3c40);
  const [fx, fy, fw, fh] = CELLS["5"];
  ctx.fillStyle = "#313c4f"; // (as the band it's painted on)
  ctx.fillRect(fx - 3, fy - 3, fw + 6, fh + 6);
  write("5", fx + fw / 2, fy + fh / 2, 0.24, WHITE);
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

/**
 * The courts painted on the floor: badminton in white, three across the hall and two along it,
 * inside a red, black and white one, with yellow round each end. Only what's outside the
 * carpet. bounds: the hall; ahead: the way the drivers look; carpet: from, to (x, z).
 */
export function creweLines(bounds: { minX: number; maxX: number; minZ: number; maxZ: number }, ahead: Pair, carpet: [number, number, number, number]): FloorLine[] {
  const LONG = 13.4;
  const WIDE = 6.1;
  const [WHITE_PAINT, RED_PAINT, BLACK_PAINT, YELLOW_PAINT] = [0xecf1f4, 0xd83434, 0x1c2028, 0xe6d830];
  type Mark = [Pair, Pair, number, number];
  const right: Pair = [-ahead[1], ahead[0]];
  const size: Pair = [bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ];
  const whole = Math.abs(right[0] * size[0] + right[1] * size[1]);
  const deep = Math.abs(ahead[0] * size[0] + ahead[1] * size[1]);
  const corner = [0, 1].map((i) => (i === 0 ? bounds.minX + bounds.maxX : bounds.minZ + bounds.maxZ) / 2 - (ahead[i] * deep) / 2 - (right[i] * whole) / 2);
  const plan: Mark[] = [];
  for (const x0 of [3, REAL_ACROSS - 3 - LONG])
    for (const y0 of [1.35, 9.18, 17]) {
      for (const e of [0, 0.46, WIDE - 0.46, WIDE]) plan.push([[x0, y0 + e], [x0 + LONG, y0 + e], 0.04, WHITE_PAINT]);
      for (const e of [0, 0.76, 4.72, LONG - 4.72, LONG - 0.76, LONG]) plan.push([[x0 + e, y0], [x0 + e, y0 + WIDE], 0.04, WHITE_PAINT]);
    }
  for (const [off, colour] of [[0, RED_PAINT], [-0.06, WHITE_PAINT], [0.06, BLACK_PAINT]]) {
    const [ax, ay, bx, by] = [1.5 + off, 4.2 + off, REAL_ACROSS - 1.5 - off, REAL_LONG - 4.2 - off];
    const round: Pair[] = [[ax, ay], [bx, ay], [bx, by], [ax, by], [ax, ay]];
    for (let i = 0; i < 4; i += 1) plan.push([round[i], round[i + 1], 0.05, colour]);
  }
  const bend: Pair[] = [[1.5, 8.6], [4.67, 8.12], [6.31, 5.98], [8.6, 4.6], [11.98, 3.8], [17.03, 3.8]];
  for (let i = 0; i < bend.length - 1; i += 1)
    for (const flipX of [false, true])
      for (const flipY of [false, true]) {
        const [p, q] = [bend[i], bend[i + 1]].map(([x, y]): Pair => [flipX ? REAL_ACROSS - x : x, flipY ? REAL_LONG - y : y]);
        plan.push([p, q, 0.06, YELLOW_PAINT]);
      }
  const place = ([x, y]: Pair): Pair => {
    const [u, v] = [(x * whole) / REAL_ACROSS, (y * deep) / REAL_LONG];
    return [corner[0] + right[0] * u + ahead[0] * v, corner[1] + right[1] * u + ahead[1] * v];
  };
  return plan.flatMap(([p, q, wide, colour]) => offCarpet([place(p), place(q), wide, colour], carpet));
}

type Hole = { u0: number; u1: number; y0: number; y1: number };

/** Everything in it, into the hall's batches. */
export function buildCreweHall(tools: ClubHallTools, gaps: Record<WallName, number>) {
  const { walls, length, width, bays, noBoards, add, box, bar, disc, shapes } = tools;
  const { taken, poly, room, frameRound, exitBox, curtain } = hallFittings(tools, DOOR_HEAD);
  const { a, b, c, d } = walls;
  /** How far in the side panels come. */
  const inset = Math.min(SHOULDER[0], length * 0.15);
  const mid = length / 2;
  /** Near enough the real one's size for the things that need all of it. */
  const big = width > REAL_ACROSS * 0.8 && length > REAL_LONG * 0.8;
  /** The real hall's x and y in this one. */
  const across = (x: number) => (x * width) / REAL_ACROSS;
  const out = (y: number) => (y * length) / REAL_LONG;
  /** x along from the drivers' left, up, and y out from their wall, as that wall's own. */
  const at = (x: number, up: number, y: number): Triple => [width - x, up, y];
  /** The roof's underside, this far out from the drivers' wall: up the side panels, then nearly level. */
  const roofOver = (deep: number) => {
    const edge = THREE.MathUtils.clamp(Math.min(deep, length - deep), 0, mid);
    if (edge < inset) return THREE.MathUtils.lerp(WALL_HEAD, SHOULDER[1], edge / inset);
    return THREE.MathUtils.lerp(SHOULDER[1], DECK_TOP, (edge - inset) / Math.max(0.01, mid - inset));
  };
  const roofBox = (frame: Frame, colour: number, pos: Triple, dims: Triple) => box("roof", frame, colour, pos, dims, true);
  const roofBar = (colour: number, from: Triple, to: Triple, dims: Pair, frame = c) => bar("roof", frame, colour, from, to, dims, true);
  const moved = (frame: Frame, [x, y, z]: Triple) => frame.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z));

  // The shell --------------------------------------------------------------------

  const brick = (side: Frame, points: Pair[], id: number) => poly("wall", side, points.map(([x, y]): Triple => [x, y, 0]), [0, 0, 1], 0xffffff, false, points, [0, 0, 0, id]);

  /** The spectators' balcony: a room behind the end wall, open above its front, with a rail along it. */
  const balcony = ({ u0: from, u1: to }: Hole) => {
    const long = to - from;
    const back = -BALCONY_DEEP;
    const tall = WALL_HEAD - BALCONY_FLOOR;
    poly("matte", d, [[from, BALCONY_FLOOR, 0], [to, BALCONY_FLOOR, 0], [to, BALCONY_FLOOR, back], [from, BALCONY_FLOOR, back]], [0, 1, 0], 0x3c4048);
    poly("matte", d, [[from, WALL_HEAD, 0], [to, WALL_HEAD, 0], [to, WALL_HEAD, back], [from, WALL_HEAD, back]], [0, -1, 0], 0x8e8f8c);
    poly("wall", d, [[from, BALCONY_FLOOR, back], [to, BALCONY_FLOOR, back], [to, WALL_HEAD, back], [from, WALL_HEAD, back]], [0, 0, 1], 0xffffff, false,
      [[from, BALCONY_FLOOR], [to, BALCONY_FLOOR], [to, WALL_HEAD], [from, WALL_HEAD]], [0, 0.45, 0, 3]);
    for (const [u, facing] of [[from, 1], [to, -1]])
      poly("wall", d, [[u, BALCONY_FLOOR, 0], [u, BALCONY_FLOOR, back], [u, WALL_HEAD, back], [u, WALL_HEAD, 0]], [facing, 0, 0], 0xffffff, false,
        [[u, BALCONY_FLOOR], [u + BALCONY_DEEP, BALCONY_FLOOR], [u + BALCONY_DEEP, WALL_HEAD], [u, WALL_HEAD]], [0, 0.35, 0, 3]);
    // Its front: a pale coping, and a dark rail with posts.
    box("matte", d, 0xcfcabe, [(from + to) / 2, BALCONY_SILL, -0.13], [long, 0.08, 0.34]);
    for (const y of [BALCONY_SILL + 0.27, BALCONY_SILL + 0.5]) bar("satin", d, DARK_RAIL, [from, y, -0.12], [to, y, -0.12], [0.05, 0.05]);
    const posts = Math.max(2, Math.round(long / 1.8));
    for (let i = 0; i <= posts; i += 1) box("satin", d, DARK_RAIL, [THREE.MathUtils.lerp(from + 0.05, to - 0.05, i / posts), BALCONY_SILL + 0.25, -0.12], [0.05, 0.5, 0.05]);
    // A door at the back, columns up to the roof, and a few lights.
    box("satin", d, 0x523624, [to - 2.6, BALCONY_FLOOR + 1, back + 0.03], [0.9, 2, 0.05]);
    for (const part of [0, 0.34, 0.67, 1]) box("satin", d, TRUSS_WHITE, [THREE.MathUtils.lerp(from + 0.12, to - 0.12, part), BALCONY_FLOOR + tall / 2, -0.42], [0.2, tall, 0.2]);
    for (let i = 0; i < 4; i += 1) box("glow", d, 0xfff7e6, [THREE.MathUtils.lerp(from, to, (i + 0.5) / 4), WALL_HEAD - 0.03, back * 0.55], [1.2, 0.03, 0.14], false, 1.6);
  };

  const buildWalls = () => {
    const open: Hole | null = big ? { u0: out(BALCONY_SPAN[0]), u1: out(BALCONY_SPAN[1]), y0: BALCONY_SILL, y1: WALL_HEAD } : null;
    (["a", "b", "c", "d"] as const).forEach((name, id) => {
      const side = walls[name];
      const long = name === "a" || name === "c" ? width : length;
      const hole = name === "d" ? open : null;
      // In cells whose corners all meet, so that nothing shows between them.
      const cells = [0, ...(hole ? [hole.u0, hole.u1] : []), long];
      const up = [0, ...(hole ? [hole.y0] : []), WALL_HEAD];
      for (let i = 0; i < cells.length - 1; i += 1)
        for (let n = 0; n < up.length - 1; n += 1) {
          if (hole && i === 1 && n === 1) continue;
          brick(side, [[cells[i], up[n]], [cells[i + 1], up[n]], [cells[i + 1], up[n + 1]], [cells[i], up[n + 1]]], id);
        }
      if (name === "b" || name === "d") brick(side, [[0, WALL_HEAD], [length, WALL_HEAD], [length - inset, SHOULDER[1]], [mid, DECK_TOP], [inset, SHOULDER[1]]], id);
      box("matte", side, 0x8a5c36, [long / 2, 0.035, 0.012], [long, 0.07, 0.024]); // beading round the floor
      box("matte", side, PALE_LINE, [long / 2, LINE_AT, 0.002], [long, 0.055, 0.004]);
    });
    // The dark joints up the brickwork.
    for (const [side, u] of [[a, across(17.8)], [c, width - across(17.8)], [b, length - out(17.75)], [b, length - out(6.9)]] as const) box("matte", side, DARK_JOINT, [u, WALL_HEAD / 2, 0.002], [0.022, WALL_HEAD, 0.005]);
    if (open) balcony(open);
  };

  /** A white truss from the drivers' wall to the far one. */
  const lattice = (x: number) => {
    const chord: Pair = [0.18, 0.2];
    const under = 0.16;
    roofBar(TRUSS_WHITE, at(x, CHORD, 0.05), at(x, CHORD, length - 0.05), chord);
    const tops = [0.05, inset, mid, length - inset, length - 0.05];
    for (let i = 0; i < tops.length - 1; i += 1) roofBar(TRUSS_WHITE, at(x, roofOver(tops[i]) - under, tops[i]), at(x, roofOver(tops[i + 1]) - under, tops[i + 1]), chord);
    // Its lacing: down from the top to the middle of each length of the bottom, and up again.
    const run = length - 2 * inset;
    const n = Math.max(1, Math.round(run / 2.9));
    const step = run / n;
    for (let i = 0; i < n; i += 1) {
      const y = inset + step * i;
      const foot = at(x, CHORD, y + step / 2);
      for (const top of [y, y + step]) roofBar(TRUSS_WHITE, at(x, roofOver(top) - under, top), foot, [0.1, 0.12]);
      roofBox(c, TRUSS_WHITE, [foot[0], foot[1] + 0.08, foot[2]], [0.03, 0.3, 0.5]);
    }
    for (const y of [inset, length - inset]) roofBar(TRUSS_WHITE, at(x, SHOULDER[1] - under, y), at(x, CHORD, y < mid ? 0.4 : length - 0.4), [0.1, 0.12]);
  };

  /** The curtain rails hung under the trusses along the hall, the dividing net's across it, and the loudspeakers. */
  const rails = () => {
    for (const part of [0.2, 0.5, 0.8]) {
      const y = length * part;
      roofBar(SILVER, at(0.1, CHORD - 0.34, y), at(width - 0.1, CHORD - 0.34, y), [0.07, 0.1]);
      for (const x of bays.slice(1, -1)) roofBar(SILVER, at(x, CHORD - 0.3, y), at(x, CHORD, y), [0.04, 0.04]);
    }
    if (!big) return;
    roofBar(SILVER, at(across(17), CHORD - 0.26, 0.2), at(across(17), CHORD - 0.26, length - 0.2), [0.06, 0.08]);
    for (const [x, y] of [[13.4, 9.9], [13.4, 14.4], [15.2, 9.9], [15.2, 14.4]]) {
      roofBox(c, BLACK, at(across(x), CHORD - 0.52, out(y)), [0.55, 0.36, 0.42]);
      roofBar(BLACK, at(across(x), CHORD - 0.35, out(y)), at(across(x), CHORD, out(y)), [0.05, 0.05]);
    }
    // A flue up through the decking.
    roofBox(c, STAINLESS, at(across(8.6), DECK_TOP - 0.45, mid), [0.3, 0.8, 0.3]);
    roofBox(c, STAINLESS, at(across(8.6), DECK_TOP - 0.85, mid), [0.5, 0.05, 0.5]);
  };

  /** A white fitting with two bright strips, hung below the decking. */
  const twinLamp = (x: number, y: number) => {
    const t = moved(c, at(x, roofOver(y) - 0.6, y));
    tools.lampAt(t);
    roofBox(t, WHITE, [0, 0.05, 0], [1.25, 0.08, 0.34]);
    for (const z of [-0.09, 0.09]) box("glow", t, 0xfffcf5, [0, 0, z], [1.18, 0.03, 0.12], true, 5);
    for (const s of [-0.5, 0.5]) roofBar(WHITE, [s, 0.08, 0], [s, 0.58, 0], [0.02, 0.02], t);
  };

  const buildRoof = () => {
    for (const s of [1, -1]) {
      const put = (x: number, y: number): Triple => at(x, roofOver(y), s > 0 ? y : length - y);
      // The pale panels up from the long wall, then the decking, its ribs along the hall.
      for (const [y0, y1, paint, kind] of [[0, inset, SIDE_PANELS, 0], [inset, mid, DECKING, 1]])
        poly("roof", c, [put(0, y0), put(width, y0), put(width, y1), put(0, y1)], [0, y0 - y1, (roofOver(y1) - roofOver(y0)) * s], paint, true, [[y0, 0], [y0, width], [y1, width], [y1, 0]], [kind, 0, 0, 0]);
      // A pipe along the top of each long wall.
      const y = s > 0 ? 0.14 : length - 0.14;
      roofBar(PLASTIC, at(0, WALL_HEAD - 0.16, y), at(width, WALL_HEAD - 0.16, y), [0.09, 0.09]);
    }
    bays.slice(1, -1).forEach(lattice);
    rails();
    // The lamps, in rows of four between the trusses.
    for (let i = 0; i < bays.length - 1; i += 1) for (const off of [-6, -2, 2, 6]) if (Math.abs(off) < mid - inset - 0.5) twinLamp((bays[i] + bays[i + 1]) / 2, mid + off);
  };

  // What's on the walls ------------------------------------------------------------

  /** One of the drawn pictures. */
  const sign = (side: Frame, name: string, u: number, y: number, z: number) => {
    const [px, py, w, h] = CELLS[name];
    const [hw, hh] = [w / DOTS / 2, h / DOTS / 2];
    const uv = (x: number, down: number): Pair => [(px + w * x) / SHEET_WIDE, 1 - (py + h * down) / SHEET_HIGH];
    poly("sign", side, [[u - hw, y - hh, z], [u + hw, y - hh, z], [u + hw, y + hh, z], [u - hw, y + hh, z]], [0, 0, 1], 0xffffff, false, [uv(0, 1), uv(1, 1), uv(1, 0), uv(0, 0)]);
  };

  /** A ring and its net, held out by its bracket: x, y, z is the middle of the ring. */
  const ring = (side: Frame, [x, y, z]: Triple, bracket: number) => {
    const RIM = 0.228;
    const SIDES = 18;
    const STRANDS = 10;
    const RADII = [RIM, 0.19, 0.155, 0.135, 0.14];
    const ROWS = 4;
    const round = (angle: number, radius: number, down = 0): Triple => [x + Math.cos(angle) * radius, y - down, z + Math.sin(angle) * radius];
    box("satin", side, RIM_ORANGE, [x, y - 0.01, z - RIM - bracket / 2], [0.16, 0.06, bracket]);
    for (let i = 0; i < SIDES; i += 1) bar("satin", side, RIM_ORANGE, round((Math.PI * 2 * i) / SIDES, RIM), round((Math.PI * 2 * (i + 1)) / SIDES, RIM), [0.02, 0.02]);
    for (let k = 0; k < ROWS; k += 1)
      for (let i = 0; i < STRANDS; i += 1)
        for (const turn of [-0.5, 0.5]) {
          const from = (Math.PI * 2 * (i + 0.5 * (k % 2))) / STRANDS;
          bar("matte", side, WHITE, round(from, RADII[k], (0.42 * k) / ROWS), round(from + (turn * Math.PI * 2) / STRANDS, RADII[k + 1], (0.42 * (k + 1)) / ROWS), [0.008, 0.008]);
        }
  };

  /** A white backboard with a black edge and target, its middle at u, standing z off the wall. */
  const backboard = (side: Frame, u: number, low: number, [w, h]: Pair, z: number) => {
    const y = low + h / 2;
    box("satin", side, BLACK, [u, y, z - 0.012], [w + 0.05, h + 0.05, 0.02]);
    box("satin", side, WHITE, [u, y, z], [w - 0.05, h - 0.05, 0.02]);
    for (const s of [-1, 1]) box("satin", side, BLACK, [u + s * 0.28, low + 0.37, z + 0.004], [0.05, 0.45, 0.02]);
    for (const up of [0.17, 0.57]) box("satin", side, BLACK, [u, low + up, z + 0.004], [0.61, 0.05, 0.02]);
    ring(side, [u, 3.05, z + 0.38], 0.15);
  };

  /** The practice hoops, close to the wall. */
  const smallHoop = (side: Frame, u: number) => {
    if (u < 0.8 || u > width - 0.8) return;
    for (const s of [-1, 1]) box("satin", side, WHITE, [u + s * 0.25, 3.3, 0.16], [0.05, 0.5, 0.32]);
    backboard(side, u, 2.88, [1.2, 0.9], 0.33);
  };

  /** The match hoops, folded back beside their white frames. way: which side of the board (1: right) the frame's on. */
  const bigHoop = (side: Frame, u: number, way: number) => {
    const Z = 0.75;
    if (u < 3.2 || u > width - 3.2) return;
    const far = u + way * 2.7;
    for (const x of [u + way * 1.3, far]) {
      box("satin", side, WHITE, [x, 3.75, 0.05], [0.09, 1.6, 0.09]);
      bar("satin", side, WHITE, [x, 4.45, 0.08], [u + way * 0.4, 3.75, Z - 0.05], [0.06, 0.06]);
    }
    for (const y of [3.05, 3.15]) bar("satin", side, WHITE, [far, y, 0.1], [u + way * 0.4, y, Z - 0.05], [0.06, 0.06]);
    backboard(side, u, 2.9, [1.8, 1.05], Z);
  };

  /** A clear backboard in a white frame, its middle at u. */
  const clearBoard = (side: Frame, u: number, z: number) => {
    const [W, LOW, HIGH] = [1.8, 2.9, 3.95];
    const y = (LOW + HIGH) / 2;
    box("clear", side, 0xd9e6f2, [u, y, z], [W, HIGH - LOW, 0.01]);
    for (const s of [-1, 1]) {
      box("satin", side, WHITE, [u + (s * W) / 2, y, z], [0.05, HIGH - LOW, 0.05]);
      box("satin", side, WHITE, [u, y + (s * (HIGH - LOW)) / 2, z], [W + 0.05, 0.05, 0.05]);
      box("satin", side, WHITE, [u + s * 0.28, LOW + 0.37, z], [0.05, 0.45, 0.02]);
    }
    for (const up of [0.17, 0.57]) box("satin", side, WHITE, [u, LOW + up, z], [0.61, 0.05, 0.02]);
    ring(side, [u, 3.05, z + 0.38], 0.15);
  };

  /** The end hoop swung back along the wall, on a tall frame that goes up to the roof. */
  const swungHoop = (side: Frame, u: number) => {
    const Z = 0.45;
    for (const x of [3.05, 4.35]) {
      box("satin", side, WHITE, [u + x, 4.6, 0.06], [0.08, 3, 0.08]);
      bar("satin", side, WHITE, [u + x, 6, 0.1], [u + (x < 4 ? 0.3 : 0.9), 3.9, Z], [0.06, 0.06]);
    }
    for (const y of [3.05, 3.2]) bar("satin", side, WHITE, [u + 4.35, y, 0.1], [u + 0.8, y, Z], [0.06, 0.06]);
    clearBoard(side, u, Z);
  };

  /** The other end's, held out over the floor on braced arms from the front of the balcony. */
  const heldOutHoop = (side: Frame, u: number, z: number) => {
    for (const s of [-0.65, 0.65]) {
      for (const y of [3.05, 3.7]) bar("satin", side, WHITE, [u + s, y, 0], [u + s, y, z - 0.03], [0.07, 0.07]);
      for (let k = 0; k < 3; k += 1) bar("satin", side, WHITE, [u + s, k % 2 === 0 ? 3.05 : 3.7, (z * k) / 3], [u + s, k % 2 === 0 ? 3.7 : 3.05, (z * (k + 1)) / 3], [0.045, 0.045]);
      bar("satin", side, STAINLESS, [u + s, 3.95, z], [u + s, WALL_HEAD, 0.1], [0.012, 0.012]);
    }
    bar("satin", side, WHITE, [u - 0.65, 3.7, z * 0.5], [u + 0.65, 3.7, z * 0.5], [0.06, 0.06]);
    clearBoard(side, u, z);
  };

  /** A five-a-side goal folded flat against the wall. */
  const foldedGoal = (side: Frame, u: number, wide: number) => {
    const [LOW, HIGH] = [0.86, 2.1];
    for (const s of [-1, 1]) {
      const edge = u + (s * wide) / 2;
      box("satin", side, WHITE, [edge, (LOW + HIGH) / 2, 0.09], [0.07, HIGH - LOW, 0.07]);
      bar("satin", side, WHITE, [edge - s * 0.12, HIGH - 0.2, 0.09], [edge - s * 1.15, LOW + 0.05, 0.09], [0.05, 0.05]);
      box("satin", side, BLACK, [edge - s * 0.3, HIGH - 0.1, 0.05], [0.12, 0.06, 0.1]);
    }
    for (const y of [LOW, HIGH]) box("satin", side, WHITE, [u, y, 0.09], [wide, 0.07, 0.07]);
  };

  /** A rack of eight coloured balls, high up in its own black box. */
  const ballRack = (side: Frame, u: number) => {
    const [LONG, Y] = [2.1, 4.85];
    if (u < LONG / 2 || u > width - LONG / 2) return;
    box("satin", side, BLACK, [u, Y, 0.03], [LONG, 0.34, 0.06]);
    for (const y of [-0.17, 0.17]) box("satin", side, 0x2c352e, [u, Y + y, 0.18], [LONG, 0.03, 0.34]);
    box("satin", side, WHITE, [u, Y + 0.3, 0.1], [LONG, 0.04, 0.06]);
    [WHITE, 0xe6c028, 0x2448b0, 0x1c7a44, 0xd8a820, 0xb02a28, 0x263c9c, 0xa82828].forEach((colour, i) =>
      add("satin", side.clone().multiply(new THREE.Matrix4().makeScale(0.1, 0.1, 0.1).setPosition(u + ((i - 3.5) * LONG) / 8, Y - 0.05, 0.2)), shapes.ball, colour, false)
    );
    for (let i = 0; i <= 8; i += 1) box("satin", side, BLACK, [u + ((i - 4) * LONG) / 8, Y, 0.18], [0.015, 0.33, 0.33]);
  };

  /** A round heater in a wire cage, up under the roof. */
  const fan = (side: Frame, u: number) => {
    const Y = 5.75;
    if (u < 0.6 || u > width - 0.6) return;
    disc(side, shade(STAINLESS, -0.15), [u, Y, 0.12], 0.23, 0.4, "metal");
    disc(side, BLACK, [u, Y, 0.13], 0.19, 0.4);
    box("satin", side, BLACK, [u, Y + 0.38, 0.2], [0.9, 0.05, 0.05]);
    box("satin", side, BLACK, [u, Y, 0.04], [0.06, 0.8, 0.06]);
    for (let i = 0; i < 7; i += 1) {
      box("satin", side, DARK_RAIL, [u + (i - 3) * 0.13, Y, 0.62], [0.008, 0.72, 0.008]);
      box("satin", side, DARK_RAIL, [u, Y + (i - 3) * 0.12, 0.62], [0.78, 0.008, 0.008]);
    }
    for (const x of [-0.39, 0.39]) for (const y of [-0.36, 0.36]) box("satin", side, DARK_RAIL, [u + x, Y + y, 0.31], [0.02, 0.02, 0.62]);
  };

  /** The black scoreboard. */
  const scoreboard = (side: Frame, u: number) => {
    const Y = 4.65;
    box("satin", side, STAINLESS, [u, Y, 0.05], [1.66, 1.16, 0.1]);
    box("matte", side, BLACK, [u, Y, 0.056], [1.6, 1.1, 0.1]);
    sign(side, "score", u, Y, 0.1075);
  };

  const plainBoard = (side: Frame, u: number, y: number, [w, h]: Pair) => {
    box("satin", side, STAINLESS, [u, y, 0.008], [w, h, 0.016]);
    box("satin", side, 0xd9dee0, [u, y, 0.012], [w - 0.04, h - 0.04, 0.016]);
  };

  /** Grey steel fire doors in a white frame, with a lit sign over them and a dark strip above. */
  const wayOut = (name: WallName, u: number) => {
    const W = 1.7;
    const side = walls[name];
    if (!room(name, u, W + 0.2, true)) return;
    frameRound(side, u, W + 0.1, WHITE);
    box("matte", side, BLACK, [u, 1.02, 0.01], [W, 2.04, 0.02]);
    for (const s of [-1, 1]) {
      const cu = u + (s * W) / 4;
      box("satin", side, GREY_DOOR, [cu, 1.02, 0.02], [W / 2 - 0.02, 2.02, 0.03]);
      box("metal", side, STAINLESS, [cu, 1.02, 0.09], [W / 2 - 0.16, 0.04, 0.03]);
      box("matte", side, GREEN, [cu, 1.2, 0.036], [0.3, 0.07, 0.005]);
    }
    exitBox(side, u + 0.35, 2.36);
    box("satin", side, DARK_JOINT, [u, 2.72, 0.02], [W + 0.6, 0.05, 0.04]);
  };

  /** The pale oak double doors, each with a long narrow window, under a dark lintel. */
  const slotDoors = (side: Frame, u: number) => {
    const [W, HIGH] = [1.85, 2.08];
    box("oak", side, shade(PALE_OAK, -0.25), [u, HIGH / 2, 0.012], [W + 0.08, HIGH + 0.04, 0.024]);
    box("satin", side, DARK_JOINT, [u, HIGH + 0.1, 0.04], [W + 0.4, 0.13, 0.08]);
    for (const s of [-1, 1]) {
      const cu = u + (s * W) / 4;
      box("oak", side, PALE_OAK, [cu, HIGH / 2 - 0.01, 0.022], [W / 2 - 0.015, HIGH - 0.03, 0.03]);
      box("satin", side, BLACK, [u + s * 0.3, 1.25, 0.026], [0.12, 1.1, 0.03]);
      box("metal", side, STAINLESS, [cu, 0.09, 0.026], [W / 2 - 0.03, 0.16, 0.03]);
      disc(side, STAINLESS, [u + s * 0.09, 1.1, 0.037], 0.04, 0.012, "metal");
      disc(side, CLUB_BLUE, [u + s * 0.1, 1.5, 0.037], 0.035, 0.004);
    }
  };

  /** The far wall: the clock, hoops, ball racks, heaters, whiteboards and the way out. */
  const buildWallA = () => {
    bigHoop(a, across(6.2), 1);
    bigHoop(a, across(27), -1);
    smallHoop(a, across(12.6));
    smallHoop(a, across(20.6));
    for (const x of [8.25, 24.05]) ballRack(a, across(x));
    for (const x of [7.2, 15.1, 25]) fan(a, across(x));
    if (width > 12) scoreboard(a, across(15.1));
    for (const [x, y, w, h] of [[12.6, 1.55, 1.2, 0.9], [20.6, 1.52, 1.2, 0.95], [22.6, 1.52, 1.75, 1.15]]) if (room("a", across(x), w + 0.1)) plainBoard(a, across(x), y, [w, h]);
    wayOut("a", across(30.3));
  };

  /** The end on the drivers' right: rolled up mats, a goal folded flat, and the clear hoop swung back on its frame. */
  const buildWallB = () => {
    if (!big) return;
    const u = (y: number) => length - out(y); // (y: from the drivers' wall)
    for (const [y0, y1] of [[23.05, 17.25], [9.35, 0.85]]) {
      const [from, to] = [u(y0), u(y1)];
      curtain(b, from, to, 0.98, 1.95, 0.16, MAT_BLUE, 0.8);
      box("satin", b, shade(MAT_BLUE, -0.1), [(from + to) / 2, 1.94, 0.1], [to - from, 0.05, 0.2]);
      noBoards.b.push([from, to]);
      taken.b.push([from, to]);
    }
    foldedGoal(b, u(12.3), 3.85);
    sign(b, "5", u(12.3), 1.82, 0.006);
    swungHoop(b, u(16.1));
    for (const y of [23.7, 0.5]) box("satin", b, RED, [u(y), 0.36, 0.14], [0.3, 0.72, 0.24]);
    // Benches along the foot of it.
    for (const y of [19, 15.6, 12.2]) {
      box("satin", b, shade(PALE_OAK, -0.15), [u(y), 0.32, 0.22], [2.7, 0.04, 0.26]);
      for (const s of [-1, 1]) box("satin", b, shade(PALE_OAK, -0.3), [u(y) + s * 1.1, 0.15, 0.22], [0.05, 0.3, 0.24]);
    }
  };

  /** Behind the drivers: hoops, the dividing net gathered up, a long whiteboard and the oak doors. */
  const buildWallC = () => {
    const u = (x: number) => width - across(x);
    bigHoop(c, u(6), -1);
    bigHoop(c, u(27), 1);
    smallHoop(c, u(12.4));
    smallHoop(c, u(20.6));
    for (const x of [1.9, 19.2]) ballRack(c, u(x));
    for (const x of [7.6, 17.95, 25.4]) fan(c, u(x));
    if (room("c", u(1.25), 2, true)) slotDoors(c, u(1.25));
    if (room("c", u(3.95), 2.3)) plainBoard(c, u(3.95), 1.48, [2.2, 1.12]);
    wayOut("c", u(30.3));
    if (!big) return;
    const net = u(17);
    curtain(c, net - 0.4, net + 0.4, 1.75, CHORD - 0.3, 0.32, NET_GREEN, 0.8);
    curtain(c, net - 0.2, net + 0.2, 1, 1.8, 0.3, shade(NET_GREEN, -0.2), 0.7);
    curtain(c, net - 1.2, net - 0.5, 0.45, 1.85, 0.2, MAT_BLUE, 0.7);
    noBoards.c.push([net - 1.3, net + 0.5]);
  };

  /** Under the balcony on the drivers' left: oak doors, a goal folded flat, and the clear hoop held out on long arms. */
  const buildWallD = () => {
    if (room("d", out(21.75), 2, true)) slotDoors(d, out(21.75));
    if (!big) return;
    foldedGoal(d, out(17.7), 3.7);
    if (gaps.d > 2.3) heldOutHoop(d, out(12.3), 2.1);
  };

  buildWalls();
  buildRoof();
  buildWallA();
  buildWallB();
  buildWallC();
  buildWallD();
}
