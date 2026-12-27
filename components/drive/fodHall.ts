// The Forest of Dean club's hall, worked out from photos of the real one: white
// painted blockwork, a low roof on dark green portal frames, green carpet with
// bare concrete at the far end, and the green curtains, lighting truss, windows
// and doors in their real places (scripts/fod_hall.gd in the Godot game is the
// same thing: keep them so). clubHall.ts has the frames of the four walls and
// everything that turns shapes into meshes.
//
// The real one is 29.5 x 25.9 m; other sizes get more or fewer bays, and leave
// out what no longer fits.

import * as THREE from "three";
import type { ClubHallTools, Frame, MaterialName, Pair, Triple, WallName } from "./clubHall";

const LONG = 29.5;
/** How far along the frames stand in the real one. */
const REAL_BAYS = [0, 6.26, 12.61, 19.02, 25.02, 29.5];
const WALL_TOP = 3.8;
const FALL = 0.09; // the roof's slope
const HEAD = 2.025; // tops of the doors
const PURLIN = 0.18;
const RAFTER = 0.36;
/** The blockwork piers under the frames. */
const PIER_WIDE = 0.45;
const PIER_DEEP = 0.33;
const PIER_TOP = 2.7;

const DARK_GREEN = 0x1b332e;
const CURTAIN = 0x0f5d50;
const PANEL = 0x174a4e;
const GREY_STEEL = 0x5c605f;
const SHEETS = 0x9aa0a1;
const PAINTED = 0xe6e5de;
const SILVER = 0xc2c6ca;
const CHAIR = 0x3f6957;
const OAK = 0xc49866;
const BLACK = 0x17181a;
const WHITE = 0xe8e8e4;
const PLASTIC = 0xd9d6ca;
const STAINLESS = 0xb4b9be;
const RED = 0xb82226;
const GREEN = 0x146b3c;

export const fodRidge = (hallWidth: number) => WALL_TOP + Math.min(1.6, (hallWidth / 2) * FALL);

/** How far the piers stand out: less than the real ones where they'd stand over the track. */
export const fodPier = (gap: number) => Math.min(PIER_DEEP, Math.max(0.15, gap + 0.1));

export function fodBays(length: number) {
  const n = Math.max(2, Math.round(length / 5.8));
  return Array.from({ length: n + 1 }, (_, i) => (n === REAL_BAYS.length - 1 ? (REAL_BAYS[i] * length) / LONG : (length * i) / n));
}

/** A colour part of the way to white (above 0) or black (below). */
function shade(colour: number, by: number) {
  const part = (v: number) => Math.round(by > 0 ? v + (255 - v) * by : v * (1 + by));
  return (part(colour >> 16) << 16) | (part((colour >> 8) & 255) << 8) | part(colour & 255);
}

type Gaps = Record<WallName, number>;

/** Everything in it, into the hall's batches. Gives the bare concrete, as [x, z, x, z]. */
export function buildFodHall(tools: ClubHallTools, gaps: Gaps): Array<[number, number, number, number]> {
  const { walls, length, width, ridge, bays, keepClear, noBoards, batch, add, box, bar, disc, runningMan, arrow, shapes } = tools;
  const taken: Record<WallName, Pair[]> = { a: [], b: [], c: [], d: [] };
  const roofAt = (across: number) => WALL_TOP + (ridge - WALL_TOP) * (1 - Math.abs((2 * across) / width - 1));
  const roofBox = (frame: Frame, colour: number, pos: Triple, dims: Triple) => box("roof", frame, colour, pos, dims, true);
  const offset = (frame: Frame, x: number, y: number, z: number) => frame.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z));

  /** A flat patch through these points, seen from the side its normal points to. */
  const poly = (
    material: MaterialName,
    frame: Frame,
    points: Triple[],
    normal: Triple,
    colour: number,
    roof = false,
    uvs?: Pair[],
    info: [number, number, number, number] = [0, 0, 0, 0]
  ) => {
    const b = batch(material, roof);
    const first = b.positions.length / 3;
    const n = new THREE.Vector3(...normal);
    const [p, q, s] = points.map((v) => new THREE.Vector3(...v));
    const flip = q.clone().sub(p).cross(s.clone().sub(p)).dot(n) < 0;
    const out = n.transformDirection(frame);
    const paint = new THREE.Color(colour);
    points.forEach((v, i) => {
      const at = new THREE.Vector3(...v).applyMatrix4(frame);
      b.positions.push(at.x, at.y, at.z);
      b.normals.push(out.x, out.y, out.z);
      b.colours.push(paint.r, paint.g, paint.b);
      b.uvs.push(...(uvs ? uvs[i] : ([v[0], v[1]] as Pair)));
      b.info.push(...info);
    });
    for (let i = 1; i < points.length - 1; i += 1) b.indices.push(first, first + (flip ? i + 1 : i), first + (flip ? i : i + 1));
  };

  // The shell ---------------------------------------------------------------

  const wallId: Record<WallName, number> = { a: 0, b: 1, c: 2, d: 3 };
  const wallStrip = (name: WallName, u0: number, u1: number, h0: number, h1: number) =>
    poly("wall", walls[name], [[u0, 0, 0], [u1, 0, 0], [u1, h1, 0], [u0, h0, 0]], [0, 0, 1], 0xffffff, false, undefined, [0, 0, 0, wallId[name]]);

  const speaker = (side: Frame, u: number, y: number, z: number) => {
    box("matte", side, BLACK, [u, y, z + 0.16], [0.44, 0.27, 0.26]);
    box("matte", side, 0x2a2c2e, [u, y, z + 0.293], [0.41, 0.24, 0.006]);
    box("matte", side, BLACK, [u, y, z + 0.02], [0.1, 0.1, 0.06]);
  };

  /** A blockwork pier with a steel frame's foot on it, and a loudspeaker. */
  const pier = (name: WallName, u: number) => {
    const side = walls[name];
    const half = PIER_WIDE / 2;
    const deep = fodPier(gaps[name]);
    const faces: Array<[Triple, Triple, Triple]> = [
      [[u - half, 0, deep], [u + half, 0, deep], [0, 0, 1]],
      [[u - half, 0, 0], [u - half, 0, deep], [-1, 0, 0]],
      [[u + half, 0, deep], [u + half, 0, 0], [1, 0, 0]],
    ];
    for (const [a, b, normal] of faces) {
      const far = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const u0 = u - half;
      poly("wall", side, [a, b, [b[0], PIER_TOP, b[2]], [a[0], PIER_TOP, a[2]]], normal, 0xffffff, false,
        [[u0, 0], [u0 + far, 0], [u0 + far, PIER_TOP], [u0, PIER_TOP]], [0, 0, 0, wallId[name]]);
    }
    box("matte", side, PAINTED, [u, PIER_TOP + 0.01, deep / 2], [PIER_WIDE, 0.02, deep]);
    speaker(side, u, 2.52, deep);
    const stretch: Pair = [u - half - 0.05, u + half + 0.05];
    keepClear[name].push(stretch);
    taken[name].push(stretch);
  };

  const buildWalls = () => {
    for (const name of ["b", "d"] as const) {
      wallStrip(name, 0, length, WALL_TOP, WALL_TOP);
      for (let i = 1; i < bays.length - 1; i += 1) pier(name, name === "d" ? bays[i] : length - bays[i]);
    }
    for (const name of ["a", "c"] as const) {
      wallStrip(name, 0, width / 2, WALL_TOP, ridge);
      wallStrip(name, width / 2, width, ridge, WALL_TOP);
    }
  };

  const batten = (frame: Frame) => {
    roofBox(frame, 0xd8dbdb, [0, 0.02, 0], [2, 0.05, 0.13]);
    box("glow", frame, 0xf7faff, [0, -0.02, 0], [1.96, 0.035, 0.09], true, 6.4);
  };

  /** One side of a portal frame: a deep green I-beam with a haunch down to its pier. */
  const portal = (t: Frame, x: number, slope: number) => {
    const under = -PURLIN - RAFTER;
    roofBox(t, DARK_GREEN, [x, -PURLIN - RAFTER / 2, slope / 2], [0.03, RAFTER, slope]);
    for (const y of [-PURLIN - 0.01, under]) roofBox(t, DARK_GREEN, [x, y, slope / 2], [0.17, 0.02, slope]);
    const foot = PIER_TOP - WALL_TOP;
    const reach = Math.min(2.4, slope * 0.3);
    for (const f of [-1, 1]) {
      const at = x + f * 0.015;
      poly("roof", t, [[at, under, 0], [at, foot, 0], [at, foot, PIER_DEEP], [at, under, reach]], [f, 0, 0], DARK_GREEN, true);
    }
    bar("roof", t, DARK_GREEN, [x, foot, PIER_DEEP], [x, under, reach], [0.17, 0.02]);
    roofBox(t, DARK_GREEN, [x, foot, PIER_DEEP / 2], [0.2, 0.03, PIER_DEEP]);
    roofBox(t, DARK_GREEN, [x, (under + foot) / 2, PIER_DEEP - 0.02], [0.17, under - foot, 0.02]);
  };

  const buildRoof = () => {
    const rise = ridge - WALL_TOP;
    const slope = Math.hypot(width / 2, rise);
    // A frame for each slope: x along the hall, y out through the roof, z up it.
    const slopeFrame = (along: number, across: number, x: number, z: number) => {
      const xAxis = new THREE.Vector3(along, 0, 0);
      const zAxis = new THREE.Vector3(0, rise, (across * width) / 2).normalize();
      return walls.d.clone().multiply(new THREE.Matrix4().makeBasis(xAxis, zAxis.clone().cross(xAxis), zAxis).setPosition(x, WALL_TOP, z));
    };
    const slopes = [slopeFrame(1, 1, 0, 0), slopeFrame(-1, -1, length, width)];
    const purlins = Math.max(3, Math.round(slope / 2));
    const step = (slope - 0.3) / purlins;
    slopes.forEach((t, s) => {
      const from = (i: number) => (s === 0 ? bays[i] : length - bays[i + 1]);
      const to = (i: number) => (s === 0 ? bays[i + 1] : length - bays[i]);
      poly("roof", t, [[0, 0, 0], [length, 0, 0], [length, 0, slope], [0, 0, slope]], [0, -1, 0], SHEETS, true,
        [[0, 0], [length, 0], [length, slope], [0, slope]], [1, 0, 0, 0]);
      const at = [slope - 0.2, ...Array.from({ length: purlins }, (_, i) => step * (i + 0.3))];
      for (const z of at) roofBox(t, GREY_STEEL, [length / 2, -PURLIN / 2, z], [length, PURLIN, 0.06]);
      for (let i = 0; i < bays.length - 1; i += 1) {
        const mid = (from(i) + to(i)) / 2;
        // Daylight through the clear sheets, between the purlins.
        for (let k = 1; k < Math.min(purlins, 5); k += 1)
          box("glow", t, 0xedf7ff, [mid, -0.008, step * (k + 0.8)], [0.95, 0.012, step - 0.1], true, 1.08);
        // The lamps: 2 m battens along the purlins, and one row on the ridge.
        const rows = width < 14 ? [at[Math.min(2, at.length - 1)]] : [at[1] + 0.03, at[Math.min(4, at.length - 1)] + 0.03];
        for (const z of rows) batten(offset(t, mid, -PURLIN - 0.05, z));
        if (s === 0) batten(offset(walls.d, mid, ridge - PURLIN - 0.07, width / 2));
      }
      for (let i = 1; i < bays.length - 1; i += 1) portal(t, s === 0 ? bays[i] : length - bays[i], slope);
      // Braced in the bay by the stage.
      for (const k of [0, 1]) {
        const z0 = slope * (0.03 + 0.48 * k);
        const z1 = slope * (0.47 + 0.48 * k);
        bar("roof", t, DARK_GREEN, [from(0), -0.24, z0], [to(0), -0.24, z1], [0.07, 0.07]);
        bar("roof", t, DARK_GREEN, [from(0), -0.32, z1], [to(0), -0.32, z0], [0.07, 0.07]);
      }
    });
    // Fan heaters under the ridge.
    for (let i = 1; i < bays.length - 1; i += 2) {
      const t = offset(walls.d, bays[i] + 1.1, ridge - 0.62, width / 2 + 0.7);
      roofBox(t, PAINTED, [0, 0, 0], [0.62, 0.56, 0.6]);
      roofBox(t, 0x3a3d3f, [0.312, 0, 0], [0.01, 0.44, 0.48]);
      roofBox(t, GREY_STEEL, [0, 0.42, 0], [0.05, 0.3, 0.4]);
    }
    if (width >= 11 && length >= 14) lightingRig();
  };

  /** Three tubes laced together, from a to b (in wall d's frame), this wide. */
  const truss = (a: THREE.Vector3, b: THREE.Vector3, wide: number) => {
    const along = b.clone().sub(a).normalize();
    const across = along.clone().cross(new THREE.Vector3(0, 1, 0)).multiplyScalar(wide / 2);
    const up = new THREE.Vector3(0, wide / 2, 0);
    const tops = [a.clone().add(across).add(up), a.clone().sub(across).add(up), a.clone().sub(up)];
    const far = a.distanceTo(b);
    const on = (k: number, d: number) => tops[k].clone().addScaledVector(along, d).toArray() as Triple;
    for (const k of [0, 1, 2]) bar("metal", walls.d, SILVER, on(k, 0), on(k, far), [0.04, 0.04], true);
    const n = Math.max(1, Math.round(far / (wide * 1.25)));
    for (let i = 0; i < n; i += 1)
      for (const k of [0, 1, 2]) bar("metal", walls.d, SILVER, on(k, (far * i) / n), on((k + 1) % 3, (far * (i + 1)) / n), [0.017, 0.017], true);
  };

  /** A stage lamp hanging at a point in wall d's frame, shining along aim. */
  const can = (at: Triple, colour: number, aim: Triple, size = 1) => {
    const up = new THREE.Vector3(...aim).normalize().negate();
    const side = up.clone().cross(new THREE.Vector3(0, 0, -1)).normalize();
    const turn = new THREE.Matrix4().makeBasis(side, up, side.clone().cross(up));
    const put = (radius: number, long: number, down: number) =>
      walls.d.clone().multiply(
        turn.clone().scale(new THREE.Vector3(radius * size, long * size, radius * size)).setPosition(new THREE.Vector3(...at).addScaledVector(up, -down * size))
      );
    add(colour === BLACK ? "satin" : "metal", put(0.1, 0.3, 0), shapes.disc, colour, true);
    add("satin", put(0.085, 0.01, 0.151), shapes.disc, 0x505458, true);
    bar("satin", walls.d, BLACK, at, [at[0], at[1] + 0.22 * size, at[2]], [0.03, 0.03], true);
  };

  /** The rectangle of stage lighting over the middle, and the short one by the sign. */
  function lightingRig() {
    const y = ridge - 1.25;
    const near = length * 0.18;
    const far = near + Math.min(8.5, length * 0.3);
    const half = Math.min(2.8, width * 0.16);
    const mid = width / 2;
    const corner = [[near, -1], [far, -1], [far, 1], [near, 1]].map(([x, s]) => new THREE.Vector3(x, y, mid + s * half));
    corner.forEach((from, i) => {
      truss(from, corner[(i + 1) % 4], 0.3);
      bar("metal", walls.d, SILVER, [from.x, y + 0.13, from.z], [from.x, roofAt(from.z) - 0.1, from.z], [0.012, 0.012], true);
    });
    for (let i = 0; i < 9; i += 1) {
      const at: Triple = [near, y - 0.32, mid + (half * (i - 4)) / 4.6];
      if (i % 3 === 1) {
        box("satin", walls.d, BLACK, at, [0.12, 0.24, 0.3], true);
        box("satin", walls.d, 0x62666a, [at[0] + 0.062, at[1], at[2]], [0.006, 0.2, 0.26], true);
        bar("satin", walls.d, BLACK, at, [at[0], at[1] + 0.22, at[2]], [0.03, 0.03], true);
      } else can(at, i % 2 === 0 ? SILVER : BLACK, [0.8, -0.9, (4 - i) * 0.06]);
    }
    for (let i = 0; i < 4; i += 1) can([far, y - 0.32, mid + (half * (i - 1.5)) / 2], BLACK, [-0.7, -0.9, 0]);
    for (const s of [-1, 1]) {
      for (const x of [0.12, 0.75, 0.93]) {
        const at: Triple = [near + (far - near) * x, y - 0.2, mid + s * half];
        box("satin", walls.d, BLACK, at, [0.24, 0.1, 0.24], true);
        for (const e of [-0.11, 0.11]) box("satin", walls.d, BLACK, [at[0], at[1] - 0.17, at[2] + e], [0.09, 0.26, 0.03], true);
        can([at[0], at[1] - 0.24, at[2]], BLACK, [0.3, -1, 0.2], 0.8);
      }
    }
    // The three spotlights pointing at the sign.
    const at = new THREE.Vector3(1, ridge - 0.85, mid + 0.1);
    truss(at.clone().setZ(at.z - 1.45), at.clone().setZ(at.z + 1.45), 0.2);
    for (const i of [-1, 0, 1]) can([1, at.y - 0.26, at.z + i * 0.24], BLACK, [-0.7, -0.6, 0], 0.7);
    for (const s of [-0.8, 0.8]) bar("roof", walls.d, DARK_GREEN, [1, at.y + 0.1, at.z + s], [1, ridge - 0.15, at.z + s], [0.05, 0.05]);
  }

  // What's on the walls ------------------------------------------------------

  /**
   * Whether there's room for something this wide with its middle at u, keeping
   * the place if so. door: nothing can stand in front of it.
   */
  const room = (name: WallName, u: number, wide: number, door = false) => {
    const long = name === "a" || name === "c" ? width : length;
    const [from, to] = [u - wide / 2, u + wide / 2];
    if (from < 0.15 || to > long - 0.15 || taken[name].some(([p, q]) => to > p && from < q)) return false;
    taken[name].push([from, to]);
    (door ? keepClear : noBoards)[name].push([from, to]);
    return true;
  };

  const frameRound = (side: Frame, u: number, wide: number, colour: number, material: MaterialName = "satin") => {
    for (const s of [-1, 1]) box(material, side, colour, [u + s * (wide / 2 - 0.025), HEAD / 2, 0.03], [0.05, HEAD, 0.06]);
    box(material, side, colour, [u, HEAD - 0.025, 0.03], [wide - 0.1, 0.05, 0.06]);
  };

  const plainDoor = (side: Frame, u: number, wide: number, colour: number, oak: boolean) => {
    const material = oak ? "oak" : "satin";
    frameRound(side, u, wide, oak ? shade(OAK, 0.1) : PAINTED, material);
    box("matte", side, BLACK, [u, HEAD / 2, 0.01], [wide - 0.1, HEAD - 0.05, 0.02]);
    box(material, side, colour, [u, 0.99, 0.02], [wide - 0.115, 1.95, 0.03]);
    box("metal", side, STAINLESS, [u - wide / 2 + 0.13, 1, 0.04], [0.04, 0.18, 0.012]);
    box("metal", side, STAINLESS, [u - wide / 2 + 0.18, 1.02, 0.075], [0.13, 0.02, 0.02]);
    if (oak) disc(side, 0x254fa0, [u - wide / 2 + 0.16, 1.5, 0.035], 0.035, 0.004);
  };

  /** An opening with a passage beyond: a dark one with a paler floor. */
  const doorway = (side: Frame, u: number, wide: number) => {
    frameRound(side, u, wide, OAK, "oak");
    box("matte", side, 0x3d3c39, [u, HEAD / 2, 0.005], [wide - 0.1, HEAD - 0.05, 0.01]);
    box("matte", side, 0x1b1c1d, [u, 0.13, 0.008], [wide - 0.1, 0.26, 0.01]);
    box("oak", side, shade(OAK, -0.3), [u + wide / 2 - 0.13, 0.99, 0.008], [0.16, 1.93, 0.014]);
  };

  /** The small dark name plate over a door. */
  const plate = (side: Frame, u: number, wide: number) => {
    box("satin", side, 0x3b3325, [u, HEAD + 0.13, 0.012], [wide, 0.13, 0.024]);
    for (const i of [-1, 0, 1]) box("matte", side, 0xb9a87c, [u + i * wide * 0.27, HEAD + 0.13, 0.014], [wide * 0.14, 0.07, 0.024]);
  };

  /** The main doors: a pair in oak, each with a window high up, plates and notices. */
  const oakDoors = (side: Frame, u: number) => {
    const W = 1.92;
    frameRound(side, u, W, shade(OAK, 0.1), "oak");
    box("matte", side, BLACK, [u, HEAD / 2, 0.01], [W - 0.1, HEAD - 0.05, 0.02]);
    for (const s of [-1, 1]) {
      const cu = u + s * 0.455;
      box("oak", side, OAK, [cu, 0.99, 0.02], [0.895, 1.95, 0.03]);
      box("oak", side, shade(OAK, 0.15), [cu + s * 0.03, 1.55, 0.026], [0.42, 0.52, 0.03]);
      box("satin", side, 0x4b5a66, [cu + s * 0.03, 1.55, 0.03], [0.36, 0.46, 0.03]);
      box("matte", side, WHITE, [cu + s * 0.03, 1.17, 0.022], [0.32, 0.21, 0.03]);
      box("metal", side, STAINLESS, [u + s * 0.09, 1.02, 0.03], [0.075, 0.4, 0.016]);
      disc(side, 0x254fa0, [u + s * 0.1, 1.36, 0.035], 0.035, 0.004);
    }
  };

  /** White steel fire doors with a push bar. */
  const fireDoors = (side: Frame, u: number, wide: number) => {
    frameRound(side, u, wide, PAINTED);
    box("matte", side, 0x555757, [u, HEAD / 2, 0.01], [wide - 0.1, HEAD - 0.05, 0.02]);
    const leaf = wide / 2 - 0.06;
    for (const s of [-1, 1]) {
      const cu = u + s * (leaf / 2 + 0.004);
      box("satin", side, shade(PAINTED, -0.03), [cu, 0.99, 0.02], [leaf, 1.95, 0.03]);
      box("metal", side, STAINLESS, [cu, 1.02, 0.09], [leaf - 0.12, 0.035, 0.03]);
      box("metal", side, shade(STAINLESS, -0.3), [u + s * 0.08, 1.02, 0.06], [0.06, 0.12, 0.06]);
    }
    box("matte", side, GREEN, [u + wide * 0.25, 1.17, 0.037], [0.36, 0.06, 0.004]);
  };

  /** What's outside, seen through a window from u0, low to u1, high. */
  const view = (side: Frame, u0: number, low: number, u1: number, high: number, dim: number) => {
    const grey = Math.round(255 * dim);
    poly("view", side, [[u0, low, 0.004], [u1, low, 0.004], [u1, high, 0.004], [u0, high, 0.004]], [0, 0, 1], (grey << 16) | (grey << 8) | grey);
  };

  /** A white sash window on to the field outside. */
  const sashWindow = (name: WallName, u: number) => {
    const W = 1.1;
    const LOW = 0.97;
    const HIGH = 2.7;
    if (!room(name, u, W + 0.1)) return;
    const side = walls[name];
    const y = (LOW + HIGH) / 2;
    const h = HIGH - LOW;
    view(side, u - W / 2, LOW, u + W / 2, HIGH, 1);
    for (const s of [-1, 1]) {
      box("satin", side, WHITE, [u + s * (W / 2 - 0.035), y, 0.02], [0.07, h, 0.05]);
      box("satin", side, WHITE, [u, y + s * (h / 2 - 0.035), 0.02], [W, 0.07, 0.05]);
    }
    box("satin", side, WHITE, [u, y - 0.04, 0.025], [W, 0.08, 0.05]);
    box("matte", side, PAINTED, [u, LOW - 0.02, 0.06], [W + 0.1, 0.035, 0.12]);
  };

  const exitBox = (side: Frame, u: number, y: number) => {
    box("matte", side, WHITE, [u, y, 0.025], [0.44, 0.19, 0.05]);
    box("glow", side, 0x088047, [u, y, 0.051], [0.41, 0.16, 0.004], false, 0.96);
    runningMan(side, u - 0.1, y, 0.12, 0xf2ffff, "glow", 0.055, 1.04);
    arrow(side, u + 0.05, y, 0.1, 0xf2ffff, "glow", 0.055, 1.04);
  };

  /**
   * A dark framed glass door to the outside, only at this hall: seven tenths of it is the
   * door, which opens outwards, and the narrow part nearest the stage is fixed.
   */
  const glazedDoor = (name: WallName, u: number) => {
    const W = 1.57;
    const DOOR = 0.7;
    if (!room(name, u, W + 0.1, true)) return;
    const side = walls[name];
    const frame = 0x383333;
    view(side, u - W / 2, 0, u + W / 2, HEAD, 0.77); // (0.55, once it's a linear colour)
    frameRound(side, u, W, frame);
    const from = u - W / 2 + 0.03;
    const to = u + W / 2 - 0.03;
    const split = u - W / 2 + W * DOOR;
    // (the door sits a little further out than the fixed part)
    for (const [a, b, z] of [[from, split - 0.004, 0.016], [split + 0.004, to, 0.026]]) {
      for (const x of [a + 0.045, b - 0.045]) box("satin", side, frame, [x, HEAD / 2, z], [0.09, HEAD - 0.06, 0.04]);
      for (const y of [0.075, 0.87, HEAD - 0.075]) box("satin", side, frame, [(a + b) / 2, y, z - 0.002], [b - a, 0.09, 0.036]);
    }
    box("matte", side, 0x0c0c0d, [split, HEAD / 2, 0.018], [0.01, HEAD - 0.06, 0.03]);
    // Its handle, by the join, and hinges on the other side.
    box("metal", side, STAINLESS, [split - 0.05, 1.02, 0.04], [0.035, 0.22, 0.012]);
    box("metal", side, STAINLESS, [split - 0.1, 1.05, 0.07], [0.13, 0.022, 0.022]);
    for (const y of [0.25, 1, HEAD - 0.25]) box("satin", side, shade(frame, -0.3), [from, y, 0.036], [0.025, 0.1, 0.02]);
    exitBox(side, u, 2.3);
  };

  /** A pleated curtain from u0 to u1, standing z off the wall, with a dark hem. */
  const curtain = (side: Frame, u0: number, u1: number, low: number, high: number, z: number) => {
    const STEPS = 6;
    const n = Math.max(1, Math.round((u1 - u0) / 0.17)) * STEPS;
    const b = batch("matte", false);
    const first = b.positions.length / 3;
    const paint = new THREE.Color();
    for (let i = 0; i <= n; i += 1) {
      const a = (Math.PI * 2 * i) / STEPS + 0.5 * Math.sin(i * 0.61);
      const fold = Math.cos(a);
      const u = u0 + ((u1 - u0) * i) / n;
      const normal = new THREE.Vector3(0.75 * Math.sin(a), 0, 1).normalize().transformDirection(side);
      for (const [y, lit] of [[low, 0.12], [low + 0.07, 0.12], [low + 0.07, 1], [high, 0.9]]) {
        const at = new THREE.Vector3(u, y, z + 0.035 * fold).applyMatrix4(side);
        paint.setHex(shade(CURTAIN, (0.62 + 0.38 * (fold * 0.5 + 0.5)) * lit - 1));
        b.positions.push(at.x, at.y, at.z);
        b.normals.push(normal.x, normal.y, normal.z);
        b.colours.push(paint.r, paint.g, paint.b);
        b.uvs.push(u, y);
        b.info.push(0, 0, 0, 0);
      }
    }
    for (let i = 0; i < n; i += 1)
      for (const k of [0, 2]) {
        const p = first + i * 4 + k;
        b.indices.push(p, p + 5, p + 1, p, p + 4, p + 5);
      }
  };

  /** The row of dark teal folding panels in front of the mirror, and the cream rail along them. */
  const panels = (side: Frame, u0: number, u1: number) => {
    const n = Math.max(1, Math.round((u1 - u0) / 1.05));
    const w = (u1 - u0) / n;
    for (let i = 0; i < n; i += 1) {
      const u = u0 + (i + 0.5) * w;
      box("matte", side, PANEL, [u, 0.95, 0.22], [w - 0.03, 1.72, 0.04]);
      box("satin", side, 0x102a2d, [u, 1.82, 0.22], [w - 0.01, 0.03, 0.05]);
    }
    for (const y of [0.18, 0.36]) box("satin", side, 0xd6cfb6, [(u0 + u1) / 2, y, 0.33], [u1 - u0, 0.07, 0.04]);
  };

  /** The oval sign: the board, and its edge behind it. */
  const sign = (at: Triple, wide: number, high: number) => {
    const lie = new THREE.Matrix4().makeRotationX(Math.PI / 2).scale(new THREE.Vector3(wide / 2, 0.03, high / 2)).setPosition(at[0], at[1], at[2] - 0.016);
    add("satin", walls.c.clone().multiply(lie), shapes.disc, DARK_GREEN, false);
    const round = Array.from({ length: 48 }, (_, i) => (Math.PI * 2 * i) / 48);
    poly("sign", walls.c, round.map((a): Triple => [at[0] + (Math.cos(a) * wide) / 2, at[1] + (Math.sin(a) * high) / 2, at[2] + 0.001]), [0, 0, 1], 0xffffff, false,
      round.map((a): Pair => [0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2]));
  };

  /** The boxed-in stairs: a low grey wall, then one going up to the right. */
  const stairs = (side: Frame, u0: number, u1: number) => {
    const Z = 0.12;
    const grey = 0xc9cbc8;
    const flat = u0 + 1;
    const points: Pair[] = [[u0, 0], [u1, 0], [u1, 3.35], [flat, 1.18], [u0, 1.18]];
    // (its corner by the flat part folds inwards: two pieces)
    poly("matte", side, [[u0, 0, Z], [flat, 0, Z], [flat, 1.18, Z], [u0, 1.18, Z]], [0, 0, 1], grey);
    poly("matte", side, [[flat, 0, Z], [u1, 0, Z], [u1, 3.35, Z], [flat, 1.18, Z]], [0, 0, 1], grey);
    for (const [a, b] of [[points[3], points[2]], [points[4], points[3]]])
      bar("matte", side, WHITE, [a[0], a[1], Z / 2], [b[0], b[1], Z / 2], [0.05, Z + 0.04]);
    for (const [u, h] of [[u0, 1.18], [u1, 3.35]]) box("matte", side, grey, [u, h / 2, Z / 2], [0.01, h, Z]);
    // The wooden board that leans there.
    box("oak", side, shade(OAK, -0.2), [flat + 0.9, 0.3, Z + 0.05], [1.5, 0.6, 0.04]);
  };

  const noticeboard = (side: Frame, u: number) => {
    box("satin", side, BLACK, [u, 1.6, 0.012], [1.2, 1.02, 0.024]);
    box("satin", side, WHITE, [u, 1.6, 0.016], [1.14, 0.96, 0.024]);
    const papers: Array<[number, number, number, number, number]> = [
      [-0.4, 0.28, 0.2, 0.28, WHITE], [-0.15, 0.3, 0.2, 0.26, 0x9dc7e0], [0.12, 0.27, 0.22, 0.3, WHITE], [0.4, 0.3, 0.2, 0.2, 0xf0d870],
      [-0.35, -0.12, 0.28, 0.2, WHITE], [0.02, -0.15, 0.2, 0.28, 0xb8d8a8], [0.35, -0.1, 0.26, 0.36, WHITE],
    ];
    for (const [x, y, w, h, colour] of papers) box("matte", side, shade(colour, -0.06), [u + x, 1.6 + y, 0.03], [w, h, 0.003]);
  };

  const extinguisher = (side: Frame, u: number) => {
    const stand = new THREE.Matrix4().makeScale(0.075, 0.42, 0.075).setPosition(u, 0.72, 0.09);
    add("satin", side.clone().multiply(stand), shapes.disc, RED, false);
    box("satin", side, BLACK, [u, 0.98, 0.09], [0.05, 0.1, 0.09]);
    bar("satin", side, BLACK, [u + 0.03, 0.98, 0.1], [u + 0.09, 0.62, 0.12], [0.02, 0.02]);
    box("matte", side, RED, [u, 1.36, 0.004], [0.1, 0.17, 0.008]);
    box("matte", side, 0x224ca0, [u, 1.53, 0.004], [0.1, 0.12, 0.008]);
  };

  /** The long grey radiant heaters high on the walls, with their cable. */
  const heater = (side: Frame, u: number) => {
    box("satin", side, 0xa9acac, [u, 3.12, 0.12], [1.25, 0.07, 0.12]);
    for (const s of [-0.45, 0.45]) box("matte", side, 0x8a8c8c, [u + s, 3.14, 0.05], [0.03, 0.05, 0.1]);
    bar("matte", side, 0x9a9a94, [u + 0.6, 3.1, 0.01], [u + 0.8, WALL_TOP, 0.01], [0.015, 0.015]);
  };

  /** A stack of green plastic garden chairs, this many high, backs to the wall. */
  const chairs = (side: Frame, u: number, count: number) => {
    for (let k = 0; k < count; k += 1) {
      const y = 0.42 + k * 0.055;
      const colour = shade(CHAIR, k % 2 === 0 ? 0.05 : -0.12);
      box("satin", side, colour, [u, y, 0.45], [0.5, 0.025, 0.44]);
      for (const s of [-1, 1]) box("satin", side, colour, [u + s * 0.26, y + 0.2, 0.47], [0.05, 0.025, 0.42]);
    }
    const top = 0.42 + (count - 1) * 0.055;
    for (const s of [-1, 1])
      for (const z of [0.27, 0.64]) box("satin", side, shade(CHAIR, -0.1), [u + s * 0.25, (top + 0.2) / 2, z], [0.05, top + 0.2, 0.05]);
    for (let k = 0; k < 5; k += 1) box("satin", side, CHAIR, [u + (k - 2) * 0.1, top / 2 + 0.45, 0.22], [0.06, top - 0.05, 0.03]);
    box("satin", side, CHAIR, [u, top + 0.44, 0.21], [0.46, 0.06, 0.035]);
  };

  /** Which of the real hall's bays each of this one's is. */
  const kind = (i: number) => (i === bays.length - 2 ? 4 : i < 4 ? i : i % 2 === 0 ? 2 : 3);

  /** Far end: the toilets, the stairs, the main doors, notices and the kitchen. */
  const buildWallA = () => {
    const a = walls.a;
    const mid = width / 2;
    if (room("a", 1.39, 1, true)) {
      doorway(a, 1.39, 0.95);
      plate(a, 1.39, 0.34);
    }
    if (room("a", 5.48, 1, true)) {
      plainDoor(a, 5.48, 0.93, OAK, true);
      plate(a, 5.48, 0.46);
    }
    if (room("a", 6.65, 1.1, true)) {
      doorway(a, 6.65, 1.02);
      plate(a, 6.65, 0.62);
    }
    if (room("a", mid - 2.85, 3.9)) stairs(a, mid - 4.75, mid - 0.9);
    if (room("a", mid + 1.3, 2, true)) {
      oakDoors(a, mid + 1.3);
      exitBox(a, mid + 1.3, 2.42);
      extinguisher(a, mid + 2.7);
    }
    // A hatch into the loft, and the clock under it.
    if (width > 14) {
      box("matte", a, PAINTED, [mid - 0.35, 3.75, 0.03], [0.95, 1, 0.06]);
      box("oak", a, shade(OAK, -0.25), [mid - 0.35, 3.75, 0.05], [0.7, 0.86, 0.05]);
      box("matte", a, BLACK, [mid - 0.35, 2.75, 0.03], [0.44, 0.17, 0.06]);
      for (const x of [-0.13, -0.05, 0.05, 0.13]) box("glow", a, 0xff1a0f, [mid - 0.35 + x, 2.75, 0.062], [0.045, 0.09, 0.004], false, 1.6);
    }
    if (room("a", mid + 3.55, 0.6)) {
      box("satin", a, STAINLESS, [mid + 3.55, 1.6, 0.012], [0.5, 0.7, 0.024]);
      box("matte", a, WHITE, [mid + 3.55, 1.6, 0.015], [0.45, 0.65, 0.024]);
    }
    if (room("a", mid + 4.75, 1.3)) noticeboard(a, mid + 4.75);
    if (room("a", width - 1.15, 1, true)) plainDoor(a, width - 1.15, 0.93, OAK, true);
    if (room("a", width - 2.25, 1.1, true)) doorway(a, width - 2.25, 1.02);
    heater(a, width * 0.31);
    heater(a, width * 0.86);
    if (width > 8) box("matte", a, 0x16181a, [mid + 1.3, 0.003, 0.95], [2.1, 0.012, 1.5]);
  };

  /** The drivers' right: windows on to the field, and two glazed doors. */
  const buildWallB = () => {
    for (let i = 0; i < bays.length - 1; i += 1) {
      const size = bays[i + 1] - bays[i];
      const at = (part: number) => length - (bays[i] + size * part);
      const windows: Record<number, number[]> = { 0: [0.348, 0.713], 2: [0.277, 0.653], 3: [0.269, 0.705] };
      const which = kind(i);
      if (which === 1) glazedDoor("b", at(0.489));
      else if (which === 4) glazedDoor("b", at(0.52));
      else for (const part of windows[which]) sashWindow("b", at(part));
      heater(walls.b, at(0.5));
      for (const part of [0.2, 0.85]) disc(walls.b, PLASTIC, [at(part), 0.42, 0], 0.05, 0.03);
    }
  };

  /** Behind the drivers: the stage curtain under its rail, the sign and the fire doors. */
  const buildWallC = () => {
    const c = walls.c;
    const mid = width / 2;
    const post = Math.min(4.3, width * 0.17);
    for (const u of [post, width - post]) {
      pier("c", u);
      box("matte", c, DARK_GREEN, [u, (PIER_TOP + roofAt(u)) / 2, 0.09], [0.17, roofAt(u) - PIER_TOP, 0.18]);
    }
    box("matte", c, DARK_GREEN, [mid, 2.82, 0.1], [width - 2 * post, 0.12, 0.2]);
    const half = Math.min(4.28, width * 0.167);
    curtain(c, mid - half, mid + half, 0.04, 2.76, 0.16);
    noBoards.c.push([mid - half, mid + half]);
    taken.c.push([mid - half, mid + half]);
    const big = Math.min(1, width / 14);
    sign([mid - 0.2, ridge - 1.79, 0.24], 2.05 * big, 1.3 * big);
    // (this wall's left is the drivers' right)
    if (room("c", 2.53, 1.7, true)) {
      fireDoors(c, 2.53, 1.58);
      exitBox(c, 2.53, 2.32);
      extinguisher(c, 3.62);
    }
    if (width > 18) disc(c, shade(OAK, -0.15), [post + 1.75, 0.5, 0], 0.16, 0.02, "satin");
  };

  /** The drivers' left: store doors, the mirror behind its curtain and folding panels. */
  const buildWallD = () => {
    const d = walls.d;
    for (let i = 0; i < bays.length - 1; i += 1) {
      const size = bays[i + 1] - bays[i];
      const at = (part: number) => bays[i] + size * part;
      const which = kind(i);
      if (which === 0 && room("d", at(0.577), 1.1, true)) {
        plainDoor(d, at(0.577), 0.96, shade(PAINTED, -0.05), false);
        extinguisher(d, at(0.577) + 0.95);
      } else if (which === 1) {
        const wide = Math.min(5.3, size - 0.8);
        if (wide > 1.5 && room("d", at(0.5), wide)) {
          const from = at(0.5) - wide / 2;
          curtain(d, from, from + wide, 0.05, 2.62, 0.07);
          box("matte", d, DARK_GREEN, [from + wide / 2, 2.66, 0.06], [wide + 0.1, 0.07, 0.12]);
          panels(d, from, from + wide);
        }
      } else if (which === 2 && room("d", at(0.534), 1.2, true)) {
        plainDoor(d, at(0.534), 1.05, shade(PAINTED, -0.05), false);
      } else if (which === 4 && room("d", at(0.62), 1.6, true)) {
        fireDoors(d, at(0.62), 1.4);
        exitBox(d, at(0.62), 2.32);
        extinguisher(d, at(0.62) + 1);
        if (size > 3.5 && gaps.d >= 1) {
          for (const k of [0, 1, 2]) chairs(d, at(0.62) - 1.25 - k * 0.66, 13 - k * 3);
          keepClear.d.push([at(0.62) - 2.95, at(0.62) - 0.8]);
        }
      }
      if (which !== 1) heater(d, at(0.5));
    }
  };

  buildWalls();
  buildRoof();
  buildWallA();
  buildWallB();
  buildWallC();
  buildWallD();

  // Bare concrete along the far end, either side of the carpet to the doors.
  const deep = Math.min(4.1, length - bays[bays.length - 2] - 0.2);
  return [[0, width / 2 + 0.1], [width / 2 + 2.9, width]]
    .filter(([from, to]) => to - from > 1)
    .map(([from, to]) => {
      const p = new THREE.Vector3(from, 0, 0).applyMatrix4(walls.a);
      const q = new THREE.Vector3(to, 0, deep).applyMatrix4(walls.a);
      return [Math.min(p.x, q.x), Math.min(p.z, q.z), Math.max(p.x, q.x), Math.max(p.z, q.z)];
    });
}

// Materials ------------------------------------------------------------------

/** Blocks painted white, with faint joints (see clubHall.ts for the plain ones). */
export const PAINTED_WALL = `
  vec2 p = vAlong;
  vec2 size = vec2(0.45, 0.225);
  vec2 g = p / size;
  float row = floor(g.y);
  g.x += mod(row, 2.0) * 0.5;
  vec2 w = max(max(fwidth(p), vec2(1e-5)) / size, vec2(1e-4));
  vec2 halfJoint = vec2(0.0075) / size;
  float mortar = max(joint(g.x, w.x, halfJoint.x), joint(g.y, w.y, halfJoint.y));
  float each = blockHash(vec2(floor(g.x), row + vWallId * 131.0));
  float big = texture2D(macroNoise, p / 11.0 + vWallId * 0.37).r;
  vec3 colour = vec3(0.80, 0.79, 0.765) * (0.955 + 0.05 * each + 0.05 * (big - 0.5)) * (1.0 - 0.09 * mortar);
#ifndef PLAIN
  float scuff = texture2D(macroNoise, vec2(p.x / 0.9, p.y / 0.25) + vec2(0.13, 0.4)).r;
  colour *= 1.0 - 0.1 * (1.0 - smoothstep(0.0, 0.8, p.y)) * smoothstep(0.35, 0.75, scuff);
  vec2 c = fract(g) - 0.5;
  vec2 toEdge = (0.5 - abs(c)) * size;
  vec2 lip = (1.0 - smoothstep(vec2(0.008), vec2(0.016), toEdge)) * smoothstep(vec2(0.003), vec2(0.008), toEdge);
  blockTilt = sign(c) * lip * 0.4 * (1.0 - smoothstep(0.05, 0.3, w.y));
#endif
  return colour;
`;

/**
 * What's outside the windows: a field going up to a wood under a pale winter
 * sky, worked out from the way you look through the glass.
 */
export const viewMaterial = (noise: THREE.Texture) =>
  new THREE.ShaderMaterial({
    uniforms: { macroNoise: { value: noise } },
    vertexColors: true,
    vertexShader: `
varying vec3 vWorld;
varying float vDim;
void main() {
  vDim = color.r;
  vec4 at = modelMatrix * vec4(position, 1.0);
  vWorld = at.xyz;
  gl_Position = projectionMatrix * viewMatrix * at;
}`,
    fragmentShader: `
uniform sampler2D macroNoise;
varying vec3 vWorld;
varying float vDim;
float soft(vec2 p) { return texture2D(macroNoise, p).r; }
void main() {
  vec3 dir = normalize(vWorld - cameraPosition);
  float turn = atan(dir.z, dir.x) / 6.2831853;
  float up = 0.35 * dir.y / max(length(dir.xz), 0.05) + (vWorld.y - 1.75) * 0.13;
  float wood = 0.085 + 0.05 * (soft(vec2(turn * 9.0, 0.2)) - 0.5) + 0.03 * (soft(vec2(turn * 60.0, 0.6)) - 0.5);
  float top = 0.02 + 0.03 * (soft(vec2(turn * 3.0, 0.8)) - 0.5);
  vec3 sky = mix(vec3(0.86, 0.90, 0.92), vec3(0.62, 0.74, 0.88), smoothstep(0.08, 0.3, up));
  vec3 trees = mix(vec3(0.12, 0.10, 0.075), vec3(0.33, 0.28, 0.21), soft(vec2(turn * 40.0, up * 6.0)));
  vec3 grass = mix(vec3(0.22, 0.34, 0.10), vec3(0.36, 0.50, 0.17), soft(vec2(turn * 12.0, up * 9.0)));
  vec3 c = mix(trees, sky, smoothstep(wood - 0.012, wood + 0.02, up));
  c = mix(grass, c, smoothstep(top - 0.004, top + 0.004, up));
  gl_FragColor = vec4(c * 0.85 * vDim, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });

const WORLD_VERTEX_HEAD = "varying vec2 vFloor;\n";
const WORLD_VERTEX = "vFloor = (modelMatrix * vec4(position, 1.0)).xz;";

/** Gives a floor's material a pattern of its own, drawn in metres across the hall. */
function onFloor(material: THREE.MeshStandardMaterial, name: string, noise: THREE.Texture, uniforms: Record<string, THREE.IUniform>, head: string, colour: string, rough = "") {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { floorNoise: { value: noise } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${WORLD_VERTEX_HEAD}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${WORLD_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${WORLD_VERTEX_HEAD}uniform sampler2D floorNoise;\n${head}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${colour}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${rough}`);
  };
  material.customProgramCacheKey = () => `fod-${name}`;
  material.needsUpdate = true;
}

/** The hall's green carpet, with polished concrete at the far end. */
export function barnFloor(noise: THREE.Texture, bare: Array<[number, number, number, number]>) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  const patch = (i: number) => ({ value: new THREE.Vector4(...(bare[i] ?? [0, 0, 0, 0])) });
  onFloor(
    material,
    "floor",
    noise,
    { bareA: patch(0), bareB: patch(1) },
    `uniform vec4 bareA;
uniform vec4 bareB;
float insideOf(vec4 r) { vec2 q = min(vFloor - r.xy, r.zw - vFloor); return step(0.0, min(q.x, q.y)); }`,
    `float bare = max(insideOf(bareA), insideOf(bareB));
// (turned different ways, so its squares never show)
float tufts = texture2D(floorNoise, mat2(0.8, 0.6, -0.6, 0.8) * vFloor * 1.9).r - 0.5;
float fine = texture2D(floorNoise, mat2(0.28, -0.96, 0.96, 0.28) * vFloor * 7.3 + 0.3).r - 0.5;
float worn = texture2D(floorNoise, vFloor / 4.5).r;
vec3 pile = vec3(0.0227, 0.0540, 0.0499) * (1.0 + 0.3 * tufts + 0.55 * fine) * mix(0.86, 1.1, worn);
float cloud = texture2D(floorNoise, vFloor / 2.3 + 0.4).r;
diffuseColor.rgb = mix(pile, vec3(0.206, 0.166, 0.122) * (0.82 + 0.32 * cloud), bare);`,
    "roughnessFactor = mix(0.95, 0.26 + 0.14 * cloud, bare);"
  );
  return material;
}

/** Lays the race carpet as the club's: black, in 4 m rolls side to side from the drivers' edge (at `from`), taped together. */
export function tapedCarpet(material: THREE.MeshStandardMaterial, noise: THREE.Texture, alongZ: boolean, from: number) {
  onFloor(
    material,
    alongZ ? "carpet-z" : "carpet-x",
    noise,
    { rollsFrom: { value: from } },
    "uniform float rollsFrom; float rollHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }",
    `float across = (vFloor.${alongZ ? "x" : "y"} - rollsFrom) / 4.0;
float seam = abs(across - floor(across + 0.5)) * 4.0;
float px = max(fwidth(across * 4.0), 1e-4);
float tape = clamp((0.02 - seam) / px + 0.5, 0.0, 1.0) * min(1.0, 0.04 / px);
diffuseColor.rgb *= 1.0 + (rollHash(floor(across) + 3.0) - 0.5) * 0.12;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.255, 0.26), tape * 0.85);`,
    "roughnessFactor -= 0.35 * tape;"
  );
}
