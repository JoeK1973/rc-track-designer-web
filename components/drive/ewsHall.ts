// The Essex Winter Series hall, worked out from Joe's photos: a big sports hall on
// cream portal frames, teal curtains down both sides, a gym wall behind the drivers
// with the balcony they stand on, pits under a row of flags at the far end, and the
// club's and its sponsors' banners (used with permission).
// scripts/ews_hall.gd in the Godot game is the same thing: keep them so.
//
// Places here are mostly given as x along from the drivers' left and y out from the
// gym wall: see `at`. The real one is 47.44 x 36.19 m; other sizes leave out what
// no longer fits.

import * as THREE from "three";
import { EWS_DECK } from "@/lib/hallKind";
import type { HallSide } from "@/lib/hallMargins";
import type { ClubHallTools, Frame, Pair, Triple, WallName } from "./clubHall";
import { paintedWall, type Rolls } from "./fodHall";
import type { FloorLine } from "./floorLines";
import { hallFittings, shade } from "./hallFittings";

const EAVE = 4.49;
const RISE = 0.273;
const FRAME_FOOT = 3.2;
const FRAME_DEEP = 0.42;
const PURLIN = 0.18;
const SPAN = 8.16;
/** The balcony: where it starts from the drivers' left, its floor, its rail and how deep it is. */
const BALCONY = 5.68;
const DECK = EWS_DECK;
const RAIL = 4.15;
const BEHIND = 3.5;
const CURTAIN_TOP = 4.35;
const GABLE_STEP = 6.07;
const LEAF = 2.04;

const TEAL = 0x6eb4b8;
const STEEL_CREAM = 0xe4dfcf;
const SHEETING = 0xc6c4bc;
const PURLIN_GREY = 0x4c5157;
const PLASTER = 0xe6e4dc;
const RAIL_YELLOW = 0xe6cf1e;
const NAVY = 0x1c2654;
const CHAIR_BLUE = 0x1c44a8;
const TABLE_TOP = 0xe8e8e4;
const TUBE = 0xa8adb0;
const NETTING = 0x141517;
const BLACK = 0x17181a;
const WHITE = 0xe8e8e4;
const STAINLESS = 0xb4b9be;

/** Black, in 4 m rolls with grey tape. */
export const EWS_ROLLS: Rolls = { wide: 4, shades: 0.05, tape: [0.17, 0.175, 0.18] };

/** Where each banner is on ews_banners.png (the game's tools/make_ews_banners.py): x, y, width, height in 2048ths. */
const BOARDS = ["ews", "schu", "elc", "toni", "hobby", "ruddog", "iris", "rush", "cayote", "zombie", "arc", "mont", "lrp", "nosram", "power", "awes", "ti22", "srt"];
const FLAGS = ["uk", "canada", "italy", "sweden", "portugal", "france", "germany", "uae", "norway", "brazil", "poland", "belgium", "slovakia", "denmark", "netherlands"];
const OTHERS: Record<string, [number, number, number, number]> = {
  big: [0, 1316, 1400, 400], strip: [1410, 1316, 290, 728], drop: [1710, 1316, 334, 334], tent: [1710, 1654, 334, 110],
  laps: [1710, 1768, 160, 276], art: [1874, 1768, 170, 276], office: [1225, 1883, 172, 50], welcome: [1225, 1936, 172, 107],
};
export const EWS_SHEET = "/textures/banner/ews_banners.webp";
/**
 * The boards as they stood in 2026: along the far side and down the left from the
 * reader's left, and down the right from the far end.
 */
const FAR_ROW = ["hobby", "toni", "toni", "toni", "ews", "ews", "schu", "schu", "schu", "schu", "ews", "ews", "elc", "elc", "ews", "mont"];
const LEFT_ROW = ["ews", "arc", "zombie", "cayote", "rush", "rush", "ruddog", "iris", "ruddog", "hobby", "hobby"];
const RIGHT_ROW = ["mont", "lrp", "nosram", "lrp", "power", "power", "power", "awes", "ti22", "srt"];
const BOARD: Pair = [2, 0.62];
const SPACING = 2.05;
/** Those on the drivers' right are six feet long. */
const LEANING = 1.83;
const FENCE = 1.25;
/** How far the fence is from the track's edge. */
const FENCE_OUT = 0.95;

/** A corner of a banner's place on the sheet, inside its edge (pictures are read from the bottom up here). */
function pictureUv(cell: string, across: number, down: number): Pair {
  const board = BOARDS.indexOf(cell);
  const flag = FLAGS.indexOf(cell);
  const [x, y, w, h] =
    board >= 0 ? [(board % 3) * 683, Math.floor(board / 3) * 219, 680, 217] : flag >= 0 ? [(flag % 8) * 175, 1720 + Math.floor(flag / 8) * 163, 172, 160] : OTHERS[cell];
  return [(x + 2 + (w - 4) * across) / 2048, 1 - (y + 2 + (h - 4) * down) / 2048];
}

export const ewsRidge = (hallWidth: number) => EAVE + (hallWidth / 2) * RISE;

export function ewsBays(length: number) {
  const n = Math.max(2, Math.round(length / SPAN));
  return Array.from({ length: n + 1 }, (_, i) => (length * i) / n);
}

/** White blocks, or pale ribbed cladding where vLintel is 1; vLight.x is how much in shadow. */
export const EWS_WALL = paintedWall(
  "vec3(0.86, 0.855, 0.82)",
  `  if (vLintel > 0.5) {
    float ribWide = max(fwidth(p.x), 1e-4) / 0.2;
    float rib = max(joint(p.x / 0.2, ribWide, 0.09), joint(p.x / 0.2 + 0.32, ribWide, 0.05) * 0.5);
    colour = vec3(0.60, 0.60, 0.56) * (1.0 - 0.16 * rib) * (0.96 + 0.08 * (big - 0.5));
    blockTilt = vec2(0.0);
  }
  colour *= 1.0 - vLight.x;
`
);

type Hole = { u0: number; u1: number; y0: number; y1: number };

/** Everything in it, into the hall's batches. tables: the middles of the track's own, which no others stand on. */
export function buildEwsHall(tools: ClubHallTools, gaps: Record<WallName, number>, tables: THREE.Vector3[]) {
  const { walls, length, width, ridge, bays, batch, box, bar } = tools;
  const { poly, room, frameRound, exitBox } = hallFittings(tools, LEAF);
  const { a: far, b: right, c: gym, d: left } = walls;
  const lerp = THREE.MathUtils.lerp;
  const roofBox = (frame: Frame, colour: number, pos: Triple, dims: Triple) => box("roof", frame, colour, pos, dims, true);
  /** The roof over a place this far across the hall. */
  const over = (x: number) => EAVE + (ridge - EAVE) * (1 - Math.abs((2 * x) / width - 1));
  /** x along from the drivers' left, up, and y out from the gym wall, as that wall's own. */
  const at = (x: number, up: number, y: number): Triple => [width - x, up, y];
  /** Whether something this wide with its middle here is on the wall at all. */
  const on = (name: WallName, u: number, wide: number) => u - wide / 2 > 0.1 && u + wide / 2 < (name === "a" || name === "c" ? width : length) - 0.1;
  const v3 = (p: Triple) => new THREE.Vector3(...p);

  // The shell ------------------------------------------------------------------

  const balconyFrom = width > 16 ? BALCONY : 0;
  /** Where the balcony ends, along the gym wall's own. */
  const balconyEnd = width - balconyFrom;
  const windows: Hole[] = ([[10.08, 11.74], [13.6, 24.2], [24.7, 34.9]] as Pair[])
    .filter(([, to]) => to < width - 0.4)
    .map(([from, to]) => ({ u0: width - to, u1: width - from, y0: 1.21, y1: 2.26 }));

  const wallPiece = (side: Frame, points: Pair[], id: number, clad = false, back = 0, dark = 0) =>
    poly("wall", side, points.map(([u, y]): Triple => [u, y, -back]), [0, 0, 1], 0xffffff, false, points, [clad ? 1 : 0, dark, 0, id]);

  const wallRound = (side: Frame, id: number, long: number, top: number, holes: Hole[]) => {
    const places = (values: number[]) => [...new Set(values)].sort((p, q) => p - q);
    const across = places([0, long, ...holes.flatMap((h) => [h.u0, h.u1])]);
    const up = places([0, top, ...holes.flatMap((h) => [h.y0, h.y1])]);
    for (let i = 0; i < across.length - 1; i += 1)
      for (let k = 0; k < up.length - 1; k += 1) {
        const [u, y] = [(across[i] + across[i + 1]) / 2, (up[k] + up[k + 1]) / 2];
        if (!holes.some((h) => u > h.u0 && u < h.u1 && y > h.y0 && y < h.y1))
          wallPiece(side, [[across[i], up[k]], [across[i + 1], up[k]], [across[i + 1], up[k + 1]], [across[i], up[k + 1]]], id);
      }
  };

  /** The gym seen through its long windows, white bars between. */
  const gymWindow = (h: Hole) => {
    const DEEP = 1.6;
    const wall = 0x8e9698;
    const [wide, high, midU, midY] = [h.u1 - h.u0, h.y1 - h.y0, (h.u0 + h.u1) / 2, (h.y0 + h.y1) / 2];
    const faces: Array<[Pair, Pair, Triple]> = [
      [[h.u0, h.y0], [h.u1, h.y0], [0, 1, 0]],
      [[h.u0, h.y1], [h.u1, h.y1], [0, -1, 0]],
      [[h.u0, h.y0], [h.u0, h.y1], [1, 0, 0]],
      [[h.u1, h.y0], [h.u1, h.y1], [-1, 0, 0]],
    ];
    for (const [p, q, normal] of faces) poly("matte", gym, [[p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], -DEEP], [p[0], p[1], -DEEP]], normal, wall);
    box("matte", gym, 0x869094, [midU, midY, -DEEP], [wide, high, 0.01]);
    box("glow", gym, 0xe6f2ff, [midU, h.y1 - 0.05, -DEEP + 0.3], [wide * 0.8, 0.02, 0.1]);
    const machines = Math.round(wide / 1.7);
    for (let i = 0; i < machines; i += 1) {
      const u = lerp(h.u0 + 0.5, h.u1 - 0.5, (i + 0.5) / machines);
      const tall = 0.5 + 0.12 * ((i * 7) % 4);
      box("satin", gym, 0x1c1e21, [u, h.y0 + tall / 2, -0.95], [0.5 + 0.1 * (i % 3), tall, 0.3]);
      box("satin", gym, 0x2a2d31, [u + 0.35, h.y0 + 0.18, -0.7], [0.5, 0.1, 0.3]);
    }
    const panes = Math.max(1, Math.round(wide / 1.05));
    for (let i = 0; i <= panes; i += 1) box("satin", gym, WHITE, [lerp(h.u0, h.u1, i / panes), midY, 0], [0.07, high, 0.06]);
    for (const y of [h.y0, h.y1]) box("satin", gym, WHITE, [midU, y, 0.01], [wide + 0.07, 0.06, 0.09]);
  };

  /**
   * A printed panel between two bottom corners as its reader sees them, left then
   * right, this high. Its back is printed through.
   */
  const print = (side: Frame, cell: string, a: Triple, b: Triple, high: number, oneSided = false, lean: Triple = [0, 0, 0]) => {
    const up = new THREE.Vector3(lean[0], lean[1] + high, lean[2]);
    const out = v3(b).sub(v3(a)).cross(up).normalize();
    const points = [v3(a), v3(b), v3(b).add(up), v3(a).add(up)];
    const uvs = [pictureUv(cell, 0, 1), pictureUv(cell, 1, 1), pictureUv(cell, 1, 0), pictureUv(cell, 0, 0)];
    poly("sign", side, points.map((p) => p.toArray()), out.toArray(), 0xffffff, false, uvs);
    if (!oneSided)
      poly("sign", side, points.map((p) => p.clone().addScaledVector(out, -0.006).toArray()), out.clone().negate().toArray(), 0xa6a6a6, false, uvs);
  };

  /** The balcony behind the drivers. */
  const buildBalcony = () => {
    const [u1, d] = [balconyEnd, BEHIND];
    poly("matte", gym, [[0, DECK, 0], [u1, DECK, 0], [u1, DECK, -d], [0, DECK, -d]], [0, 1, 0], 0x555b62);
    box("matte", gym, WHITE, [u1 / 2, DECK - 0.1, 0.02], [u1, 0.2, 0.05]);
    const back: Pair[] = [[0, DECK], [u1, DECK], [u1, over(width - u1)]];
    if (u1 > width / 2) back.push([width / 2, ridge]);
    back.push([0, EAVE]);
    wallPiece(gym, back, 2, true, d, 0.12);
    for (const [u, normal] of [[u1, [-1, 0, 0]], [0, [1, 0, 0]]] as Array<[number, Triple]>) {
      const h = over(width - u);
      poly("wall", gym, [[u, DECK, 0], [u, DECK, -d], [u, h, -d], [u, h, 0]], normal, 0xffffff, false, [[u, DECK], [u + d, DECK], [u + d, h], [u, h]], [0, 0.1, 0, 2]);
    }
    // Its yellow rail.
    box("satin", gym, RAIL_YELLOW, [u1 / 2, RAIL - 0.02, -0.03], [u1, 0.05, 0.05]);
    box("satin", gym, RAIL_YELLOW, [u1 / 2, DECK + 0.5, -0.03], [u1, 0.035, 0.035]);
    const posts = Math.max(2, Math.round(u1 / 1.5));
    for (let i = 0; i <= posts; i += 1) box("satin", gym, RAIL_YELLOW, [lerp(0.03, u1 - 0.03, i / posts), (DECK + RAIL) / 2, -0.03], [0.045, RAIL - DECK, 0.045]);
    for (const x of [24.34, 18.3, 13.63])
      if (width - x < u1 - 0.5 && x < width - 0.5) box("satin", gym, STEEL_CREAM, at(x, (DECK + over(x)) / 2, -d + 0.1), [0.22, over(x) - DECK, 0.2]);
    // What's painted and hung along the back, and the doors.
    for (const [x, wide] of [[21.6, 1.9], [16.9, 1.9], [13, 1.7], [11.1, 1.7]])
      if (width - x < u1 - 1.2 && x < width - 1) print(gym, "art", at(x + wide / 2, 4.9, -d + 0.03), at(x - wide / 2, 4.9, -d + 0.03), 0.9, true);
    if (width > 33) {
      box("matte", gym, WHITE, at(19.8, 5.35, -d + 0.03), [1.7, 0.75, 0.04]);
      box("satin", gym, 0x1d509e, at(24.95, DECK + 1, -d + 0.03), [0.9, 2, 0.06]);
      const office = width - 26.4;
      box("matte", gym, PLASTER, [office / 2, DECK + 1.3, -d + 0.75], [office, 2.6, 1.5]);
      box("satin", gym, 0x24262a, at(27.4, DECK + 1, -d + 1.52), [0.9, 2, 0.05]);
      print(gym, "office", at(27.95, DECK + 2.1, -d + 1.52), at(26.85, DECK + 2.1, -d + 1.52), 0.3, true);
    }
    for (const x of [8.6, 14.8, 21, 27])
      if (width - x < u1 - 1 && x < width - 1) box("glow", gym, 0xf5faff, at(x, Math.min(5.95, over(x) - 0.3), -d + 0.9), [1.5, 0.04, 0.09], false, 1.6);
  };

  const buildWalls = () => {
    wallRound(right, 1, length, EAVE, []);
    wallRound(left, 3, length, EAVE, []);
    // The gym wall up to the balcony, and all the way up beside it.
    wallRound(gym, 2, width, DECK - 0.06, windows);
    windows.forEach(gymWindow);
    if (balconyEnd < width - 0.01) wallPiece(gym, [[balconyEnd, DECK - 0.06], [width, DECK - 0.06], [width, EAVE], [balconyEnd, over(width - balconyEnd)]], 2);
    buildBalcony();
    // The far end is cladding, with a row of dark windows.
    wallPiece(far, [[0, 0], [width, 0], [width, EAVE], [width / 2, ridge], [0, EAVE]], 0, true);
    for (let n = -2; n < 3; n += 1) {
      const x = width / 2 + n * GABLE_STEP;
      if (x > 0.4 && x < width - 0.4) box("satin", far, STEEL_CREAM, [x, over(x) / 2, 0.1], [0.24, over(x), 0.2]);
      if (n < 2 && x > 0.4 && x + GABLE_STEP < width - 0.4) {
        const mid = x + GABLE_STEP / 2;
        box("satin", far, 0x1b2026, [mid, 4.54, 0.02], [5.1, 0.84, 0.04]);
        for (let k = 0; k < 6; k += 1) box("satin", far, 0x8c8f90, [mid + (k - 2.5) * 1.01, 4.54, 0.035], [0.05, 0.86, 0.05]);
        for (const y of [4.12, 4.96]) box("satin", far, 0x8c8f90, [mid, y, 0.035], [5.15, 0.05, 0.05]);
      }
      if (Math.abs(n) === 1) // braced
        for (const s of [-1, 1]) {
          const x1 = x + s * GABLE_STEP;
          if (x1 > 0.3 && x1 < width - 0.3) bar("satin", far, TUBE, [x, over(x) - 0.5, 0.16], [x1, s * n > 0 ? 5.15 : 5.6, 0.16], [0.05, 0.05]);
        }
    }
  };

  const floodlight = (x: number, y: number) => {
    const t = gym.clone().multiply(new THREE.Matrix4().makeTranslation(...at(x, over(x) - 0.85, y)));
    tools.lampAt(t);
    roofBox(t, 0x3a3d42, [0, 0.04, 0], [0.74, 0.07, 0.5]);
    box("glow", t, 0xfffff7, [0, -0.005, 0], [0.68, 0.02, 0.44], true, 5);
    for (const s of [-0.25, 0.25]) roofBox(t, PURLIN_GREY, [s, 0.4, 0], [0.018, 0.7, 0.018]);
  };

  /** One cream steel frame: from its feet behind the curtains, deep at the corners, up to the ridge. */
  const portal = (y: number) => {
    const WIDE = 0.2;
    const mid = width / 2;
    const reach = Math.min(8, mid * 0.6);
    const roof = (x: number) => over(x) - PURLIN - 0.02;
    // Its outline, [from the side, height]: under it, then over it.
    const under: Pair[] = [[0, FRAME_FOOT - 0.12], [0.34, FRAME_FOOT], [reach, roof(reach) - FRAME_DEEP], [mid, roof(mid) - FRAME_DEEP]];
    const above: Pair[] = [[0, roof(0)], [0.34, roof(0.34)], [reach, roof(reach)], [mid, roof(mid)]];
    for (const s of [1, -1]) {
      const put = (p: Pair, side: number, lift = 0): Triple => at(s > 0 ? p[0] : width - p[0], p[1] + lift, y + side);
      for (let i = 0; i < 3; i += 1) {
        for (const side of [-1, 1]) {
          poly("roof", gym, [put(under[i], side * 0.015), put(under[i + 1], side * 0.015), put(above[i + 1], side * 0.015), put(above[i], side * 0.015)], [0, 0, side], shade(STEEL_CREAM, -0.12), true);
          const edge = (side * WIDE) / 2;
          poly("roof", gym, [put(under[i], edge), put(under[i + 1], edge), put(under[i + 1], edge, 0.03), put(under[i], edge, 0.03)], [0, 0, side], STEEL_CREAM, true);
        }
        // Its bottom flange.
        poly("roof", gym, [put(under[i], -WIDE / 2), put(under[i], WIDE / 2), put(under[i + 1], WIDE / 2), put(under[i + 1], -WIDE / 2)], [0, -1, 0], shade(STEEL_CREAM, -0.2), true);
      }
    }
  };

  const buildRoof = () => {
    const rise = ridge - EAVE;
    const slope = Math.hypot(width / 2, rise);
    // A frame for each slope: x along the hall, y out through the roof, z up it.
    const slopeFrame = (along: number, x: number, z: number) => {
      const xAxis = new THREE.Vector3(along, 0, 0);
      const zAxis = new THREE.Vector3(0, rise, (along * width) / 2).normalize();
      return left.clone().multiply(new THREE.Matrix4().makeBasis(xAxis, zAxis.clone().cross(xAxis), zAxis).setPosition(x, EAVE, z));
    };
    const purlins = Math.max(4, Math.round(slope / 1.75));
    [slopeFrame(1, 0, 0), slopeFrame(-1, length, width)].forEach((t, s) => {
      // (carried on over the balcony)
      const x0 = s === 0 ? -BEHIND : 0;
      const x1 = s === 0 ? length : length + BEHIND;
      poly("roof", t, [[x0, 0, 0], [x1, 0, 0], [x1, 0, slope], [x0, 0, slope]], [0, -1, 0], SHEETING, true, [[x0, 0], [x1, 0], [x1, slope], [x0, slope]], [1, 0, 0, 0]);
      for (let i = 0; i <= purlins; i += 1)
        roofBox(t, PURLIN_GREY, [(x0 + x1) / 2, -PURLIN / 2, i === purlins ? slope - 0.15 : 0.2 + ((slope - 0.15) * i) / purlins], [x1 - x0, PURLIN, 0.07]);
      // Discoloured clear sheets, two to a bay, and a heater in every other one.
      for (let i = 0; i < bays.length - 1; i += 1) {
        const from = s === 0 ? bays[i] : length - bays[i + 1];
        const wide = bays[i + 1] - bays[i];
        for (const k of [0, 1])
          roofBox(t, (i * 3 + k + s) % 4 === 0 ? 0xa29878 : 0xb9b4a2, [from + wide * (0.27 + 0.46 * k), -0.004, slope * ((i + k) % 2 === 0 ? 0.36 : 0.62)], [1, 0.012, slope * 0.22]);
        if ((i + s) % 2 !== 0) continue;
        roofBox(t, shade(WHITE, -0.1), [from + wide * 0.5, -0.75, slope * 0.2], [1.25, 0.34, 0.5]);
        for (const e of [-0.45, 0.45]) roofBox(t, PURLIN_GREY, [from + wide * 0.5 + e, -0.4, slope * 0.2], [0.02, 0.5, 0.02]);
      }
    });
    for (let i = 0; i < bays.length - 1; i += 1) portal(bays[i]);
    // LED floodlights: six across, one row to a bay, hung level.
    const along = Math.max(2, Math.round(width / 6.03));
    for (let i = 0; i < bays.length - 1; i += 1)
      for (let k = 0; k < along; k += 1) floodlight((width * (k + 0.5)) / along, (bays[i] + bays[i + 1]) / 2 + (k % 2 === 0 ? 0.5 : -0.5));
  };

  // What's in it -----------------------------------------------------------------

  /** Points in rings or columns joined into a surface: rows of them, each this many points. */
  const surface = (points: Array<{ at: THREE.Vector3; normal: THREE.Vector3; colour: THREE.Color }>, row: number) => {
    const b = batch("matte", false);
    const first = b.positions.length / 3;
    for (const p of points) {
      b.positions.push(p.at.x, p.at.y, p.at.z);
      b.normals.push(p.normal.x, p.normal.y, p.normal.z);
      b.colours.push(p.colour.r, p.colour.g, p.colour.b);
      b.uvs.push(0, 0);
      b.info.push(0, 0, 0, 0);
    }
    for (let i = 0; i < points.length / row - 1; i += 1)
      for (let k = 0; k < row - 1; k += 1) {
        const p = first + i * row + k;
        b.indices.push(p, p + row + 1, p + 1, p, p + row, p + row + 1);
      }
  };

  /** A heavy curtain down a side, from u0 to u1 along it, in uneven folds. */
  const drape = (side: Frame, u0: number, u1: number) => {
    const n = Math.max(2, Math.round((u1 - u0) / 0.11));
    const points = [];
    for (let i = 0; i <= n; i += 1) {
      const u = lerp(u0, u1, i / n);
      const a = u * 9.7 + 1.3 * Math.sin(u * 0.83) + 0.9 * Math.sin(u * 2.17);
      const fold = 0.6 * Math.sin(a) + 0.4 * Math.sin(a * 0.47 + 1);
      const steep = 0.6 * Math.cos(a) + 0.2 * Math.cos(a * 0.47 + 1);
      const normal = new THREE.Vector3(-0.45 * steep, 0, 1).normalize().transformDirection(side);
      const lit = 0.88 + 0.12 * fold + 0.05 * Math.sin(u * 0.61);
      for (const [y, part] of [[0.03, 0.72], [1.2, 0.86], [3.2, 1], [CURTAIN_TOP, 0.96]])
        points.push({
          at: new THREE.Vector3(u, y, 0.075 + 0.045 * fold * (1.15 - y / 8)).applyMatrix4(side),
          normal,
          colour: new THREE.Color(shade(TEAL, Math.min(1, lit * part) - 1)),
        });
    }
    surface(points, 4);
  };

  /** A net tied back at a frame, black, down to this height. */
  const tiedNet = (side: Frame, u: number, low: number, wide: number) => {
    const SIDES = 10;
    const points = [];
    // (from the bottom up, so that it faces out)
    for (const [y, r] of [[low, wide * 0.3], [low + 0.8, wide * 0.85], [FRAME_FOOT + 1, wide]])
      for (let i = 0; i <= SIDES; i += 1) {
        const a = (Math.PI * 2 * i) / SIDES;
        const fold = i % 2 === 0 ? 1 : 0.75;
        points.push({
          at: new THREE.Vector3(u + Math.cos(a) * r * fold, y, 0.26 + Math.sin(a) * 0.12 * fold).applyMatrix4(side),
          normal: new THREE.Vector3(Math.cos(a), 0, Math.sin(a) + 0.3).normalize().transformDirection(side),
          colour: new THREE.Color(i % 2 === 0 ? NETTING : shade(NETTING, 0.08)),
        });
      }
    surface(points, SIDES + 1);
  };

  /**
   * Crowd fencing along here, with boards tied to it: a and b are its ends as its
   * reader sees them, first is where the boards start along it.
   */
  const fenceRow = (a: Pair, b: Pair, row: string[], first: number) => {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const way: Pair = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    const from = (along: number, up: number) => at(a[0] + way[0] * along, up, a[1] + way[1] * along);
    const level = Math.abs(way[0]) > 0.5;
    for (const y of [FENCE, 0.17]) bar("metal", gym, TUBE, from(0, y), from(long, y), [0.035, 0.035]);
    poly("clear", gym, [from(0, 0.17), from(long, 0.17), from(long, FENCE), from(0, FENCE)], level ? [0, 0, -1] : [1, 0, 0], 0x9ea6ab);
    const panels = Math.max(1, Math.round(long / 3.45));
    for (let i = 0; i <= panels; i += 1) {
      const place = (long * i) / panels;
      for (const s of i === 0 ? [0.05] : i === panels ? [-0.05] : [-0.05, 0.05]) bar("metal", gym, TUBE, from(place + s, 0), from(place + s, FENCE), [0.038, 0.038]);
      box("matte", gym, 0x9a9c9a, from(place, 0.02), level ? [0.22, 0.03, 0.6] : [0.6, 0.03, 0.22]);
      if (i < panels) box("matte", gym, WHITE, from(place + long / panels / 2, FENCE - 0.12), level ? [0.36, 0.22, 0.012] : [0.012, 0.22, 0.36]);
    }
    const out = v3(from(1, 0)).sub(v3(from(0, 0))).cross(new THREE.Vector3(0, 1, 0)).multiplyScalar(0.03);
    row.forEach((cell, i) => {
      const start = first + i * SPACING;
      if (start < 0 || start + BOARD[0] > long - 0.02) return;
      print(gym, cell, v3(from(start, 0.3)).add(out).toArray(), v3(from(start + BOARD[0], 0.3)).add(out).toArray(), BOARD[1]);
    });
  };

  const table = (x: number, y: number, n: number) => {
    const here = v3(at(x, 0, y)).applyMatrix4(gym);
    if (tables.some((t) => t.distanceTo(here) < 2.2)) return;
    box("satin", gym, TABLE_TOP, at(x, 0.72, y), [1.83, 0.045, 0.76]);
    for (const s of [-1, 1]) for (const e of [-1, 1]) bar("metal", gym, TUBE, at(x + s * 0.72, 0.7, y + e * 0.26), at(x + s * 0.78, 0, y + e * 0.3), [0.028, 0.028]);
    for (const k of [0, 1]) {
      if ((n * 5 + k * 3) % 7 === 0) continue;
      const s = k === 0 ? -1 : 1;
      const [cx, cy] = [x + s * (0.42 + 0.03 * (n % 4)), y + s * 0.62];
      box("satin", gym, CHAIR_BLUE, at(cx, 0.44, cy), [0.44, 0.03, 0.42]);
      box("satin", gym, CHAIR_BLUE, at(cx, 0.66, cy + s * 0.2), [0.44, 0.34, 0.035]);
      for (const e of [-0.18, 0.18]) for (const f of [-0.17, 0.17]) box("satin", gym, shade(CHAIR_BLUE, -0.15), at(cx + e, 0.22, cy + f), [0.035, 0.44, 0.035]);
    }
  };

  /** A pop-up tent with the club's name on it, and a table under it. */
  const tent = (mid: Pair, size: Pair) => {
    const [LOW, HIGH] = [1.95, 2.95];
    const h: Pair = [size[0] / 2, size[1] / 2];
    const corners: Pair[] = [[-h[0], -h[1]], [h[0], -h[1]], [h[0], h[1]], [-h[0], h[1]]];
    const top = Math.max(0, h[0] - h[1]);
    const peak = (p: Pair): Triple => at(mid[0] + THREE.MathUtils.clamp(p[0], -top, top), HIGH, mid[1]);
    corners.forEach((p, i) => {
      const q = corners[(i + 1) % 4];
      const a: Pair = [mid[0] + p[0], mid[1] + p[1]];
      const b: Pair = [mid[0] + q[0], mid[1] + q[1]];
      const points = [at(a[0], LOW + 0.28, a[1]), at(b[0], LOW + 0.28, b[1]), peak(q), peak(p)];
      const n = v3(points[1]).sub(v3(points[0])).cross(v3(points[2]).sub(v3(points[0]))).normalize();
      if (n.y < 0) n.negate();
      poly("matte", gym, points, n.toArray(), shade(NAVY, 0.05 * (i % 2)));
      poly("matte", gym, points, n.clone().negate().toArray(), shade(NAVY, -0.3));
      if (Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1])) {
        const foot = v3(at(mid[0], LOW + 0.28, a[1]));
        const rise = v3(at(mid[0], HIGH, mid[1])).sub(foot);
        foot.addScaledVector(rise, 0.14).addScaledVector(n, 0.015);
        const half = new THREE.Vector3(-Math.sign(b[0] - a[0]) * 0.8, 0, 0);
        print(gym, "tent", foot.clone().sub(half).toArray(), foot.clone().add(half).toArray(), 0, true, rise.multiplyScalar(0.52).toArray());
      }
      box("metal", gym, TUBE, at(a[0], LOW / 2 + 0.1, a[1]), [0.045, LOW + 0.2, 0.045]);
      box("matte", gym, NAVY, at((a[0] + b[0]) / 2, LOW + 0.14, (a[1] + b[1]) / 2), [Math.abs(a[0] - b[0]) + 0.01, 0.28, Math.abs(a[1] - b[1]) + 0.01]);
      // (each side's reader is outside)
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const way: Pair = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      const m: Pair = [(a[0] + b[0]) / 2 + way[1] * 0.02, (a[1] + b[1]) / 2 - way[0] * 0.02];
      print(gym, "tent", at(m[0] - way[0] * 0.42, LOW + 0.01, m[1] - way[1] * 0.42), at(m[0] + way[0] * 0.42, LOW + 0.01, m[1] + way[1] * 0.42), 0.26, true);
    });
    const count = Math.max(1, Math.trunc(size[0] / 2.2));
    for (let k = 0; k < count; k += 1) {
      const x = mid[0] + (k - (count - 1) / 2) * 1.9;
      table(x, mid[1] - 0.7, k + 2);
      box("satin", gym, 0x1a1b1e, at(x - 0.3, 0.88, mid[1] - 0.75), [0.36, 0.25, 0.02]);
      box("satin", gym, 0x1a1b1e, at(x + 0.35, 0.85, mid[1] - 0.6), [0.36, 0.22, 0.3]);
    }
  };

  /**
   * The pits beyond the far fence: a row of flags, white tables with blue chairs, and
   * race control under two blue tents.
   */
  const buildPits = () => {
    const start = length - gaps.a - 0.15;
    if (gaps.a < 6.5) return;
    // The flags, hung close together from a wire.
    const y = start + 4.7;
    const each = 0.81;
    const from = width * 0.51 - each * 8;
    if (from > 0.6) {
      for (let i = 0; i < 16; i += 1) {
        const x = from + i * each;
        const sway = 0.05 * Math.sin(i * 2.1);
        print(gym, FLAGS[i % 15], at(x, 1.72, y + sway), at(x + each - 0.02, 1.72, y - sway), 1.4 + 0.04 * Math.sin(i * 1.7));
      }
      const wire: Triple[] = [at(0.1, 3.3, y), at(from, 3.14, y), at(from + each * 16, 3.14, y), at(width - 0.1, 3.3, y)];
      for (let i = 0; i < 3; i += 1) bar("satin", gym, TUBE, wire[i], wire[i + 1], [0.012, 0.012]);
    }
    const control = gaps.a > 10 && width > 20;
    if (control) {
      tent([width - 3.7, start + 3.8], [5, 3]);
      tent([width - 6.6, start + 8.6], [3, 3]);
    }
    const end = width - (control ? 8.6 : 1.6);
    let n = 0;
    for (let row = start + 3.2; row < length - 2.2; row += 2.55)
      for (let x = 2; x < end; x += 3.3) {
        table(x, row, n);
        n += 1;
      }
  };

  /** The far wall: what's behind the pits. */
  const buildWallA = () => {
    if (on("a", 26.85, 2)) print(far, "drop", [25.9, 0.55, 0.23], [27.8, 0.55, 0.23], 1.9);
    if (on("a", 31.05, 2.2) && room("a", 31.05, 2.2, true)) {
      box("satin", far, 0x25282c, [31.05, 1.48, 0.45], [2, 2.95, 0.9]); // a tall black cupboard
      for (const s of [-0.5, 0.5]) box("satin", far, 0x303439, [31.05 + s, 1.5, 0.91], [0.94, 2.7, 0.03]);
      box("metal", far, STAINLESS, [31.05, 1.4, 0.94], [0.05, 0.9, 0.03]);
    }
    buildPits();
  };

  const buildWallB = () => {
    drape(right, 0.02, length - 0.02);
    for (const i of [2, 4]) if (i < bays.length - 1) tiedNet(right, length - bays[i] + 0.5, 0.75, 0.42);
    // The boards lean on the curtain, right beside the track.
    if (gaps.b <= 0.35) return;
    const near = gaps.c + 0.15;
    const deep = length - gaps.a - gaps.c - 0.3;
    const each = LEANING + 0.03;
    const n = Math.min(RIGHT_ROW.length, Math.trunc((deep - 0.6) / each));
    const all = n * each;
    const spare = all < deep - 4;
    const start = near + deep - (spare ? Math.min(5, (deep - all) / 2 + 2) : 0.3);
    for (let i = 0; i < n; i += 1)
      print(gym, RIGHT_ROW[i], at(width - 0.42, 0.02, start - i * each), at(width - 0.42, 0.02, start - i * each - LEANING), 0.56, true, [-0.2, 0, 0]);
    if (!spare) return;
    // The stand with everyone's heats on it.
    print(gym, "laps", at(width - 0.45, 0.25, start + 1.5), at(width - 0.45, 0.25, start + 0.5), 1.85, false, [-0.2, 0, 0]);
    for (const e of [0.55, 1.45]) bar("metal", gym, TUBE, at(width - 0.5, 0, start + e), at(width - 0.22, 2.1, start + e), [0.03, 0.03]);
  };

  const woodDoors = (side: Frame, u: number, wide: number) => {
    const oak = 0xc89a5c;
    frameRound(side, u, wide, shade(oak, -0.2));
    for (const s of [-1, 1]) {
      const leaf = wide / 2 - 0.06;
      const cu = u + s * (leaf / 2 + 0.004);
      box("satin", side, oak, [cu, LEAF / 2 - 0.02, 0.022], [leaf, LEAF - 0.07, 0.035]);
      box("satin", side, 0x394046, [cu, 1.45, 0.041], [0.14, 0.75, 0.004]);
      box("metal", side, STAINLESS, [u + s * 0.1, 1.05, 0.06], [0.03, 0.4, 0.03]);
    }
  };

  /** Behind the drivers: the gym wall under the balcony, and the club's biggest banner. */
  const buildWallC = () => {
    const u1 = balconyEnd;
    const mid = u1 > 30 ? 18.1 : width - u1 / 2;
    const wide = Math.min(7.97, u1 * 0.5);
    const low = RAIL - wide * 0.285;
    print(gym, "big", at(mid + wide / 2, low, 0.07), at(mid - wide / 2, low, 0.07), RAIL - low, true);
    for (const s of [-1, 1])
      for (const k of [0, 1]) {
        const x = mid + s * (wide / 2 + 0.3 + 0.57 * k);
        if (x < width - 0.4 && x > width - u1 + 0.4) print(gym, "strip", at(x + 0.275, low, 0.065), at(x - 0.275, low, 0.065), RAIL - low, true);
      }
    if (u1 > 30 && room("c", width - 6.82, 1.75, true)) {
      woodDoors(gym, width - 6.82, 1.58);
      exitBox(gym, width - 6.82, 2.3);
    }
    if (on("c", width - 8.8, 1.9)) {
      box("satin", gym, WHITE, at(8.85, 1.5, 0.03), [1.75, 1.15, 0.04]);
      box("metal", gym, TUBE, at(8.85, 0.93, 0.06), [1.75, 0.03, 0.08]);
    }
    if (u1 > 30 && on("c", width - 3.2, 1.6)) print(gym, "welcome", at(3.85, 1.75, 0.03), at(2.55, 1.75, 0.03), 0.85, true);
    if (gaps.c <= 2) return;
    // A loudspeaker on its stand, a bin and folded nets, all out of everyone's way.
    const x = Math.min(17.9, width * 0.5);
    box("satin", gym, BLACK, at(x, 1.05, 0.35), [0.13, 1.7, 0.13]);
    box("satin", gym, BLACK, at(x, 0.1, 0.4), [0.42, 0.2, 0.42]);
    box("satin", gym, 0x222427, at(width * 0.335, 0.4, 0.3), [0.42, 0.8, 0.36]);
    for (let i = 0; i < 3; i += 1) box("matte", gym, NETTING, at(width - 1.6 - 1.7 * i, 0.11, 0.42), [1.4 + 0.1 * i, 0.22, 0.42]);
  };

  /** The drivers' left: the curtain, nets, and the fence with its boards. */
  const buildWallD = () => {
    const end = length > 20 ? length - 3.4 : length;
    drape(left, 0.02, end);
    if (end < length && room("d", length - 1.7, 1, true)) {
      box("satin", left, 0x1d509e, [length - 1.7, 1.02, 0.03], [0.95, 2.04, 0.06]);
      box("metal", left, STAINLESS, [length - 1.7, 1.02, 0.09], [0.8, 0.04, 0.04]);
      exitBox(left, length - 1.7, 2.35);
    }
    for (const i of [2, 4]) if (i < bays.length - 1) tiedNet(left, bays[i], 2.15, 0.34);
    const near = gaps.c + 0.15;
    const edge = length - gaps.a - 0.15;
    if (gaps.d > 1.2) {
      const x = gaps.d + 0.15 - FENCE_OUT;
      fenceRow([x, near + 0.2], [x, edge + (gaps.a > 1.2 ? FENCE_OUT : 0)], LEFT_ROW, Math.max(0.05, (edge - near - LEFT_ROW.length * SPACING) * 0.7));
    }
    if (gaps.a > 1.2) {
      const x0 = Math.max(0.2, gaps.d + 0.15 - FENCE_OUT);
      const x1 = Math.min(width - 0.2, width - gaps.b - 0.15 + FENCE_OUT);
      fenceRow([x0, edge + FENCE_OUT], [x1, edge + FENCE_OUT], FAR_ROW, x1 - x0 > 33 ? 1.3 : 0.1);
    }
  };

  buildWalls();
  buildRoof();
  buildWallA();
  buildWallB();
  buildWallC();
  buildWallD();
}

type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number };

/**
 * The grey carpet from the far fence to the wall, and beside the track on the drivers'
 * left, as [x, z, x, z], with the sports hall's yellow lines showing on it.
 */
export function ewsPitCarpet(side: HallSide, bounds: Bounds, trackLength: number, trackWidth: number) {
  const EDGE = 1.1; // (green shows round it)
  const { minX, maxX, minZ, maxZ } = bounds;
  type Patch = [number, number, number, number];
  const [pits, left] = {
    bottom: [[minX, minZ + EDGE, maxX, 0], [minX, 0, 0, trackWidth]],
    top: [[minX, trackWidth, maxX, maxZ - EDGE], [trackLength, 0, maxX, trackWidth]],
    left: [[trackLength, minZ, maxX - EDGE, maxZ], [0, minZ, trackLength, 0]],
    right: [[minX + EDGE, minZ, 0, maxZ], [0, trackWidth, trackLength, maxZ]],
  }[side] as [Patch, Patch];
  const lines: FloorLine[] = [];
  if (Math.min(pits[2] - pits[0], pits[3] - pits[1]) >= 6) {
    const [x0, z0, x1, z1] = [pits[0] + 1.6, pits[1] + 1.6, pits[2] - 1.6, pits[3] - 1.6];
    const level = side === "top" || side === "bottom";
    const upright = (x: number): FloorLine => [[x, z0], [x, z1], 0.05, 0xc8a82a];
    const flat = (z: number): FloorLine => [[x0, z], [x1, z], 0.05, 0xc8a82a];
    for (const k of [0, 0.5, 1]) lines.push(level ? upright(x0 + (x1 - x0) * k) : flat(z0 + (z1 - z0) * k));
    for (const k of [0.15, 0.85]) lines.push(level ? flat(z0 + (z1 - z0) * k) : upright(x0 + (x1 - x0) * k));
  }
  return { patches: [pits, left].filter(([x0, z0, x1, z1]) => x1 > x0 && z1 > z0), lines };
}
