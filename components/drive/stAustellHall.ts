// The hall the St Austell RC Car Club races in, worked out from the club's own photos and the
// sizes it gave (16.6 m square, with a 16 x 12 m track): painted blocks, grey below and cream
// above, under white cloths hung in strips from the ridge to the side walls. The drivers stand
// on a stage's decks in front of a white screen with crimson curtains. The pits are along the
// wall facing them, by the wooden folding doors.
// scripts/st_austell_hall.gd in the Godot game is the same thing: keep them so.
//
// The ridge goes out from the middle of the drivers' wall. Places along a wall are from its left
// as you face it, in the real hall's metres; other sizes stretch the shell, and leave out what no
// longer fits. The ridge's height, the steel (the cloths hide most of it) and where things are on
// the drivers' right are estimates. The pictures on the walls are plain colours, not the real ones.

import * as THREE from "three";
import type { ClubHallTools, Frame, Pair, Triple, WallName } from "./clubHall";
import type { Rolls } from "./fodHall";
import { offCarpet, type FloorLine } from "./floorLines";
import { hallFittings, shade } from "./hallFittings";

/** The real hall, both ways (m). */
const REAL = 16.6;
const SIDE_TOP = 5.9;
const RIDGE_TOP = 7.6;
/** Where the grey paint stops and the cream starts. */
const GREY_TOP = 2.9;
/** The cloths: how high they're tied at the side walls and under the ridge, how far they hang below a straight line between the two, how wide each is, and the gap to the next. */
const CLOTH_SIDE = 5.65;
const CLOTH_RIDGE = 6.8;
const CLOTH_SAG = 1.35;
const CLOTH_WIDE = 1.58;
const CLOTH_GAP = 0.26;
const LAMP_LONG = 1.5;
/** Where the lamps are across each half, from the side wall (0) to the ridge (1). */
const LAMP_ACROSS = [0.36, 0.75];
/** The screen behind the drivers: along, and up. Then its curtains, and how far up each is tied. */
const SCREEN = { from: 5.95, to: 10.7, low: 0.75, high: 3.95 };
const SWAGS = [[4.5, 5.95, 0.55], [10.5, 11.85, 0.4]];

const CLOTH = 0xf4f0e8;
const PLY = 0xe2b67c;
const RED_STEEL = 0xb4624c;
const CURTAIN_BLACK = 0x242428;
const CRIMSON = 0x8c123c;
const SCREEN_WHITE = 0xe4e3de;
const DOOR_PALE = 0xa9abab;
const TRIM_GREY = 0x9a9a9a;
const SKIRTING = 0x6e4a30;
const FOLDING_WOOD = 0x9c5828;
const WINDOW_WOOD = 0xa06230;
const BLIND = 0x2b2b2d;
const FROSTED = 0xa2a4a3;
const DARK_GLASS = 0x4a5258;
const FOAM = 0x3c3a36;
const BOARD_BLUE = 0x26509c;
const DAYLIGHT = 0xe0f0ff;
const WINDOW_FRAME = 0x232a2f;
const WHITE = 0xe8e8e4;
const STAINLESS = 0xb4b9be;

/** Dark grey, in 2 m rolls along the hall from the drivers' edge, with blue tape over the joins. */
export const ST_AUSTELL_ROLLS: Rolls = { wide: 2, shades: 0.05, tape: [0.1, 0.33, 0.66] };
/** The track's edge: black downpipe. */
export const ST_AUSTELL_PIPE = 0x2a2a2c;
/** How much light the cloths and the roof get back off the floor. */
export const ST_AUSTELL_GLOW = 0.62;
/** Smooth boarding. */
export const ST_AUSTELL_ROOF = `
if (vKind > 0.75) diffuseColor.rgb *= 1.0 - 0.12 * lines(vAlong.x, 0.2, 0.02);
`;

export const stAustellRidge = () => RIDGE_TOP;

/** The edges of the cloths, out from the drivers' wall. */
export function stAustellBays(length: number) {
  const n = Math.max(1, Math.round(length / (CLOTH_WIDE + CLOTH_GAP)));
  return Array.from({ length: n + 1 }, (_, i) => (length * i) / n);
}

/** Big painted blocks: grey, and cream higher up. */
export const ST_AUSTELL_WALL = `
  vec2 p = vAlong;
  vec2 size = vec2(0.45, 0.225);
  vec2 g = p / size;
  float row = floor(g.y);
  g.x += mod(row, 2.0) * 0.5;
  vec2 id = vec2(floor(g.x), row + vWallId * 131.0);
  vec2 w = max(max(fwidth(p), vec2(1e-5)) / size, vec2(1e-4));
  vec2 halfJoint = vec2(0.0075) / size;
  float mortar = max(joint(g.x, w.x, halfJoint.x), joint(g.y, w.y, halfJoint.y));
  float h1 = blockHash(id);
  float big = texture2D(macroNoise, p / 11.0 + vWallId * 0.37).r;
  vec3 paint = mix(vec3(0.62, 0.61, 0.595), vec3(0.84, 0.79, 0.64), step(${GREY_TOP.toFixed(2)}, p.y));
  vec3 colour = paint * (0.955 + 0.05 * h1 + 0.05 * (big - 0.5)) * (1.0 - 0.07 * mortar);
#ifndef PLAIN
  vec2 c = fract(g) - 0.5;
  vec2 toEdge = (0.5 - abs(c)) * size;
  vec2 lip = (1.0 - smoothstep(vec2(0.008), vec2(0.016), toEdge)) * smoothstep(vec2(0.003), vec2(0.008), toEdge);
  blockTilt = sign(c) * lip * 0.4 * (1.0 - smoothstep(0.05, 0.3, w.y));
#endif
  return colour;
`;

/**
 * The white lines on the floor: two badminton courts across it, and a line all round. Only what's
 * outside the carpet. bounds: the hall; ahead: the way the drivers look; carpet: from, to (x, z).
 */
export function stAustellLines(bounds: { minX: number; maxX: number; minZ: number; maxZ: number }, ahead: Pair, carpet: [number, number, number, number]): FloorLine[] {
  const right: Pair = [-ahead[1], ahead[0]];
  const size: Pair = [bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ];
  const whole = Math.abs(right[0] * size[0] + right[1] * size[1]);
  const deep = Math.abs(ahead[0] * size[0] + ahead[1] * size[1]);
  const corner = [0, 1].map((i) => (i === 0 ? bounds.minX + bounds.maxX : bounds.minZ + bounds.maxZ) / 2 - (ahead[i] * deep) / 2 - (right[i] * whole) / 2);
  const plan: Array<[number, number, number, number]> = [[0.5, 1.45, 16.1, 1.45], [0.5, 15.15, 16.1, 15.15], [0.5, 1.45, 0.5, 15.15], [16.1, 1.45, 16.1, 15.15]];
  // The courts, out from the drivers' wall.
  for (const x0 of [1.5, 9]) for (const e of [0, 0.46, 3.05, 5.64, 6.1]) plan.push([x0 + e, 1.6, x0 + e, 15]);
  const place = (x: number, y: number): Pair => {
    const [u, v] = [(x * whole) / REAL, (y * deep) / REAL];
    return [corner[0] + right[0] * u + ahead[0] * v, corner[1] + right[1] * u + ahead[1] * v];
  };
  return plan.flatMap(([x0, y0, x1, y1]) => offCarpet([place(x0, y0), place(x1, y1), 0.05, 0xeeece4], carpet));
}

/** Everything in it, into the hall's batches. */
export function buildStAustellHall(tools: ClubHallTools) {
  const { walls, length, width, bays, noBoards, batch, add, box, bar, lampAt, shapes } = tools;
  const { poly, room, exitBox, curtain, smallHoop } = hallFittings(tools, 2.1);
  const { a, b, c, d } = walls;
  const { lerp } = THREE.MathUtils;
  /** Near enough the real one's size for the things that need all of it. */
  const big = width > REAL * 0.8 && length > REAL * 0.8;
  /** The real hall's metres along its walls in this one: the drivers' and the far one, and the sides. */
  const across = (x: number) => (x * width) / REAL;
  const out = (y: number) => (y * length) / REAL;
  const roofBar = (colour: number, from: Triple, to: Triple, dims: Pair) => bar("roof", c, colour, from, to, dims, true);

  // The shell --------------------------------------------------------------------

  const buildWalls = () => {
    for (const name of ["a", "b", "c", "d"] as const) {
      const side = walls[name];
      const gable = name === "a" || name === "c";
      const long = gable ? width : length;
      const points: Pair[] = gable ? [[0, 0], [long, 0], [long, SIDE_TOP], [long / 2, RIDGE_TOP], [0, SIDE_TOP]] : [[0, 0], [long, 0], [long, SIDE_TOP], [0, SIDE_TOP]];
      poly("wall", side, points.map(([x, y]): Triple => [x, y, 0]), [0, 0, 1], 0xffffff, false, points, [0, 0, 0, "abcd".indexOf(name)]);
      box("matte", side, TRIM_GREY, [long / 2, GREY_TOP + 0.03, 0.03], [long, 0.07, 0.06]);
      box("matte", side, shade(TRIM_GREY, -0.25), [long / 2, GREY_TOP - 0.09, 0.025], [long, 0.03, 0.03]); // (a cable along it)
      box("matte", side, SKIRTING, [long / 2, 0.035, 0.012], [long, 0.07, 0.024]);
    }
  };

  /** Part of the way from a side wall (0) to the ridge (1), this high and far out; s: 1 on the drivers' left, -1 on their right. */
  const over = (part: number, up: number, y: number, s: number): Triple => [s > 0 ? width - (part * width) / 2 : (part * width) / 2, up, y];
  const roofUp = (part: number) => lerp(SIDE_TOP, RIDGE_TOP, part);

  /** The red steel, seen between the cloths. */
  const truss = (y: number, s: number) => {
    const DEEP = 0.45;
    for (const under of [0.08, DEEP]) roofBar(RED_STEEL, over(0.02, SIDE_TOP - under, y, s), over(1, RIDGE_TOP - under, y, s), [0.07, 0.07]);
    const n = Math.max(4, Math.round(width / 1.3));
    for (let i = 0; i < n; i += 1) {
      const [from, to] = [i / n, (i + 1) / n];
      const [first, last] = i % 2 === 0 ? [0.08, DEEP] : [DEEP, 0.08];
      roofBar(RED_STEEL, over(Math.max(0.02, from), roofUp(from) - first, y, s), over(to, roofUp(to) - last, y, s), [0.03, 0.03]);
    }
  };

  /** How high the middle of a cloth hangs, from the side wall (0) to the ridge (1). */
  const clothUp = (part: number) => lerp(CLOTH_SIDE, CLOTH_RIDGE, part) - CLOTH_SAG * 4 * part * (1 - part);

  /** One white cloth from the ridge down to a side wall, in soft folds along its length. */
  const cloth = (y0: number, y1: number, s: number) => {
    const ALONG = 16;
    const FOLDS = 5;
    const ACROSS = FOLDS * 6;
    const patch = batch("roof", true);
    const first = patch.positions.length / 3;
    const mid = (y0 + y1) / 2;
    const half = (y1 - y0 - CLOTH_GAP) / 2;
    const paint = new THREE.Color();
    for (let i = 0; i <= ALONG; i += 1) {
      const part = i / ALONG;
      const [from, to] = [Math.max(0, part - 0.02), Math.min(1, part + 0.02)];
      const slope = (clothUp(to) - clothUp(from)) / (((to - from) * width) / 2);
      const hang = Math.sin(Math.PI * part);
      for (let j = 0; j <= ACROSS; j += 1) {
        const t = (j / ACROSS) * 2 - 1;
        const turn = Math.PI * FOLDS * (t + 1) + 1.3 * Math.sin(mid * 2.1 + t * 2);
        const wide = half * (1 - 0.1 * hang); // (drawn in a little where it hangs lowest)
        const at = new THREE.Vector3(...over(part, clothUp(part) + 0.015 * Math.cos(turn) + 0.1 * t * t * hang, mid + wide * t, s)).applyMatrix4(c);
        const normal = new THREE.Vector3(-slope * s, -1, 0.14 * Math.sin(turn)).normalize().transformDirection(c);
        paint.setHex(shade(CLOTH, 0.035 * Math.sin(turn + 0.6) - 0.035));
        patch.positions.push(at.x, at.y, at.z);
        patch.normals.push(normal.x, normal.y, normal.z);
        patch.colours.push(paint.r, paint.g, paint.b);
        patch.uvs.push(0, 0);
        patch.info.push(0, 0, 0, 0);
      }
    }
    for (let i = 0; i < ALONG; i += 1)
      for (let j = 0; j < ACROSS; j += 1) {
        const p = first + i * (ACROSS + 1) + j;
        const q = p + ACROSS + 1;
        patch.indices.push(...(s > 0 ? [p, p + 1, q, q, p + 1, q + 1] : [p, q, p + 1, q, q + 1, p + 1]));
      }
  };

  const lamp = (part: number, y: number, s: number) => {
    const t = c.clone().multiply(new THREE.Matrix4().makeTranslation(...over(part, clothUp(part) - 0.05, y, s)));
    lampAt(t);
    box("glow", t, 0xfffdf5, [0, 0, 0], [0.1, 0.02, LAMP_LONG], true, 4.4);
  };

  const buildRoof = () => {
    const rows = Math.max(1, Math.round(length / 4.1));
    for (const s of [1, -1]) {
      const down: Triple = [(RIDGE_TOP - SIDE_TOP) * -s, -width / 2, 0];
      poly("roof", c, [over(0, SIDE_TOP, 0, s), over(0, SIDE_TOP, length, s), over(1, RIDGE_TOP, length, s), over(1, RIDGE_TOP, 0, s)], down, shade(PLY, -0.15), true,
        [[0, 0], [length, 0], [length, width / 2], [0, width / 2]], [1, 0, 0, 0]);
      for (const y of bays.slice(1, -1)) truss(y, s);
      for (let i = 0; i < bays.length - 1; i += 1) cloth(bays[i], bays[i + 1], s);
      // The lamps, in rows out from the drivers' wall, showing through the cloths.
      for (let k = 0; k < rows; k += 1) for (const part of LAMP_ACROSS) lamp(part, (length * (k + 0.5)) / rows, s);
    }
  };

  // What's on the walls ------------------------------------------------------------

  /** A window in so many panes: its glass (or the blind down behind it) in a frame. */
  const paned = (side: Frame, u0: number, u1: number, low: number, high: number, panes: number, frame: number, glass: number) => {
    const y = (low + high) / 2;
    box("satin", side, frame, [(u0 + u1) / 2, y, 0.01], [u1 - u0, high - low, 0.02]);
    const pane = (u1 - u0 - 0.06) / panes;
    for (let i = 0; i < panes; i += 1) box(glass === BLIND ? "matte" : "satin", side, glass, [u0 + 0.03 + pane * (i + 0.5), y, 0.022], [pane - 0.06, high - low - 0.12, 0.02]);
  };

  /** A pair of plain grey doors, or one if it's narrow. */
  const greyDoors = (name: WallName, u: number, wide: number) => {
    if (!room(name, u, wide + 0.1, true)) return;
    const side = walls[name];
    box("satin", side, shade(DOOR_PALE, -0.25), [u, 1.05, 0.015], [wide + 0.1, 2.1, 0.03]);
    const leaves = wide > 1.1 ? 2 : 1;
    const leaf = wide / leaves;
    for (let i = 0; i < leaves; i += 1) {
      const at = u - wide / 2 + leaf * (i + 0.5);
      box("satin", side, DOOR_PALE, [at, 1.02, 0.035], [leaf - 0.015, 2.03, 0.03]);
      box("metal", side, STAINLESS, [at + (leaf / 2 - 0.07) * (i === 0 ? 1 : -1), 1, 0.065], [0.03, 0.16, 0.03]);
    }
  };

  /** A doorway with the door open: what's lit beyond it, and how brightly. */
  const openDoor = (name: WallName, u: number, wide: number, high: number, beyond: number, brightness: number) => {
    if (!room(name, u, wide + 0.1, true)) return;
    const side = walls[name];
    box("satin", side, shade(DOOR_PALE, -0.25), [u, high / 2, 0.015], [wide + 0.1, high + 0.05, 0.03]);
    box("glow", side, beyond, [u, high / 2, 0.032], [wide, high - 0.02, 0.004], false, brightness);
  };

  const foldingDoors = (side: Frame, u0: number, u1: number) => {
    const HIGH = 2.38;
    const n = Math.max(2, Math.round((u1 - u0) / 0.65));
    const leaf = (u1 - u0) / n;
    box("satin", side, shade(FOLDING_WOOD, -0.6), [(u0 + u1) / 2, HIGH / 2, 0.01], [u1 - u0 + 0.08, HIGH + 0.04, 0.02]);
    for (let i = 0; i < n; i += 1) box("satin", side, shade(FOLDING_WOOD, -0.1 * ((i * 7) % 3)), [u0 + leaf * (i + 0.5), HIGH / 2, 0.035], [leaf - 0.014, HIGH - 0.03, 0.04]);
  };

  /** A crimson stage curtain, caught in by a tie at this share of the way up. */
  const swag = (side: Frame, u0: number, u1: number, tied: number) => {
    const [low, high] = [SCREEN.low - 0.05, SCREEN.high];
    const mid = (u0 + u1) / 2;
    const half = (u1 - u0) / 2;
    const tie = lerp(low, high, tied);
    const STEPS = 8;
    for (let i = 0; i < STEPS; i += 1) {
      // Narrower and narrower down to the tie.
      const wide = half * lerp(0.26, 1, ((i + 0.5) / STEPS) ** 0.8);
      curtain(side, mid - wide, mid + wide, lerp(tie, high, i / STEPS), lerp(tie, high, (i + 1) / STEPS) + 0.01, 0.2, CRIMSON, 0.95);
    }
    curtain(side, mid - half * 0.34, mid + half * 0.34, low, tie, 0.2, CRIMSON, 0.85);
    box("satin", side, shade(CRIMSON, 0.15), [mid, tie, 0.2], [half * 0.56, 0.09, 0.14]);
  };

  /** A square of grooved foam, this much turned. */
  const foamSquare = (side: Frame, u: number, y: number, turned = 0) => {
    const WIDE = 0.58;
    const t = side.clone().multiply(new THREE.Matrix4().makeRotationZ(turned).setPosition(u, y, 0));
    box("matte", t, FOAM, [0, 0, 0.015], [WIDE, WIDE, 0.03]);
    for (let i = 0; i < 4; i += 1)
      for (const k of [-1, 0, 1]) {
        const [x0, y0] = [(((i % 2) - 0.5) * WIDE) / 2, ((Math.floor(i / 2) - 0.5) * WIDE) / 2];
        const off = (k * WIDE) / 6;
        const up = i === 0 || i === 3;
        box("matte", t, shade(FOAM, 0.14), [x0 + (up ? off : 0), y0 + (up ? 0 : off), 0.04], up ? [0.045, WIDE / 2.1, 0.03] : [WIDE / 2.1, 0.045, 0.03]);
      }
  };

  /** A picture: a white sheet with one colour on it. */
  const wallPicture = (side: Frame, u: number, wide: number, colour: number) => {
    box("matte", side, WHITE, [u, 1.6, 0.01], [wide, 1.25, 0.02]);
    box("matte", side, colour, [u, 1.6, 0.021], [wide - 0.1, 1.15, 0.004]);
  };

  const curtains = (side: Frame, at: (x: number) => number, low: number, spans: Pair[]) => {
    for (const [from, to] of spans) curtain(side, at(from), at(to), low, 2.75, 0.1, CURTAIN_BLACK, 0.8);
  };

  /** Opposite the drivers: wooden folding doors with a room open beside them under a grey boxed beam, small high windows, foam squares, black curtains, and the noticeboard. */
  const buildWallA = () => {
    foldingDoors(a, across(5.4), across(9.95));
    openDoor("a", across(10.55), 1.1, 2.35, 0xfff7e6, 0.72);
    box("matte", a, shade(TRIM_GREY, 0.1), [across(8.3), 3.45, 0.05], [across(6.6), 1, 0.1]);
    for (const x of [2.3, 4.3, 6.4, 8.25, 10.1, 11.85, 13.7]) paned(a, across(x) - 0.4, across(x) + 0.4, 4.15, Math.abs(x - 8.25) < 2.5 ? 5.2 : 4.95, 1, WINDOW_FRAME, DARK_GLASS);
    if (!big) return;
    for (const x of [1.2, 2.6, 3.95, 13.9]) foamSquare(a, across(x), 3.5);
    for (const x of [12.5, 15]) foamSquare(a, across(x), 3.55, Math.PI / 4);
    curtains(a, across, 0.65, [[2.95, 3.95], [4.05, 5.15], [11.3, 12.7], [12.85, 14.6], [15.85, 16.45]]);
    smallHoop(a, across(14.95));
    const board = across(1.25);
    box("matte", a, BOARD_BLUE, [board, 1.7, 0.015], [1.45, 1.6, 0.03]);
    for (let i = 0; i < 20; i += 1) box("matte", a, [WHITE, 0xd9d6ca, 0xd8e4ee, 0xeee0a8][i % 4], [board + ((i * 0.37) % 1.25) - 0.62, 1.7 + ((i * 0.53) % 1.35) - 0.67, 0.033], [0.17, 0.23, 0.004]); // (notices)
  };

  /** The drivers' right: blinds all along the top, and black curtains between grey doors. */
  const buildWallB = () => {
    const n = Math.max(2, Math.round(length / 2.07));
    for (let i = 0; i < n; i += 1) {
      const [from, to] = [(length * i) / n + 0.14, (length * (i + 1)) / n - 0.14];
      paned(b, from, to, 4.75, 5.72, 5, WINDOW_FRAME, BLIND);
      // (two of the blinds aren't all the way down)
      if (i === 1 || i === 2) box("glow", b, DAYLIGHT, [(from + to) / 2, 4.86, 0.045], [to - from - 0.12, 0.12, 0.004], false, 1.28);
    }
    box("matte", b, shade(WINDOW_WOOD, -0.3), [length / 2, 4.7, 0.05], [length, 0.05, 0.1]);
    for (const [u, wide] of [[1.45, 0.95], [6.85, 1.2], [14.75, 1.5]]) greyDoors("b", out(u), wide);
    if (!big) return;
    curtains(b, out, 0.6, [[2.45, 4.15], [4.5, 6.05], [7.55, 8.5], [9, 11.5], [12.05, 13.75], [15.65, 16.4]]);
    for (const [u, colour] of [[4.33, 0xc83c68], [8.75, 0xe0a848], [11.78, 0x488cc8]]) wallPicture(b, out(u), 0.7, colour);
  };

  /** Behind the drivers: the screen and its curtains, the way out, and grey doors. */
  const buildWallC = () => {
    const mid = across((SCREEN.from + SCREEN.to) / 2);
    box("matte", c, SCREEN_WHITE, [mid, (SCREEN.low + SCREEN.high) / 2, 0.045], [across(SCREEN.to - SCREEN.from), SCREEN.high - SCREEN.low, 0.09]);
    box("matte", c, shade(WINDOW_WOOD, -0.35), [mid, SCREEN.high + 0.06, 0.12], [across(7.5), 0.1, 0.06]);
    for (const [from, to, tied] of SWAGS) swag(c, across(from), across(to), tied);
    openDoor("c", across(1.4), 1, 2.05, DAYLIGHT, 1.28);
    exitBox(c, across(1.4), 2.42);
    greyDoors("c", across(3.95), 1.25);
    greyDoors("c", across(15.65), 0.95);
    if (!big) return;
    curtains(c, across, 0.5, [[1.95, 2.6], [13.9, 14.8], [0.15, 0.45]]);
    wallPicture(c, across(13.2), 1.1, 0xe2e0da);
  };

  /** The drivers' left: three windows high up over three frosted ones, then curtains and a door. */
  const buildWallD = () => {
    for (const [from, to] of [[0.15, 3.1], [3.75, 6.35], [6.95, 9.45]]) {
      const [u0, u1] = [out(from), out(to)];
      paned(d, u0, u1, 4.6, 5.55, 5, WINDOW_FRAME, BLIND);
      box("glow", d, DAYLIGHT, [(u0 + u1) / 2, 5, 0.036], [u1 - u0 - 0.16, 0.68, 0.004], false, 1.28);
      for (let i = 1; i < 5; i += 1) box("satin", d, WINDOW_FRAME, [lerp(u0, u1, i / 5), 5, 0.045], [0.05, 0.9, 0.02]);
      paned(d, u0, u1, 2.15, 3.85, 3, TRIM_GREY, FROSTED);
      noBoards.d.push([u0, u1]);
    }
    paned(d, out(14.5), length - 0.15, 3.5, 4.35, 3, WINDOW_WOOD, DARK_GLASS);
    openDoor("d", out(15.35), 1, 2.05, 0xfff2d9, 0.56);
    exitBox(d, out(15.35), 2.42);
    if (!big) return;
    curtains(d, out, 0.7, [[9.6, 12.1], [12.75, 14.1]]);
    for (const x of [3.3, 5.05]) {
      // Tied up in knots.
      curtain(d, out(x) - 0.14, out(x) + 0.14, 1.15, 2.1, 0.1, CURTAIN_BLACK, 0.8);
      add("matte", d.clone().multiply(new THREE.Matrix4().makeScale(0.13, 0.13, 0.13).setPosition(out(x), 1.1, 0.12)), shapes.ball, CURTAIN_BLACK, false);
    }
  };

  buildWalls();
  buildRoof();
  buildWallA();
  buildWallB();
  buildWallC();
  buildWallD();
}
