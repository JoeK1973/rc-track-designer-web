// The Ulster Model Car Club's indoor hall in Belfast, worked out from Joe's photos: a
// school's sports hall with white painted blockwork and a flat white tiled ceiling,
// high windows with dark curtains facing the drivers, two blue dividing nets drawn
// back against that wall, basketball hoops all round and a blue-grey floor.
// scripts/umcc_hall.gd in the Godot game is the same thing: keep them so.
//
// Places here are mostly given as x along from the drivers' left in the real hall and
// y out from their wall; other sizes spread them out or draw them together, and leave
// out what no longer fits.

import * as THREE from "three";
import { LAMP_ON_WALL } from "./rugHall";
import type { ClubHallTools, Frame, Pair, Triple, WallName } from "./clubHall";
import { paintedWall, type Rolls } from "./fodHall";
import type { FloorLine } from "./floorLines";
import { hallFittings, shade } from "./hallFittings";

/** The real hall: from the drivers' wall to the windows, and across (m). */
const REAL_LONG = 16.63;
const REAL_ACROSS = 27.88;
const FLAT = 6.49;
const KICK = 0.12;
const LOW_HEAD = 2.05;

const CEILING = 0xdcdbd6;
const CLOTH_DARK = 0x204048;
const CLOTH_PALE = 0x9a9ea2;
const GLOSS = 0xeeeeec;
const GLASS = 0x1c222a;
const DOOR_GREY = 0x5a5450;
const NET_BLUE = 0x1d3786;
const BAG_BLUE = 0x2c78c4;
const BRACKET = 0x1b3786;
const ORANGE = 0xd84a20;
const RAIL = 0x777570;
const OAK = 0xc49866;
const BLACK = 0x17181a;
const WHITE = 0xe8e8e4;
const STAINLESS = 0xb4b9be;
const RED = 0xb82226;
const GREEN = 0x146b3c;

/** The windows facing the drivers, and those into the building behind them (with how many panes), up high and by the floor. */
const CURTAINS: Pair[] = [[0.87, 4.08], [5.58, 7.85], [9.75, 12.85], [14.61, 17.82], [19.14, 22.23], [23.92, 27.05]];
const CURTAIN_HIGH: Pair = [4.35, 6.21];
const INNER: Triple[] = [[9.13, 13.57, 5], [15.97, 18.21, 3], [19.31, 21.55, 3]];
const INNER_HIGH: Pair = [4.75, 6.05];
const SHUTTERED: Triple[] = [[12.47, 18.2, 4], [19.98, 22.7, 2]];
const SHUTTERED_HIGH: Pair = [1.13, 2.34];

/** Black, in 3 m rolls along the hall, the first join 2 m from the drivers' edge, with thin pale joins. */
export const UMCC_ROLLS: Rolls = { wide: 3, shades: 0.08, tape: [0.19, 0.185, 0.175], first: 2, strength: 0.4 };
/** The floor: blue-grey vinyl, all one colour. */
export const UMCC_FLOOR: Triple = [0.22, 0.35, 0.45];
/** How far the front of the stage is from the drivers' feet. */
export const UMCC_STAGE_FRONT = 0.6;
/** How much light the ceiling gets back off the floor. */
export const UMCC_GLOW = 0.05;
/**
 * The lamps are boxes on the ceiling that shine down: their light fades out up the walls,
 * so the tops of the walls and the ceiling are in a soft gloom (measured from the photos).
 */
export const UMCC_LAMP_CUT: Pair = [0.1, 1.05];
/** What's up there gets this much of the light, from here to there up. */
export const UMCC_GLOOM: Triple = [0.5, 3.4, 6.2];

export const umccRidge = () => FLAT;

/** White blocks whose joints hardly show; vLight.x is how much in shadow. */
export const UMCC_WALL = paintedWall("vec3(0.775, 0.84, 0.875)", `  colour *= 1.0 - vLight.x;\n${LAMP_ON_WALL}  colour *= 0.24 + 1.5 * lampLight;\n`)
  .replace("0.09 * mortar", "0.05 * mortar")
  .replace("lip * 0.4 *", "lip * 0.18 *");

// What's written, drawn on one picture: 400 dots to the metre ---------------------

const SHEET = 1024;
const DOTS = 400;
/** Where each is on it: x, y, wide, high (dots). */
const CELLS: Record<string, [number, number, number, number]> = {
  banner: [4, 4, 960, 312],
  clock: [4, 440, 152, 120],
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n, i) => [String(n), [4 + i * 72, 330, 64, 92]])),
};

/** The marshals' numbers, the clocks, and the club's banner: my own lettering, not the club's artwork. */
export function umccSigns(anisotropy: number) {
  const element = document.createElement("canvas");
  element.width = SHEET;
  element.height = SHEET;
  const ctx = element.getContext("2d")!;
  const css = (colour: number) => `#${colour.toString(16).padStart(6, "0")}`;
  ctx.textAlign = "center";
  /** Capitals this high (m) with their middle at x, y (dots). */
  const write = (text: string, x: number, y: number, high: number, colour: number) => {
    ctx.fillStyle = css(colour);
    ctx.font = `bold ${(high * DOTS) / 0.72}px "Arial Narrow", Arial, Helvetica, sans-serif`;
    ctx.fillText(text, x, y + (high * DOTS) / 2);
  };
  const fill = (name: string, colour: number) => {
    const [x, y, w, h] = CELLS[name];
    ctx.fillStyle = css(colour);
    ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
    return [x + w / 2, y + h / 2];
  };
  const [cx, cy] = fill("banner", shade(WHITE, 0.2));
  write("UMCC", cx - 0.52 * DOTS, cy - 0.16 * DOTS, 0.28, RED);
  ctx.fillRect(cx - 1.02 * DOTS, cy + 0.033 * DOTS, DOTS, 0.025 * DOTS);
  write("Ulster Model Car Club", cx, cy + 0.23 * DOTS, 0.13, BLACK);
  for (const s of [-1, 1]) {
    // two chequered flags, crossed
    ctx.save();
    ctx.translate(cx + 0.62 * DOTS, cy - 0.02 * DOTS);
    ctx.rotate(s * 0.5);
    ctx.scale(DOTS, DOTS);
    ctx.fillRect(-0.008, -0.35, 0.016, 0.46);
    for (let i = 0; i < 5; i += 1)
      for (let j = 0; j < 4; j += 1) if ((i + j) % 2 === 0) ctx.fillRect(s * (0.032 + 0.05 * i) - 0.025, -(0.33 - 0.05 * j) - 0.025, 0.05, 0.05);
    ctx.restore();
  }
  const [dx, dy] = fill("clock", 0x25292d);
  write("12", dx, dy, 0.14, 0xb8bdbf);
  for (let n = 1; n <= 8; n += 1) {
    const [x, y] = fill(String(n), shade(WHITE, 0.3));
    ctx.fillStyle = css(BLACK);
    ctx.fillRect(x - 32, y - 46, 64, 16);
    write(String(n), x, y + 8, 0.13, BLACK);
  }
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

/**
 * The floor's markings: white badminton courts, and yellow, red and black lines round it
 * with the basketball courts' ends. Only what's outside the carpet. bounds: the hall;
 * ahead: the way the drivers look; carpet: from, to (x, z).
 */
export function umccLines(bounds: { minX: number; maxX: number; minZ: number; maxZ: number }, ahead: Pair, carpet: [number, number, number, number]): FloorLine[] {
  const colours = { w: 0xe4eaee, y: 0xe4c822, r: 0x681a24, k: 0x1e2228 };
  type Mark = [keyof typeof colours, number, number, number, number];
  const right: Pair = [-ahead[1], ahead[0]];
  const size: Pair = [bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ];
  const whole = Math.abs(right[0] * size[0] + right[1] * size[1]);
  const deep = Math.abs(ahead[0] * size[0] + ahead[1] * size[1]);
  const corner = [0, 1].map((i) => (i === 0 ? bounds.minX + bounds.maxX : bounds.minZ + bounds.maxZ) / 2 - (ahead[i] * deep) / 2 - (right[i] * whole) / 2);
  const plan: Mark[] = [];
  for (const [c, y, x] of [["r", 0.55, 0.4], ["y", 0.8, 0.75], ["k", 1.05, 1.1]] as const) {
    // round the hall, one inside another
    const [bx, by] = [REAL_ACROSS - x, REAL_LONG - y];
    plan.push([c, x, y, bx, y], [c, x, by, bx, by], [c, x, y, x, by], [c, bx, y, bx, by]);
  }
  for (let i = 0; i < 3; i += 1) {
    // the badminton courts, side by side
    const x = (REAL_ACROSS * (i + 0.5)) / 3;
    for (const y of [1.6, 2.36, 6.33, 10.3, 14.27, 15.03]) plan.push(["w", x - 3.05, y, x + 3.05, y]);
    for (const e of [-3.05, -2.59, 2.59, 3.05]) plan.push(["w", x + e, 1.6, x + e, 15.03]);
  }
  for (const end of [0, REAL_ACROSS])
    for (const [c, radius] of [["r", 3.6], ["y", 4.6], ["k", 6.4]] as const) {
      // curves at each end
      const at = (n: number): Pair => {
        const a = -Math.PI / 2 + (Math.PI * n) / 12;
        return [Math.abs(end - 1.1 - Math.cos(a) * radius), REAL_LONG / 2 + Math.sin(a) * radius];
      };
      for (let i = 0; i < 12; i += 1) plan.push([c, ...at(i), ...at(i + 1)]);
    }
  const place = (x: number, y: number): Pair => {
    const [u, v] = [(x * whole) / REAL_ACROSS, (y * deep) / REAL_LONG];
    return [corner[0] + right[0] * u + ahead[0] * v, corner[1] + right[1] * u + ahead[1] * v];
  };
  return plan.flatMap(([c, x0, y0, x1, y1]): FloorLine[] => {
    const [p, q] = [place(x0, y0), place(x1, y1)];
    const step: Pair = [q[0] - p[0], q[1] - p[1]];
    // The part of it (from, to: 0 to 1) that's over the carpet.
    let [from, to] = [0, 1];
    for (const k of [0, 1]) {
      const [low, high] = [carpet[k], carpet[k + 2]];
      if (Math.abs(step[k]) < 1e-6) {
        if (p[k] < low || p[k] > high) to = -1;
        continue;
      }
      const cuts = [(low - p[k]) / step[k], (high - p[k]) / step[k]].sort((a, b) => a - b);
      [from, to] = [Math.max(from, cuts[0]), Math.min(to, cuts[1])];
    }
    const piece = (a: number, b: number): FloorLine => [[p[0] + step[0] * a, p[1] + step[1] * a], [p[0] + step[0] * b, p[1] + step[1] * b], 0.05, colours[c]];
    if (to <= from) return [piece(0, 1)];
    const long = Math.hypot(...step);
    return ([[0, from], [to, 1]] as Pair[]).filter(([a, b]) => (b - a) * long > 0.02).map(([a, b]) => piece(a, b));
  });
}

type Hole = { u0: number; u1: number; y0: number; y1: number };

/** Everything in it, into the hall's batches; gives where the lamps are. stage: its middle, how long and how high it is. */
export function buildUmccHall(tools: ClubHallTools, stage: { x: number; z: number; long: number; high: number }): THREE.Vector3[] {
  const lamps: THREE.Vector3[] = [];
  const { walls, length, width, noBoards, batch, box, bar, disc, runningMan, arrow } = tools;
  const { taken, poly, room, curtain } = hallFittings(tools, LOW_HEAD);
  const { a, b, c, d } = walls;
  /** How much wider and deeper than the real hall this one is. */
  const k = width / REAL_ACROSS;
  const j = length / REAL_LONG;
  /** x along from the drivers' left, as it is along their own wall. */
  const back = (x: number) => width - x * k;
  const roofBox = (frame: Frame, colour: number, pos: Triple, dims: Triple) => box("roof", frame, colour, pos, dims, true);

  // Openings, all in the wall behind the drivers: windows into the building, and the way out.
  const hole = ([from, to]: number[], [y0, y1]: Pair): Hole => ({ u0: back(to), u1: back(from), y0, y1 });
  const inner = INNER.map((w) => hole(w, INNER_HIGH));
  const shuttered = SHUTTERED.map((w) => hole(w, SHUTTERED_HIGH));
  for (const h of shuttered) {
    taken.c.push([h.u0, h.u1]);
    noBoards.c.push([h.u0, h.u1]);
  }
  const open: Hole | null = room("c", back(3.91), 1.8, true) ? { u0: back(3.91) - 0.85, u1: back(3.91) + 0.85, y0: 0, y1: LOW_HEAD + 0.05 } : null;
  const holes = [...inner, ...shuttered, ...(open ? [open] : [])];

  // The shell --------------------------------------------------------------------

  const buildWalls = () => {
    (["a", "b", "c", "d"] as const).forEach((name: WallName, id) => {
      const side = walls[name];
      const long = name === "a" || name === "c" ? width : length;
      const own = name === "c" ? holes : [];
      // In cells whose corners all meet, so that nothing shows between them.
      const places = (values: number[]) => [...new Set(values)].sort((p, q) => p - q);
      const across = places([0, long, ...own.flatMap((h) => [h.u0, h.u1])]);
      const up = places([0, FLAT, ...own.flatMap((h) => [h.y0, h.y1])]);
      for (let i = 0; i < across.length - 1; i += 1)
        for (let n = 0; n < up.length - 1; n += 1) {
          const [u, y] = [(across[i] + across[i + 1]) / 2, (up[n] + up[n + 1]) / 2];
          if (own.some((h) => u > h.u0 && u < h.u1 && y > h.y0 && y < h.y1)) continue;
          const points: Pair[] = [[across[i], up[n]], [across[i + 1], up[n]], [across[i + 1], up[n + 1]], [across[i], up[n + 1]]];
          poly("wall", side, points.map(([x, h]): Triple => [x, h, 0]), [0, 0, 1], 0xffffff, false, points, [0, 0, 0, id]);
        }
      let from = 0;
      for (const [stop, on] of [...(name === "c" && open ? [[open.u0, open.u1]] : []), [long, long]]) {
        box("matte", side, BLACK, [(from + stop) / 2, KICK / 2, 0.009], [stop - from, KICK, 0.018]); // the skirting
        from = on;
      }
    });
  };

  /** A square white fitting under the ceiling with two bright bulbs in it. */
  const boxLamp = (t: Frame) => {
    lamps.push(new THREE.Vector3(0, -0.2, 0).applyMatrix4(t));
    roofBox(t, WHITE, [0, -0.07, 0], [0.46, 0.14, 0.46]);
    box("glow", t, 0xfafaf2, [0, -0.142, 0], [0.4, 0.012, 0.4], true, 1.6);
    for (const s of [-0.095, 0.095]) box("glow", t, 0xfffffa, [s, -0.152, 0], [0.13, 0.014, 0.3], true, 5);
  };

  const buildRoof = () => {
    // x along from the drivers' left, y up, z back from the windows.
    const t = a.clone().multiply(new THREE.Matrix4().makeTranslation(0, FLAT, 0));
    poly("roof", t, [[0, 0, 0], [width, 0, 0], [width, 0, length], [0, 0, length]], [0, -1, 0], CEILING, true, [[0, 0], [width, 0], [width, length], [0, length]], [1, 0, 0, 0]);
    const across = Math.max(1, Math.round(width / 4.65));
    const rows = Math.max(1, Math.round(length / 5.5));
    for (let i = 0; i < across; i += 1)
      for (let n = 0; n < rows; n += 1) {
        const part = rows === 3 ? [0.134, 0.507, 0.886][n] : (n + 0.5) / rows;
        boxLamp(t.clone().multiply(new THREE.Matrix4().makeTranslation((width * (i + 0.43)) / across, 0, length * part)));
      }
    for (const x of [2.6, 9.8, 17, 24.2]) for (const y of [12.4, 7.2]) roofBox(t, 0x4e4e4c, [(x + 0.35) * k, -0.004, length - y * j], [0.55, 0.02, 0.55]); // vents
    for (const x of [9.2, 18.9]) {
      // the rails the dividing nets run on
      roofBox(t, RAIL, [x * k, -0.07, length / 2], [0.12, 0.14, length]);
      roofBox(t, shade(RAIL, -0.35), [x * k, -0.15, length / 2], [0.05, 0.03, length]);
    }
    if (width <= 12) return;
    const [x, z] = [5.8 * k, length - 7.2 * j];
    roofBox(t, WHITE, [x, -0.42, z], [0.62, 0.3, 0.45]);
    roofBox(t, 0x6a6a68, [x, -0.42, z + 0.23], [0.5, 0.2, 0.02]);
    for (const s of [-0.22, 0.22]) roofBox(t, RAIL, [x + s, -0.14, z], [0.025, 0.28, 0.025]);
  };

  // What's on the walls ------------------------------------------------------------

  /** One of the drawn pictures, this much bigger or smaller than it was drawn. */
  const sign = (side: Frame, name: string, u: number, y: number, z: number, big = 1) => {
    const [px, py, w, h] = CELLS[name];
    const [hw, hh] = [(w / DOTS / 2) * big, (h / DOTS / 2) * big];
    const uv = (across: number, down: number): Pair => [(px + w * across) / SHEET, 1 - (py + h * down) / SHEET];
    poly("sign", side, [[u - hw, y - hh, z], [u + hw, y - hh, z], [u + hw, y + hh, z], [u - hw, y + hh, z]], [0, 0, 1], 0xffffff, false, [uv(0, 1), uv(1, 1), uv(1, 0), uv(0, 0)]);
  };

  const surround = (side: Frame, u: number, wide: number, head: number) => {
    for (const s of [-1, 1]) box("satin", side, GLOSS, [u + s * (wide / 2 - 0.025), head / 2, 0.03], [0.05, head, 0.06]);
    box("satin", side, GLOSS, [u, head - 0.025, 0.03], [wide - 0.1, 0.05, 0.06]);
  };

  /** A window with its pair of dark curtains nearly drawn: a strip of daylight is left between. */
  const curtained = (side: Frame, u0: number, u1: number, i: number) => {
    const [low, high] = [CURTAIN_HIGH[0] + 0.1, CURTAIN_HIGH[1] - 0.06];
    const mid = (u0 + u1) / 2;
    box("matte", side, GLOSS, [mid, (low + high) / 2, 0.006], [u1 - u0 - 0.1, high - low, 0.012]);
    box("glow", side, 0xe6f5ff, [mid, (low + high) / 2, 0.014], [u1 - u0 - 0.24, high - low - 0.14, 0.008], false, 1.1);
    const part = u0 + (u1 - u0) * [0.46, 0.62, 0.5, 0.52, 0.55, 0.57][i];
    const gap = [0.1, 0, 0.07, 0.08, 0.12, 0.07][i];
    if (gap === 0) curtain(side, u0, u1, CURTAIN_HIGH[0], CURTAIN_HIGH[1], 0.1, CLOTH_DARK, 0.85);
    else {
      curtain(side, u0, part - gap / 2, CURTAIN_HIGH[0], CURTAIN_HIGH[1], 0.1, CLOTH_DARK, 0.85);
      curtain(side, part + gap / 2, u1, CURTAIN_HIGH[0] + 0.04, CURTAIN_HIGH[1], 0.1, CLOTH_DARK, 0.85);
    }
    box("matte", side, BLACK, [mid, CURTAIN_HIGH[1] + 0.015, 0.1], [u1 - u0 + 0.06, 0.03, 0.05]);
  };

  /** The grey fire doors with their push bars, in a white frame under a pale box. */
  const firePair = (side: Frame, u: number, wide: number) => {
    surround(side, u, wide + 0.12, LOW_HEAD + 0.05);
    box("satin", side, shade(GLOSS, -0.3), [u, LOW_HEAD + 0.19, 0.05], [wide + 0.16, 0.2, 0.1]);
    box("matte", side, BLACK, [u, LOW_HEAD / 2, 0.006], [wide, LOW_HEAD, 0.012]);
    const leaf = wide / 2 - 0.012;
    for (const s of [-1, 1]) {
      const cu = u + (s * wide) / 4;
      box("satin", side, DOOR_GREY, [cu, LOW_HEAD / 2, 0.022], [leaf, LOW_HEAD - 0.03, 0.035]);
      box("metal", side, STAINLESS, [cu, 1.02, 0.1], [leaf - 0.1, 0.045, 0.035]);
      for (const x of [-1, 1]) box("metal", side, STAINLESS, [cu + x * (leaf / 2 - 0.08), 1.03, 0.07], [0.05, 0.12, 0.07]);
      box("matte", side, GREEN, [cu, 1.17, 0.041], [leaf - 0.22, 0.09, 0.005]);
      box("matte", side, WHITE, [cu, 1.17, 0.043], [leaf - 0.42, 0.022, 0.005]);
    }
    box("matte", side, WHITE, [u + 0.22, 1.42, 0.041], [0.15, 0.21, 0.004]);
  };

  /** A card with a marshal's number, black along its top. */
  const numberCard = (side: Frame, u: number, y: number, text: string, z: number) => {
    box("matte", side, shade(WHITE, 0.3), [u, y, z + 0.004], [0.16, 0.23, 0.008]);
    sign(side, text, u, y, z + 0.0095);
  };

  /** A hoop's board, ring and net, the board's face this far off the wall. */
  const boardAndRing = (side: Frame, u: number, out: number, [wide, high]: Pair, low: number) => {
    const mid = low + high / 2;
    const [w, h] = [wide - 0.09, high - 0.09];
    box("satin", side, BLACK, [u, mid, out - 0.015], [wide, high, 0.03], true);
    box("matte", side, shade(WHITE, 0.3), [u, mid, out + 0.001], [w, h, 0.004], true);
    box("matte", side, WHITE, [u, mid, out - 0.031], [w, h, 0.004], true);
    const [bw, bh] = [Math.min(0.59, (0.32 * wide) / 1.1), Math.min(0.45, (0.25 * wide) / 1.1)];
    const foot = 3.08;
    for (const s of [-1, 1]) {
      box("satin", side, BLACK, [u + (s * bw) / 2, foot + bh / 2, out + 0.004], [0.035, bh + 0.035, 0.004], true);
      box("satin", side, BLACK, [u, foot + bh * (0.5 + s * 0.5), out + 0.004], [bw, 0.035, 0.004], true);
    }
    const RIM = 0.228;
    const [ry, rz] = [3.05, out + 0.13 + RIM];
    box("satin", side, ORANGE, [u, 3.04, out + 0.07], [0.16, 0.1, 0.14], true);
    const at = (i: number, r: number, drop: number): Triple => [u + Math.cos((Math.PI * i) / 8) * r, ry - drop, rz + Math.sin((Math.PI * i) / 8) * r];
    for (let i = 0; i < 16; i += 1) {
      bar("satin", side, ORANGE, at(i, RIM, 0), at(i + 1, RIM, 0), [0.02, 0.02], true);
      bar("matte", side, WHITE, at(i, RIM, 0), at(i + 1, 0.13, 0.4), [0.007, 0.007], true);
    }
  };

  /** The small hoops along the long walls, on two wooden battens. */
  const smallHoop = (name: WallName, u: number) => {
    for (const s of [-0.3, 0.3]) box("satin", walls[name], shade(OAK, -0.25), [u + s, 3.34, 0.045], [0.09, 1, 0.09], true);
    boardAndRing(walls[name], u, 0.12, [1.1, 0.77], 2.91);
    noBoards[name].push([u - 0.6, u + 0.6]);
  };

  /** The big hoops at the ends, that swing aside on a blue frame. to: the way the frame goes. */
  const bigHoop = (name: WallName, u: number, to: number) => {
    const side = walls[name];
    const [OUT, NEAR, FAR] = [0.45, 1.4, 2.55];
    boardAndRing(side, u, OUT, [1.83, 1.06], 2.89);
    const rod = (p: Triple, q: Triple, wide = 0.055) => bar("satin", side, BRACKET, [u + to * p[0], p[1], p[2]], [u + to * q[0], q[1], q[2]], [wide, wide], true);
    for (const [x, top] of [[NEAR, 4.2], [FAR, 4.36]]) {
      for (const e of [-0.05, 0.05]) rod([x + e, 3.08, 0.06], [x + e, top, 0.06], 0.045);
      for (const y of [3.12, top - 0.05]) box("satin", side, BRACKET, [u + to * x, y, 0.03], [0.22, 0.1, 0.06], true);
    }
    rod([0.5, 3.05, OUT - 0.06], [FAR, 3.17, 0.1]); // along the foot, twice
    rod([0.5, 3, OUT - 0.06], [FAR, 3.08, 0.1], 0.035);
    rod([0.6, 3.1, OUT - 0.06], [NEAR, 3.68, 0.14]);
    rod([NEAR, 3.68, 0.14], [FAR - 0.12, 4.32, 0.1]);
    rod([0.5, 3.64, OUT - 0.06], [NEAR, 3.68, 0.1]);
    rod([0.75, 3.86, OUT - 0.06], [NEAR, 4.15, 0.1]);
    for (const x of [-0.45, 0.45]) box("satin", side, BRACKET, [u + x, 3.4, OUT - 0.055], [0.05, 0.9, 0.04], true); // behind the board
    noBoards[name].push([Math.min(u - 0.95, u + to * FAR - 0.1), Math.max(u + 0.95, u + to * FAR + 0.1)]);
  };

  /** A clock with figures, under a wire guard. */
  const cagedClock = (side: Frame, u: number, y: number) => {
    box("satin", side, 0x8d9296, [u, y, 0.05], [0.46, 0.38, 0.1]);
    box("satin", side, 0x25292d, [u, y, 0.052], [0.38, 0.3, 0.1]);
    sign(side, "clock", u, y, 0.1035);
    const wire = 0x6c7074;
    const [w, h, out] = [0.58, 0.48, 0.16];
    for (let i = 0; i <= 6; i += 1) box("satin", side, wire, [u + w * (i / 6 - 0.5), y, out], [0.008, h, 0.008]);
    for (let i = 0; i <= 5; i += 1) box("satin", side, wire, [u, y + h * (i / 5 - 0.5), out], [w, 0.008, 0.008]);
    for (const s of [-1, 1]) {
      box("satin", side, wire, [u + (s * w) / 2, y, out / 2], [0.012, h, out]);
      box("satin", side, wire, [u, y + (s * h) / 2, out / 2], [w, 0.012, out]);
    }
  };

  /** A dark fan heater. */
  const fanHeater = (side: Frame, u: number, y: number) => {
    box("satin", side, 0x2b3035, [u, y, 0.17], [0.5, 0.5, 0.28]);
    for (let i = 0; i < 5; i += 1) box("matte", side, 0x555b60, [u, y - 0.18 + 0.09 * i, 0.312], [0.44, 0.03, 0.006]);
    box("matte", side, GLOSS, [u, (y + FLAT) / 2 + 0.12, 0.01], [0.025, FLAT - y - 0.25, 0.02]);
  };

  /**
   * A blue dividing net drawn back to the wall under its rail, its end tied up in a bag.
   * lean: how far along the wall its foot is from its top. foot: how low the bag hangs.
   */
  const gatheredNet = (name: WallName, u: number, lean: number, foot: number) => {
    const SIDES = 14;
    // height, how wide, how far folded in, the bag's or not
    const rings: Array<[number, number, number, number]> = [[FLAT - 0.12, 0.24, 0.68, 0], [5.6, 0.2, 0.68, 0], [4.2, 0.17, 0.68, 0], [2.9, 0.15, 0.68, 0], [foot + 1, 0.14, 0.7, 0],
      [foot + 1.02, 0.16, 0.8, 1], [foot + 0.88, 0.13, 0.8, 1], [foot + 0.72, 0.19, 0.88, 1], [foot + 0.4, 0.22, 0.93, 1], [foot + 0.14, 0.2, 0.9, 1], [foot, 0.08, 0.8, 1]];
    const g = batch("matte", false);
    const first = g.positions.length / 3;
    const low = foot + 1;
    const paint = new THREE.Color();
    for (const [y, wide, folded, bag] of rings) {
      const along = lean * Math.min(1, (rings[0][0] - y) / (rings[0][0] - low)) + Math.sign(lean) * 0.09 * Math.max(0, low - y);
      for (let i = 0; i <= SIDES; i += 1) {
        const angle = (Math.PI * 2 * i) / SIDES;
        const out = i % 2 === 0;
        const fold = out ? 1 : folded;
        const at = new THREE.Vector3(u + along + Math.cos(angle) * wide * fold, y, 0.2 + Math.sin(angle) * Math.min(0.16, wide * 0.8) * fold).applyMatrix4(walls[name]);
        const n = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle) + 0.4).transformDirection(walls[name]);
        paint.setHex(bag ? shade(BAG_BLUE, out ? 0 : -0.22) : shade(NET_BLUE, out ? -0.05 : -0.45));
        g.positions.push(at.x, at.y, at.z);
        g.normals.push(n.x, n.y, n.z);
        g.colours.push(paint.r, paint.g, paint.b);
        g.uvs.push(0, 0);
        g.info.push(0, 0, 0, 0);
      }
    }
    for (let r = 0; r < rings.length - 1; r += 1)
      for (let i = 0; i < SIDES; i += 1) {
        const p = first + r * (SIDES + 1) + i;
        const q = p + SIDES + 1;
        g.indices.push(p, p + 1, q + 1, p, q + 1, q);
      }
    noBoards[name].push([Math.min(u, u + lean) - 0.35, Math.max(u, u + lean) + 0.35]);
  };

  /** Two white grilles, one over the other. */
  const grilles = (side: Frame, u: number) => {
    for (const y of [0.59, 0.24]) {
      box("satin", side, GLOSS, [u, y, 0.012], [0.98, 0.17, 0.024]);
      for (let i = 0; i < 3; i += 1) box("matte", side, 0x5c6062, [u, y - 0.045 + 0.045 * i, 0.022], [0.88, 0.02, 0.008]);
    }
  };

  /** A yellow notice. */
  const caution = (side: Frame, u: number, y: number) => {
    box("matte", side, 0xe6c21a, [u, y, 0.005], [0.22, 0.16, 0.01]);
    box("matte", side, BLACK, [u, y + 0.01, 0.007], [0.15, 0.06, 0.01]);
  };

  /** A big lit exit sign. */
  const litSign = (side: Frame, u: number, y: number) => {
    const white = 0xf2ffff;
    box("matte", side, WHITE, [u, y, 0.03], [0.62, 0.31, 0.06]);
    box("glow", side, 0x1a9e80, [u, y, 0.061], [0.58, 0.27, 0.004], false, 1);
    runningMan(side, u - 0.15, y, 0.2, white, "glow", 0.065, 1.2);
    arrow(side, u + 0.02, y, 0.17, white, "glow", 0.065, 1.2);
    box("glow", side, white, [u + 0.18, y, 0.065], [0.12, 0.18, 0.003], false, 1.2);
  };

  /** The dark strip over a door, in the same white frame. */
  const overDoor = (side: Frame, u: number, wide: number) => {
    surround(side, u, wide + 0.14, 2.4);
    box("satin", side, GLOSS, [u, LOW_HEAD + 0.03, 0.028], [wide + 0.04, 0.07, 0.056]);
    box("satin", side, GLASS, [u, 2.22, 0.01], [wide + 0.04, 0.29, 0.02]);
  };

  const doorLeaf = (side: Frame, u: number, wide: number, handle: number) => {
    box("oak", side, OAK, [u, LOW_HEAD / 2, 0.02], [wide - 0.012, LOW_HEAD - 0.02, 0.03]);
    box("metal", side, STAINLESS, [u + handle * (wide / 2 - 0.12), 1.1, 0.038], [0.08, 0.36, 0.008]);
  };

  const woodDoor = (side: Frame, u: number, wide: number, number: string) => {
    overDoor(side, u, wide);
    box("matte", side, BLACK, [u, LOW_HEAD / 2, 0.006], [wide, LOW_HEAD, 0.012]);
    doorLeaf(side, u, wide, 1);
    for (const y of [0.98, 1.32, 1.62]) {
      box("matte", side, 0x6f6286, [u - 0.12, y, 0.037], [0.2, 0.2, 0.004]);
      box("matte", side, WHITE, [u - 0.12, y + 0.02, 0.039], [0.15, 0.08, 0.004]);
    }
    if (number) numberCard(side, u + wide / 2 - 0.17, 1.72, number, 0.036);
  };

  const woodPair = (side: Frame, u: number, wide: number) => {
    surround(side, u, wide + 0.12, LOW_HEAD + 0.05);
    box("matte", side, BLACK, [u, LOW_HEAD / 2, 0.006], [wide, LOW_HEAD, 0.012]);
    for (const s of [-1, 1]) {
      doorLeaf(side, u + (s * wide) / 4, wide / 2, -s);
      disc(side, 0x254fa0, [u + s * 0.16, 1.55, 0.036], 0.04, 0.004);
    }
  };

  /** The four sides of an opening, going this far back: in one colour, or the wall's own paint. */
  const jambs = (side: Frame, h: Hole, deep: number, colour?: number) => {
    const faces: Array<[Pair, Pair, Triple, number]> = [
      [[h.u0, h.y0], [h.u1, h.y0], [0, 1, 0], 0],
      [[h.u0, h.y1], [h.u1, h.y1], [0, -1, 0], 0.22],
      [[h.u0, h.y0], [h.u0, h.y1], [1, 0, 0], 0.12],
      [[h.u1, h.y0], [h.u1, h.y1], [-1, 0, 0], 0.12],
    ];
    for (const [p, q, normal, dark] of faces)
      // (the wall's shading can't be on anything that looks straight up or down)
      poly(colour === undefined && normal[1] === 0 ? "wall" : "matte", side, [[...p, 0], [...q, 0], [...q, -deep], [...p, -deep]], normal, colour ?? shade(0xe4e8ea, -dark / 2), false, [p, q, q, p], [0, dark, 0, 2]);
  };

  /** A white framed window into the building. low: by the floor, with pale curtains behind it. */
  const innerWindow = (side: Frame, h: Hole, panes: number, low: boolean) => {
    const BAR = 0.055;
    const deep = 0.12;
    const [wide, high] = [h.u1 - h.u0, h.y1 - h.y0];
    const [midU, midY] = [(h.u0 + h.u1) / 2, (h.y0 + h.y1) / 2];
    jambs(side, h, deep);
    if (low) {
      box("matte", side, 0x232528, [midU, midY, -0.5], [wide + 0.6, high + 0.6, 0.01]);
      const part = wide / panes;
      for (let i = 0; i < panes; i += 1) {
        // drawn part way across each pane
        const from = h.u0 + part * (i + (i % 2 === 0 ? 0 : 0.3));
        curtain(side, from, from + part * 0.7, h.y0 - 0.05, h.y1 + 0.05, -0.27, CLOTH_PALE, 0.9);
      }
      box("clear", side, 0xb3c7d6, [midU, midY, -deep + 0.03], [wide, high, 0.004]);
      box("matte", side, GLOSS, [midU, h.y0 - 0.02, 0.02], [wide + 0.1, 0.04, 0.05]);
    } else box("satin", side, GLASS, [midU, midY, -deep], [wide, high, 0.01]);
    for (let i = 0; i <= panes; i += 1) {
      const u = Math.min(h.u1 - BAR / 2, Math.max(h.u0 + BAR / 2, h.u0 + (wide * i) / panes));
      box("satin", side, GLOSS, [u, midY, -deep + 0.03], [BAR, high, 0.05]);
    }
    for (const y of [h.y0 + BAR / 2, h.y1 - BAR / 2]) box("satin", side, GLOSS, [midU, y, -deep + 0.028], [wide, BAR, 0.05]);
  };

  /** The open doorway to the rest of the building, one leaf folded back each side. */
  const wayOut = (side: Frame, h: Hole) => {
    const DEEP = 2.2;
    const u = (h.u0 + h.u1) / 2;
    const wide = h.u1 - h.u0;
    overDoor(side, u, wide);
    jambs(side, h, DEEP, 0x7b6855);
    box("matte", side, 0x5c4534, [u, h.y1 / 2, -DEEP], [wide, h.y1, 0.01]);
    box("oak", side, shade(OAK, -0.45), [u, 1, -DEEP + 0.02], [0.9, 2, 0.02]);
    for (const s of [-1, 1]) box("oak", side, shade(OAK, -0.3), [u + s * (wide / 2 - 0.03), LOW_HEAD / 2, -0.45], [0.045, LOW_HEAD - 0.03, 0.8]);
    litSign(side, u, 2.75);
  };

  /** The club's banner along the front of the stage. */
  const clubBanner = () => {
    const high = Math.min(0.78, stage.high - 0.1);
    if (stage.long < 2.6 || high < 0.4) return;
    const at = new THREE.Vector3(stage.x, 0, stage.z).applyMatrix4(c.clone().invert());
    const y = stage.high - 0.05 - high / 2;
    const z = at.z + UMCC_STAGE_FRONT + 0.018;
    box("matte", c, shade(WHITE, 0.2), [at.x, y, z], [(2.4 * high) / 0.78, high, 0.006]);
    sign(c, "banner", at.x, y, z + 0.0045, high / 0.78);
  };

  /** Facing the drivers: the curtained windows, the nets, three small hoops and the fire doors. */
  const buildWallA = () => {
    CURTAINS.forEach(([from, to], i) => curtained(a, from * k, to * k, i));
    if (room("a", 12.23 * k, 2, true)) firePair(a, 12.23 * k, 1.84);
    litSign(a, 12.28 * k, 2.77);
    if (width < 14) return;
    gatheredNet("a", 9.2 * k, 0.4, 0.88);
    gatheredNet("a", 18.9 * k, -0.85, 0.92);
    for (const x of [4.83, 13.72, 23.36]) smallHoop("a", x * k);
    for (const [clock, heater] of [[4.78, 5.63], [14.25, 0], [23.58, 22.47]]) {
      cagedClock(a, clock * k, 4.42);
      if (heater > 0) fanHeater(a, heater * k, 4.06);
    }
    // Conduits, sockets, the hatch and the numbers by the marshals' places.
    box("matte", a, GLOSS, [5.68 * k, 2.9, 0.012], [11.2 * k, 0.03, 0.024]);
    for (const [x, low, high] of [[5.04, 0.36, 2.88], [13.91, 0.36, 2.86], [22.85, 0.36, 4.1]]) {
      box("matte", a, GLOSS, [x * k, (low + high) / 2, 0.01], [0.025, high - low, 0.02]);
      box("satin", a, WHITE, [x * k, 0.25, 0.02], [0.15, 0.09, 0.04]);
    }
    box("matte", a, shade(GLOSS, -0.12), [21.45 * k, 1.46, 0.006], [0.63, 0.96, 0.012]);
    box("matte", a, GLOSS, [21.45 * k, 1.46, 0.009], [0.58, 0.91, 0.012]);
    [20.72, 18.65, 16.64, 14.63, 12.72, 10.64, 8.59, 6.34].forEach((x, i) => numberCard(a, x * k, i === 4 ? 1.42 : 1.17, String(i + 1), i === 4 ? 0.05 : 0.002));
  };

  /** The end on the drivers' right. */
  const buildWallB = () => {
    if (length > 9) bigHoop("b", length - 9.92 * j, 1);
    if (length <= 6) return;
    grilles(b, length - 3.78 * j);
    caution(b, length - 1.65 * j, 1.28);
    caution(b, length - 16 * j, 1.05);
  };

  /** Behind the drivers: windows into the building, wooden doors and the way out. */
  const buildWallC = () => {
    inner.forEach((h, i) => innerWindow(c, h, INNER[i][2], false));
    shuttered.forEach((h, i) => innerWindow(c, h, SHUTTERED[i][2], true));
    if (open) wayOut(c, open);
    if (room("c", back(10.22), 1.95, true)) woodPair(c, back(10.22), 1.7);
    if (room("c", back(19.24), 1.2, true)) woodDoor(c, back(19.24), 1.05, "4");
    if (room("c", back(24.4), 1.2, true)) woodDoor(c, back(24.4), 1.05, "");
    if (room("c", back(7.77), 0.75)) {
      box("matte", c, GLOSS, [back(7.77), 1.53, 0.008], [0.66, 0.84, 0.016]);
      box("matte", c, 0xd9e2ea, [back(7.77), 1.53, 0.011], [0.6, 0.78, 0.016]);
    }
    if (width > 14) {
      for (const x of [4.86, 13.69, 23.4]) smallHoop("c", back(x));
      for (const [clock, heater] of [[4.8, 5.55], [14.39, 0], [23.5, 22.6]]) {
        cagedClock(c, back(clock), 4.4);
        if (heater > 0) fanHeater(c, back(heater), 4.04);
      }
      box("satin", c, BLACK, [back(12.1), 1.5, 0.006], [0.09, 0.15, 0.012]); // a socket
    }
    clubBanner();
  };

  /** The end on the drivers' left. */
  const buildWallD = () => {
    if (length > 9) bigHoop("d", 10.3 * j, -1);
    if (length <= 6) return;
    grilles(d, 14 * j);
    box("satin", d, RED, [4.16 * j, 1.39, 0.025], [0.1, 0.1, 0.05]);
  };

  buildWalls();
  buildRoof();
  buildWallA();
  buildWallB();
  buildWallC();
  buildWallD();
  return lamps;
}
