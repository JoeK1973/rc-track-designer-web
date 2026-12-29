// The Rug Racers' hall (Hertford Radio Car Club), worked out from Joe's photos: a
// big sports hall in buff blockwork, with concrete frames, a white roof with long
// heating panels and thirty hanging lamps, a balcony over the pits behind the
// drivers, and the club's and its sponsors' banners (used with permission).
// scripts/rug_hall.gd and hall_builder.gd in the Godot game are the same thing: keep them so.
//
// Like the Holbeach one it's wide rather than deep, so `bays` are places along the
// drivers' wall and the far one. The real one is 25.74 x 32.31 m; other sizes leave
// out what no longer fits.

import * as THREE from "three";
import { OPPOSITE, RIGHT_OF, type HallMargins, type HallSide } from "@/lib/hallMargins";
import { rostrumTreads } from "@/lib/rostrumStand";
import type { ClubHallTools, Frame, MaterialName, Pair, Triple, WallName } from "./clubHall";
import type { Rolls } from "./fodHall";
import { hallFittings, shade } from "./hallFittings";
import { STEPS_ROOM, STEPS_RUN } from "./trackGeometry";

type Keep = <T extends { dispose: () => void }>(item: T) => T;

const LONG = 25.74;
const ACROSS = 32.31;
const FRAMES = [0, 6.4, 12.98, 19.46, 25.98, 32.31];
const EAVE = 8.2;
const RISE = 0.198;
const GABLE = 7.98;
const LEAF = 2.03;
/** The frames: how wide, and how far they stand off the walls. */
const WIDE = 0.36;
const PILASTER = 0.12;
/** The balcony: from here to there along from the drivers' left, its floor and how deep. */
const BALCONY: Pair = [1.95, 17.29];
const BALCONY_FLOOR = 4.4;
const BALCONY_DEEP = 2.3;

const CONCRETE = 0x9a9286;
const RIBS = 0x3a3c40;
const DOOR_GREEN = 0x0c6b3a;
const NET_GREEN = 0x125a49;
const BAG = 0x0b825f;
const BLUE = 0x1b4b9c;
const CANVAS = 0xdedbcd;
const BOARDING = 0xb49160;
const ROOF_WHITE = 0xd6d3ca;
const CREAM = 0xe4ded4;
const BLACK = 0x17181a;
const WHITE = 0xe8e8e4;
const PLASTIC = 0xd9d6ca;
const STAINLESS = 0xb4b9be;
const RED = 0xb82226;

/** Black, in 4 m rolls with faded grey tape. */
export const RUG_ROLLS: Rolls = { wide: 4, shades: 0.05, tape: [0.15, 0.16, 0.17] };

/** Where each banner is on rug_banners.png (the game's tools/make_rug_banners.py): x, y, width, height in 2048ths. */
const CELLS = {
  rug_big: [0, 0, 820, 860], rug: [820, 0, 860, 500], schu: [820, 500, 860, 540], hrcc: [0, 1040, 860, 430],
  sc: [860, 1040, 600, 400], mb: [860, 1440, 1188, 356], ti: [0, 1470, 860, 330], hunt: [1460, 1040, 588, 294],
  green: [0, 1800, 1024, 248], yellow: [1024, 1800, 1024, 248], score: [1750, 0, 298, 260],
} as const;
type Cell = keyof typeof CELLS;
export const RUG_SHEET = "/textures/banner/rug_banners.png";

/** A corner of a banner's place on the sheet, inside its edge (pictures are read from the bottom up here). */
function cellUv(cell: Cell, across: number, down: number): Pair {
  const [x, y, w, h] = CELLS[cell];
  return [(x + 2 + (w - 4) * across) / 2048, 1 - (y + 2 + (h - 4) * down) / 2048];
}

export const rugRidge = (hallLength: number) => EAVE + (hallLength / 2) * RISE;

export function rugBays(width: number) {
  const n = Math.max(2, Math.round(width / 6.46));
  return Array.from({ length: n + 1 }, (_, i) => (n === FRAMES.length - 1 ? (FRAMES[i] * width) / ACROSS : (width * i) / n));
}

/**
 * The lamps' shades cut their light off about 72 degrees from straight down, so it
 * stops in arcs on the walls a little below the lamps, with only what comes back up
 * off the black carpet above (measured from the photos).
 */
const LAMP_CUT: Pair = [0.27, 0.35];
/** What's above the lamps gets this much of the light, from here to there up. */
const DIM = 0.2;
const DIM_FROM = 6.3;
const DIM_TO = 7.7;
/** The roof's share of the light: it's all above the lamps. */
export const RUG_ROOF = 0.55;
const LIGHT_ROWS = 56;
const LIGHT_STEP = 0.28;

/** What the lamps give the walls: rows of points up walls a, b, c and d, 1 = what the floor gets on average (as the game's hall_light.gd). */
export function rugLight(lamps: THREE.Vector3[], walls: Record<WallName, Frame>, length: number, width: number, ridge: number) {
  const lit = (at: THREE.Vector3, normal: THREE.Vector3) => {
    let sum = 0;
    for (const lamp of lamps) {
      const [x, y, z] = [lamp.x - at.x, lamp.y - at.y, lamp.z - at.z];
      const facing = x * normal.x + y * normal.y + z * normal.z;
      if (facing <= 0) continue;
      const far2 = x * x + y * y + z * z + 0.1;
      const far = Math.sqrt(far2);
      if (y / far > LAMP_CUT[0]) sum += (THREE.MathUtils.smoothstep(y / far, ...LAMP_CUT) * facing) / (far2 * far);
    }
    return sum;
  };
  const up = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  let mean = 0;
  for (let j = 0; j < 20; j += 1)
    for (let i = 0; i < 20; i += 1) mean += lit(at.set(((i + 0.5) / 20) * width, 0, ((j + 0.5) / 20) * length).applyMatrix4(walls.a), up) / 400;
  const across = Math.min(256, Math.ceil(Math.max(width, length) / LIGHT_STEP));
  const data = new Uint16Array(across * LIGHT_ROWS * 4);
  (["a", "b", "c", "d"] as const).forEach((name, w) => {
    const long = name === "a" || name === "c" ? width : length;
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(walls[name]);
    for (let j = 0; j < LIGHT_ROWS; j += 1)
      for (let i = 0; i < across; i += 1)
        data[(w * LIGHT_ROWS + j) * across + i] = THREE.DataUtils.toHalfFloat(
          lit(at.set(((i + 0.5) / across) * long, (j / (LIGHT_ROWS - 1)) * ridge, 0).applyMatrix4(walls[name]), normal) / mean
        );
  });
  const texture = new THREE.DataTexture(data, across, LIGHT_ROWS * 4, THREE.RedFormat, THREE.HalfFloatType);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Everything on the walls up there is in the same gloom. */
export function rugDim(positions: number[], colours: number[]) {
  for (let i = 0; i < positions.length; i += 3) {
    const k = THREE.MathUtils.lerp(1, DIM, THREE.MathUtils.smoothstep(positions[i + 1], DIM_FROM, DIM_TO));
    for (let c = 0; c < 3; c += 1) colours[i + c] *= k;
  }
}

/** Buff blocks, darker in the gables; plain concrete where vLintel is 1; vLight.x is how much in shadow. */
export const RUG_WALL = `
  vec2 p = vAlong;
  vec2 size = vec2(0.45, 0.225);
  vec2 g = p / size;
  float row = floor(g.y);
  g.x += mod(row, 2.0) * 0.5;
  vec2 id = vec2(floor(g.x), row + vWallId * 131.0);
  vec2 w = max(max(fwidth(p), vec2(1e-5)) / size, vec2(1e-4));
  vec2 halfJoint = vec2(0.0075) / size;
  float mortar = max(joint(g.x, w.x, halfJoint.x), joint(g.y, w.y, halfJoint.y));
  float each = blockHash(id);
  float big = texture2D(macroNoise, p / 11.0 + vWallId * 0.37).r;
#ifdef PLAIN
  float mid = 0.5;
#else
  float mid = texture2D(macroNoise, p / 1.3 + vec2(0.37, 0.71)).r;
#endif
  vec3 base = mix(vec3(0.365, 0.300, 0.205), vec3(0.475, 0.400, 0.280), clamp(each * 0.8 + (big - 0.5) * 0.7 + 0.1, 0.0, 1.0));
  base *= mix(vec3(1.0), vec3(0.74, 0.68, 0.62), step(${GABLE.toFixed(2)}, p.y));
  vec2 e = abs(fract(g) - 0.5) * 2.0;
  base *= (1.0 - 0.16 * smoothstep(0.55, 1.0, max(e.x, e.y)) * (1.0 - smoothstep(0.1, 0.5, w.x))) * (0.84 + 0.22 * mid);
  vec3 colour = mix(base, vec3(0.60, 0.53, 0.42), mortar);
  colour = mix(colour, vec3(0.43, 0.395, 0.335) * (0.80 + 0.22 * mid + 0.22 * big), step(0.5, vLintel));
  colour *= 1.0 - vLight.x;
  float wallLong = mod(vWallId, 2.0) < 0.5 ? hallSize.x : hallSize.y;
  float lampRow = (vWallId * ${LIGHT_ROWS}.0 + 0.5 + clamp(p.y / hallSize.z, 0.0, 1.0) * (${LIGHT_ROWS - 1}.0)) / (${LIGHT_ROWS}.0 * 4.0);
  colour *= 0.09 + 1.75 * texture2D(lampMap, vec2(p.x / wallLong, lampRow)).r;
#ifndef PLAIN
  float scuff = texture2D(macroNoise, vec2(p.x / 0.9, p.y / 0.25) + vec2(0.13, 0.4)).r;
  colour *= 1.0 - 0.2 * (1.0 - smoothstep(0.0, 0.8, p.y)) * smoothstep(0.35, 0.75, scuff);
  vec2 c = fract(g) - 0.5;
  vec2 toEdge = (0.5 - abs(c)) * size;
  vec2 lip = (1.0 - smoothstep(vec2(0.008), vec2(0.016), toEdge)) * smoothstep(vec2(0.003), vec2(0.008), toEdge);
  blockTilt = sign(c) * lip * 0.5 * (1.0 - smoothstep(0.05, 0.3, w.y)) * (1.0 - step(0.5, vLintel));
#endif
  return colour;
`;

type Hole = { u0: number; u1: number; y0: number; y1: number };

/** Everything in it, into the hall's batches. Gives where its lamps are. */
export function buildRugHall(tools: ClubHallTools): THREE.Vector3[] {
  const lamps: THREE.Vector3[] = [];
  const { walls, length, width, ridge, bays, noBoards, batch, add, box, bar, disc, letters, shapes } = tools;
  const { poly, room, frameRound, exitBox } = hallFittings(tools, LEAF);
  const roofBox = (frame: Frame, colour: number, pos: Triple, dims: Triple) => box("roof", frame, colour, pos, dims, true);
  const lerp = THREE.MathUtils.lerp;
  /** The roof rises from the drivers' wall and the far one to the middle. */
  const roofOver = (deep: number) => EAVE + (ridge - EAVE) * (1 - Math.abs((2 * deep) / length - 1));
  /** Whether something this wide with its middle here is on the wall at all. */
  const on = (name: WallName, u: number, wide: number) => u - wide / 2 > 0.1 && u + wide / 2 < (name === "a" || name === "c" ? width : length) - 0.1;
  const scaled = (frame: Frame, scale: Triple, pos: Triple) => frame.clone().multiply(new THREE.Matrix4().makeScale(...scale).setPosition(...pos));

  const far = Math.min(BALCONY[1], width - 3);
  const balcony: Hole | null = far - BALCONY[0] > 5 ? { u0: width - far, u1: width - BALCONY[0], y0: BALCONY_FLOOR, y1: EAVE } : null;
  const window5: Hole | null = length > 12.6 ? { u0: 7.15, u1: 11.86, y0: 4.07, y1: 5.31 } : null;
  const holes: Record<WallName, Hole[]> = { a: [], b: [], c: balcony ? [balcony] : [], d: window5 ? [window5] : [] };

  // The shell ------------------------------------------------------------------

  const wallId: Record<WallName, number> = { a: 0, b: 1, c: 2, d: 3 };
  const wallRound = (name: WallName) => {
    const end = name === "b" || name === "d";
    const long = end ? length : width;
    const places = (values: number[]) => [...new Set(values)].sort((p, q) => p - q);
    const across = places([0, long, ...(end ? [long / 2] : []), ...holes[name].flatMap((h) => [h.u0, h.u1])]);
    const up = places([0, EAVE, ...holes[name].flatMap((h) => [h.y0, h.y1])]);
    const piece = (points: Pair[]) => poly("wall", walls[name], points.map(([u, y]): Triple => [u, y, 0]), [0, 0, 1], 0xffffff, false, points, [0, 0, 0, wallId[name]]);
    for (let i = 0; i < across.length - 1; i += 1) {
      const [u0, u1] = [across[i], across[i + 1]];
      const u = (u0 + u1) / 2;
      for (let k = 0; k < up.length - 1; k += 1) {
        const y = (up[k] + up[k + 1]) / 2;
        if (!holes[name].some((h) => u > h.u0 && u < h.u1 && y > h.y0 && y < h.y1)) piece([[u0, up[k]], [u1, up[k]], [u1, up[k + 1]], [u0, up[k + 1]]]);
      }
      if (end) piece([[u0, EAVE], [u1, EAVE], ...[u1, u0].filter((v) => roofOver(v) > EAVE + 0.001).map((v): Pair => [v, roofOver(v)])]);
    }
    box("matte", walls[name], BLACK, [long / 2, 0.05, 0.008], [long, 0.1, 0.016]);
  };

  /** Plain concrete standing off a wall. */
  const strip = (name: WallName, u0: number, y0: number, u1: number, y1: number, deep: number) => {
    const side = walls[name];
    const flat: Pair[] = [[u0, y0], [u1, y0], [u1, y1], [u0, y1]];
    poly("wall", side, flat.map(([u, y]): Triple => [u, y, deep]), [0, 0, 1], 0xffffff, false, flat, [1, 0, 0, wallId[name]]);
    const edges: Array<[Pair, Pair, Triple]> = [[[u0, y0], [u0, y1], [-1, 0, 0]], [[u1, y0], [u1, y1], [1, 0, 0]], [[u0, y0], [u1, y0], [0, -1, 0]], [[u0, y1], [u1, y1], [0, 1, 0]]];
    // (the wall's own shading can't do a face that looks straight up or down: it spoils all the hall's reflected light)
    for (const [p, q, normal] of edges)
      poly(normal[1] ? "matte" : "wall", side, [[p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], deep], [p[0], p[1], deep]], normal, normal[1] ? shade(CONCRETE, -0.2) : 0xffffff, false,
        [p, q, q, p], [1, 0.2, 0, wallId[name]]);
  };

  /** The balcony let into the wall over the pits: blockwork round it, a black rail, round lamps, cupboards and doors. */
  const buildBalcony = ({ u0, u1, y0: low }: Hole) => {
    const c = walls.c;
    const d = BALCONY_DEEP;
    const back = EAVE - d * RISE;
    const dim: [number, number, number, number] = [0, 0.6, 0, 2];
    poly("wall", c, [[u0, low, -d], [u1, low, -d], [u1, back, -d], [u0, back, -d]], [0, 0, 1], 0xffffff, false, [[u0, low], [u1, low], [u1, back], [u0, back]], dim);
    for (const [u, way] of [[u0, 1], [u1, -1]])
      poly("wall", c, [[u, low, 0], [u, low, -d], [u, back, -d], [u, EAVE, 0]], [way, 0, 0], 0xffffff, false, [[u, low], [u + d, low], [u + d, back], [u, EAVE]], dim);
    poly("matte", c, [[u0, low, 0], [u1, low, 0], [u1, low, -d], [u0, low, -d]], [0, 1, 0], shade(CONCRETE, -0.3));
    strip("c", u0, low - 0.16, u1, low, 0.04);
    for (const y of [low + 0.12, low + 0.3]) box("satin", c, BLACK, [(u0 + u1) / 2, y, -0.06], [u1 - u0, 0.035, 0.035]);
    const posts = Math.max(2, Math.round((u1 - u0) / 1.25));
    for (let i = 0; i <= posts; i += 1) box("satin", c, BLACK, [lerp(u0 + 0.03, u1 - 0.03, i / posts), low + 0.15, -0.06], [0.03, 0.3, 0.03]);
    // The frames' legs stand free here, each with a beam to the back wall.
    for (const u of bays.slice(1, -1).map((x) => width - x))
      if (u > u0 + 0.3 && u < u1 - 0.3) {
        box("matte", c, CONCRETE, [u, (low + 7.12) / 2, -0.05], [WIDE, 7.12 - low, 0.33]);
        box("matte", c, shade(CONCRETE, -0.12), [u, 6.9, -d / 2], [0.3, 0.44, d]);
      }
    const at = -d + 0.01;
    for (const [x, lit] of [[2.9, 0], [5.3, 1], [7.6, 1], [9.85, 1], [12.1, 0], [14.4, 1], [16.4, 0]]) {
      const u = width - x;
      if (u <= u0 + 0.3 || u >= u1 - 0.3) continue;
      disc(c, shade(CREAM, -0.25), [u, 6.24, at], 0.2, 0.05);
      disc(c, lit ? 0xffeccd : shade(CREAM, -0.4), [u, 6.24, at + 0.05], 0.165, 0.02, lit ? "glow" : "matte");
    }
    const cupboards = width - 6.42;
    if (cupboards + 1.5 < u1 && cupboards - 1.5 > u0)
      for (let i = 0; i < 6; i += 1) box("satin", c, shade(DOOR_GREEN, -0.35), [cupboards + (i - 2.5) * 0.475, low + 0.47, at + 0.3], [0.465, 0.94, 0.55]);
    if (width - 9.3 > u0 + 0.6 && width - 9.3 < u1 - 0.6) {
      box("matte", c, shade(WHITE, -0.12), [width - 9.3, low + 1, at + 0.02], [0.95, 2, 0.05]);
      box("matte", c, 0x9aa4ac, [width - 9.3, low + 1.45, at + 0.05], [0.6, 0.75, 0.02]);
    }
    for (const [u, way, colour] of [[u0, 1, 0x6a3a26], [u1, -1, 0x26282c]]) {
      box("matte", c, shade(WHITE, -0.3), [u + way * 0.01, low + 1.02, -d / 2 - 0.1], [0.03, 2.04, 1.5]);
      box("satin", c, colour, [u + way * 0.02, low + 1, -d / 2 - 0.1], [0.04, 1.96, 1.38]);
    }
  };

  /** The long white window of five lights, each with a shallow one under it (frosted). */
  const longWindow = (side: Frame, { u0, u1, y0, y1 }: Hole) => {
    const BAR = 0.07;
    const [midU, midY, wide, high] = [(u0 + u1) / 2, (y0 + y1) / 2, u1 - u0, y1 - y0];
    const faces: Array<[Pair, Pair, Triple]> = [[[u0, y0], [u1, y0], [0, 1, 0]], [[u0, y1], [u1, y1], [0, -1, 0]], [[u0, y0], [u0, y1], [1, 0, 0]], [[u1, y0], [u1, y1], [-1, 0, 0]]];
    for (const [p, q, normal] of faces) poly("matte", side, [[...p, 0], [...q, 0], [...q, -0.14], [...p, -0.14]], normal, WHITE);
    box("glow", side, 0xa8bfe0, [midU, midY, -0.14], [wide, high, 0.01], false, 0.8);
    for (let i = 0; i < 6; i += 1) box("satin", side, WHITE, [lerp(u0 + BAR / 2, u1 - BAR / 2, i / 5), midY, -0.1], [BAR, high, 0.05]);
    for (const y of [y0 + BAR / 2, y0 + 0.42, y1 - BAR / 2]) box("satin", side, WHITE, [midU, y, -0.102], [wide, BAR, 0.05]);
    for (const x of [-0.78, 0.62]) box("matte", side, shade(WHITE, -0.1), [midU + x, y0 - 0.45, 0.015], [0.05, 0.9, 0.03]);
  };

  const buildWalls = () => {
    for (const name of ["a", "b", "c", "d"] as const) {
      wallRound(name);
      if (name === "b" || name === "d") {
        for (const part of [0.249, 0.504, 0.755]) {
          const u = length * (name === "d" ? part : 1 - part);
          strip(name, u - 0.17, 0, u + 0.17, GABLE, 0.05);
        }
        strip(name, 0, GABLE - 0.14, length, GABLE, 0.09);
      } else
        for (const x of bays.slice(1, -1)) {
          const u = name === "a" ? x : width - x;
          strip(name, u - WIDE / 2, 0, u + WIDE / 2, 7.12, PILASTER);
        }
    }
    strip("a", 0, 6.36, width, 6.45, 0.03);
    if (window5) longWindow(walls.d, window5);
    if (balcony) buildBalcony(balcony);
  };

  const buildRoof = () => {
    const rise = ridge - EAVE;
    const slope = Math.hypot(length / 2, rise);
    // A frame for each slope: x along the hall, y out through the roof, z up it.
    const slopeFrame = (along: number, x: number, z: number) => {
      const xAxis = new THREE.Vector3(along, 0, 0);
      const zAxis = new THREE.Vector3(0, rise, (along * length) / 2).normalize();
      return walls.a.clone().multiply(new THREE.Matrix4().makeBasis(xAxis, zAxis.clone().cross(xAxis), zAxis).setPosition(x, EAVE, z));
    };
    const sheet = (t: Frame, x0: number, z0: number, x1: number, z1: number, colour: number) =>
      poly("roof", t, [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]], [0, -1, 0], colour, true, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], [1, 0, 0, 0]);
    const purlins = Math.max(3, Math.round(slope / 1.65));
    const ribs = Math.max(4, Math.round(width / 1.25));
    [slopeFrame(1, 0, 0), slopeFrame(-1, width, length)].forEach((t, s) => {
      sheet(t, 0, 0, width, slope, ROOF_WHITE);
      for (let i = 1; i < ribs; i += 1) roofBox(t, RIBS, [(width * i) / ribs, -0.01, slope / 2], [0.028, 0.02, slope]);
      for (let i = 0; i <= purlins; i += 1)
        roofBox(t, RIBS, [width / 2, -0.12, i === purlins ? slope - 0.14 : 0.12 + ((slope - 0.14) * i) / purlins], [width, 0.17, 0.065]);
      // The balcony's under the same roof, carried on down.
      if (s === 1 && balcony) {
        sheet(t, balcony.u0, -BALCONY_DEEP * 1.02, balcony.u1, 0, shade(ROOF_WHITE, -0.35));
        roofBox(t, RIBS, [(balcony.u0 + balcony.u1) / 2, -0.12, -1.2], [balcony.u1 - balcony.u0, 0.2, 0.075]);
      }
      // A long white heating panel up the middle of each bay.
      for (let i = 0; i < bays.length - 1; i += 1) {
        const mid = (bays[i] + bays[i + 1]) / 2;
        const x = s === 0 ? mid : width - mid;
        const [z0, z1] = [1.45, slope - 0.55];
        if (z1 - z0 <= 1.5 || bays[i + 1] - bays[i] <= 2.5) continue;
        roofBox(t, shade(ROOF_WHITE, 0.12), [x, -0.52, (z0 + z1) / 2], [1, 0.07, z1 - z0]);
        for (let k = 0; k < 4; k += 1) roofBox(t, RIBS, [x, -0.35, lerp(z0 + 0.4, z1 - 0.4, k / 3)], [0.7, 0.3, 0.02]);
      }
    });
    for (const x of bays.slice(1, -1)) portal(x);
    // Thirty lamps in white shades, hanging level.
    const rows = Math.max(1, Math.round(length / 5.15));
    const along = Math.max(1, Math.round(width / 5.4));
    for (let j = 0; j < rows; j += 1)
      for (let i = 0; i < along; i += 1) {
        const z = (length * (j + 0.5)) / rows;
        pendant([(width * (i + 0.5)) / along, Math.min(roofOver(z) - 0.8, 8.15 + 0.12 * (j % 2)), z]);
      }
    rails();
  };

  /** One concrete frame: from a pilaster on each wall, up under the roof to the ridge. */
  function portal(x: number) {
    const mid = length / 2;
    const reach = Math.min(2.9, mid * 0.4);
    // Its outline, [from the wall, height]: under it, then over it.
    const under: Pair[] = [[0, 6.95], [PILASTER + 0.05, 7.02], [reach, 8.05], [mid, ridge - 1]];
    const over: Pair[] = [[0, EAVE - 0.24], [PILASTER + 0.05, EAVE - 0.21], [reach, EAVE - 0.24 + reach * RISE], [mid, ridge - 0.24]];
    for (const s of [1, -1]) {
      const put = (p: Pair, side: number): Triple => [x + (side * WIDE) / 2, p[1], s > 0 ? p[0] : length - p[0]];
      for (let i = 0; i < 3; i += 1) {
        for (const side of [-1, 1])
          poly("roof", walls.a, [put(under[i], side), put(under[i + 1], side), put(over[i + 1], side), put(over[i], side)], [side, 0, 0], shade(CONCRETE, -0.12), true);
        poly("roof", walls.a, [put(under[i], -1), put(under[i], 1), put(under[i + 1], 1), put(under[i + 1], -1)], [0, -1, 0], shade(CONCRETE, -0.28), true);
      }
    }
  }

  function pendant([x, y, z]: Triple) {
    const t = walls.a.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z));
    lamps.push(new THREE.Vector3().setFromMatrixPosition(t));
    for (const [up, radius, high, colour] of [[0.05, 0.24, 0.05, WHITE], [0.12, 0.17, 0.09, shade(WHITE, -0.08)], [0.24, 0.075, 0.16, RIBS]])
      add("roof", scaled(t, [radius, high, radius], [0, up, 0]), shapes.disc, colour, true);
    const drop = roofOver(z) - y;
    roofBox(t, RIBS, [0, (0.3 + drop) / 2, 0], [0.018, drop - 0.3, 0.018]);
    box("glow", t, 0xf4faff, [0, 0.02, 0], [0.33, 0.012, 0.33], true, 5);
  }

  /** The rails the nets run on, hung from the roof on blue rods. */
  function rails() {
    for (const z of [0.55, 3.9, 6.9, 8.4]) {
      if (z > length * 0.45) continue;
      roofBox(walls.a, STAINLESS, [width / 2, 7.8, z], [width - 0.3, 0.06, 0.05]);
      const n = Math.max(2, Math.round(width / 6.46));
      for (let i = 1; i < n; i += 1) {
        const x = (width * (i + 0.12)) / n;
        roofBox(walls.a, BLUE, [x, (7.8 + roofOver(z)) / 2, z], [0.022, roofOver(z) - 7.8, 0.022]);
        roofBox(walls.a, BLUE, [x, 7.86, z], [0.45, 0.05, 0.06]);
      }
    }
  }

  // What's on the walls ----------------------------------------------------------

  /** A banner or sign on a wall. turned: it hangs down, to be read from the top. */
  const banner = (name: WallName, cell: Cell, u: number, y: number, wide: number, high: number, z = 0.02, turned = false) => {
    if (!on(name, u, wide)) return;
    const [a, b, c, d] = [u - wide / 2, u + wide / 2, y - high / 2, y + high / 2];
    const corners: Pair[] = turned ? [[1, 1], [1, 0], [0, 0], [0, 1]] : [[0, 1], [1, 1], [1, 0], [0, 0]];
    poly("sign", walls[name], [[a, c, z], [b, c, z], [b, d, z], [a, d, z]], [0, 0, 1], 0xffffff, false, corners.map(([p, q]) => cellUv(cell, p, q)));
  };

  /** Green doors in a white frame, with push bars. */
  const greenDoors = (side: Frame, u: number, wide: number, leaves: number) => {
    frameRound(side, u, wide, WHITE);
    box("matte", side, BLACK, [u, LEAF / 2, 0.01], [wide - 0.1, LEAF - 0.05, 0.02]);
    const leaf = (wide - 0.11) / leaves;
    for (let i = 0; i < leaves; i += 1) {
      const cu = u + (i - (leaves - 1) / 2) * leaf;
      box("satin", side, DOOR_GREEN, [cu, LEAF / 2 - 0.02, 0.022], [leaf - 0.012, LEAF - 0.07, 0.035]);
      box("metal", side, STAINLESS, [cu, 1.02, 0.085], [leaf - 0.16, 0.035, 0.03]);
      box("matte", side, WHITE, [cu, 1.35, 0.041], [0.26, 0.08, 0.004]);
    }
  };

  /** A five-a-side goal painted on the wall. */
  const goal = (name: WallName, u0: number, u1: number) => {
    if (!on(name, (u0 + u1) / 2, u1 - u0)) return;
    for (const u of [u0, u1]) box("matte", walls[name], WHITE, [u, 0.6, 0.003], [0.05, 1.2, 0.006]);
    box("matte", walls[name], WHITE, [(u0 + u1) / 2, 1.2, 0.003], [u1 - u0 + 0.05, 0.05, 0.006]);
  };

  /** A basketball hoop: a white board edged in black that swings aside on a blue frame. */
  const hoop = (name: WallName, u: number, tall: boolean) => {
    if (!on(name, u + 0.4, 3)) return;
    const side = walls[name];
    const [LOW, HIGH, OUT, RIM] = [2.86, 3.9, 0.6, 0.228];
    const mid = (LOW + HIGH) / 2;
    const from = tall ? 0.45 : -1.7;
    box("satin", side, BLACK, [u, mid, OUT], [1.8, HIGH - LOW, 0.03], true);
    for (const z of [-0.017, 0.017]) box("matte", side, WHITE, [u, mid, OUT + z], [1.7, HIGH - LOW - 0.1, 0.004], true);
    for (const s of [-1, 1]) {
      box("satin", side, BLACK, [u + s * 0.28, 3.3, OUT + 0.021], [0.045, 0.45, 0.004], true);
      box("satin", side, BLACK, [u, 3.3 + s * 0.2, OUT + 0.021], [0.6, 0.045, 0.004], true);
    }
    for (const x of [from, from + 1.25])
      if (tall) box("satin", side, BLACK, [u + x, 4.08, 0.05], [0.09, 2.45, 0.1], true);
      else box("satin", side, BLUE, [u + x, 3.35, 0.05], [0.07, 1.1, 0.08], true);
    for (const y of [2.95, 3.25, 3.8]) {
      bar("satin", side, BLUE, [u + from, y, 0.1], [u + from + 1.25, y, 0.1], [0.05, 0.05], true);
      bar("satin", side, BLUE, [u + from + (tall ? 0 : 1.25), y, 0.1], [u + (tall ? 0.2 : -0.2), y, OUT - 0.03], [0.05, 0.05], true);
    }
    const ring = OUT + 0.12 + RIM;
    box("satin", side, 0xe04a1c, [u, 3.04, OUT + 0.07], [0.16, 0.1, 0.12], true);
    for (let i = 0; i < 16; i += 1) {
      const [a, b] = [(Math.PI * i) / 8, (Math.PI * (i + 1)) / 8];
      const p: Triple = [u + Math.cos(a) * RIM, 3.05, ring + Math.sin(a) * RIM];
      bar("satin", side, 0xe04a1c, p, [u + Math.cos(b) * RIM, 3.05, ring + Math.sin(b) * RIM], [0.02, 0.02], true);
      bar("matte", side, WHITE, p, [u + Math.cos(b) * 0.13, 2.65, ring + Math.sin(b) * 0.13], [0.007, 0.007], true);
    }
  };

  const blueBars = (name: WallName, u0: number, u1: number) => {
    if (on(name, (u0 + u1) / 2, u1 - u0 + 0.2)) for (const u of [u0, u1]) box("satin", walls[name], BLUE, [u, 4.1, 0.05], [0.09, 2.6, 0.08]);
  };

  /** A sheet of points, rows of them, as cloth. */
  const cloth = (side: Frame, rows: number, columns: number, at: (row: number, column: number) => { p: Triple; n: Triple; colour: number }) => {
    const b = batch("matte", false);
    const first = b.positions.length / 3;
    const paint = new THREE.Color();
    for (let k = 0; k <= rows; k += 1)
      for (let i = 0; i <= columns; i += 1) {
        const { p, n, colour } = at(k, i);
        const point = new THREE.Vector3(...p).applyMatrix4(side);
        const normal = new THREE.Vector3(...n).transformDirection(side);
        paint.setHex(colour);
        b.positions.push(point.x, point.y, point.z);
        b.normals.push(normal.x, normal.y, normal.z);
        b.colours.push(paint.r, paint.g, paint.b);
        b.uvs.push(0, 0);
        b.info.push(0, 0, 0, 0);
      }
    for (let k = 0; k < rows; k += 1)
      for (let i = 0; i < columns; i += 1) {
        const p = first + k * (columns + 1) + i;
        const q = p + columns + 1;
        b.indices.push(p, q + 1, p + 1, p, q, q + 1);
      }
  };

  /** One of the cricket nets' white sheets, hanging in loose folds from its corners. */
  const sail = (side: Frame, u0: number, u1: number, low: number, high: number) =>
    cloth(side, 8, 12, (j, i) => {
      const [s, t] = [i / 12, j / 8];
      const hang = 4 * s * (1 - s);
      const wave = t * 9 + hang * 5;
      const slack = Math.sin(wave) * 0.5 + 0.5;
      return {
        p: [lerp(u0, u1, s), lerp(high - 0.55 * hang, low, t), 0.14 + 0.09 * hang * slack],
        n: [0.35 * Math.cos(s * Math.PI), 0.15 * Math.cos(wave) * hang, 1],
        colour: shade(CANVAS, -0.05 - 0.1 * hang * (1 - slack)),
      };
    });

  /** A net drawn together against the wall, its end tied up in a green bag. */
  const net = (name: WallName, u: number, wide: number, colour: number) => {
    if (!on(name, u, wide + 0.4)) return;
    const rings: Pair[] = [[7.78, 0.5], [6.2, 0.42], [4.4, 0.32], [3, 0.24], [2.35, 0.2]];
    cloth(walls[name], rings.length - 1, 14, (k, i) => {
      const a = (Math.PI * i) / 7;
      const fold = i % 2 === 0 ? 1 : 0.7;
      return {
        p: [u + (0.35 * k) / rings.length + Math.cos(a) * wide * rings[k][1] * fold, rings[k][0], 0.17 + Math.sin(a) * 0.13 * fold],
        n: [Math.cos(a), 0, Math.sin(a) + 0.4],
        colour: shade(colour, i % 2 === 0 ? -0.12 : -0.45),
      };
    });
    for (const [y, thick, high, bag] of [[2.32, 0.22, 0.16, shade(BAG, -0.3)], [1.85, 0.19, 0.46, BAG]])
      add("satin", scaled(walls[name], [thick, high, 0.14], [u + 0.33, y, 0.17]), shapes.ball, bag, false);
    noBoards[name].push([u - 0.2, u + 0.8]);
  };

  /** The far wall, right beside the track: the banners, hoops, the estate agent's sign, gathered nets and a door at each end. */
  const buildWallA = () => {
    const a = walls.a;
    for (const u of [1.4, width - 1.47])
      if (room("a", u, 1.65, true)) {
        greenDoors(a, u, 1.45, 1);
        exitBox(a, u, 2.3);
      }
    const banners: Array<[Cell, number, number, number]> = [["hrcc", 8.95, 1.75, 0.88], ["schu", 11.4, 1.65, 1.02], ["rug", 14.25, 1.7, 0.99],
      ["mb", 18, 2.5, 0.75], ["hrcc", 22, 1.75, 0.88], ["rug", 27.2, 1.7, 0.99]];
    for (const [cell, u, wide, high] of banners) if (room("a", u, wide + 0.1)) banner("a", cell, u, 1.3, wide, high);
    goal("a", 6.21, 10.02);
    goal("a", 22.85, 26.65);
    hoop("a", 7.25, true);
    hoop("a", 22.97, true);
    net("a", 16.2, 1.1, CANVAS);
    if (on("a", 19.51, 2.5)) {
      box("matte", a, WHITE, [19.51, 3.55, PILASTER + 0.01], [2.48, 1.26, 0.03]);
      banner("a", "hunt", 19.51, 3.55, 2.44, 1.22, PILASTER + 0.03);
    }
    if (on("a", 21, 1)) {
      box("satin", a, BLACK, [21, 6.79, 0.06], [1, 0.88, 0.12]);
      banner("a", "score", 21, 6.79, 0.96, 0.84, 0.125);
    }
    for (const [u, y] of [[1.4, 5], [width - 1.4, 5.1]])
      if (on("a", u, 0.7)) {
        box("matte", a, PLASTIC, [u, y, 0.06], [0.6, 0.55, 0.12]);
        box("matte", a, WHITE, [u, y - 0.02, 0.065], [0.38, 0.3, 0.12]);
      }
  };

  /** The end on the drivers' right: two lots of green doors, a vent, nets, and the cricket nets' white sheets. */
  const buildWallB = () => {
    const b = walls.b;
    if (room("b", 9.44, 1.75, true)) {
      greenDoors(b, 9.44, 1.64, 2);
      exitBox(b, 9.44, 2.3);
    }
    if (room("b", length - 3.22, 3.4, true)) greenDoors(b, length - 3.22, 3.24, 2);
    if (on("b", 15.96, 0.6)) {
      box("matte", b, PLASTIC, [15.96, 3.77, 0.02], [0.62, 0.62, 0.04]);
      for (let k = 0; k < 5; k += 1) box("matte", b, 0x5b5850, [15.96, 3.57 + k * 0.1, 0.03], [0.5, 0.035, 0.04]);
    }
    blueBars("b", 9.09, 10.3);
    net("b", 8, 1.2, NET_GREEN);
    if (on("b", 3.9, 6.1)) {
      for (let i = 0; i < 3; i += 1) sail(b, 0.95 + 2 * i, 2.9 + 2 * i, 1.35, 5.5);
      bar("satin", b, BAG, [0.9, 1.33, 0.2], [6.95, 1.33, 0.2], [0.24, 0.2]);
      noBoards.b.push([0.8, 7]);
    }
  };

  /** Behind the drivers, under the balcony: doors, hoops, loudspeakers, and the boarding at the end on their right. */
  const buildWallC = () => {
    const c = walls.c;
    if (room("c", width - 2.34, 1.95, true)) {
      greenDoors(c, width - 2.34, 1.85, 2);
      exitBox(c, width - 2.34, 2.3);
    }
    if (on("c", width - 3.75, 0.4)) {
      box("matte", c, WHITE, [width - 3.75, 2.62, 0.01], [0.42, 0.3, 0.02]);
      disc(c, RED, [width - 3.75, 2.65, 0.02], 0.1, 0.004);
      disc(c, WHITE, [width - 3.75, 2.65, 0.022], 0.075, 0.004);
    }
    if (balcony) strip("c", balcony.u0, 2.62, balcony.u1 - 1.2, 3.12, 0.012); // smooth concrete along under it
    const boards = width - bays[bays.length - 2] - WIDE / 2;
    if (boards < 8) {
      const line = shade(BOARDING, -0.35);
      box("matte", c, BOARDING, [boards / 2, 3.4, 0.012], [boards, 6.8, 0.024]);
      for (let k = 0; k < 5; k += 1) {
        box("matte", c, line, [boards / 2, 1.22 * (k + 1), 0.014], [boards, 0.008, 0.024]);
        for (let u = 1; u < Math.ceil(boards / 2.44); u += 1) box("matte", c, line, [u * 2.44 - (k % 2) * 1.22, 0.61 + 1.22 * k, 0.014], [0.008, 1.22, 0.024]);
      }
    }
    goal("c", width - 10.6, width - 6.3);
    hoop("c", width - 6.6, false);
    hoop("c", width - 22.45, false);
    banner("c", "green", width - 12.05, 3.48, 2.2, 0.55, 0.03);
    banner("c", "yellow", width - 3.73, 3.5, 2.2, 0.55, 0.03);
    banner("c", "yellow", width - 19.05, 3.1, 0.5, 1.95, 0.03, true);
    banner("c", "green", width - 28.6, 3.1, 0.5, 1.95, 0.03, true);
    for (const x of [0.45, 15.84])
      if (on("c", width - x, 0.4)) {
        box("satin", c, BLACK, [width - x, 3.6, 0.2], [0.36, 0.56, 0.32]);
        box("matte", c, 0x2a2c2e, [width - x, 3.6, 0.362], [0.32, 0.52, 0.006]);
      }
    letters(c, "2", WHITE, [width - 11.4, 2.35, 0.014], 0.3);
  };

  /** The end on the drivers' left: the window over a pale panel, and a net. */
  const buildWallD = () => {
    if (length > 13.2) strip("d", length * 0.249, 2.4, length * 0.504, 3.3, 0.012);
    blueBars("d", 15.41, 16.64);
    net("d", 17.5, 1.2, NET_GREEN);
    for (const [u, y] of [[0.6, 3.8], [length - 0.7, 5.2]]) box("matte", walls.d, PLASTIC, [u, y, 0.05], [0.4, 0.36, 0.1]);
  };

  buildWalls();
  buildRoof();
  buildWallA();
  buildWallB();
  buildWallC();
  buildWallD();
  return lamps;
}

// Beside the track ---------------------------------------------------------------

type Hung = { cell: Cell; at: THREE.Vector3; wide: number; high: number; right: THREE.Vector3 };
const UP = new THREE.Vector3(0, 1, 0);

export type RugSide = {
  keep: Keep;
  hall: THREE.Object3D;
  picture: (path: string, colour: boolean) => Promise<THREE.Texture>;
  placement: { x: number; y: number; facing: number; span: number };
  side: HallSide;
  margins: HallMargins;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  trackLength: number;
  trackWidth: number;
  rostrumHeight: number;
  /** Where pit tables have been placed by hand. */
  tables: Array<{ x: number; y: number }>;
};

/** The staging, the banners, and what's painted and taped on the floor. */
export function buildRugSide(options: RugSide) {
  const { keep, hall, picture, placement, side, margins, bounds, trackLength, trackWidth, rostrumHeight, tables } = options;
  const plain = (color: number, roughness: number, metalness = 0) => keep(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  const level = side === "top" || side === "bottom";
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // Hanging banners: one mesh for their fronts, another for their backs, where the print shows through.
  const front = keep(new THREE.MeshStandardMaterial({ roughness: 0.6 }));
  const behind = keep(new THREE.MeshStandardMaterial({ color: 0x9c9492, roughness: 0.6 }));
  picture(RUG_SHEET, true)
    .then((map) => {
      for (const m of [front, behind]) {
        m.map = map;
        m.needsUpdate = true;
      }
      front.emissiveMap = map;
      front.emissive.set(0xffffff);
      front.emissiveIntensity = 0.2;
    })
    .catch(() => undefined);
  const hang = (parent: THREE.Object3D, hung: Hung[]) => {
    if (!hung.length) return;
    for (const back of [false, true]) {
      const [positions, normals, uvs, indices]: number[][] = [[], [], [], []];
      hung.forEach(({ cell, at, wide, high, right }, i) => {
        const out = right.clone().cross(UP);
        for (const [a, d] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
          const p = at.clone().addScaledVector(right, (a - 0.5) * wide).addScaledVector(UP, (0.5 - d) * high).addScaledVector(out, back ? -0.004 : 0);
          positions.push(p.x, p.y, p.z);
          normals.push(...out.clone().multiplyScalar(back ? -1 : 1).toArray());
          uvs.push(...cellUv(cell, a, d));
        }
        for (const k of back ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) indices.push(i * 4 + k);
      });
      const geometry = keep(new THREE.BufferGeometry());
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      geometry.setIndex(indices);
      const mesh = new THREE.Mesh(geometry, back ? behind : front);
      mesh.castShadow = !back;
      parent.add(mesh);
    }
  };

  // The staging: black boards edged in red on frames of clamped steel tube, rails all
  // round, steps at both ends, and the banners tied to its front.
  const stage = () => {
    const [FRONT, BACK, TUBE] = [0.6, -0.65, 0.019];
    const group = new THREE.Group();
    group.position.set(placement.x, 0, placement.y);
    group.rotation.y = -placement.facing; // +x faces the track, z runs to the drivers' right
    hall.add(group);
    const { span } = placement;
    const half = span / 2;
    const deck = rostrumHeight;
    const steel = plain(0xa6a9ac, 0.4, 0.55);
    const board = plain(0x1d1e21, 0.7);
    const red = plain(0xd6361c, 0.6);
    const block = (material: THREE.Material, size: Triple, at: Triple) => {
      const mesh = new THREE.Mesh(keep(new THREE.BoxGeometry(...size)), material);
      mesh.position.set(...at);
      mesh.castShadow = material === board;
      mesh.receiveShadow = true;
      group.add(mesh);
    };
    block(board, [FRONT - BACK, 0.035, span], [(FRONT + BACK) / 2, deck - 0.018, 0]);
    block(red, [0.05, 0.037, span + 0.004], [FRONT - 0.022, deck - 0.0175, 0]);
    const rods: Array<[THREE.Vector3, THREE.Vector3, number]> = [];
    const top = deck + 1;
    const under = deck - 0.05;
    const levels = Array.from({ length: Math.max(1, Math.trunc(under / 0.45)) }, (_, k) => 0.12 + 0.45 * k);
    const units = Math.max(1, Math.round(span));
    for (let i = 0; i <= units; i += 1) {
      const z = -half + 0.02 + ((span - 0.04) * i) / units;
      for (const x of [FRONT - 0.03, BACK + 0.03]) rods.push([v(x, 0, z), v(x, top, z), TUBE]);
      for (const y of [...levels, under]) rods.push([v(FRONT - 0.03, y, z), v(BACK + 0.03, y, z), TUBE * 0.9]);
    }
    for (const x of [FRONT - 0.03, BACK + 0.03]) for (const y of [...levels, under, deck + 0.5, top]) rods.push([v(x, y, -half), v(x, y, half), TUBE]);
    const treads = rostrumTreads(deck, STEPS_RUN);
    for (const s of [-1, 1]) {
      for (const t of treads) {
        const z = s * (half + t.out);
        block(board, [0.9, 0.03, t.deep + 0.02], [0.02, t.top - 0.015, z]);
        block(red, [0.9, 0.032, 0.04], [0.02, t.top - 0.015, z + s * (t.deep / 2 - 0.012)]);
        for (const x of [-0.43, 0.47]) rods.push([v(x, 0, z), v(x, t.top - 0.02, z), TUBE]);
      }
      const foot = s * (half + treads[0].out);
      for (const x of [-0.43, 0.47])
        rods.push([v(x, 0, foot), v(x, 0.98, foot), TUBE], [v(x, 0.98, foot), v(x, top, s * half), TUBE], [v(x, 0.52, foot), v(x, deck + 0.5, s * half), TUBE * 0.9]);
    }
    const legs = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(1, 1, 1, 8, 1)), steel, rods.length);
    rods.forEach(([p, q, radius], i) => {
      const along = q.clone().sub(p);
      const long = along.length();
      const turned = new THREE.Quaternion().setFromUnitVectors(UP, along.divideScalar(long));
      legs.setMatrixAt(i, new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(0.5), turned, v(radius, long, radius)));
    });
    legs.castShadow = true;
    group.add(legs);
    // The club's big banner in the middle, a sponsor's each side.
    const k = Math.min(1, (span * 0.95) / 5.8, (top - 0.1) / 2.1);
    const x = FRONT + 0.005;
    const right = v(0, 0, -1);
    const hung: Hung[] = [{ cell: "rug_big", at: v(x + 0.01, top - 1.05 * k, 0), wide: 2 * k, high: 2.1 * k, right }];
    for (const s of [-1, 1]) {
      hung.push({ cell: "schu", at: v(x, top - 0.6 * k, s * 1.96 * k), wide: 1.9 * k, high: 1.193 * k, right });
      if (deck > 0.95 && span > 6.5) hung.push({ cell: "sc", at: v(x, deck - 0.42, s * (half - 0.62)), wide: 1.08, high: 0.72, right });
    }
    hang(group, hung);
  };

  const ahead = v(Math.round(Math.cos(placement.facing)), 0, Math.round(Math.sin(placement.facing)));
  const right = v(-ahead.z, 0, ahead.x);
  const back = right.clone().negate();

  // Banners round the pits' side of the track, on red and white posts, standing back
  // from it so the drivers see all of it over them.
  const fence = () => {
    const [OUT, HIGH] = [0.75, 0.8];
    const half = (level ? trackLength : trackWidth) / 2;
    const deep = level ? trackWidth : trackLength;
    const edge = v(trackLength / 2, 0, trackWidth / 2).addScaledVector(ahead, -deep / 2);
    const stand = v(placement.x, 0, placement.y).sub(edge).dot(right);
    const clear = placement.span / 2 + STEPS_ROOM + 0.7;
    const runs: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3]> = []; // from, to, which way that is
    if (margins[side].gap > 2.4) {
      const at = (along: number) => edge.clone().addScaledVector(ahead, -OUT).addScaledVector(right, along);
      runs.push([at(half), at(stand + clear), back], [at(stand - clear), at(-half), back]);
    }
    if (margins[OPPOSITE[RIGHT_OF[side]]].gap > 2.4) {
      const from = edge.clone().addScaledVector(right, -(half + OUT));
      runs.push([from, from.clone().addScaledVector(ahead, deep), ahead]);
    }
    const order: Cell[] = ["rug", "schu", "hrcc", "rug", "sc", "rug", "schu", "mb", "rug", "hrcc", "ti"];
    const hung: Hung[] = [];
    const posts: THREE.Vector3[] = [];
    let n = 0;
    for (const [from, to, way] of runs) {
      const long = to.clone().sub(from).dot(way);
      if (long < 1.6) continue;
      for (let at = 0; ; n += 1) {
        const cell = order[n % order.length];
        const wide = (HIGH * CELLS[cell][2]) / CELLS[cell][3];
        if (at + wide > long) break;
        const mid = from.clone().addScaledVector(way, at + wide / 2);
        if (!tables.some((t) => Math.hypot(t.x - mid.x, t.y - mid.z) < 1.7)) {
          hung.push({ cell, at: mid.clone().setY(0.1 + HIGH / 2), wide, high: HIGH, right: way });
          for (const e of [-0.5, 0.5]) {
            const post = mid.clone().addScaledVector(way, e * (wide + 0.1));
            if (!posts.length || posts[posts.length - 1].distanceTo(post) > 0.05) posts.push(post);
          }
        }
        at += wide + 0.1;
      }
    }
    if (!hung.length) return;
    hang(hall, hung);
    // A post is a stack of red and white, as one mesh.
    const tube = new THREE.CylinderGeometry(0.024, 0.024, 1, 8, 8);
    const flat = keep(tube.toNonIndexed());
    tube.dispose();
    const paint = new THREE.Color();
    const at = flat.getAttribute("position");
    const colours: number[] = [];
    for (let i = 0; i < at.count; i += 3) {
      const y = (at.getY(i) + at.getY(i + 1) + at.getY(i + 2)) / 3 + 0.5;
      paint.setHex(Math.min(7, Math.floor(y * 8)) % 2 === 1 ? 0xc81c26 : 0xeeeeea);
      for (let k = 0; k < 3; k += 1) colours.push(paint.r, paint.g, paint.b);
    }
    flat.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
    const all = new THREE.InstancedMesh(flat, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })), posts.length);
    posts.forEach((p, i) => all.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, 0.5, p.z)));
    all.castShadow = true;
    hall.add(all);
  };

  type Line = [Pair, Pair, number, number]; // from, to, how wide, colour
  /** Straight lines on the floor, as one mesh. */
  const onFloor = (lines: Line[], height: number, roughness: number) => {
    const [positions, colours, indices]: number[][] = [[], [], []];
    const paint = new THREE.Color();
    lines.forEach(([[ax, ay], [bx, by], wide, colour], i) => {
      const long = Math.hypot(bx - ax, by - ay);
      const [ux, uy] = [((bx - ax) / long) * (wide / 2), ((by - ay) / long) * (wide / 2)];
      paint.setHex(colour);
      for (const [x, y] of [[ax - ux + uy, ay - uy - ux], [bx + ux + uy, by + uy - ux], [bx + ux - uy, by + uy + ux], [ax - ux - uy, ay - uy + ux]]) {
        positions.push(x, height, y);
        colours.push(paint.r, paint.g, paint.b);
      }
      for (const k of [0, 2, 1, 0, 3, 2]) indices.push(i * 4 + k);
    });
    const geometry = keep(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
    mesh.receiveShadow = true;
    hall.add(mesh);
  };

  /** The orange tape they lay round the inside of the track's edge. */
  const edgeTape = () => {
    const [a, x, y] = [0.2, trackLength - 0.2, trackWidth - 0.2];
    const corners: Pair[] = [[a, a], [x, a], [x, y], [a, y]];
    onFloor(corners.map((p, i): Line => [p, corners[(i + 1) % 4], 0.045, 0xdc3810]), 0.0015, 0.8);
  };

  /**
   * The hall's court markings, from its photos: green, white, blue and black, the
   * same at both ends. Places are [along from the drivers' left, out from their
   * wall] in the real hall. What the carpet covers is cut out.
   */
  const court = () => {
    const size = v(bounds.maxX - bounds.minX, 0, bounds.maxZ - bounds.minZ);
    const [wide, deep] = [Math.abs(right.dot(size)), Math.abs(ahead.dot(size))];
    const corner = v((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2).addScaledVector(ahead, -deep / 2).addScaledVector(right, -wide / 2);
    const [G, W, B, K] = [0x245234, 0xe6eaee, 0x1e4c9c, 0x26272c];
    const plan = [[G, 16.16, 5.1, 28.35, 5.1], [G, 28.35, 5.1, 28.35, 20.64], [W, 27.75, 3.3, 27.75, 22.4], [W, 16.16, 3.3, 27.75, 3.3],
      [W, 16.16, 4.3, 27.75, 4.3], [W, 25.1, 3.3, 25.1, 4.3], [W, 30, 1.6, 30, 24.1], [W, 16.16, 1.6, 30, 1.6], [W, 21.4, 1.6, 21.4, 7.6],
      [K, 26.6, 2.2, 26.6, 7.4], [K, 23.5, 7.4, 26.6, 7.4], [K, 16.16, 2.2, 30.6, 2.2], [K, 30.6, 2.2, 30.6, 23.5], [B, 16.16, 9.5, 30.3, 9.5], [B, 16.16, 0.9, 31.4, 0.9], [B, 31.4, 0.9, 31.4, 24.8]];
    for (let i = 0; i < 12; i += 1) {
      const [a, b] = [(Math.PI * i) / 12, (Math.PI * (i + 1)) / 12];
      plan.push([B, 25.2 + 3 * Math.cos(a), 3.5 + 3 * Math.sin(a), 25.2 + 3 * Math.cos(b), 3.5 + 3 * Math.sin(b)]);
      plan.push([K, 23.5 + 6.2 * Math.cos(a), 2.2 + 6.2 * Math.sin(a), 23.5 + 6.2 * Math.cos(b), 2.2 + 6.2 * Math.sin(b)]);
    }
    const lines: Line[] = [];
    for (const [colour, x0, y0, x1, y1] of plan)
      for (const flip of [false, true]) {
        const at = (x: number, y: number): Pair => {
          const p = corner.clone().addScaledVector(right, ((flip ? ACROSS - x : x) / ACROSS) * wide).addScaledVector(ahead, (y / LONG) * deep);
          return [p.x, p.z];
        };
        const [p, q] = [at(x0, y0), at(x1, y1)];
        // The part of it over the carpet, as shares of the way along.
        let [enter, leave] = [0, 1];
        for (const [k, end] of [[0, trackLength], [1, trackWidth]]) {
          const step = q[k] - p[k];
          if (Math.abs(step) < 1e-6) {
            if (p[k] < -0.03 || p[k] > end + 0.03) leave = -1;
            continue;
          }
          const [s, t] = [-p[k] / step, (end - p[k]) / step];
          enter = Math.max(enter, Math.min(s, t));
          leave = Math.min(leave, Math.max(s, t));
        }
        const point = (t: number): Pair => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        const shown = leave <= enter ? [[0, 1]] : [[0, enter], [leave, 1]];
        for (const [s, t] of shown) if (t - s > 0.01) lines.push([point(s), point(t), 0.05, colour]);
      }
    onFloor(lines, -0.002, 0.4);
  };

  stage();
  fence();
  edgeTape();
  court();
}
