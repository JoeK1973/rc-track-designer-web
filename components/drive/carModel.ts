// A 1/10 scale electric touring car: a lofted Lexan-style body shell with a
// painted livery, clear rear wing, white dish wheels and rubber tyres.
// Local frame: +x forward, +y up, +z to the car's right.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CAR, type CarId } from "./carPhysics";
import { addFarShapes, carFile, joinColoured } from "./headset";
import { inHeadsetBrowser } from "./simPrefs";

/** The MTC's own colours and paint jobs, after the five every car has. */
export type MtcLiveryId = "orange" | "lime" | "teal" | "sky" | "purple" | "pink" | "white" | "riptide" | "magma" | "venom_pro" | "nebula" | "tiki" | "glacier" | "sunset" | "midas";
/** Its second shell's: the livery says which shell the car wears (Liveries.body_for in the game). */
export type ShellTwoLiveryId = "b_splash" | "b_blaze" | "b_venom" | "b_scarlet" | "b_sunburst" | "b_silver";
export type LiveryId = "blaze" | "venom" | "silver" | "scarlet" | "sunburst" | MtcLiveryId | ShellTwoLiveryId | "penlines" | F1LiveryId | ClassicLiveryId | Tc5LiveryId;
/** The F1 car's own. */
type F1LiveryId = "speckle" | "dart" | "pinstripe" | "aurora" | "retro";
/** The Formula Classic's own. */
type ClassicLiveryId = "ember" | "greenwood" | "chequer" | "nineties" | "cobalt";
/** The 1:5 touring car's own. */
type Tc5LiveryId = "apex" | "regatta" | "hornet" | "graphite" | "heritage";

type Livery = {
  label: string;
  base: string;
  /** Zigzag flash colour. */
  accent: string;
  /** Lower-front sweep colour. */
  sweep: string;
  roof: string;
  number: string;
  metallic?: boolean;
  /** The only car it fits (all of them if missing). */
  only?: CarId;
};

const mtcOnly = (label: string, base: string): Livery => ({ label, base, accent: "#111417", sweep: "#f4f6f8", roof: "#f4f6f8", number: "8", only: "mtc" });

/** Their order goes over the network: only ever add to the end, the same as LIVERY_IDS in the game's online_race.gd. */
export const LIVERIES: Record<LiveryId, Livery> = {
  blaze: { label: "Blue blaze", base: "#1f56d1", accent: "#ff7417", sweep: "#f4f6f8", roof: "#16337f", number: "12" },
  venom: { label: "Green venom", base: "#2bd13e", accent: "#111417", sweep: "#c7ff3d", roof: "#0d1a10", number: "7" },
  silver: { label: "Silver arrow", base: "#c3c8ce", accent: "#d4202a", sweep: "#2a2f36", roof: "#2a2f36", number: "3", metallic: true },
  scarlet: { label: "Scarlet", base: "#d91f26", accent: "#ffffff", sweep: "#151515", roof: "#151515", number: "21" },
  sunburst: { label: "Sunburst", base: "#ffcc12", accent: "#141414", sweep: "#ff4f12", roof: "#141414", number: "44" },
  orange: mtcOnly("Orange", "#ff6a00"),
  lime: mtcOnly("Lime", "#9be000"),
  teal: mtcOnly("Teal", "#00a596"),
  sky: mtcOnly("Sky blue", "#12a5ea"),
  purple: mtcOnly("Purple", "#6a22c9"),
  pink: mtcOnly("Pink", "#ff2f92"),
  white: mtcOnly("White", "#f1f3f5"),
  riptide: mtcOnly("Riptide", "#0a2c9c"),
  magma: mtcOnly("Magma", "#e02a10"),
  venom_pro: mtcOnly("Venom", "#e2f500"),
  nebula: mtcOnly("Nebula", "#ff45b4"),
  tiki: mtcOnly("Tiki", "#ff7f11"),
  glacier: mtcOnly("Glacier", "#00a79a"),
  sunset: mtcOnly("Sunset", "#ff3f7a"),
  midas: mtcOnly("Midas", "#d39a26"),
  b_splash: mtcOnly("Shell 2: Splash", "#007f7a"),
  b_blaze: mtcOnly("Shell 2: Blue blaze", "#1f56d1"),
  b_venom: mtcOnly("Shell 2: Venom green", "#2bbd3e"),
  b_scarlet: mtcOnly("Shell 2: Scarlet", "#d91f26"),
  b_sunburst: mtcOnly("Shell 2: Sunburst", "#ffc412"),
  b_silver: { ...mtcOnly("Shell 2: Silver", "#aeb4bb"), metallic: true },
  penlines: { ...mtcOnly("Pen lines", "#f3f4f5"), only: "fwd" },
  speckle: { ...mtcOnly("Speckle", "#a9abae"), only: "f1" },
  dart: { ...mtcOnly("Dart", "#f4f5f6"), only: "f1" },
  pinstripe: { ...mtcOnly("Pinstripe", "#0c0c0f"), only: "f1" },
  aurora: { ...mtcOnly("Aurora", "#2a50e0"), only: "f1" },
  retro: { ...mtcOnly("Retro", "#f3ead6"), only: "f1" },
  ember: { ...mtcOnly("Ember", "#ff5a0c"), only: "classic" },
  greenwood: { ...mtcOnly("Greenwood", "#0b4a2b"), only: "classic" },
  chequer: { ...mtcOnly("Chequer", "#ffd21a"), only: "classic" },
  nineties: { ...mtcOnly("Nineties", "#f5f6f8"), only: "classic" },
  cobalt: { ...mtcOnly("Cobalt", "#0a2fa8"), only: "classic" },
  apex: { ...mtcOnly("Apex", "#d3131b"), only: "tc5" },
  regatta: { ...mtcOnly("Regatta", "#0d2f7c"), only: "tc5" },
  hornet: { ...mtcOnly("Hornet", "#ffc800"), only: "tc5" },
  graphite: { ...mtcOnly("Graphite", "#2a2d32"), only: "tc5" },
  heritage: { ...mtcOnly("Heritage", "#0f4a30"), only: "tc5" },
};

/** A livery as a car can wear it: blue if it's another car's. */
export const liveryFor = (id: LiveryId, car: CarId): LiveryId => (LIVERIES[id] && (LIVERIES[id].only ?? car) === car ? id : "blaze");
/** A car's body: its own, or the MTC's second shell in a livery painted for that. */
export type BodyId = CarId | "mtc_b";
export const bodyFor = (id: LiveryId, car: CarId): BodyId => (car === "mtc" && liveryFor(id, car).startsWith("b_") ? "mtc_b" : car);
/** How big a car is against a 1:10 one: its shadow, and the cameras that follow it (size_of in the game). */
export const sizeOf = (car: CarId) => (car === "tc5" ? 2.1 : 1);
/** The ones a car can wear. */
export const liveriesFor = (car: CarId) => (Object.keys(LIVERIES) as LiveryId[]).filter((id) => liveryFor(id, car) === id);

/* ------------------------------------------------------------------ */
/* Body shape                                                          */
/* ------------------------------------------------------------------ */

type Station = { x: number; ys: number; yr: number; wb: number; wr: number };

// Side profile keyframes (metres): shoulder height ys, centreline top yr,
// body half-width wb and half-width of the top surface wr.
const KEYS: Station[] = [
  { x: -0.208, ys: 0.066, yr: 0.068, wb: 0.084, wr: 0.068 },
  { x: -0.199, ys: 0.079, yr: 0.081, wb: 0.091, wr: 0.074 },
  { x: -0.18, ys: 0.083, yr: 0.085, wb: 0.093, wr: 0.072 },
  { x: -0.15, ys: 0.085, yr: 0.09, wb: 0.093, wr: 0.066 },
  { x: -0.105, ys: 0.085, yr: 0.103, wb: 0.092, wr: 0.058 },
  { x: -0.06, ys: 0.084, yr: 0.113, wb: 0.091, wr: 0.051 },
  { x: -0.025, ys: 0.083, yr: 0.116, wb: 0.091, wr: 0.049 },
  { x: 0.005, ys: 0.082, yr: 0.113, wb: 0.091, wr: 0.05 },
  { x: 0.035, ys: 0.08, yr: 0.102, wb: 0.091, wr: 0.054 },
  { x: 0.065, ys: 0.078, yr: 0.086, wb: 0.092, wr: 0.06 },
  { x: 0.1, ys: 0.076, yr: 0.071, wb: 0.093, wr: 0.065 },
  { x: 0.14, ys: 0.074, yr: 0.063, wb: 0.094, wr: 0.065 },
  { x: 0.17, ys: 0.067, yr: 0.057, wb: 0.094, wr: 0.065 },
  { x: 0.195, ys: 0.053, yr: 0.047, wb: 0.09, wr: 0.061 },
  { x: 0.212, ys: 0.033, yr: 0.031, wb: 0.082, wr: 0.055 },
];
const X0 = KEYS[0].x;
const X1 = KEYS[KEYS.length - 1].x;
const BODY_LENGTH = X1 - X0;
const WHEEL_TRACK = 0.082;
const ARCHES = [CAR.a, -CAR.b];

function catmull(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function stationAt(x: number): Station {
  let i = 0;
  while (i < KEYS.length - 2 && x > KEYS[i + 1].x) i += 1;
  const k0 = KEYS[Math.max(0, i - 1)];
  const k1 = KEYS[i];
  const k2 = KEYS[i + 1];
  const k3 = KEYS[Math.min(KEYS.length - 1, i + 2)];
  const t = THREE.MathUtils.clamp((x - k1.x) / (k2.x - k1.x), 0, 1);
  const f = (key: keyof Station) => catmull(k0[key], k1[key], k2[key], k3[key], t);
  // Fender flares over the wheels.
  let flare = 0;
  for (const ax of ARCHES) {
    const d = Math.abs(x - ax) / 0.07;
    if (d < 1) flare = Math.max(flare, 0.5 + 0.5 * Math.cos(d * Math.PI));
  }
  return { x, ys: f("ys"), yr: f("yr"), wb: f("wb") + flare * 0.0055, wr: f("wr") };
}

/** Bottom edge of the body side, with the wheel arches cut out. */
function bottomAt(x: number) {
  let y = 0.013;
  if (x > 0.19) y -= ((x - 0.19) / (X1 - 0.19)) * 0.004; // front splitter lip
  const archR = 0.04;
  for (const ax of ARCHES) {
    const dx = x - ax;
    if (Math.abs(dx) < archR) y = Math.max(y, 0.028 + Math.sqrt(archR * archR - dx * dx));
  }
  return y;
}

const SIDE_SEGMENTS = 6;
const TOP_SEGMENTS = 16;

/** Points of the right half of a cross-section: side (bottom → shoulder), then top (shoulder → centre). */
function sectionPoints(x: number) {
  const s = stationAt(x);
  const yb = bottomAt(x);
  const side: Array<[number, number]> = [];
  for (let i = 0; i <= SIDE_SEGMENTS; i += 1) {
    const t = i / SIDE_SEGMENTS;
    // Quadratic: slight tuck-under at the sill, bulging out to the shoulder.
    const p0: [number, number] = [s.wb - 0.009, yb];
    const c: [number, number] = [s.wb + 0.002, yb + (s.ys - yb) * 0.62];
    const p1: [number, number] = [s.wb, s.ys];
    const u = 1 - t;
    side.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
  }
  const top: Array<[number, number]> = [];
  const p1: [number, number] = [s.wb, s.ys];
  const c1: [number, number] = [s.wb - 0.006, s.ys + Math.max(0.004, 0.55 * (s.yr - s.ys))];
  const c2: [number, number] = [s.wr, s.yr];
  const p3: [number, number] = [0, s.yr];
  for (let i = 1; i <= TOP_SEGMENTS; i += 1) {
    const t = i / TOP_SEGMENTS;
    const u = 1 - t;
    const b0 = u * u * u;
    const b1 = 3 * u * u * t;
    const b2 = 3 * u * t * t;
    const b3 = t * t * t;
    top.push([
      b0 * p1[0] + b1 * c1[0] + b2 * c2[0] + b3 * p3[0],
      b0 * p1[1] + b1 * c1[1] + b2 * c2[1] + b3 * p3[1],
    ]);
  }
  return { side, top };
}

function buildBodyGeometry() {
  const stations = 140;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let ringSize = 0;

  for (let i = 0; i <= stations; i += 1) {
    const x = X0 + (BODY_LENGTH * i) / stations;
    const u = (x - X0) / BODY_LENGTH;
    const { side, top } = sectionPoints(x);
    const ring: Array<{ z: number; y: number; v: number }> = [];
    side.forEach(([z, y], k) => ring.push({ z, y, v: (0.25 * k) / SIDE_SEGMENTS }));
    top.forEach(([z, y], k) => ring.push({ z, y, v: 0.25 + (0.25 * (k + 1)) / TOP_SEGMENTS }));
    for (let k = TOP_SEGMENTS - 2; k >= 0; k -= 1) {
      const [z, y] = top[k];
      ring.push({ z: -z, y, v: 0.75 - (0.25 * (k + 1)) / TOP_SEGMENTS });
    }
    ring.push({ z: -side[SIDE_SEGMENTS][0], y: side[SIDE_SEGMENTS][1], v: 0.75 });
    for (let k = SIDE_SEGMENTS - 1; k >= 0; k -= 1) {
      const [z, y] = side[k];
      ring.push({ z: -z, y, v: 1 - (0.25 * k) / SIDE_SEGMENTS });
    }
    ringSize = ring.length;
    for (const p of ring) {
      positions.push(x, p.y, p.z);
      uvs.push(u, p.v);
    }
  }
  for (let i = 0; i < stations; i += 1) {
    for (let k = 0; k < ringSize - 1; k += 1) {
      const a = i * ringSize + k;
      const b = (i + 1) * ringSize + k;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }

  // End caps (separate vertices so they get flat normals).
  const cap = (stationIndex: number, flip: boolean) => {
    const start = positions.length / 3;
    let cy = 0;
    for (let k = 0; k < ringSize; k += 1) cy += positions[(stationIndex * ringSize + k) * 3 + 1];
    cy /= ringSize;
    const x = positions[stationIndex * ringSize * 3];
    // The whole end panel samples one spot of the livery (the centreline).
    const capU = uvs[stationIndex * ringSize * 2];
    positions.push(x, cy, 0);
    uvs.push(capU, 0.5);
    for (let k = 0; k < ringSize; k += 1) {
      const src = stationIndex * ringSize + k;
      positions.push(positions[src * 3], positions[src * 3 + 1], positions[src * 3 + 2]);
      uvs.push(capU, 0.5);
    }
    for (let k = 0; k < ringSize - 1; k += 1) {
      if (flip) indices.push(start, start + 2 + k, start + 1 + k);
      else indices.push(start, start + 1 + k, start + 2 + k);
    }
  };
  cap(0, false);
  cap(stations, true);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/* ------------------------------------------------------------------ */
/* Livery painting                                                     */
/* ------------------------------------------------------------------ */

const TEX_W = 2048;
const TEX_H = 1024;
const HALF_H = TEX_H / 2;
const SIDE_ROWS = TEX_H / 4; // rows for the side (bottom → shoulder)
const px = (x: number) => ((x - X0) / BODY_LENGTH) * TEX_W;
/** Row in the right-half canvas for a point on the side, h = 0 (sill) … 1 (shoulder). */
const sideRow = (h: number) => h * SIDE_ROWS;
/** Row in the right-half canvas for a point on the top, t = 0 (shoulder) … 1 (centreline). */
const topRow = (t: number) => SIDE_ROWS + t * SIDE_ROWS;
/** Pixels per metre vertically on the side (the side is roughly 65 mm tall). */
const SIDE_PX_PER_M = SIDE_ROWS / 0.065;
const LEN_PX_PER_M = TEX_W / BODY_LENGTH;

function poly(ctx: CanvasRenderingContext2D, points: Array<[number, number]>, colour: string) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

/** Paints the right half (side + top); the left half is its mirror image. */
function paintHalf(ctx: CanvasRenderingContext2D, livery: Livery) {
  ctx.fillStyle = livery.base;
  ctx.fillRect(0, 0, TEX_W, HALF_H);

  // Lower-front sweep: nose and lower doors, ending in a zigzag.
  const sweep: Array<[number, number]> = [
    [px(X1) + 4, sideRow(0) - 4],
    [px(X1) + 4, topRow(1) + 4],
    [px(0.16), topRow(1) + 4],
    [px(0.175), topRow(0.45)],
    [px(0.14), topRow(0.05)],
    [px(0.1), sideRow(0.75)],
    [px(0.06), sideRow(0.55)],
    [px(0.02), sideRow(0.6)],
    [px(-0.03), sideRow(0.32)],
    [px(-0.07), sideRow(0.38)],
    [px(-0.12), sideRow(0.0) - 4],
  ];
  poly(ctx, sweep, livery.sweep);

  // Zigzag flash running back along the side.
  const flash: Array<[number, number]> = [
    [px(0.2), sideRow(0.62)],
    [px(0.15), sideRow(0.95)],
    [px(0.1), sideRow(0.8)],
    [px(0.05), sideRow(1.02)],
    [px(-0.01), sideRow(0.84)],
    [px(-0.07), sideRow(1.02)],
    [px(-0.16), sideRow(0.86)],
    [px(-0.09), sideRow(0.72)],
    [px(-0.02), sideRow(0.66)],
    [px(0.04), sideRow(0.8)],
    [px(0.09), sideRow(0.58)],
    [px(0.14), sideRow(0.74)],
  ];
  poly(ctx, flash, livery.accent);
  // Bonnet flash.
  poly(
    ctx,
    [
      [px(0.205), topRow(0.55)],
      [px(0.16), topRow(0.95)],
      [px(0.12), topRow(0.75)],
      [px(0.098), topRow(1) + 4],
      [px(0.09), topRow(0.7)],
      [px(0.13), topRow(0.5)],
      [px(0.17), topRow(0.6)],
    ],
    livery.accent
  );

  // Roof panel.
  poly(
    ctx,
    [
      [px(-0.06), topRow(0.6)],
      [px(0.0), topRow(0.6)],
      [px(0.0), topRow(1) + 4],
      [px(-0.06), topRow(1) + 4],
    ],
    livery.roof
  );

  // Glass (painted dark like a real Lexan body).
  const glass = ctx.createLinearGradient(0, topRow(0.1), 0, topRow(1));
  glass.addColorStop(0, "#0c1118");
  glass.addColorStop(0.6, "#1a2431");
  glass.addColorStop(1, "#0c1118");
  // Side window with B-pillar.
  poly(
    ctx,
    [
      [px(-0.135), topRow(0.14)],
      [px(0.06), topRow(0.14)],
      [px(0.03), topRow(0.38)],
      [px(0.0), topRow(0.56)],
      [px(-0.06), topRow(0.56)],
      [px(-0.112), topRow(0.36)],
    ],
    "#0e141b"
  );
  ctx.fillStyle = livery.base;
  ctx.fillRect(px(-0.045), topRow(0.1), px(-0.037) - px(-0.045), topRow(0.6) - topRow(0.1));
  // Windscreen.
  poly(
    ctx,
    [
      [px(0.064), topRow(0.36)],
      [px(0.064), topRow(1) + 4],
      [px(0.002), topRow(1) + 4],
      [px(0.004), topRow(0.64)],
      [px(0.03), topRow(0.48)],
    ],
    "#0e141b"
  );
  ctx.fillStyle = glass;
  ctx.globalAlpha = 0.6;
  ctx.fillRect(px(0.012), topRow(0.55), px(0.06) - px(0.012), topRow(1) - topRow(0.55));
  ctx.globalAlpha = 1;
  // Sun strip across the top of the windscreen.
  ctx.fillStyle = "#101010";
  ctx.fillRect(px(0.0), topRow(0.62), px(0.014) - px(0.0), topRow(1) + 4 - topRow(0.62));
  // Rear window.
  poly(
    ctx,
    [
      [px(-0.148), topRow(0.42)],
      [px(-0.062), topRow(0.6)],
      [px(-0.062), topRow(1) + 4],
      [px(-0.15), topRow(1) + 4],
    ],
    "#0e141b"
  );

  // Headlights.
  ctx.save();
  ctx.fillStyle = "#e9eef2";
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(px(0.208), topRow(0.06));
  ctx.lineTo(px(0.2), topRow(0.42));
  ctx.lineTo(px(0.178), topRow(0.3));
  ctx.lineTo(px(0.183), topRow(0.06));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  // Grille and front intake.
  ctx.fillStyle = "#121417";
  ctx.fillRect(px(0.206), sideRow(0.0), px(X1) + 4 - px(0.206), sideRow(0.45));
  // Tail lights.
  ctx.fillStyle = "#b3121a";
  ctx.fillRect(px(X0) - 4, topRow(0.0), px(-0.195) - px(X0) + 4, topRow(0.45) - topRow(0));
  ctx.fillStyle = "#121417";
  ctx.fillRect(px(X0) - 4, sideRow(0), px(-0.196) - px(X0) + 4, sideRow(0.5));
  // Side skirt shadow line.
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(0, sideRow(0), TEX_W, sideRow(0.08));
}

/** Text and number stickers, drawn per side so they read correctly. */
function paintStickers(ctx: CanvasRenderingContext2D, livery: Livery, rightSide: boolean) {
  const draw = (cx: number, h: number, paint: () => void) => {
    ctx.save();
    if (rightSide) {
      ctx.translate(px(cx), sideRow(h));
      ctx.scale(1, -1); // rows grow upwards on the right side
    } else {
      ctx.translate(px(cx), TEX_H - sideRow(h));
      ctx.scale(-1, 1); // and the left side is seen from the other direction
    }
    ctx.scale(1, SIDE_PX_PER_M / LEN_PX_PER_M);
    paint();
    ctx.restore();
  };
  // Door number roundel.
  draw(-0.035, 0.5, () => {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, 0, 105, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = "#111";
    ctx.stroke();
    ctx.fillStyle = "#111";
    ctx.font = "bold 140px Arial, Helvetica, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(livery.number, 0, 8);
  });
  // Sponsor-style lettering.
  draw(0.075, 0.33, () => {
    ctx.fillStyle = "#111";
    ctx.font = "italic bold 92px Arial, Helvetica, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("RC SIM", 0, 0);
  });
}

/* ------------------------------------------------------------------ */
/* Livery for the converted body (tools/blender/convert_tripo_body.py)  */
/* ------------------------------------------------------------------ */

// Atlas layout, matching the converter: every face is projected from the
// side, top, front or back. Coordinates below are car metres: x forward,
// y up, z to the car's right.
const ATLAS = 2048;
const AX0 = -0.205;
const AX1 = 0.235;
const AH = 0.125;
const AHW = 0.1;
const acol = (x: number) => ((x - AX0) / (AX1 - AX0)) * ATLAS;
const aSideRow = (y: number, left: boolean) => (left ? 600 : 0) + ((AH - y) / AH) * 600;
const topRowA = (z: number) => 1200 + ((z + AHW) / (2 * AHW)) * 600;
const endCol = (z: number, back: boolean) => (back ? 1024 : 0) + ((z + AHW) / (2 * AHW)) * 1024;
const endRow = (y: number) => 1800 + ((AH - y) / AH) * 248;

function paintBodyAtlas(target: HTMLCanvasElement, livery: Livery) {
  const ctx = target.getContext("2d")!;
  const shape = (points: Array<[number, number]>, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    points.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fill();
  };
  /** A shape in side view (x, y), painted on both sides. */
  const side = (points: Array<[number, number]>, colour: string) => {
    for (const left of [false, true]) shape(points.map(([x, y]) => [acol(x), aSideRow(y, left)]), colour);
  };
  /** A shape seen from above (x, z). */
  const top = (points: Array<[number, number]>, colour: string) => shape(points.map(([x, z]) => [acol(x), topRowA(z)]), colour);
  /** A shape on the front or back (z, y). */
  const end = (back: boolean, points: Array<[number, number]>, colour: string) =>
    shape(points.map(([z, y]) => [endCol(z, back), endRow(y)]), colour);
  const mirrored = (points: Array<[number, number]>) => [points, points.map(([a, b]) => [-a, b] as [number, number])];

  ctx.fillStyle = livery.base;
  ctx.fillRect(0, 0, ATLAS, ATLAS);

  // Lower-front sweep.
  side(
    [
      [0.24, -0.01], [0.24, 0.065], [0.205, 0.06], [0.165, 0.074], [0.13, 0.074], [0.095, 0.052],
      [0.055, 0.04], [0.01, 0.046], [-0.03, 0.022], [-0.06, 0.028], [-0.09, -0.01],
    ],
    livery.sweep
  );
  top([[0.19, -0.11], [0.25, -0.11], [0.25, 0.11], [0.19, 0.11]], livery.sweep);
  end(false, [[-0.11, 0.13], [0.11, 0.13], [0.11, -0.01], [-0.11, -0.01]], livery.sweep);

  // Zigzag flash along the sides, and over the bonnet.
  side(
    [
      [0.215, 0.05], [0.165, 0.08], [0.115, 0.066], [0.065, 0.084], [0.005, 0.068], [-0.055, 0.084],
      [-0.15, 0.07], [-0.085, 0.058], [-0.025, 0.054], [0.035, 0.066], [0.085, 0.048], [0.14, 0.06],
    ],
    livery.accent
  );
  top([[0.23, -0.03], [0.165, -0.05], [0.135, 0], [0.165, 0.05], [0.23, 0.03], [0.2, 0]], livery.accent);

  // Roof panel.
  top([[-0.055, -0.05], [0.0275, -0.05], [0.0275, 0.05], [-0.055, 0.05]], livery.roof);

  // Glass, painted dark as on a Lexan shell.
  const glass = "#0e141b";
  top([[0.03, -0.056], [0.122, -0.05], [0.122, 0.05], [0.03, 0.056]], glass);
  top([[0.03, -0.056], [0.045, -0.056], [0.045, 0.056], [0.03, 0.056]], "#101010"); // sun strip
  top([[-0.107, -0.052], [-0.055, -0.054], [-0.055, 0.054], [-0.107, 0.052]], glass);
  side(
    [
      [-0.098, 0.082], [-0.07, 0.099], [-0.03, 0.106], [0.03, 0.107], [0.075, 0.098], [0.112, 0.084],
      [0.105, 0.077], [-0.095, 0.079],
    ],
    glass
  );
  side([[-0.019, 0.075], [-0.012, 0.075], [-0.012, 0.11], [-0.019, 0.11]], livery.base); // B-pillar

  // Lights, grille, diffuser.
  for (const pts of mirrored([[0.195, 0.05], [0.225, 0.052], [0.225, 0.085], [0.2, 0.08]])) top(pts, "#e6ebef");
  for (const pts of mirrored([[0.05, 0.05], [0.085, 0.05], [0.085, 0.036], [0.05, 0.036]])) end(false, pts, "#e6ebef");
  end(false, [[-0.045, 0.034], [0.045, 0.034], [0.045, 0.01], [-0.045, 0.01]], "#111317");
  end(false, [[-0.11, 0.01], [0.11, 0.01], [0.11, -0.01], [-0.11, -0.01]], "#111317");
  for (const pts of mirrored([[0.045, 0.08], [0.09, 0.08], [0.09, 0.065], [0.045, 0.065]])) end(true, pts, "#b3121a");
  end(true, [[-0.11, 0.035], [0.11, 0.035], [0.11, -0.01], [-0.11, -0.01]], "#121417");

  // Wing: clear/white Lexan.
  const wing = "#e9edf0";
  side([[-0.21, 0.09], [-0.155, 0.09], [-0.155, 0.13], [-0.21, 0.13]], wing);
  top([[-0.21, -0.11], [-0.155, -0.11], [-0.155, 0.11], [-0.21, 0.11]], wing);
  end(true, [[-0.11, 0.13], [0.11, 0.13], [0.11, 0.09], [-0.11, 0.09]], wing);

  // Number roundel and lettering, readable from both sides.
  const sticker = (x: number, y: number, draw: () => void) => {
    for (const left of [false, true]) {
      ctx.save();
      ctx.translate(acol(x), aSideRow(y, left));
      if (left) ctx.scale(-1, 1);
      draw();
      ctx.restore();
    }
  };
  sticker(-0.005, 0.05, () => {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, 0, 78, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#111";
    ctx.stroke();
    ctx.fillStyle = "#111";
    ctx.font = "bold 104px Arial, Helvetica, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(livery.number, 0, 6);
  });
  sticker(0.13, 0.03, () => {
    ctx.fillStyle = "#111";
    ctx.font = "italic bold 70px Arial, Helvetica, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("RC SIM", 0, 0);
  });
}

function paintLivery(target: HTMLCanvasElement, livery: Livery) {
  const ctx = target.getContext("2d")!;
  const half = document.createElement("canvas");
  half.width = TEX_W;
  half.height = HALF_H;
  paintHalf(half.getContext("2d")!, livery);
  ctx.clearRect(0, 0, TEX_W, TEX_H);
  ctx.drawImage(half, 0, 0);
  ctx.save();
  ctx.translate(0, TEX_H);
  ctx.scale(1, -1);
  ctx.drawImage(half, 0, 0);
  ctx.restore();
  paintStickers(ctx, livery, true);
  paintStickers(ctx, livery, false);
}

/* ------------------------------------------------------------------ */
/* Wheels                                                              */
/* ------------------------------------------------------------------ */

function buildWheelParts() {
  const r = CAR.wheelRadius;
  const tyreProfile = [
    [0.0235, -0.013],
    [0.029, -0.013],
    [r - 0.0007, -0.0118],
    [r, -0.0095],
    [r, 0.0095],
    [r - 0.0007, 0.0118],
    [0.029, 0.013],
    [0.0235, 0.013],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const tyre = new THREE.LatheGeometry(tyreProfile, 40);
  tyre.rotateX(Math.PI / 2);
  // Dish wheel: outer face at +z after rotation, slightly concave.
  const rimProfile = [
    [0.0001, -0.009],
    [0.02, -0.012],
    [0.0236, -0.012],
    [0.0236, 0.0122],
    [0.0215, 0.0126],
    [0.012, 0.0112],
    [0.006, 0.0108],
    [0.0001, 0.0108],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const rim = new THREE.LatheGeometry(rimProfile.reverse(), 40);
  rim.rotateX(Math.PI / 2);
  const nut = new THREE.CylinderGeometry(0.0045, 0.0045, 0.005, 6);
  nut.rotateX(Math.PI / 2);
  nut.translate(0, 0, 0.0122);
  const dot = new THREE.CircleGeometry(0.0028, 16);
  dot.translate(0.0145, 0, 0.0122);
  return { tyre, rim, nut, dot };
}

function makeContactShadowTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext("2d")!;
  ctx.filter = "blur(14px)";
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.beginPath();
  ctx.roundRect(40, 38, 176, 84, 30);
  ctx.fill();
  const texture = new THREE.CanvasTexture(c);
  return texture;
}

/* ------------------------------------------------------------------ */
/* Assembly                                                            */
/* ------------------------------------------------------------------ */

export type CarModel = {
  root: THREE.Group;
  frontPivots: THREE.Group[];
  spinners: THREE.Group[];
  /** Each wheel's suspension travel from ride height (m, up positive), in the physics' order FL FR RL RR. */
  setTravel: (travel: number[]) => void;
  setLivery: (id: LiveryId) => void;
  /** The front-wheel drive hatchback rather than the touring car. */
  setCar: (id: CarId) => void;
  /** The 1:5 car's wheelbase (m), from its setup sheet. */
  setWheelbase: (m: number) => void;
  dispose: () => void;
};

export function buildCarModel(renderer: THREE.WebGLRenderer, liveryId: LiveryId): CarModel {
  const disposables: Array<{ dispose: () => void }> = [];
  const keep = <T extends { dispose: () => void }>(item: T) => {
    disposables.push(item);
    return item;
  };
  // (worked out a moment later, when the car may already be gone)
  const keepFar = (item: { dispose: () => void }) => (disposed ? item.dispose() : keep(item));
  const root = new THREE.Group();
  // Lacquer is a second shine worked out for every dot: too much for a headset on its own.
  const light = inHeadsetBrowser();
  const lacquer = light ? 0 : 1;

  // Body shell.
  const liveryCanvas = document.createElement("canvas");
  liveryCanvas.width = TEX_W;
  liveryCanvas.height = TEX_H;
  const liveryTexture = keep(new THREE.CanvasTexture(liveryCanvas));
  liveryTexture.colorSpace = THREE.SRGBColorSpace;
  liveryTexture.flipY = false;
  liveryTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const bodyMaterial = keep(
    new THREE.MeshPhysicalMaterial({
      map: liveryTexture,
      roughness: 0.32,
      metalness: 0.05,
      clearcoat: lacquer,
      clearcoatRoughness: 0.05,
      side: THREE.DoubleSide,
    })
  );
  const body = new THREE.Mesh(keep(buildBodyGeometry()), bodyMaterial);
  body.castShadow = true;
  root.add(body);

  // Livery atlas for the converted body.
  const atlasCanvas = document.createElement("canvas");
  atlasCanvas.width = ATLAS;
  atlasCanvas.height = ATLAS;
  const atlasTexture = keep(new THREE.CanvasTexture(atlasCanvas));
  atlasTexture.colorSpace = THREE.SRGBColorSpace;
  atlasTexture.flipY = false;
  atlasTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const atlasMaterial = keep(
    new THREE.MeshPhysicalMaterial({
      map: atlasTexture,
      roughness: 0.32,
      metalness: 0.05,
      clearcoat: lacquer,
      clearcoatRoughness: 0.05,
      vertexColors: true,
      side: THREE.DoubleSide,
    })
  );

  // The touring car model (public/models/touring_car.glb): its own body
  // texture is the blaze livery; the others are baked copies
  // (tools/blender/convert_touring_car.py).
  let touringMaterial: THREE.MeshPhysicalMaterial | null = null;
  let touringBlaze: THREE.Texture | null = null;
  const touringMaps = new Map<LiveryId, THREE.Texture>();
  let currentLivery: LiveryId = liveryId;
  let disposed = false;
  const applyTouringLivery = () => {
    if (!touringMaterial || !touringBlaze) return;
    const id = liveryFor(currentLivery, "tc");
    if (id === "blaze") {
      touringMaterial.map = touringBlaze;
      touringMaterial.needsUpdate = true;
      return;
    }
    const ready = touringMaps.get(id);
    if (ready) {
      touringMaterial.map = ready;
      touringMaterial.needsUpdate = true;
      return;
    }
    new THREE.TextureLoader().load(`/models/livery/touring_${id}.jpg`, (texture) => {
      if (disposed) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      touringMaps.set(id, keep(texture));
      if (currentLivery === id) applyTouringLivery();
    });
  };

  const setLivery = (id: LiveryId) => {
    currentLivery = id;
    applyTouringLivery();
    if (bodyFor(id, car) === worn) applyShellLivery();
    else wearShell(); // painted for the MTC's other shell
    const livery = LIVERIES[liveryFor(id, "tc")];
    paintLivery(liveryCanvas, livery);
    liveryTexture.needsUpdate = true;
    paintBodyAtlas(atlasCanvas, livery);
    atlasTexture.needsUpdate = true;
    for (const material of [bodyMaterial, atlasMaterial, touringMaterial]) {
      if (!material) continue;
      material.metalness = livery.metallic ? 0.55 : 0.05;
      if (material !== touringMaterial) material.roughness = livery.metallic ? 0.38 : 0.32;
    }
  };
  // The other cars: the front-wheel drive "frontie" hatchback, the small MTC, the formula
  // cars and the big 1:5 one (public/models/, made by the game's tools/frontie/, mtc/, f1/, classic/ and tc5/), each
  // loaded the first time it's wanted. While one shows, the other bodies hide
  // and the wheels move to its axles.
  type Shell = {
    model: THREE.Object3D | null;
    material: THREE.MeshPhysicalMaterial | null;
    maps: Map<LiveryId, THREE.Texture>;
    wheels: THREE.Vector3[];
    /** Its own wheels, one for each place, if the touring car's don't fit it. */
    own: THREE.Object3D[];
  };
  const SHELLS = { fwd: "frontie", mtc: "mtc", mtc_b: "mtc_b", f1: "f1", classic: "classic", tc5: "tc5" } as const;
  /** A livery's picture: the second MTC shell is laid out like the frontie, so it shares the frontie's. */
  const pictureOf = (which: keyof typeof SHELLS, id: LiveryId) => (which !== "mtc_b" ? `${SHELLS[which]}_${id}` : id === "b_splash" ? "mtc_b_splash" : `frontie_${id.slice(2)}`);
  const shells: Partial<Record<BodyId, Shell>> = {};
  let car: CarId = "tc";
  let wheelbase = 0;
  let otherWheels: Array<{ position: THREE.Vector3; base: number; scale: THREE.Vector3 }> = [];
  let hidden: THREE.Object3D[] = [];
  const applyShellLivery = () => {
    const which = bodyFor(currentLivery, car);
    const shell = shells[which];
    if (which === "tc" || !shell?.material) return;
    const material = shell.material;
    const id = liveryFor(currentLivery, car);
    material.metalness = LIVERIES[id].metallic ? 0.55 : 0.05;
    const ready = shell.maps.get(id);
    if (ready) {
      material.map = ready;
      material.needsUpdate = true;
      return;
    }
    new THREE.TextureLoader().load(`/models/livery/${pictureOf(which, id)}.jpg`, (texture) => {
      if (disposed) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      shell.maps.set(id, keep(texture));
      if (currentLivery === id) applyShellLivery();
    });
  };
  /** Puts the touring car (or its stand-in) back as it was. */
  const restoreBody = () => {
    for (const shell of Object.values(shells)) {
      if (shell.model) shell.model.visible = false;
      shell.own.forEach((wheel) => (wheel.visible = false));
    }
    hidden.forEach((child) => (child.visible = true));
    hidden = [];
    otherWheels.forEach((w, i) => {
      spinners[i].parent?.position.copy(w.position);
      pivotBase[i] = w.base;
      wheelGroups[i].scale.copy(w.scale);
    });
    otherWheels = [];
  };
  /** Shows whichever body is wanted now (again after each body loads). */
  const showBody = () => {
    restoreBody();
    const shell = shells[bodyFor(currentLivery, car)];
    if (!shell?.model) return;
    const pivots = spinners.map((s) => s.parent as THREE.Object3D);
    otherWheels = pivots.map((p, i) => ({ position: p.position.clone(), base: pivotBase[i], scale: wheelGroups[i].scale.clone() }));
    // (the 1:5 car's wheelbase is on its setup sheet: half of any change at each end)
    const more = car === "tc5" && wheelbase > 0 ? (wheelbase - (shell.wheels[0].x - shell.wheels[2].x)) / 2 : 0;
    pivots.forEach((p, i) => {
      p.position.copy(shell.wheels[i]);
      p.position.x += i < 2 ? more : -more;
      pivotBase[i] = shell.wheels[i].y;
      wheelGroups[i].scale.set(1, 1, Math.sign(wheelGroups[i].scale.z));
      if (shell.own.length === 0) return;
      for (const child of wheelGroups[i].children) {
        if (child === shell.own[i]) child.visible = true;
        else if (child.visible) {
          child.visible = false;
          hidden.push(child);
        }
      }
    });
    const others = Object.values(shells).map((other) => other.model);
    // (the name tag, a sprite, and the shadow stay)
    for (const child of root.children) {
      if (others.includes(child) || child === shadow || child instanceof THREE.Sprite || pivots.includes(child) || !child.visible) continue;
      child.visible = false;
      hidden.push(child);
    }
    shell.model.visible = true;
  };
  const loadShell = (which: keyof typeof SHELLS) => {
    const shell: Shell = { model: null, material: null, maps: new Map(), wheels: [], own: [] };
    shells[which] = shell;
    new GLTFLoader().load(
      carFile(`${SHELLS[which]}_car`),
      (gltf) => {
        const model = gltf.scene;
        model.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          keep(mesh.geometry);
          const source = keep(mesh.material as THREE.MeshStandardMaterial);
          mesh.castShadow = source.name !== "Glass" && source.name !== "ClearWing";
          if (!source.name.endsWith("Livery")) return;
          shell.material = keep(new THREE.MeshPhysicalMaterial({ map: source.map, roughness: 0.32, metalness: 0.05, clearcoat: lacquer, clearcoatRoughness: 0.06, side: THREE.DoubleSide }));
          if (source.map) {
            source.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
            shell.maps.set("blaze", keep(source.map));
          }
          mesh.material = shell.material;
        });
        if (disposed) {
          disposables.forEach((item) => item.dispose());
          return;
        }
        for (const name of ["WheelFR", "WheelFL", "WheelRR", "WheelRL"]) {
          shell.wheels.push(model.getObjectByName(name)?.position.clone() ?? new THREE.Vector3());
        }
        const wheel = model.getObjectByName("Wheel");
        const rear = model.getObjectByName("WheelRear"); // (the formula cars' are wider)
        if (wheel) {
          for (const each of rear ? [wheel, rear] : [wheel]) {
            each.removeFromParent();
            if (light) joinColoured(each, keep);
          }
          shell.own = wheelGroups.map((group, i) => {
            const one = (i >= 2 && rear ? rear : wheel).clone();
            one.visible = false;
            group.add(one);
            return one;
          });
        }
        if (light) joinColoured(model, keep, shell.material);
        model.visible = false;
        shell.model = model;
        root.add(model);
        applyShellLivery();
        showBody();
        if (light) void addFarShapes(root, keepFar);
      },
      undefined,
      () => undefined // keep the touring car if it can't load
    );
  };
  /** The body wanted now, loaded if it hasn't been, in its livery. */
  let worn: BodyId = "tc";
  const wearShell = () => {
    worn = bodyFor(currentLivery, car);
    if (worn !== "tc" && !shells[worn]) loadShell(worn);
    applyShellLivery();
    showBody();
  };
  const setCar = (id: CarId) => {
    if (id === car) return;
    car = id;
    shadow.scale.setScalar(sizeOf(id));
    wearShell();
  };
  const setWheelbase = (m: number) => {
    if (m === wheelbase) return;
    wheelbase = m;
    if (car === "tc5") showBody();
  };
  setLivery(liveryId);

  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    position: [number, number, number],
    rotation: [number, number, number] = [0, 0, 0],
    parent: THREE.Object3D = root
  ) => {
    const mesh = new THREE.Mesh(keep(geometry), material);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // Chassis plate, front splitter and body posts.
  const firstExtra = root.children.length;
  const carbon = keep(new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.45, metalness: 0.3 }));
  add(new THREE.BoxGeometry(0.37, 0.0032, 0.165), carbon, [0, 0.006, 0]);
  add(new THREE.BoxGeometry(0.035, 0.0025, 0.17), carbon, [0.205, 0.011, 0]);
  const postMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.5 }));
  for (const [x, top] of [
    [0.142, 0.076],
    [-0.158, 0.096],
  ]) {
    for (const z of [-0.026, 0.026]) {
      add(new THREE.CylinderGeometry(0.0026, 0.0026, top - 0.01, 8), postMaterial, [x, (top + 0.01) / 2, z]);
      add(new THREE.TorusGeometry(0.0035, 0.0008, 6, 12), postMaterial, [x, top - 0.004, z], [Math.PI / 2, 0, 0]);
    }
  }

  const proceduralExtras = root.children.slice(firstExtra);

  // Clear Lexan rear wing.
  const wingMaterial = keep(
    new THREE.MeshPhysicalMaterial({
      color: 0xf4f8ff,
      transparent: true,
      opacity: 0.32,
      roughness: 0.05,
      clearcoat: lacquer,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const wing = new THREE.Group();
  wing.position.set(-0.2, 0.128, 0);
  wing.rotation.z = -0.14;
  root.add(wing);
  add(new THREE.BoxGeometry(0.05, 0.0012, 0.188), wingMaterial, [0, 0, 0], [0, 0, 0], wing);
  add(new THREE.BoxGeometry(0.0012, 0.008, 0.188), wingMaterial, [-0.025, 0.004, 0], [0, 0, 0], wing);
  for (const z of [-0.094, 0.094]) {
    add(new THREE.BoxGeometry(0.056, 0.03, 0.0012), wingMaterial, [-0.002, -0.009, z], [0, 0, 0], wing);
  }
  wing.traverse((child) => {
    child.castShadow = false;
    child.renderOrder = 2;
  });

  // Wheels.
  const parts = buildWheelParts();
  keep(parts.tyre);
  keep(parts.rim);
  keep(parts.nut);
  keep(parts.dot);
  const tyreMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.85 }));
  const rimMaterial = keep(new THREE.MeshPhysicalMaterial({ color: 0xf6f6f4, roughness: 0.35, clearcoat: 0.6 * lacquer }));
  const nutMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x2b6fe0, roughness: 0.3, metalness: 0.8 }));
  const dotMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xff3d8b, roughness: 0.5 }));

  const frontPivots: THREE.Group[] = [];
  const spinners: THREE.Group[] = [];
  const pivotBase = [CAR.wheelRadius, CAR.wheelRadius, CAR.wheelRadius, CAR.wheelRadius];
  const wheelGroups: THREE.Group[] = [];
  for (const [x, z, front] of [
    [CAR.a, WHEEL_TRACK, true],
    [CAR.a, -WHEEL_TRACK, true],
    [-CAR.b, WHEEL_TRACK, false],
    [-CAR.b, -WHEEL_TRACK, false],
  ] as Array<[number, number, boolean]>) {
    const pivot = new THREE.Group();
    pivot.position.set(x, CAR.wheelRadius, z);
    const spinner = new THREE.Group();
    const wheel = new THREE.Group();
    if (z < 0) wheel.scale.z = -1; // outer face points away from the car
    for (const [geometry, material] of [
      [parts.tyre, tyreMaterial],
      [parts.rim, rimMaterial],
      [parts.nut, nutMaterial],
      [parts.dot, dotMaterial],
    ] as Array<[THREE.BufferGeometry, THREE.Material]>) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      wheel.add(mesh);
    }
    spinner.add(wheel);
    wheelGroups.push(wheel);
    pivot.add(spinner);
    root.add(pivot);
    spinners.push(spinner);
    if (front) frontPivots.push(pivot);
  }

  // Soft contact shadow so the car sits on the carpet.
  const shadowTexture = keep(makeContactShadowTexture());
  const shadow = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(0.62, 0.36)),
    keep(
      new THREE.MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
      })
    )
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.0025;
  shadow.renderOrder = 1;
  root.add(shadow);

  // The detailed Blender model (tools/blender/build_car.py) replaces the
  // code-built body, wing, chassis and wheels once it has loaded. The body
  // keeps the livery material (same UV layout); baked shading comes in as
  // vertex colours.
  let touring = false; // the touring car model has loaded: it replaces the bodies below
  // The converted body (public/models/car_body.glb) is preferred; the
  // Blender-built car supplies the wheels and stands in if it's missing.
  let builtParts: THREE.Object3D[] = [];
  let convertedBody: THREE.Object3D | null = null;
  // (a headset does without: it only shows until the touring car has loaded)
  if (!light) new GLTFLoader().load(
    "/models/car_body.glb",
    (gltf) => {
      const model = gltf.scene.getObjectByName("Body");
      if (disposed || !model) return;
      model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        keep(mesh.geometry);
        (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => keep(m));
        mesh.material = atlasMaterial;
        mesh.castShadow = true;
      });
      restoreBody();
      convertedBody = model;
      if (touring) model.visible = false;
      body.visible = false;
      wing.visible = false;
      for (const extra of proceduralExtras) extra.visible = false;
      for (const part of builtParts) part.visible = false;
      root.add(model);
      showBody();
    },
    undefined,
    () => undefined
  );
  new GLTFLoader().load(
    carFile("car"),
    (gltf) => {
      if (disposed) {
        gltf.scene.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (mesh.isMesh) mesh.geometry.dispose();
        });
        return;
      }
      const model = gltf.scene;
      model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        keep(mesh.geometry);
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach((material) => keep(material));
        mesh.castShadow = true;
      });
      const find = (name: string) => model.getObjectByName(name);
      const modelBody = find("Body") as THREE.Mesh | undefined;
      const modelWing = find("Wing");
      const modelChassis = find("Chassis");
      const modelWheel = find("Wheel");
      if (!modelBody || !modelWing || !modelChassis || !modelWheel) return;

      bodyMaterial.vertexColors = true;
      bodyMaterial.side = THREE.FrontSide;
      bodyMaterial.needsUpdate = true;
      modelBody.material = bodyMaterial;
      modelWing.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        // The clear Lexan parts get the sim's transparent material; the
        // stands keep their black plastic.
        if ((mesh.material as THREE.Material).name.startsWith("WingLexan")) {
          mesh.material = wingMaterial;
          mesh.castShadow = false;
          mesh.renderOrder = 2;
        }
      });

      body.visible = false;
      wing.visible = false;
      for (const extra of proceduralExtras) extra.visible = false;
      builtParts = [modelBody, modelWing, modelChassis];
      for (const part of builtParts) part.visible = !convertedBody && !touring;
      restoreBody();
      root.add(modelBody, modelWing, modelChassis);

      modelWheel.position.set(0, 0, 0);
      if (light) joinColoured(modelWheel, keep);
      for (const group of wheelGroups) {
        // (the other cars' own wheels stay)
        const others = Object.values(shells).flatMap((shell) => shell.own);
        for (const child of [...group.children]) if (!others.includes(child)) group.remove(child);
        group.add(modelWheel.clone());
      }
      showBody();
      if (light) void addFarShapes(root, keepFar);
    },
    undefined,
    () => undefined // keep the code-built car if the model can't load
  );

  // The touring car: body only (it supplies the wheel positions; the wheels
  // stay the model above). Pivots: WheelFR/FL/RR/RL in the order of
  // `spinners` (front right, front left, rear right, rear left).
  new GLTFLoader().load(
    carFile("touring_car"),
    (gltf) => {
      const model = gltf.scene;
      const touringBody = model.getObjectByName("Body") as THREE.Mesh | undefined;
      if (disposed || !touringBody) {
        model.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (mesh.isMesh) mesh.geometry.dispose();
        });
        return;
      }
      const source = touringBody.material as THREE.MeshStandardMaterial;
      const material = keep(
        new THREE.MeshPhysicalMaterial({
          map: source.map,
          normalMap: source.normalMap,
          normalScale: source.normalScale,
          roughnessMap: source.roughnessMap,
          // Painted Lexan: the model's metalness map reads as chrome.
          roughness: source.roughness,
          metalness: LIVERIES[currentLivery]?.metallic ? 0.55 : 0.05,
          clearcoat: lacquer,
          clearcoatRoughness: 0.06,
        })
      );
      for (const texture of [source.map, source.normalMap, source.roughnessMap, source.metalnessMap]) {
        if (texture) {
          texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
          keep(texture);
        }
      }
      source.dispose();
      keep(touringBody.geometry);
      touringBody.material = material;
      touringBody.castShadow = true;
      touringMaterial = material;
      touringBlaze = source.map;
      applyTouringLivery();

      restoreBody();
      touring = true;
      body.visible = false;
      wing.visible = false;
      for (const extra of proceduralExtras) extra.visible = false;
      for (const part of builtParts) part.visible = false;
      if (convertedBody) convertedBody.visible = false;
      ["WheelFR", "WheelFL", "WheelRR", "WheelRL"].forEach((name, i) => {
        const point = model.getObjectByName(name);
        const pivot = spinners[i]?.parent;
        if (point && pivot) {
          pivot.position.copy(point.position);
          pivotBase[i] = point.position.y;
          // The model's own tyres touch the floor, so its pivot height is
          // their radius: draw the wheel that size to fill the arch (looks
          // only; the physics keep CAR.wheelRadius).
          const k = THREE.MathUtils.clamp(point.position.y / CAR.wheelRadius, 0.8, 1.3);
          wheelGroups[i]?.scale.set(k, k, Math.sign(wheelGroups[i].scale.z) * k);
        }
      });
      root.add(touringBody);
      showBody();
      if (light) void addFarShapes(root, keepFar);
    },
    undefined,
    () => undefined // keep the older car if the model can't load
  );

  return {
    root,
    frontPivots,
    spinners,
    setTravel: (travel: number[]) => {
      // spinners are front right, front left, rear right, rear left.
      [1, 0, 3, 2].forEach((t, i) => {
        const pivot = spinners[i]?.parent;
        if (pivot) pivot.position.y = pivotBase[i] + travel[t];
      });
    },
    setLivery,
    setCar,
    setWheelbase,
    dispose: () => {
      disposed = true;
      disposables.forEach((item) => item.dispose());
    },
  };
}
