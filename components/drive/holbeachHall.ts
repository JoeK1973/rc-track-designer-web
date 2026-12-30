// The Holbeach club's hall, worked out from Joe's photos: pale green painted
// blockwork with a dark green band round it, cream boards above, high windows with
// green curtains, a white roof on green frames with a long fabric air duct under
// its ridge, big grey heaters behind the drivers and the kitchen's hatch at the
// end on their right (scripts/holbeach_hall.gd in the Godot game is the same
// thing: keep them so).
//
// This hall is wide rather than deep: its frames go from the drivers' wall to the
// far one, so `bays` are places along those two walls, from the drivers' left. The
// real one is 14.6 x 26.07 m; other sizes get more or fewer bays, and leave out
// what no longer fits.

import * as THREE from "three";
import { HEATER_WIDE, HOLBEACH_HEATERS } from "@/lib/hallKind";
import type { ClubHallTools, Frame, Pair, Triple, WallName } from "./clubHall";
import { paintedWall, type Rolls } from "./fodHall";
import { hallFittings, shade } from "./hallFittings";

const ACROSS = 26.07;
const FRAMES = [0, 5.34, 10.68, 15.93, 21.03, 26.07];
const TOP = 6.75;
const SLOPE = 0.15;
const BEAM = 0.32;
const PURLIN = 0.18;
const DOOR = 2.05;
const PLINTH = 0.2;
/** The windows, high up in the boards. */
const SILL = 4.16;
const HEADS = 6.48;
const PANE = 1.75;
const RECESS = 0.25;
const END_SILL = 4.6;
const END_PANE = 1.4;

const FRAME_GREEN = 0x4f7d62;
const ROOF_WHITE = 0xd6d3ca;
const PURLINS = 0x363436;
const CLOTH = 0x0b7a46;
const CREAM = 0xe4ded4;
const DOORS = 0x2b1d1c;
const WINDOW_FRAME = 0x3b2b2e;
const HEATER = 0x4b4e54;
const HEATER_SIDE = 0x2c2d31;
const BLACK = 0x17181a;
const WHITE = 0xe8e8e4;
const PLASTIC = 0xd9d6ca;
const STAINLESS = 0xb4b9be;
const RED = 0xb82226;
const GREEN = 0x146b3c;

/** Black, in 2 m rolls with yellow tape over the joins. */
export const HOLBEACH_ROLLS: Rolls = { wide: 2, shades: 0.05, tape: [0.62, 0.5, 0.07] };
/** The height of the middle of the windows. */
export const HOLBEACH_VIEW = 5;

export const holbeachRidge = (hallLength: number) => TOP + Math.min(2.2, (hallLength / 2) * SLOPE);

export function holbeachBays(width: number) {
  const n = Math.max(2, Math.round(width / 5.2));
  return Array.from({ length: n + 1 }, (_, i) => (n === FRAMES.length - 1 ? (FRAMES[i] * width) / ACROSS : (width * i) / n));
}

/** Pale green blocks, a dark green band, and smooth cream boards with a strip over each join. */
export const HOLBEACH_WALL = paintedWall(
  "vec3(0.60, 0.77, 0.50)",
  `  if (p.y > 2.46) {
    vec2 fw = max(fwidth(p), vec2(1e-4));
    vec2 size2 = vec2(1.2, 1.75);
    vec2 b = vec2(p.x, p.y - 2.77) / size2;
    float strip = max(joint(b.x, fw.x / size2.x, 0.022 / size2.x), joint(b.y, fw.y / size2.y, 0.012 / size2.y) * 0.6);
    vec3 boards = vec3(0.80, 0.78, 0.745) * (0.97 + 0.05 * (big - 0.5)) * mix(vec3(1.0), vec3(0.93, 0.90, 0.84), strip);
    colour = mix(vec3(0.065, 0.175, 0.105) * (0.94 + 0.12 * (big - 0.5)), boards, step(2.77, p.y));
    blockTilt = vec2(0.0);
  }
`
);

type Hole = { u0: number; u1: number; y0: number; y1: number };

/** Everything in it, into the hall's batches. A heater the rostrum (stage) would have to stand in front of is left out. */
export function buildHolbeachHall(tools: ClubHallTools, stage: { x: number; z: number; long: number }) {
  const { walls, length, width, ridge, bays, batch, box, bar, disc } = tools;
  const { poly, room, frameRound, exitBox, curtain, extinguisher } = hallFittings(tools, DOOR);
  const offset = (frame: Frame, x: number, y: number, z: number) => frame.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z));
  const roofBox = (frame: Frame, colour: number, pos: Triple, dims: Triple) => box("roof", frame, colour, pos, dims, true);
  /** The roof rises from the drivers' wall and the far one to the middle. */
  const roofOver = (deep: number) => TOP + (ridge - TOP) * (1 - Math.abs((2 * deep) / length - 1));

  // Openings -------------------------------------------------------------------

  const holes: Record<WallName, Hole[]> = { a: [], b: [], c: [], d: [] };
  // A window in every bay but the one at the drivers' left.
  for (let i = 1; i < bays.length - 1; i += 1) {
    const mid = (bays[i] + bays[i + 1]) / 2;
    if (bays[i + 1] - bays[i] <= 3.9) continue;
    holes.a.push({ u0: mid - PANE / 2, u1: mid + PANE / 2, y0: SILL, y1: HEADS });
    holes.c.push({ u0: width - mid - PANE / 2, u1: width - mid + PANE / 2, y0: SILL, y1: HEADS });
  }
  for (const u of [1.6, 5.46]) if (u + 1.4 < length) holes.b.push({ u0: u - END_PANE / 2, u1: u + END_PANE / 2, y0: END_SILL, y1: HEADS });
  const hatch: Hole | null = length > 3.6 && room("b", 1.58, 2.8) ? { u0: 0.61, u1: 2.55, y0: 0.9, y1: 2.04 } : null;
  if (hatch) holes.b.push(hatch);

  // The shell ------------------------------------------------------------------

  const wallId: Record<WallName, number> = { a: 0, b: 1, c: 2, d: 3 };
  const wallPiece = (name: WallName, points: Pair[]) =>
    poly("wall", walls[name], points.map(([u, y]): Triple => [u, y, 0]), [0, 0, 1], 0xffffff, false, points, [0, 0, 0, wallId[name]]);

  /** A wall with its openings left out, in cells whose corners all meet so that nothing shows between them. */
  const wallRound = (name: WallName) => {
    const end = name === "b" || name === "d";
    const long = end ? length : width;
    const places = (values: number[]) => [...new Set(values)].sort((p, q) => p - q);
    const across = places([0, long, ...(end ? [long / 2] : []), ...holes[name].flatMap((h) => [h.u0, h.u1])]);
    const up = places([0, TOP, ...holes[name].flatMap((h) => [h.y0, h.y1])]);
    for (let i = 0; i < across.length - 1; i += 1) {
      const [u0, u1] = [across[i], across[i + 1]];
      const u = (u0 + u1) / 2;
      for (let k = 0; k < up.length - 1; k += 1) {
        const y = (up[k] + up[k + 1]) / 2;
        if (!holes[name].some((h) => u > h.u0 && u < h.u1 && y > h.y0 && y < h.y1))
          wallPiece(name, [[u0, up[k]], [u1, up[k]], [u1, up[k + 1]], [u0, up[k + 1]]]);
      }
      // The gable (a triangle at each end).
      if (end) wallPiece(name, [[u0, TOP], [u1, TOP], ...[u1, u0].filter((v) => roofOver(v) > TOP + 0.001).map((v): Pair => [v, roofOver(v)])]);
    }
    box("matte", walls[name], BLACK, [long / 2, PLINTH / 2, 0.011], [long, PLINTH, 0.022]);
  };

  /** The four sides of an opening, going this far back into the wall. */
  const reveal = (side: Frame, h: Hole, deep: number, colour: number) => {
    const faces: Array<[Pair, Pair, Triple]> = [
      [[h.u0, h.y0], [h.u1, h.y0], [0, 1, 0]],
      [[h.u0, h.y1], [h.u1, h.y1], [0, -1, 0]],
      [[h.u0, h.y0], [h.u0, h.y1], [1, 0, 0]],
      [[h.u1, h.y0], [h.u1, h.y1], [-1, 0, 0]],
    ];
    for (const [p, q, normal] of faces) poly("matte", side, [[p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], -deep], [p[0], p[1], -deep]], normal, colour);
  };

  /**
   * A dark framed window of four panes set back in the wall, with its curtains:
   * a pair in the long walls, one on the right in the end one.
   */
  const highWindow = (name: WallName, h: Hole) => {
    const BAR = 0.07;
    const side = walls[name];
    const [wide, high] = [h.u1 - h.u0, h.y1 - h.y0];
    const [midU, midY] = [(h.u0 + h.u1) / 2, (h.y0 + h.y1) / 2];
    reveal(side, h, RECESS, CREAM);
    poly("view", side, [[h.u0, h.y0, -RECESS], [h.u1, h.y0, -RECESS], [h.u1, h.y1, -RECESS], [h.u0, h.y1, -RECESS]], [0, 0, 1], 0xffffff);
    const z = -RECESS + 0.025;
    for (const x of [h.u0 + BAR / 2, midU, h.u1 - BAR / 2]) box("satin", side, WINDOW_FRAME, [x, midY, z], [BAR, high, 0.05]);
    for (const y of [h.y0 + BAR / 2, h.y0 + high * 0.47, h.y1 - BAR / 2]) box("satin", side, WINDOW_FRAME, [midU, y, z - 0.002], [wide, BAR, 0.05]);
    box("matte", side, shade(CREAM, 0.3), [midU, h.y0 - 0.015, 0.012], [wide + 0.08, 0.03, 0.024]);
    let rail: Pair = [h.u0 - 0.85, h.u1 + 0.85];
    if (name === "b") {
      rail = [h.u0 - 0.05, h.u1 + 0.6];
      curtain(side, h.u1 - 0.14, h.u1 + 0.56, 3.87, 6.5, 0.1, CLOTH, 0.8);
    } else {
      curtain(side, h.u0 - 0.8, h.u0 - 0.16, 3.85, 6.5, 0.1, CLOTH, 0.8);
      curtain(side, h.u1 + 0.16, h.u1 + 0.8, 3.85, 6.5, 0.1, CLOTH, 0.8);
    }
    box("matte", side, CREAM, [(rail[0] + rail[1]) / 2, 6.52, 0.1], [rail[1] - rail[0], 0.035, 0.03]);
  };

  const buildWalls = () => {
    for (const name of ["a", "b", "c", "d"] as const) {
      wallRound(name);
      for (const h of holes[name]) if (h.y0 > 3) highWindow(name, h);
    }
  };

  const panelLamp = (t: Frame) => {
    tools.lampAt(t);
    roofBox(t, 0xe6e6e2, [0, 0.02, 0], [0.62, 0.07, 0.62]);
    box("glow", t, 0xfffaed, [0, -0.02, 0], [0.54, 0.012, 0.54], true, 5);
  };

  /** One side of a frame: an I-beam from a plate on the wall up to the ridge. */
  const rafter = (t: Frame, x: number, slope: number) => {
    const under = -PURLIN - BEAM;
    roofBox(t, FRAME_GREEN, [x, -PURLIN - BEAM / 2, slope / 2], [0.03, BEAM, slope]);
    for (const y of [-PURLIN - 0.01, under]) roofBox(t, FRAME_GREEN, [x, y, slope / 2], [0.16, 0.02, slope]);
    roofBox(t, FRAME_GREEN, [x, under + BEAM / 2 - 0.06, 0.03], [0.2, BEAM + 0.14, 0.04]);
    // Deeper where the two halves meet.
    roofBox(t, FRAME_GREEN, [x, under - 0.06, slope - 0.35], [0.03, 0.14, 0.7]);
  };

  const buildRoof = () => {
    const rise = ridge - TOP;
    const slope = Math.hypot(length / 2, rise);
    // A frame for each slope: x along the hall, y out through the roof, z up it.
    const slopeFrame = (along: number, x: number, z: number) => {
      const xAxis = new THREE.Vector3(along, 0, 0);
      const zAxis = new THREE.Vector3(0, rise, (along * length) / 2).normalize();
      return walls.a.clone().multiply(new THREE.Matrix4().makeBasis(xAxis, zAxis.clone().cross(xAxis), zAxis).setPosition(x, TOP, z));
    };
    const purlins = Math.max(3, Math.round(slope / 1.5));
    [slopeFrame(1, 0, 0), slopeFrame(-1, width, length)].forEach((t, s) => {
      poly("roof", t, [[0, 0, 0], [width, 0, 0], [width, 0, slope], [0, 0, slope]], [0, -1, 0], ROOF_WHITE, true,
        [[0, 0], [width, 0], [width, slope], [0, slope]], [1, 0, 0, 0]);
      for (let i = 0; i <= purlins; i += 1)
        roofBox(t, PURLINS, [width / 2, -PURLIN / 2, i === purlins ? slope - 0.2 : 0.12 + ((slope - 0.2) * i) / purlins], [width, PURLIN, 0.065]);
      for (let i = 0; i < bays.length - 1; i += 1) {
        const x0 = s === 0 ? bays[i] : width - bays[i + 1];
        const x1 = s === 0 ? bays[i + 1] : width - bays[i];
        panelLamp(offset(t, (x0 + x1) / 2, -PURLIN - 0.06, slope * 0.5));
        if (i > 1 && s === 0) roofBox(t, BLACK, [x0 + 0.9, -PURLIN - 0.16, slope * 0.27], [0.12, 0.32, 0.12]);
        // Braced in the two end bays: two crosses up each slope.
        if (i === 0 || i === bays.length - 2)
          for (const k of [0, 1]) {
            const z0 = slope * (0.02 + 0.48 * k);
            const z1 = slope * (0.48 + 0.48 * k);
            bar("roof", t, FRAME_GREEN, [x0, -0.24, z0], [x1, -0.24, z1], [0.06, 0.06]);
            bar("roof", t, FRAME_GREEN, [x0, -0.31, z1], [x1, -0.31, z0], [0.06, 0.06]);
          }
      }
      for (let i = 1; i < bays.length - 1; i += 1) rafter(t, s === 0 ? bays[i] : width - bays[i], slope);
    });
    if (width > 14 && length > 8) duct();
  };

  /**
   * The white fabric air duct hanging along under the ridge, a little slack, and
   * the basketball hoop's winch and folded arms beside its end.
   */
  function duct() {
    const ROUND = 14;
    const RADIUS = 0.38;
    const from = width * 0.24;
    const to = width * 0.79;
    const y = ridge - 1.75;
    const z = length / 2;
    const cloth = 0xe2e0d8;
    const rings = Math.max(6, Math.round((to - from) / 0.45));
    const b = batch("roof", true);
    const first = b.positions.length / 3;
    const paint = new THREE.Color();
    for (let i = 0; i <= rings; i += 1) {
      const x = from + ((to - from) * i) / rings;
      for (let k = 0; k <= ROUND; k += 1) {
        const a = (Math.PI * 2 * k) / ROUND;
        const r = RADIUS * (1 + 0.035 * Math.sin(i * 2.3 + Math.sin(a) * 2) + 0.02 * Math.sin(i * 1.1 + a * 3));
        const at = new THREE.Vector3(x, y + Math.sin(a) * r, z + Math.cos(a) * r).applyMatrix4(walls.a);
        const n = new THREE.Vector3(0.12 * Math.sin(i * 2.3), Math.sin(a), Math.cos(a)).transformDirection(walls.a);
        paint.setHex(shade(cloth, -0.05 - 0.05 * Math.sin(i * 1.7 + a)));
        b.positions.push(at.x, at.y, at.z);
        b.normals.push(n.x, n.y, n.z);
        b.colours.push(paint.r, paint.g, paint.b);
        b.uvs.push(x, a);
        b.info.push(0, 0, 0, 0);
      }
    }
    for (let i = 0; i < rings; i += 1)
      for (let k = 0; k < ROUND; k += 1) {
        const p = first + i * (ROUND + 1) + k;
        const q = p + ROUND + 1;
        b.indices.push(p, q + 1, p + 1, p, q, q + 1);
      }
    for (const [x, out] of [[from, -1], [to, 1]])
      poly("roof", walls.a, Array.from({ length: ROUND }, (_, k): Triple => {
        const a = (Math.PI * 2 * k) / ROUND;
        return [x, y + Math.sin(a) * RADIUS * 0.98, z + Math.cos(a) * RADIUS * 0.98];
      }), [out, 0, 0], shade(cloth, -0.08), true);
    for (let i = 1; i < bays.length - 1; i += 1)
      if (bays[i] > from && bays[i] < to) bar("roof", walls.a, PURLINS, [bays[i], y + RADIUS, z], [bays[i], ridge - 0.4, z], [0.02, 0.02]);
    for (const [i, out] of [[1, -1], [bays.length - 2, 1]]) {
      const [x, h, d] = [bays[i] + out * 0.3, ridge - 0.72, z - 0.75];
      roofBox(walls.a, BLACK, [x, h, d], [0.3, 0.26, 0.3]);
      for (const s of [-0.55, 0.55]) bar("roof", walls.a, PURLINS, [x, h, d + s], [x + out * 1.9, h - 0.1, d + s], [0.05, 0.05]);
      bar("roof", walls.a, PURLINS, [x + out * 1.9, h - 0.1, d - 0.9], [x + out * 1.9, h - 0.1, d + 0.9], [0.05, 0.05]);
      bar("roof", walls.a, PURLINS, [x, h, d - 0.9], [x, h, d + 0.9], [0.05, 0.05]);
    }
  }

  // What's on the walls ----------------------------------------------------------

  /** A pair of dark brown doors; the fire doors have push bars and notices. */
  const darkDoors = (side: Frame, u: number, wide: number, fire: boolean) => {
    frameRound(side, u, wide, shade(DOORS, -0.25));
    box("matte", side, BLACK, [u, DOOR / 2, 0.012], [wide - 0.1, DOOR - 0.05, 0.024]);
    const leaf = wide / 2 - 0.06;
    for (const s of [-1, 1]) {
      const cu = u + s * (leaf / 2 + 0.005);
      box("satin", side, DOORS, [cu, DOOR / 2 - 0.02, 0.022], [leaf, DOOR - 0.07, 0.035]);
      if (fire) {
        box("metal", side, STAINLESS, [cu, 1, 0.095], [leaf - 0.1, 0.04, 0.035]);
        for (const x of [-1, 1]) box("metal", side, STAINLESS, [cu + x * (leaf / 2 - 0.07), 1.03, 0.07], [0.05, 0.13, 0.07]);
        box("matte", side, WHITE, [cu, 1.5 + s * 0.05, 0.041], [0.3, 0.21, 0.004]);
      } else box("metal", side, shade(STAINLESS, 0.3), [u + s * 0.1, 1.25, 0.042], [0.08, 0.34, 0.008]);
    }
    if (fire) {
      box("metal", side, STAINLESS, [u, DOOR / 2, 0.046], [0.018, DOOR - 0.1, 0.012]);
      box("matte", side, GREEN, [u + leaf / 2, 1.15, 0.041], [0.42, 0.09, 0.005]);
      box("matte", side, WHITE, [u + leaf / 2, 1.15, 0.043], [0.3, 0.025, 0.005]);
    } else {
      box("matte", side, WHITE, [u + leaf / 2, 1.55, 0.041], [0.21, 0.3, 0.004]);
      box("matte", side, 0x2d4da0, [u + leaf / 2, 1.6, 0.043], [0.17, 0.14, 0.004]);
    }
  };

  const singleDarkDoor = (side: Frame, u: number, wide: number) => {
    frameRound(side, u, wide, shade(DOORS, -0.25));
    box("satin", side, DOORS, [u, DOOR / 2 - 0.02, 0.02], [wide - 0.11, DOOR - 0.07, 0.035]);
    box("matte", side, WHITE, [u, 1.55, 0.039], [0.2, 0.28, 0.004]);
    box("matte", side, 0x3a4aa8, [u, 1.27, 0.039], [0.18, 0.2, 0.004]);
    box("metal", side, STAINLESS, [u - wide / 2 + 0.14, 1.02, 0.06], [0.12, 0.025, 0.025]);
  };

  /** The way through to the rest of the building, with a paler room beyond. */
  const wayThrough = (side: Frame, u: number, wide: number) => {
    frameRound(side, u, wide, shade(DOORS, -0.1));
    box("matte", side, 0x8d897c, [u, DOOR / 2, 0.006], [wide - 0.1, DOOR - 0.05, 0.012]);
    box("matte", side, 0x5a4a38, [u, 0.15, 0.008], [wide - 0.1, 0.3, 0.012]);
    box("satin", side, DOORS, [u + wide / 2 - 0.14, DOOR / 2, 0.01], [0.18, DOOR - 0.06, 0.016]);
  };

  /** The hatch through to the kitchen, its shutters folded back on the wall. */
  const kitchen = (side: Frame, h: Hole) => {
    const DEEP = 0.7;
    const grey = 0x9da0a2;
    const [midU, midY, wide, high] = [(h.u0 + h.u1) / 2, (h.y0 + h.y1) / 2, h.u1 - h.u0, h.y1 - h.y0];
    reveal(side, h, DEEP, 0x6e665a);
    box("matte", side, 0x8a7860, [midU, midY, -DEEP], [wide, high, 0.01]);
    box("glow", side, 0xffe6b8, [midU + 0.2, h.y1 - 0.1, -DEEP + 0.02], [0.9, 0.06, 0.02], false, 1.1);
    // Shelves, cupboards and what's on them.
    box("satin", side, 0x3a3430, [h.u0 + 0.4, h.y0 + 0.62, -DEEP + 0.12], [0.7, 0.6, 0.22]);
    box("satin", side, STAINLESS, [h.u1 - 0.45, h.y0 + 0.3, -DEEP + 0.15], [0.6, 0.45, 0.28]);
    for (const [x, tall, w, colour] of [[0.95, 0.2, 0.09, RED], [1.1, 0.26, 0.1, WHITE], [1.24, 0.17, 0.08, 0xe0b028]])
      box("satin", side, colour, [h.u0 + x, h.y0 + tall / 2 + 0.02, -0.4], [w, tall, w]);
    box("satin", side, 0xc9c4b8, [midU, h.y0 + 0.005, -DEEP / 2 + 0.1], [wide + 0.04, 0.035, DEEP + 0.2]);
    for (const s of [-1, 1]) {
      const edge = s < 0 ? h.u0 : h.u1;
      box("satin", side, grey, [edge + s * 0.25, midY, 0.035], [0.48, high + 0.06, 0.03]);
      box("satin", side, shade(grey, -0.25), [edge + s * 0.25, midY, 0.051], [0.012, high, 0.004]);
    }
  };

  const notices = (side: Frame, u: number) => {
    box("satin", side, 0x6b6d6e, [u, 1.6, 0.01], [1, 0.8, 0.02]);
    for (const [x, y, w, h, colour] of [[-0.36, 0.24, 0.2, 0.24, 0x3f8f5c], [-0.36, -0.14, 0.2, 0.34, RED], [-0.06, 0.18, 0.28, 0.34, WHITE],
      [-0.06, -0.2, 0.26, 0.3, 0xd9dcd2], [0.3, 0.16, 0.3, 0.4, WHITE], [0.3, -0.24, 0.3, 0.24, 0xcfd8e2]])
      box("matte", side, colour, [u + x, 1.6 + y, 0.022], [w, h, 0.004]);
  };

  /** A tall dark grey fan heater, with louvres along its top and foot. */
  const tallHeater = (side: Frame, u: number) => {
    const [WIDE, HIGH, DEEP] = [HEATER_WIDE, 2.27, 0.41];
    box("satin", side, HEATER_SIDE, [u, HIGH / 2 + 0.04, DEEP / 2], [WIDE, HIGH - 0.08, DEEP]);
    box("matte", side, BLACK, [u, 0.05, DEEP / 2 - 0.03], [WIDE - 0.06, 0.1, DEEP - 0.06]);
    for (const [middle, high] of [[0.45, 0.52], [0.9, 1.22], [1.75, 0.46]]) box("satin", side, HEATER, [u, middle, DEEP + 0.004], [WIDE - 0.1, high - 0.012, 0.01]);
    for (const y of [0.16, 2.11]) {
      box("matte", side, 0x101113, [u, y, DEEP + 0.004], [WIDE - 0.1, 0.19, 0.008]);
      for (let k = 0; k < 4; k += 1) box("satin", side, HEATER, [u, y + (k - 1.5) * 0.046, DEEP + 0.01], [WIDE - 0.12, 0.014, 0.01]);
    }
  };

  const callPoint = (side: Frame, u: number) => {
    box("satin", side, RED, [u, 1.93, 0.025], [0.1, 0.1, 0.05]);
    box("matte", side, WHITE, [u, 1.93, 0.027], [0.05, 0.05, 0.05]);
    box("matte", side, RED, [u, 1.76, 0.004], [0.1, 0.13, 0.008]);
  };

  /** The far wall: two pairs of fire doors, and the conduits by them. */
  const buildWallA = () => {
    const a = walls.a;
    const spots = [(bays[1] + bays[2]) / 2 - 0.13];
    if (bays.length > 3) spots.push((bays[bays.length - 2] + bays[bays.length - 1]) / 2 + 0.1);
    for (const u of spots) {
      if (!room("a", u, 1.95, true)) continue;
      darkDoors(a, u, 1.75, true);
      exitBox(a, u + 0.45, 2.24);
      box("matte", a, WHITE, [u - 0.05, 2.25, 0.035], [0.42, 0.1, 0.07]);
      callPoint(a, u + 1.25);
    }
    // A white conduit down from the band.
    for (let i = 1; i < bays.length - 1; i += 1) {
      box("matte", a, WHITE, [bays[i] - 1.2, 2.2, 0.02], [0.035, 0.52, 0.04]);
      box("matte", a, WHITE, [bays[i] - 1.2, 1.93, 0.03], [0.07, 0.12, 0.06]);
    }
  };

  /** The end on the drivers' right: the kitchen hatch, the doors, plaques, the notice board and a way through. */
  const buildWallB = () => {
    const b = walls.b;
    if (hatch) kitchen(b, hatch);
    if (room("b", 3.5, 0.5)) {
      box("matte", b, PLASTIC, [3.5, 2.12, 0.05], [0.42, 0.24, 0.1]);
      box("matte", b, RED, [3.44, 2.1, 0.102], [0.05, 0.05, 0.004]);
      bar("matte", b, 0x6d6f70, [3.5, 2.24, 0.015], [3.5, roofOver(3.5) - 0.2, 0.015], [0.025, 0.025]);
    }
    if (room("b", 7.1, 2.1, true)) {
      darkDoors(b, 7.1, 1.9, false);
      disc(b, RED, [6.6, 2.26, 0], 0.1, 0.05, "satin");
      box("satin", b, RED, [7.03, 2.25, 0.04], [0.09, 0.09, 0.08]);
      box("matte", b, WHITE, [7.13, 4.41, 0.05], [0.34, 0.15, 0.1]);
    }
    for (const [u, wide, colour] of [[9.65, 0.42, 0x3a2a1c], [10.3, 0.4, 0x8a6a30], [10.8, 0.2, 0xb8b4a6]])
      if (room("b", u, wide)) box("satin", b, colour, [u, 1.92, 0.012], [wide, 0.24, 0.024]);
    if (room("b", 11.5, 1.05)) notices(b, 11.5);
    if (room("b", 12.65, 1.2, true)) wayThrough(b, 12.65, 1.1);
  };

  /** Behind the drivers: the tall heaters, with a door by the last of them (this wall's left is the drivers' right). */
  const buildWallC = () => {
    const at = new THREE.Vector3(stage.x, 0, stage.z).applyMatrix4(walls.c.clone().invert()).x;
    for (const u of HOLBEACH_HEATERS.map((part) => width * part))
      if (Math.abs(u - at) > (stage.long + HEATER_WIDE) / 2 && room("c", u, 1.75, true)) tallHeater(walls.c, u);
    if (!room("c", width - 1.88, 1.05, true)) return;
    singleDarkDoor(walls.c, width - 1.88, 0.95);
    if (room("c", width - 0.95, 0.4)) extinguisher(walls.c, width - 0.95);
  };

  /** The plain end on the drivers' left: one pair of fire doors. */
  const buildWallD = () => {
    const d = walls.d;
    if (room("d", 1.41, 1.95, true)) {
      darkDoors(d, 1.41, 1.8, true);
      exitBox(d, 1.45, 2.24);
      callPoint(d, 2.7);
    }
    if (length > 9) {
      box("matte", d, WHITE, [7.33, 2.67, 0.02], [0.5, 0.1, 0.04]);
      box("matte", d, WHITE, [7.46, 4.63, 0.05], [0.34, 0.2, 0.1]);
    }
  };

  buildWalls();
  buildRoof();
  buildWallA();
  buildWallB();
  buildWallC();
  buildWallD();
}
