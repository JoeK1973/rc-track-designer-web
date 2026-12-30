// The Kettering club's hall, worked out from Joe's photos: cream painted
// blockwork, white frames under a white tiled ceiling, full height windows with
// roller blinds on to a street of houses, glazed doors at the end on the drivers'
// left and a lean-to store at the other. scripts/kettering_hall.gd in the Godot
// game is the same thing: keep them so.
//
// The frames go from the drivers' wall to the windows. Places here are mostly
// given as x along from the drivers' left and y out from their wall: see `at`.
// The hall stops at the front of the store (wall b); over that, and past its far
// end, it goes on for another STORE metres to the real end wall. Other sizes get
// more or fewer frames, and leave out what no longer fits.

import * as THREE from "three";
import type { ClubHallTools, Frame, Pair, Triple, WallName } from "./clubHall";
import { paintedWall, type Rolls } from "./fodHall";
import type { FloorLine } from "./floorLines";
import { hallFittings, shade } from "./hallFittings";

/** The real hall: from the drivers' wall to the windows, and across to the store (m). */
const REAL_LONG = 14.75;
const REAL_ACROSS = 21.18;
const EAVE = 5.87;
const RISE = 0.316;
export const KETTERING_STORE = 3;
const STORE = KETTERING_STORE;
const STORE_TOP = 2.87;
const STORE_BACK = 4.05;
/** The way past the store's far end, to the doors in the end wall. */
const PAST = 2.37;
/** Where the frames are along the real hall, in pairs with a window between; and in a longer one, in every MODULE metres of it. */
const PAIRS = [2.51, 5.81, 10.46, 13.84, 18.36, 21.72];
const MODULE = 8.06;
const PAIR: Pair = [0.2957, 0.711];
const COLUMN = 0.3;
const COLUMN_DEEP = 0.24;
const KNEE = 4.95;
const RAFTERS = 0.3;
/** The windows: the bar across them, and where their blinds stop. */
const TRANSOM = 2.83;
const UPPER_BLIND = 4.2;
const LOWER_BLIND = 1.4;
const WINDOW_DEEP = 0.16;
const DOOR_HEAD = 2.1;

const WALL_CREAM = 0xe9e1cf;
const GLOSS = 0xeeece5;
const CEILING = 0xe4e3df;
const BLIND = 0xe2dac8;
const ALUMINIUM = 0x262b33;
const NET_GREEN = 0x108660;
const PAD_BLUE = 0x1d55ae;
const CLUB_BLUE = 0x1a469c;
const BOARD_GREEN = 0x125c35;
const OLD_CARPET = 0x45474b;
const BEADING = 0x8a5c36;
const RAIL = 0xb9bab6;
const BLACK = 0x17181a;
const WHITE = 0xe8e8e4;
const PLASTIC = 0xd9d6ca;
const STAINLESS = 0xb4b9be;
const RED = 0xb82226;
const GREEN = 0x146b3c;

/** Dark grey, in 2 m rolls with pale tape. */
export const KETTERING_ROLLS: Rolls = { wide: 2, shades: 0.08, tape: [0.24, 0.245, 0.25] };
/** How much light the ceiling gets back off the floor. */
export const KETTERING_GLOW = 0.5;
/** 0.6 m square ceiling tiles, in place of the other halls' sheets. */
export const KETTERING_ROOF = `
if (vKind > 0.75) {
  vec2 tile = floor(vAlong / 0.6);
  diffuseColor.rgb *= 0.965 + 0.05 * fract(sin(dot(tile, vec2(12.9898, 78.233))) * 437.5453);
  diffuseColor.rgb *= 1.0 - 0.34 * max(lines(vAlong.x, 0.6, 0.018), lines(vAlong.y, 0.6, 0.018));
}
`;

export const ketteringRidge = (hallLength: number) => EAVE + Math.min(4, (hallLength / 2) * RISE);

export function ketteringBays(width: number) {
  const whole = width + STORE;
  const real = REAL_ACROSS + STORE;
  if (whole > real * 0.8 && whole < real * 1.25) return PAIRS.map((x) => (x * whole) / real);
  const n = Math.max(1, Math.round(whole / MODULE));
  return Array.from({ length: n }, (_, i) => PAIR.map((p) => ((i + p) * whole) / n)).flat();
}

/** Cream blocks whose joints hardly show; vLight.x is how much in shadow. */
export const KETTERING_WALL = paintedWall("vec3(0.92, 0.875, 0.775)", "  colour *= 1.0 - vLight.x;\n")
  .replace("0.09 * mortar", "0.04 * mortar")
  .replace("lip * 0.4 *", "lip * 0.18 *");

// The signs, drawn on one picture: 500 dots to the metre -------------------------

const SHEET = 1024;
const DOTS = 500;
/** Where each is on it: x, y, wide, high (dots). */
const CELLS: Record<string, [number, number, number, number]> = {
  club: [4, 4, 590, 290],
  fire: [4, 510, 180, 120],
  flag: [700, 4, 220, 700],
  "1": [4, 306, 130, 190], "2": [144, 306, 130, 190], "3": [284, 306, 130, 190], "4": [424, 306, 130, 190], "5": [564, 306, 130, 190],
};

export function ketteringSigns(anisotropy: number) {
  const element = document.createElement("canvas");
  element.width = SHEET;
  element.height = SHEET;
  const ctx = element.getContext("2d")!;
  const css = (colour: number) => `#${colour.toString(16).padStart(6, "0")}`;
  ctx.textAlign = "center";
  /** Capitals this high (m) with their middle at x, y (dots). */
  const write = (text: string, x: number, y: number, high: number, widest: number) => {
    ctx.font = `bold ${(high * DOTS) / 0.72}px "Arial Narrow", Arial, Helvetica, sans-serif`;
    ctx.fillText(text, x, y + (high * DOTS) / 2, widest);
  };
  const fill = (name: string, colour: number) => {
    const [x, y, w, h] = CELLS[name];
    ctx.fillStyle = css(colour);
    ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
    ctx.fillStyle = css(WHITE);
    return [x + w / 2, y + h / 2];
  };
  const [cx, cy] = fill("club", CLUB_BLUE);
  write("Kettering Model", cx, cy - 65, 0.085, 540);
  write("Car Club", cx, cy + 27, 0.1, 540);
  ctx.fillRect(cx - 155, cy + 97, 310, 6);
  const [fx, fy] = fill("fire", GREEN);
  write("Fire", fx, fy - 25, 0.055, 160);
  write("exit", fx, fy + 27, 0.055, 160);
  for (const n of ["1", "2", "3", "4", "5"]) {
    const [x, y] = fill(n, BOARD_GREEN);
    write(n, x, y, 0.2, 120);
  }
  fill("flag", 0xf4f4f2);
  ctx.fillStyle = css(BLACK);
  // (its foot is 1 m up the pole and its top 2.4 m)
  ctx.translate(CELLS.flag[0] + 0.2 * DOTS, CELLS.flag[1] + (2.4 - 1.82) * DOTS);
  ctx.rotate(-1.36);
  write("Kettering", 0, -10, 0.09, 340);
  write("Model Car Club", 0, 50, 0.042, 340);
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

// What's outside ------------------------------------------------------------------

/**
 * A street of brick houses with cars parked in front, worked out from the way you
 * look through the glass: the game's assets/shaders/hall_view.gdshader.
 */
export const streetMaterial = (noise: THREE.Texture) =>
  new THREE.ShaderMaterial({
    uniforms: { macroNoise: { value: noise } },
    vertexColors: true,
    vertexShader: `
varying vec3 vWorld;
varying vec3 vInward;
void main() {
  vInward = mat3(modelMatrix) * normal;
  vec4 at = modelMatrix * vec4(position, 1.0);
  vWorld = at.xyz;
  gl_Position = projectionMatrix * viewMatrix * at;
}`,
    fragmentShader: `
uniform sampler2D macroNoise;
varying vec3 vWorld;
varying vec3 vInward;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
// 1 inside a box with its middle at 0, this far each way, softened over a pixel.
float inside(vec2 p, vec2 reach, vec2 px) {
  vec2 a = clamp((reach - abs(p)) / max(px, vec2(1e-4)) + 0.5, 0.0, 1.0);
  return a.x * a.y;
}
// The houses' fronts: along the street, and up.
vec3 houses(vec2 p, vec3 sky) {
  vec2 px = fwidth(p);
  float terrace = floor(p.x / 19.0);
  float inRow = p.x - terrace * 19.0;
  float built = clamp((inRow - 3.2) / px.x, 0.0, 1.0);
  float fine = clamp(0.03 / px.y, 0.0, 1.0);
  vec3 c = mix(vec3(0.40, 0.17, 0.11), vec3(0.56, 0.29, 0.20), hash(floor(p.y / 0.075) * 7.0 + floor(p.x / 0.225 + 0.5 * mod(floor(p.y / 0.075), 2.0))) * fine + 0.5 * (1.0 - fine));
  c = mix(c, vec3(0.58, 0.48, 0.40), 0.35 * fine * step(0.86, fract(p.y / 0.075)));
  // White sash windows on two floors, and a door in every other house.
  vec2 cell = vec2(floor(inRow / 2.65), step(2.75, p.y));
  vec2 w = vec2(inRow - (cell.x + 0.5) * 2.65, p.y - (1.45 + cell.y * 2.55));
  float door = (1.0 - cell.y) * step(0.5, mod(cell.x, 2.0));
  float frame = inside(w, vec2(0.56, 0.72), px);
  vec2 pane = abs(fract(vec2(w.x / 0.33, w.y / 0.34) + 0.5) - 0.5) * 0.33;
  float glass = inside(w, vec2(0.49, 0.65), px) * (1.0 - clamp((0.022 - min(0.165 - abs(0.165 - pane.x), pane.y)) / max(px.x, 0.004) + 0.5, 0.0, 1.0) * 0.7);
  c = mix(c, mix(vec3(0.93), vec3(0.20, 0.24, 0.28), glass), frame * (1.0 - door));
  float leaf = inside(w + vec2(0.0, 0.42), vec2(0.5, 1.08), px);
  c = mix(c, mix(vec3(0.9), vec3(0.10, 0.15, 0.24), inside(w + vec2(0.0, 0.45), vec2(0.43, 1.02), px)), leaf * door);
  c = mix(c, vec3(0.88), inside(vec2(0.0, p.y - 5.35), vec2(1.0, 0.09), px));
  vec3 tiles = vec3(0.30, 0.22, 0.19) * (0.92 + 0.12 * step(0.5, fract(p.y / 0.3)) * clamp(0.1 / px.y, 0.0, 1.0));
  c = mix(c, tiles, clamp((p.y - 5.44) / px.y, 0.0, 1.0));
  c = mix(c, sky, clamp((p.y - 8.1) / px.y, 0.0, 1.0));
  vec3 behind = mix(vec3(0.24, 0.30, 0.17), sky, smoothstep(3.4, 4.4, p.y + texture2D(macroNoise, vec2(p.x * 0.11, 0.3)).r));
  return mix(behind, c, built);
}
// A row of cars, tails towards the hall; alpha is how much of one is here.
vec4 cars(vec2 p) {
  vec2 px = fwidth(p);
  float n = floor(p.x / 2.9);
  float x = p.x - (n + 0.5) * 2.9 - 0.25 * (hash(n + 4.0) - 0.5);
  float y = p.y;
  float k = hash(n + 11.0);
  vec3 paint = k < 0.3 ? vec3(0.80, 0.82, 0.83) : (k < 0.55 ? vec3(0.32, 0.34, 0.36) : (k < 0.8 ? vec3(0.07, 0.08, 0.10) : vec3(0.10, 0.17, 0.33)));
  float roof = clamp((y - 0.95) / 0.5, 0.0, 1.0);
  float halfWide = y < 0.95 ? 0.90 - 0.10 * (1.0 - smoothstep(0.2, 0.55, y)) : mix(0.80, 0.56, roof * roof);
  float body = clamp((halfWide - abs(x)) / px.x + 0.5, 0.0, 1.0) * clamp((1.47 - 0.06 * x * x - y) / px.y + 0.5, 0.0, 1.0) * clamp((y - 0.24) / px.y + 0.5, 0.0, 1.0);
  float tyres = inside(vec2(abs(x) - 0.74, y - 0.2), vec2(0.115, 0.2), px);
  vec3 c = paint * mix(0.62, 1.12, smoothstep(0.25, 1.0, y));
  c = mix(c, vec3(0.42, 0.50, 0.56) * mix(0.6, 1.25, roof), inside(vec2(x, y - 1.17), vec2(halfWide - 0.1, 0.17), px));
  c = mix(c, vec3(0.62, 0.03, 0.03), inside(vec2(abs(x) - 0.72, y - 0.82), vec2(0.12, 0.09), px));
  c = mix(c, vec3(0.09), inside(vec2(x, y - 0.33), vec2(0.84, 0.07), px));
  c = mix(c, vec3(0.80, 0.62, 0.12), inside(vec2(x, y - 0.56), vec2(0.26, 0.055), px));
  c = mix(vec3(0.03), c, body);
  return vec4(c, max(body, tyres) * step(0.22, hash(n + 23.0)));
}
void main() {
  vec3 dir = normalize(vWorld - cameraPosition);
  vec3 n = normalize(vInward);
  vec3 r = vec3(n.z, 0.0, -n.x);
  float go = max(-dot(dir, n), 0.02);
  float near = dot(cameraPosition - vWorld, n);
  vec3 sky = mix(vec3(0.93, 0.95, 0.96), vec3(0.72, 0.82, 0.92), smoothstep(0.0, 0.6, dir.y));
  vec3 a = cameraPosition + dir * (near + 12.5) / go;
  vec3 c = houses(vec2(dot(a, r), a.y), sky);
  // The road and the pavement, in front of the houses.
  vec3 g = cameraPosition - dir * (cameraPosition.y + 0.05) / min(dir.y, -1e-3);
  float away = -dot(g - vWorld, n);
  vec3 road = mix(vec3(0.33, 0.335, 0.35), vec3(0.52, 0.51, 0.49), step(9.6, away) + step(away, 1.3));
  road *= 0.92 + 0.16 * texture2D(macroNoise, vec2(dot(g, r), away) * 0.4).r;
  float ground = step(a.y, -0.05);
  c = mix(c, road, ground);
  float spot = dot(g, r) / 2.9;
  float parked = step(0.22, hash(floor(spot) + 23.0)) * (1.0 - smoothstep(0.28, 0.42, abs(fract(spot) - 0.5)));
  c *= 1.0 - 0.72 * ground * parked * smoothstep(2.8, 3.1, away) * step(away, 7.0);
  vec3 b = cameraPosition + dir * (near + 3.1) / go;
  vec4 car = cars(vec2(dot(b, r), b.y + 0.05));
  gl_FragColor = vec4(mix(c, car.rgb, car.a) * 1.1, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });

/**
 * The badminton courts painted across the floor, side by side along the hall: only what's
 * outside the carpet. bounds: the hall; ahead: the way the drivers look.
 */
export function ketteringCourts(bounds: { minX: number; maxX: number; minZ: number; maxZ: number }, ahead: Pair, trackLength: number, trackWidth: number): FloorLine[] {
  const LONG = 13.4;
  const WIDE = 6.1;
  const right: Pair = [-ahead[1], ahead[0]];
  const size: Pair = [bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ];
  const whole = Math.abs(right[0] * size[0] + right[1] * size[1]);
  const deep = Math.abs(ahead[0] * size[0] + ahead[1] * size[1]);
  const corner = [0, 1].map((i) => (i === 0 ? bounds.minX + bounds.maxX : bounds.minZ + bounds.maxZ) / 2 - (ahead[i] * deep) / 2 - (right[i] * whole) / 2);
  const from = (deep - LONG) / 2;
  if (from < 0.1) return [];
  const plan: Array<[number, number, number, number]> = [];
  for (let i = 0; i < Math.max(1, Math.round((whole + STORE) / MODULE)); i += 1) {
    const x = (i + 0.5) * MODULE;
    if (x + WIDE / 2 > whole && x - WIDE / 2 > whole - 1) break;
    for (const e of [0, 0.76, LONG - 0.76, LONG]) plan.push([x - WIDE / 2, from + e, Math.min(x + WIDE / 2, whole), from + e]);
    for (const e of [-3.05, -2.59, 2.59, 3.05]) if (x + e < whole) plan.push([x + e, from, x + e, from + LONG]);
    for (const e of [0, LONG - 4.72]) plan.push([x, from + e, x, from + e + 4.72]);
  }
  const place = (x: number, y: number): Pair => [corner[0] + right[0] * x + ahead[0] * y, corner[1] + right[1] * x + ahead[1] * y];
  return plan.flatMap(([x0, y0, x1, y1]): FloorLine[] => {
    const [p, q] = [place(x0, y0), place(x1, y1)];
    // Less what the carpet covers of it.
    const k = Math.abs(q[0] - p[0]) > Math.abs(q[1] - p[1]) ? 0 : 1; // which way it goes
    const over: Pair = [trackLength, trackWidth];
    const piece = (a: number, b: number): FloorLine => (k === 0 ? [[a, p[1]], [b, p[1]], 0.04, 0xeeeee8] : [[p[0], a], [p[0], b], 0.04, 0xeeeee8]);
    const [low, high] = [Math.min(p[k], q[k]), Math.max(p[k], q[k])];
    if (p[1 - k] < 0 || p[1 - k] > over[1 - k]) return [piece(low, high)];
    return ([[low, Math.min(high, 0)], [Math.max(low, over[k]), high]] as Pair[]).filter(([a, b]) => b - a > 0.02).map(([a, b]) => piece(a, b));
  });
}

type Hole = { u0: number; u1: number; y0: number; y1: number };

/** Everything in it, into the hall's batches. */
export function buildKetteringHall(tools: ClubHallTools, gaps: Record<WallName, number>) {
  const { walls, length, width, ridge, bays, keepClear, noBoards, add, box, bar, disc, shapes } = tools;
  const { taken, poly, room, frameRound, exitBox, curtain, extinguisher } = hallFittings(tools, DOOR_HEAD + 0.05);
  const { a: glass, b: front, c: behind, d: end } = walls;
  /** The whole hall's length, over the store; and how far out from the drivers' wall the store goes. */
  const whole = width + STORE;
  const storeTo = length > 8 ? length - PAST : length;
  const roofBox = (frame: Frame, colour: number, pos: Triple, dims: Triple) => box("roof", frame, colour, pos, dims, true);
  const roofOver = (deep: number) => EAVE + (ridge - EAVE) * (1 - Math.abs((2 * deep) / length - 1));
  /** x along from the drivers' left, up, and y out from their wall, as that wall's own. */
  const at = (x: number, up: number, y: number): Triple => [width - x, up, y];
  const middle = (h: Hole) => (h.u0 + h.u1) / 2;
  /** The end wall behind the store: wall b, further back. */
  const gable = front.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -STORE));

  // Openings -------------------------------------------------------------------

  const windows: Hole[] = [];
  bays.forEach((x, i) => {
    // (each column stands on both long walls)
    for (const [name, u] of [["a", x], ["c", width - x]] as const) {
      const zone: Pair = [u - COLUMN / 2 - 0.05, u + COLUMN / 2 + 0.05];
      if (zone[1] <= 0 || zone[0] >= width) continue;
      keepClear[name].push(zone);
      taken[name].push(zone);
    }
    if (i % 2 !== 0) return;
    const [u0, u1] = [x + COLUMN / 2 + 0.02, bays[i + 1] - COLUMN / 2 - 0.02];
    if (u1 - u0 <= 0.8) return;
    windows.push({ u0, u1, y0: 0, y1: EAVE });
    if (u0 >= width) return;
    noBoards.a.push([u0, Math.min(u1, width)]);
    taken.a.push([u0, Math.min(u1, width)]);
  });
  // The glazed end, about its middle.
  const wideGlass = Math.min(2.95, length - 2);
  const glazed: Hole[] = [];
  if (wideGlass > 1.6) {
    const mid = length / 2 + 0.08;
    glazed.push({ u0: mid - wideGlass / 2, u1: mid + wideGlass / 2, y0: 0, y1: EAVE });
    room("d", mid, wideGlass + 0.1, true);
  }
  if (storeTo < length) {
    keepClear.b.push([0, length - storeTo]);
    taken.b.push([0, length - storeTo]);
  }
  // The store's two pairs of doors.
  const storeDoors: Hole[] = [];
  for (const y of [storeTo - 1.6, 2.93]) {
    const u = length - y;
    if (y > 1 && room("b", u, 1.86, true)) storeDoors.push({ u0: u - 0.87, u1: u + 0.87, y0: 0, y1: DOOR_HEAD });
  }

  // The shell ------------------------------------------------------------------

  const wallPiece = (side: Frame, points: Pair[], id: number) => poly("wall", side, points.map(([u, y]): Triple => [u, y, 0]), [0, 0, 1], 0xffffff, false, points, [0, 0, 0, id]);

  /** Blockwork from u0 to u1 with openings left out, in cells whose corners all meet. */
  const cells = (side: Frame, u0: number, u1: number, high: number, holes: Hole[], id: number, also: number[] = []) => {
    const places = (values: number[]) => [...new Set(values)].sort((p, q) => p - q);
    const across = places([u0, u1, ...also, ...holes.flatMap((h) => [h.u0, h.u1]).filter((u) => u > u0 && u < u1)]);
    const up = places([0, high, ...holes.flatMap((h) => [h.y0, h.y1]).filter((y) => y < high)]);
    for (let i = 0; i < across.length - 1; i += 1)
      for (let k = 0; k < up.length - 1; k += 1) {
        const [u, y] = [(across[i] + across[i + 1]) / 2, (up[k] + up[k + 1]) / 2];
        if (!holes.some((h) => u > h.u0 && u < h.u1 && y > h.y0 && y < h.y1))
          wallPiece(side, [[across[i], up[k]], [across[i + 1], up[k]], [across[i + 1], up[k + 1]], [across[i], up[k + 1]]], id);
      }
    return across;
  };

  /** A square pier of the same painted blocks: its front and two sides. */
  const wallBox = (side: Frame, id: number, u: number, wide: number, low: number, high: number, deep: number) => {
    const [p, q] = [u - wide / 2, u + wide / 2];
    const faces: Array<[Triple, Triple, Triple, number]> = [
      [[p, low, deep], [q, low, deep], [0, 0, 1], 0],
      [[p, low, 0], [p, low, deep], [-1, 0, 0], 0.16],
      [[q, low, deep], [q, low, 0], [1, 0, 0], 0.16],
    ];
    for (const [from, to, normal, dark] of faces) {
      const far = Math.hypot(to[0] - from[0], to[2] - from[2]);
      poly("wall", side, [from, to, [to[0], high, to[2]], [from[0], high, from[2]]], normal, 0xffffff, false, [[p, low], [p + far, low], [p + far, high], [p, high]], [0, dark, 0, id]);
    }
  };

  const bead = (side: Frame, u0: number, u1: number, holes: Hole[]) => {
    let from = u0;
    for (const [stop, on] of [...holes.map((h): Pair => [h.u0, h.u1]).sort((p, q) => p[0] - q[0]), [u1, u1]]) {
      if (stop - from > 0.05) box("matte", side, BEADING, [(from + stop) / 2, 0.035, 0.012], [stop - from, 0.07, 0.024]);
      from = on;
    }
  };

  /** One white frame: its feet against both long walls, deep at the corners, up to the ridge. */
  const portal = (x: number) => {
    const mid = length / 2;
    const reach = Math.min(1.3, mid * 0.5);
    wallBox(glass, 0, x, COLUMN, 0, KNEE, COLUMN_DEEP);
    wallBox(behind, 2, width - x, COLUMN, 0, KNEE, COLUMN_DEEP);
    const under: Pair[] = [[COLUMN_DEEP, KNEE], [reach, roofOver(reach) - RAFTERS], [mid, ridge - RAFTERS]];
    const over: Pair[] = [[0, KNEE], [0, EAVE], [reach, roofOver(reach)], [mid, ridge]];
    for (const s of [1, -1]) {
      const put = ([y, up]: Pair, off: number): Triple => at(x + off, up, s > 0 ? y : length - y);
      for (const off of [-COLUMN / 2, COLUMN / 2])
        for (const face of [[over[0], under[0], under[1], over[2], over[1]], [under[1], under[2], over[3], over[2]]])
          poly("roof", behind, face.map((p) => put(p, off)), [-Math.sign(off), 0, 0], shade(CEILING, -0.05), true); // (this wall's x runs the other way)
      for (let i = 0; i < 2; i += 1) {
        const [p, q] = [under[i], under[i + 1]];
        const out = new THREE.Vector3(0, -(q[0] - p[0]), (q[1] - p[1]) * s).normalize();
        poly("roof", behind, [put(p, -COLUMN / 2), put(p, COLUMN / 2), put(q, COLUMN / 2), put(q, -COLUMN / 2)], out.toArray(), CEILING, true);
      }
    }
  };

  const buildWalls = () => {
    cells(glass, 0, whole, EAVE, windows, 0);
    cells(behind, -STORE, width, EAVE, [], 2);
    for (const [side, id, holes] of [[end, 3, glazed], [gable, 1, []]] as Array<[Frame, number, Hole[]]>) {
      const across = cells(side, 0, length, EAVE, holes, id, [length / 2]);
      // The gable (a triangle at each end).
      for (let i = 0; i < across.length - 1; i += 1) {
        const [u0, u1] = [across[i], across[i + 1]];
        wallPiece(side, [[u0, EAVE], [u1, EAVE], ...[u1, u0].filter((v) => roofOver(v) > EAVE + 0.001).map((v): Pair => [v, roofOver(v)])], id);
      }
    }
    cells(front, length - storeTo, length, STORE_TOP, storeDoors, 1);
    buildStore();
    bays.forEach(portal);
    // Piers up the two ends, and beading round the floor.
    for (const u of [3.5, 5.78, 9.06, 11.1]) wallBox(end, 3, (u * length) / REAL_LONG, 0.22, 0, roofOver((u * length) / REAL_LONG) - 0.05, 0.11);
    for (const y of [3.2, 7.25, 10.75]) {
      const u = length - (y * length) / REAL_LONG;
      wallBox(gable, 1, u, 0.22, STORE_BACK, roofOver(u) - 0.05, 0.11);
    }
    bead(glass, 0, whole, windows);
    bead(behind, -STORE, width, []);
    bead(end, 0, length, glazed);
    bead(front, length - storeTo, length, storeDoors);
    windows.forEach(tallWindow);
    glazed.forEach(glazedEnd);
  };

  /** A white fluorescent fitting along the underside of a frame. */
  const tubeLamp = (t: Frame) => {
    tools.lampAt(t);
    roofBox(t, WHITE, [0, 0.02, 0], [0.17, 0.05, 1.5]);
    box("glow", t, 0xfffbf0, [0, -0.025, 0], [0.13, 0.05, 1.44], true, 4);
  };

  const buildRoof = () => {
    const rise = ridge - EAVE;
    const slope = Math.hypot(length / 2, rise);
    // A frame for each slope: x along the hall, y out through the roof, z up it.
    const slopeFrame = (along: number, x: number, z: number) => {
      const xAxis = new THREE.Vector3(along, 0, 0);
      const zAxis = new THREE.Vector3(0, rise, (along * length) / 2).normalize();
      return glass.clone().multiply(new THREE.Matrix4().makeBasis(xAxis, zAxis.clone().cross(xAxis), zAxis).setPosition(x, EAVE, z));
    };
    [slopeFrame(1, 0, 0), slopeFrame(-1, whole, length)].forEach((t, s) => {
      poly("roof", t, [[0, 0, 0], [whole, 0, 0], [whole, 0, slope], [0, 0, slope]], [0, -1, 0], CEILING, true, [[0, 0], [whole, 0], [whole, slope], [0, slope]], [1, 0, 0, 0]);
      roofBox(t, GLOSS, [whole / 2, -0.02, 0.03], [whole, 0.04, 0.06]);
      for (const x of bays)
        for (const part of slope > 5 ? [0.325, 0.677] : [0.5]) tubeLamp(t.clone().multiply(new THREE.Matrix4().makeTranslation(s === 0 ? x : whole - x, -RAFTERS - 0.05, slope * part)));
    });
    // The rail for the dividing net, hung down the middle and round to the glazed
    // end, where the net is pulled back.
    if (length < 10 || width < 12) return;
    const up = 6.95;
    const mid = length / 2 - 0.1;
    const points = [at(whole - 0.1, up, mid), at(2.1, up, mid), at(1.3, up, mid + 0.25), at(0.62, up, mid + 0.95), at(0.36, up, mid + 1.8), at(0.3, up, mid + 3.45)];
    for (let i = 0; i < points.length - 1; i += 1) bar("roof", behind, RAIL, points[i], points[i + 1], [0.05, 0.05]);
    for (const x of bays) if (x > 2.2) bar("roof", behind, RAIL, at(x + 0.25, up, mid), at(x + 0.25, roofOver(mid) - 0.02, mid), [0.025, 0.025]);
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

  /** The store: a lean-to across the end, with white fascia and a cream roof sloping up to the wall. */
  function buildStore() {
    const from = length - storeTo;
    const mid = (from + length) / 2;
    const slope = new THREE.Vector3(0, STORE, STORE_BACK - STORE_TOP).normalize();
    poly("matte", front, [[from - 0.06, STORE_TOP + 0.06, 0.1], [length, STORE_TOP + 0.06, 0.1], [length, STORE_BACK, -STORE], [from - 0.06, STORE_BACK, -STORE]], slope.toArray(), 0xdbd5c6);
    box("matte", front, GLOSS, [mid - 0.03, STORE_TOP + 0.01, 0.05], [length - from + 0.06, 0.1, 0.1]);
    if (from > 0) {
      poly("wall", front, [[from, 0, 0], [from, 0, -STORE], [from, STORE_BACK, -STORE], [from, STORE_TOP + 0.02, 0]], [-1, 0, 0], 0xffffff, false,
        [[from, 0], [from + STORE, 0], [from + STORE, STORE_BACK], [from, STORE_TOP + 0.02]], [0, 0.05, 0, 1]);
      box("matte", front, GLOSS, [from - 0.05, STORE_TOP + 0.02, 0.05], [0.02, 0.1, 0.1]);
      // Beyond it, the doors in the end wall.
      whiteDoors(gable, 1.4, 1.8, true, false);
      exitBox(gable, 1.24, 2.4);
    }
    storeDoors.forEach((h, i) => {
      reveal(front, h, 1.7, 0xb9b2a2);
      box("matte", front, 0x9b9588, [middle(h), DOOR_HEAD / 2, -1.7], [h.u1 - h.u0, DOOR_HEAD, 0.01]);
      whiteDoors(front, middle(h), h.u1 - h.u0, false, true);
      const u = middle(h) + 0.42;
      if (i === 0) {
        // spare tyres
        for (let k = 0; k < 5; k += 1) add("satin", front.clone().multiply(new THREE.Matrix4().makeScale(0.31, 0.2, 0.31).setPosition(u, 0.1 + k * 0.21, -0.75)), shapes.disc, shade(BLACK, 0.02 * (k % 2)), false);
        return;
      }
      // a shelf, and a red trolley
      box("matte", front, WHITE, [u, 1.02, -1.45], [0.8, 0.04, 0.4]);
      for (const x of [-0.28, 0, 0.28]) bar("satin", front, RED, [u + x, 0, -0.95], [u + x, 0.85, -1.1], [0.03, 0.03]);
      for (const y of [0.2, 0.84]) bar("satin", front, RED, [u - 0.28, y, -1.1], [u + 0.28, y, -1.1], [0.03, 0.03]);
    });
  }

  // The windows ------------------------------------------------------------------

  const outside = (side: Frame, h: Hole) =>
    poly("view", side, [[h.u0, h.y0, -WINDOW_DEEP], [h.u1, h.y0, -WINDOW_DEEP], [h.u1, h.y1, -WINDOW_DEEP], [h.u0, h.y1, -WINDOW_DEEP]], [0, 0, 1], 0xffffff);

  /** A roller blind across an opening, narrow enough to let light in down its sides. */
  function blind(side: Frame, h: Hole, low: number, high: number) {
    const wide = h.u1 - h.u0;
    box("matte", side, BLIND, [middle(h), (low + high) / 2, -0.05], [wide - 0.11, high - low, 0.008]);
    box("satin", side, high < 4 ? ALUMINIUM : 0xc2c3c0, [middle(h), high - 0.03, -0.03], [wide - 0.03, 0.08, 0.08]);
    box("satin", side, shade(BLIND, -0.12), [middle(h), low + 0.012, -0.05], [wide - 0.11, 0.024, 0.016]);
  }

  /** A window from the floor to the roof, its two blinds part way down. */
  function tallWindow(h: Hole) {
    const z = -WINDOW_DEEP + 0.035;
    const wide = h.u1 - h.u0;
    reveal(glass, h, WINDOW_DEEP, WALL_CREAM);
    outside(glass, h);
    for (const u of [h.u0 + 0.05, h.u1 - 0.05]) box("satin", glass, ALUMINIUM, [u, EAVE / 2, z], [0.1, EAVE, 0.07]);
    for (const k of [1, 2]) {
      box("satin", glass, ALUMINIUM, [h.u0 + (wide * k) / 3, (TRANSOM + EAVE) / 2, z], [0.24, EAVE - TRANSOM, 0.07]);
      box("satin", glass, ALUMINIUM, [h.u0 + (wide * k) / 3, TRANSOM / 2, z], [0.06, TRANSOM, 0.07]);
    }
    for (const [y, high] of [[0.04, 0.08], [TRANSOM - 0.02, 0.2], [TRANSOM + 0.2, 0.09]]) box("satin", glass, ALUMINIUM, [middle(h), y, z - 0.004], [wide, high, 0.066]);
    box("clear", glass, 0xbfd1e0, [middle(h), 0.62, z + 0.02], [wide - 0.2, 0.24, 0.004]); // the frosted band
    blind(glass, h, UPPER_BLIND, EAVE - 0.02);
    blind(glass, h, LOWER_BLIND, TRANSOM - 0.02);
  }

  /** The glazed end: a dark framed pair of doors with glass each side and above. */
  function glazedEnd(h: Hole) {
    const z = -WINDOW_DEEP + 0.035;
    const wide = h.u1 - h.u0;
    const mid = middle(h);
    const half = Math.min(1.03, wide * 0.36);
    reveal(end, h, WINDOW_DEEP, WALL_CREAM);
    outside(end, h);
    for (const u of [mid - half, mid, mid + half]) box("satin", end, ALUMINIUM, [u, EAVE / 2, z], [u === mid ? 0.15 : 0.12, EAVE, 0.07]);
    for (const u of [h.u0 + 0.02, h.u1 - 0.02]) box("satin", end, ALUMINIUM, [u, EAVE / 2, z], [0.04, EAVE, 0.07]);
    for (const [y, high, w] of [[TRANSOM - 0.02, 0.2, wide], [TRANSOM + 0.2, 0.09, half * 2], [0.05, 0.1, half * 2], [0.02, 0.04, wide]])
      box("satin", end, ALUMINIUM, [mid, y, z - 0.004], [w, high, 0.066]);
    for (const s of [-1, 1]) {
      box("metal", end, STAINLESS, [mid + (s * half) / 2, 1.02, z + 0.08], [half - 0.2, 0.035, 0.03]);
      box("matte", end, BLIND, [mid + (s * half) / 2, 1.72, z + 0.02], [half - 0.15, 1.95, 0.01]);
    }
    blind(end, h, UPPER_BLIND - 0.1, EAVE - 0.02);
  }

  // What's on the walls ------------------------------------------------------------

  /** Part of the signs' picture, on a patch with its middle at u, y. */
  const sign = (side: Frame, name: string, u: number, y: number, z: number) => {
    const [px, py, w, h] = CELLS[name];
    const [hw, hh] = [w / DOTS / 2, h / DOTS / 2];
    const uv = (across: number, down: number): Pair => [(px + w * across) / SHEET, 1 - (py + h * down) / SHEET];
    poly("sign", side, [[u - hw, y - hh, z], [u + hw, y - hh, z], [u + hw, y + hh, z], [u - hw, y + hh, z]], [0, 0, 1], 0xffffff, false, [uv(0, 1), uv(1, 1), uv(1, 0), uv(0, 0)]);
  };

  /**
   * A pair of white doors in a white frame. slots: each with a long narrow window.
   * ajar: the one on the right stands open into the room behind.
   */
  function whiteDoors(side: Frame, u: number, wide: number, slots: boolean, ajar: boolean) {
    frameRound(side, u, wide + 0.1, GLOSS);
    const leaf = wide / 2 - 0.01;
    if (!ajar) box("matte", side, 0x555552, [u, DOOR_HEAD / 2, 0.006], [wide, DOOR_HEAD, 0.012]);
    for (const s of ajar ? [-1] : [-1, 1]) {
      const cu = u + (s * wide) / 4;
      box("satin", side, GLOSS, [cu, DOOR_HEAD / 2, 0.02], [leaf, DOOR_HEAD - 0.02, 0.035]);
      if (slots) {
        box("satin", side, 0x30363c, [u + s * 0.2, 1.32, 0.022], [0.1, 1.15, 0.035]);
        box("metal", side, STAINLESS, [u + s * 0.07, 1.1, 0.03], [0.05, 0.45, 0.035]);
      } else disc(side, shade(STAINLESS, -0.3), [u + s * 0.1, 1.05, 0.037], 0.035, 0.012, "metal");
      disc(side, CLUB_BLUE, [cu, 1.62, 0.037], 0.04, 0.003);
    }
    // (swung back against the side of the opening)
    if (ajar) box("satin", side, shade(GLOSS, -0.06), [u + wide / 2 - 0.05, DOOR_HEAD / 2, -leaf / 2], [0.04, DOOR_HEAD - 0.02, leaf]);
  }

  const numberBoard = (side: Frame, u: number, y: number, text: string) => {
    box("satin", side, BOARD_GREEN, [u, y, 0.012], [0.26, 0.38, 0.024]);
    sign(side, text, u, y, 0.026);
  };

  const clubSign = (side: Frame, u: number, y: number) => {
    box("matte", side, CLUB_BLUE, [u, y, 0.006], [1.18, 0.58, 0.012]);
    sign(side, "club", u, y, 0.014);
  };

  /** Two notices, one over the other, on a column. */
  const warnings = (side: Frame, u: number) => {
    const z = COLUMN_DEEP;
    for (const [y, high, colour] of [[1.87, 0.17, RED], [1.57, 0.12, 0x3b5ca6]]) {
      box("matte", side, WHITE, [u, y, z + 0.004], [0.19, 0.27, 0.008]);
      disc(side, RED, [u, y + 0.07, z + 0.008], 0.048, 0.002);
      disc(side, WHITE, [u, y + 0.07, z + 0.009], 0.035, 0.002);
      box("matte", side, colour, [u, y - 0.06, z + 0.006], [0.165, high * 0.75, 0.008]);
    }
  };

  const clock = (side: Frame, u: number, y: number, z: number) => {
    disc(side, 0xd6d8d8, [u, y, z], 0.15, 0.04, "satin");
    disc(side, WHITE, [u, y, z + 0.001], 0.132, 0.042);
    for (let i = 0; i < 12; i += 1) {
      const a = (Math.PI * 2 * i) / 12;
      bar("matte", side, BLACK, [u + Math.sin(a) * 0.105, y + Math.cos(a) * 0.105, z + 0.045], [u + Math.sin(a) * 0.122, y + Math.cos(a) * 0.122, z + 0.045], [0.007, 0.002]);
    }
    for (const [a, long, wide] of [[0.9, 0.07, 0.012], [3.6, 0.1, 0.008]]) bar("matte", side, BLACK, [u, y, z + 0.047], [u + Math.sin(a) * long, y + Math.cos(a) * long, z + 0.047], [wide, 0.002]);
  };

  /** The club's white feather flag on its pole, leaning a little. */
  const flag = (side: Frame, u: number) => {
    const z = 0.2;
    box("satin", side, BLACK, [u - 0.22, 0.015, z], [0.4, 0.03, 0.3]);
    const turn = side.clone().multiply(new THREE.Matrix4().makeRotationZ(-0.17).setPosition(u - 0.22, 0, z));
    bar("satin", turn, 0x2a2c30, [0, 0, 0], [0, 2.3, 0], [0.02, 0.02]);
    const shape: Pair[] = [[0, 1], [0.2, 1.22], [0.36, 1.6], [0.42, 1.98], [0.36, 2.26], [0.2, 2.38], [0.05, 2.36], [0, 2.28]];
    const [px, py] = CELLS.flag;
    poly("sign", turn, shape.map(([x, y]): Triple => [x, y, 0.012]), [0, 0, 1], 0xffffff, false, shape.map(([x, y]): Pair => [(px + x * DOTS) / SHEET, 1 - (py + (2.4 - y) * DOTS) / SHEET]));
  };

  /** The windows' wall: the club's sign, its flag, a clock and notices. */
  const buildWallA = () => {
    for (let i = 1; i < bays.length - 1; i += 2) {
      // (the plain stretches between the windows)
      const [from, to] = [bays[i], bays[i + 1]];
      if (to > width - 0.2 || to - from < 2.4) continue;
      const mid = (from + to) / 2;
      box("metal", glass, STAINLESS, [to - 0.28, 0.5, 0.012], [0.15, 0.09, 0.024]);
      if (i === 1 && room("a", mid + 0.45, 1.24)) clubSign(glass, mid + 0.45, 1.51);
      if (i !== 3) continue;
      bar("satin", glass, PLASTIC, [from + 2.6, 4.5, 0.05], [to - 0.2, 4.5, 0.05], [0.03, 0.03]);
      if (room("a", mid + 0.2, 0.9)) flag(glass, mid + 0.2);
    }
    for (let i = 2; i < bays.length; i += 2) {
      if (bays[i] >= width - 0.2) continue;
      warnings(glass, bays[i]);
      numberBoard(glass, bays[i] - COLUMN / 2 - 0.18, i === 2 ? 1.04 : 0.2, i === 2 ? "5" : "3");
      if (i === 2) clock(glass, bays[i], 2.32, COLUMN_DEEP);
    }
    if (bays.length > 1) box("satin", glass, RED, [bays[1] + 0.3, 1.5, 0.025], [0.1, 0.1, 0.05]);
  };

  const vent = (side: Frame, u: number) => {
    box("matte", side, 0xc4bfb2, [u, 6.24, 0.02], [0.46, 0.44, 0.04]);
    box("matte", side, 0x6d6760, [u, 6.24, 0.03], [0.36, 0.34, 0.04]);
  };

  /** The front of the store: the club's sign, a heater over it and sockets. */
  const buildWallB = () => {
    const u = (y: number) => length - y;
    if (storeTo > 9.5) {
      if (room("b", u(8.33), 1.25)) clubSign(front, u(8.33), 1.5);
      box("satin", front, WHITE, [u(7.1), 2.7, 0.09], [2.2, 0.09, 0.14]);
      for (const x of [-0.8, 0.8]) box("satin", front, PLASTIC, [u(7.1) + x, 2.74, 0.03], [0.05, 0.06, 0.06]);
      box("metal", front, STAINLESS, [u(9.25), 0.45, 0.012], [0.62, 0.09, 0.024]);
      for (let k = 0; k < 4; k += 1) box("matte", front, WHITE, [u(9.25) + (k - 1.5) * 0.15, 0.45, 0.014], [0.08, 0.05, 0.024]);
      numberBoard(front, u(storeTo - 0.13), 1, "3");
    }
    if (storeTo > 5) {
      numberBoard(front, u(4.12), 1, "4");
      box("metal", front, STAINLESS, [u(1.2), 0.45, 0.012], [0.6, 0.09, 0.024]);
    }
    for (const y of [2.85, 11.8]) if (y < length - 1 && length > 10) vent(gable, u(y));
  };

  const airUnit = (side: Frame, u: number) => {
    box("satin", side, WHITE, [u, 3.92, 0.11], [1.22, 0.31, 0.22]);
    box("matte", side, 0x7c7f80, [u, 3.79, 0.205], [1.08, 0.035, 0.04]);
    box("matte", side, 0xb9bbba, [u, 3.758, 0.12], [1.1, 0.012, 0.18]);
  };

  /** Behind the drivers: the air conditioning units up the wall, a cupboard door and the fire exit. */
  const buildWallC = () => {
    const c = behind;
    // One by each pair of frames, and one over each long bay.
    for (let i = 1; i < bays.length; i += 2)
      for (const x of [(bays[i - 1] + bays[i]) / 2 - 0.1, i + 1 < bays.length ? (bays[i] + bays[i + 1]) / 2 : 1000]) if (x < width - 0.7) airUnit(c, width - x);
    const door = width - 6.55;
    if (room("c", door, 1, true)) {
      for (const s of [-1, 1]) box("satin", c, GLOSS, [door + s * 0.45, 1.01, 0.03], [0.05, 2.02, 0.06]);
      box("satin", c, GLOSS, [door, 1.995, 0.03], [0.85, 0.05, 0.06]);
      box("satin", c, GLOSS, [door, 1, 0.018], [0.84, 1.96, 0.03]);
      box("metal", c, STAINLESS, [door - 0.32, 1, 0.05], [0.13, 0.025, 0.04]);
    }
    if (room("c", width - 17.49, 1.3, true)) {
      whiteDoors(c, width - 17.49, 1.18, true, false);
      sign(c, "fire", width - 17.3, 2.31, 0.012);
      disc(c, RED, [width - 19, 2.25, 0], 0.09, 0.06, "satin");
    }
    if (bays.length > 3) {
      warnings(c, width - bays[3]);
      box("metal", c, STAINLESS, [width - bays[3] - 1.4, 2, 0.012], [0.22, 0.09, 0.024]);
    }
  };

  /** The glazed end on the drivers' left: the net and its pad, signs, vents and the spare carpet. */
  const buildWallD = () => {
    const d = end;
    const k = length / REAL_LONG;
    if (length > 10) {
      for (const u of [2.98, 11.93]) vent(d, u * k);
      exitBox(d, 5.38 * k, 2.16);
      if (room("d", 5.55 * k, 0.2)) extinguisher(d, 5.6 * k);
      if (room("d", 9.24 * k, 0.2)) {
        extinguisher(d, 9.27 * k);
        box("matte", d, WHITE, [9.27 * k, 1.75, 0.075], [0.12, 0.5, 0.008]);
        box("matte", d, RED, [9.27 * k, 1.62, 0.078], [0.1, 0.16, 0.008]);
      }
      numberBoard(d, 2.13, 1.22, "1");
      numberBoard(d, length - 0.25, 1.05, "2");
      if (width > 12 && room("d", 10.12 * k, 1.35)) {
        curtain(d, 9.42 * k, 10.78 * k, 1.75, 6.95, 0.24, NET_GREEN, 0.8);
        box("satin", d, PAD_BLUE, [10.12 * k, 1.4, 0.24], [1.18, 1.1, 0.14]);
        box("satin", d, shade(PAD_BLUE, -0.15), [10.12 * k, 0.88, 0.24], [1.1, 0.06, 0.18]);
        box("matte", d, WHITE, [9.8 * k, 1.68, 0.313], [0.34, 0.26, 0.004]);
      }
    }
    const spare = gaps.d + 0.15;
    if (spare <= 0.7 || spare >= 3 || length <= 6) return;
    // The rest of the carpet, rolled up.
    for (const [from, to] of [[2.35, length * 0.52], [length * 0.525, length - 0.45]]) {
      const lie = new THREE.Matrix4().makeRotationZ(Math.PI / 2).scale(new THREE.Vector3(0.13, to - from, 0.13)).setPosition((from + to) / 2, 0.13, spare - 0.2);
      add("matte", d.clone().multiply(lie), shapes.disc, OLD_CARPET, false);
    }
  };

  buildWalls();
  buildRoof();
  buildWallA();
  buildWallB();
  buildWallC();
  buildWallD();
}
