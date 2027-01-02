// The indoor venue for the driving simulator: the club's sports hall (its
// walls and roof are in clubHall.ts) with a varnished wooden floor, dark race
// carpet, foil-wrapped barrier pipes, rubber corner markers, pit tables and a
// driver rostrum.

import * as THREE from "three";
import { modelLoader } from "./modelLoader";
import {
  rostrumPlacement,
  GRID_MARK,
  OVAL_LOOP_RADIUS,
  STEPS_ROOM,
  STEPS_RUN,
  type BuiltTrack,
  type RostrumSide,
} from "./trackGeometry";
import { BUMP_HEIGHT, BUMP_RADIUS, STRIP_HEIGHT } from "./carPhysics";
import { barnFloor, FOD_ROLLS, tapedCarpet } from "./fodHall";
import { HOLBEACH_ROLLS } from "./holbeachHall";
import { CREWE_FLOOR, CREWE_ROLLS, creweLines } from "./creweHall";
import { ST_AUSTELL_PIPE, ST_AUSTELL_ROLLS, stAustellLines } from "./stAustellHall";
import { stokeLines } from "./stokeHall";
import { KETTERING_ROLLS, KETTERING_STORE, ketteringCourts } from "./ketteringHall";
import { UMCC_FLOOR, UMCC_ROLLS, UMCC_STAGE_FRONT, umccLines } from "./umccHall";
import { buildRugSide, RUG_ROLLS } from "./rugHall";
import { buildClubHall, MIN_LENGTH, MIN_WIDTH, ridgeHeight } from "./clubHall";
import {
  effectiveMargins,
  HALL_SIDES,
  marginsWithMats,
  MIN_HALL,
  OPPOSITE,
  RIGHT_OF,
  ROSTRUM_ROOM,
  TABLE_ROOM,
  WALL_DEPTH,
  type HallMargins,
  type HallSide,
} from "@/lib/hallMargins";
import { EWS_ROLLS, ewsPitCarpet } from "./ewsHall";
import type { HallKind } from "@/lib/hallKind";
import { FLEX_WIDE, ORANGE_WIDE, TAPE_WIDE } from "@/lib/flexPiece";
import { DOT_HIGH, LOW_HIGH, LOW_WIDE } from "@/lib/floorPiece";
import { dotsOnFloor, linesOnFloor, type FloorLine } from "./floorLines";
import { MAT_HIGH, MAT_LEAN, MAT_LONG, MAT_SPARE, MAT_THICK } from "@/lib/crashMats";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ROSTRUM_RISE, ROSTRUM_STANDARD, rostrumHeightAt, rostrumTreads } from "@/lib/rostrumStand";
import { LANDING, placedTables, tableHalf, underRostrum, type PitTable } from "@/lib/pitTables";

/** Height of the rostrum handrail above the deck (metres). */
export const ROSTRUM_RAIL_HEIGHT = 1.0;

type Keep = <T extends { dispose: () => void }>(item: T) => T;

/* ------------------------------------------------------------------ */
/* Procedural textures                                                 */
/* ------------------------------------------------------------------ */

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return { element, ctx: element.getContext("2d")! };
}

/** Seeded random so the hall looks the same every time. */
function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toTexture(element: HTMLCanvasElement, renderer: THREE.WebGLRenderer, colour = true) {
  const texture = new THREE.CanvasTexture(element);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

/** Draws a soft blob that wraps around the tile edges (for seamless noise). */
function wrappedBlob(ctx: CanvasRenderingContext2D, size: number, x: number, y: number, r: number, colour: string) {
  for (const ox of [-size, 0, size]) {
    for (const oy of [-size, 0, size]) {
      const cx = x + ox;
      const cy = y + oy;
      if (cx + r < 0 || cy + r < 0 || cx - r > size || cy - r > size) continue;
      const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      gradient.addColorStop(0, colour);
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  }
}

function addPixelNoise(ctx: CanvasRenderingContext2D, size: number, amount: number, random: () => number) {
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (random() - 0.5) * amount;
    image.data[i] += n;
    image.data[i + 1] += n;
    image.data[i + 2] += n;
  }
  ctx.putImageData(image, 0, 0);
}

/** Dark needle-punch race carpet. One tile covers CARPET_TILE metres. */
const CARPET_TILE = 2;
function makeCarpetTextures(renderer: THREE.WebGLRenderer) {
  const size = 1024;
  const random = seededRandom(7);
  const { element, ctx } = canvas(size, size);
  ctx.fillStyle = "#2a2c30";
  ctx.fillRect(0, 0, size, size);
  // Large soft mottling (wear and pile direction).
  for (let i = 0; i < 260; i += 1) {
    const light = random() > 0.5;
    wrappedBlob(
      ctx,
      size,
      random() * size,
      random() * size,
      20 + random() * 120,
      light ? "rgba(120,124,132,0.05)" : "rgba(0,0,0,0.08)"
    );
  }
  // Fibre flecks.
  for (let i = 0; i < 26000; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const shade = random();
    ctx.fillStyle =
      shade > 0.97 ? "rgba(170,172,178,0.5)" : shade > 0.5 ? "rgba(95,98,106,0.35)" : "rgba(10,10,12,0.4)";
    const angle = random() * Math.PI;
    const length = 1 + random() * 3;
    ctx.fillRect(x, y, Math.cos(angle) * length + 1, Math.sin(angle) * length + 1);
  }
  addPixelNoise(ctx, size, 26, random);
  const map = toTexture(element, renderer);

  // Bump: fine fibre noise only.
  const bump = canvas(256, 256);
  const bumpImage = bump.ctx.createImageData(256, 256);
  for (let i = 0; i < bumpImage.data.length; i += 4) {
    const v = 110 + random() * 120;
    bumpImage.data[i] = v;
    bumpImage.data[i + 1] = v;
    bumpImage.data[i + 2] = v;
    bumpImage.data[i + 3] = 255;
  }
  bump.ctx.putImageData(bumpImage, 0, 0);
  const bumpMap = toTexture(bump.element, renderer, false);
  return { map, bumpMap };
}

/** Wooden floor texture tile size (the photo texture covers 1.7 m). */
const FLOOR_TILE = 1.7;
function makeFloorTexture(renderer: THREE.WebGLRenderer) {
  const size = 1024;
  const random = seededRandom(21);
  const { element, ctx } = canvas(size, size);
  const stripPx = size / (FLOOR_TILE / 0.065); // 65 mm strips
  for (let row = 0; row * stripPx < size; row += 1) {
    let x = -random() * 400;
    while (x < size) {
      const length = 280 + random() * 520;
      const hue = 30 + random() * 8;
      const light = 58 + random() * 12;
      ctx.fillStyle = `hsl(${hue}, ${48 + random() * 12}%, ${light}%)`;
      ctx.fillRect(x, row * stripPx, length, stripPx);
      // Grain.
      for (let g = 0; g < 14; g += 1) {
        ctx.fillStyle = `rgba(120,70,20,${0.04 + random() * 0.08})`;
        const gy = row * stripPx + random() * stripPx;
        ctx.fillRect(x, gy, length, 0.6 + random() * 1.2);
      }
      // End joint.
      ctx.fillStyle = "rgba(70,40,10,0.35)";
      ctx.fillRect(x, row * stripPx, 1.5, stripPx);
      x += length;
    }
    ctx.fillStyle = "rgba(70,40,10,0.25)";
    ctx.fillRect(0, row * stripPx, size, 1);
  }
  addPixelNoise(ctx, size, 10, random);
  return toTexture(element, renderer);
}

function makeCheckerTexture() {
  const { element, ctx } = canvas(64, 16);
  for (let x = 0; x < 8; x += 1) {
    for (let y = 0; y < 2; y += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "#f4f4f4" : "#111111";
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
  }
  const texture = new THREE.CanvasTexture(element);
  texture.wrapS = THREE.RepeatWrapping;
  texture.magFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Loads a tiling texture from /public. */
function loadTexture(renderer: THREE.WebGLRenderer, keep: Keep, path: string, colour: boolean) {
  return new Promise<THREE.Texture>((resolve, reject) =>
    new THREE.TextureLoader().load(
      path,
      (texture) => {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        if (colour) texture.colorSpace = THREE.SRGBColorSpace;
        resolve(keep(texture));
      },
      undefined,
      reject
    )
  );
}

/**
 * Material settings for things painted or stuck flat onto a surface (lines,
 * tape, start line): pulled towards the camera in the depth test so they
 * never flicker against the surface underneath.
 */
const DECAL = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 } as const;

/** Barrier beam cross-section (m): square foam wrapped in tape. */
const BEAM_W = 0.064;
const BEAM_H = 0.05;
const BEAM_CORNER = 0.008;
/**
 * The perimeter: 100 mm square white downpipe in 4 m lengths, joined at the
 * corners by wooden L-pieces that push into it.
 */
const PIPE = 0.1;
const PIPE_LENGTH = 4;
const PIPE_CORNER = 0.011;
const PIPE_WOOD = 0.092;
/** The tape texture covers once round the beam and 0.3 m along it. */
const TAPE_TILE = 0.3;
/** How high a flexible barrier's strip stands. */
const HOSE_H = STRIP_HEIGHT;
/**
 * A curve: two flat strips of flexible PVC on edge, one each side of a wooden
 * dowel at each end, which slides into the next piece and is taped there.
 */
const STRIP_OUT = 0.03; // from the middle to a strip's outside
const STRIP_THICK = 0.003;
const STRIP_H = 0.047;
const DOWEL_H = 0.044;
const DOWEL_LONG = 0.07;
const CURVE_TAPE = 0.045; // how far the tape reaches, each way from the join

/**
 * The barrier pieces cut to fit inside the perimeter: one that reaches the
 * track's edge stops against the downpipe (just inside it, so a slanted end
 * leaves no gap) instead of coming out of the other side.
 */
function fitted(pipes: BuiltTrack["pipes"], trackLength: number, trackWidth: number) {
  const out: BuiltTrack["pipes"] = [];
  const low = PIPE / 2;
  for (const pipe of pipes) {
    const { a } = pipe;
    const d = { x: pipe.b.x - a.x, y: pipe.b.y - a.y };
    let from = 0;
    let to = 1;
    for (const [at, step, high] of [[a.x, d.x, trackLength - low], [a.y, d.y, trackWidth - low]]) {
      if (Math.abs(step) < 1e-9) {
        if (at < low || at > high) to = -1;
        continue;
      }
      const t0 = (low - at) / step;
      const t1 = (high - at) / step;
      from = Math.max(from, Math.min(t0, t1));
      to = Math.min(to, Math.max(t0, t1));
    }
    if (to <= from) continue;
    const cut = { ...pipe };
    if (from > 0) cut.a = { x: a.x + d.x * from, y: a.y + d.y * from };
    if (to < 1) {
      cut.b = { x: a.x + d.x * to, y: a.y + d.y * to };
      cut.oval = false; // (its loop would be past the downpipe)
    }
    out.push(cut);
  }
  return out;
}

/** The lengths of downpipe along a side this long: 4 m ones, then what's left, between the corners. */
function pipeLengths(side: number) {
  const out: number[] = [];
  let left = side - 2 * PIPE;
  for (; left > PIPE_LENGTH + 0.005; left -= PIPE_LENGTH) out.push(PIPE_LENGTH);
  if (left > 0.005) out.push(left);
  return out;
}

/** A beam's cross-section: [across, up], once round it. */
function beamSection(wide: number, high: number, corner: number) {
  // Cross-section in (z, y), anticlockwise, rounded corners.
  const section: Array<[number, number]> = [];
  const hw = wide / 2;
  const corners: Array<[number, number, number]> = [
    [hw - corner, corner, -Math.PI / 2],
    [hw - corner, high - corner, 0],
    [-hw + corner, high - corner, Math.PI / 2],
    [-hw + corner, corner, Math.PI],
  ];
  for (const [cz, cy, start] of corners) {
    for (let i = 0; i <= 4; i += 1) {
      const a = start + (i / 4) * (Math.PI / 2);
      section.push([cz + Math.cos(a) * corner, cy + Math.sin(a) * corner]);
    }
  }
  section.push(section[0]);
  return section;
}

/**
 * The curves among the pipes, each as the points along it. (One that runs
 * off the track's edge and back is more than one.)
 */
function curvesOf(pipes: BuiltTrack["pipes"], key: "curve" | "flex" = "curve") {
  const out: Array<Array<{ x: number; y: number }>> = [];
  let number = -1;
  for (const { a, b, [key]: curve } of pipes) {
    if (curve === undefined || Math.hypot(b.x - a.x, b.y - a.y) < 0.001) continue;
    const last = out[out.length - 1]?.at(-1);
    if (curve !== number || !last || Math.hypot(last.x - a.x, last.y - a.y) > 0.001) {
      out.push([a]);
      number = curve;
    }
    out[out.length - 1].push(b);
  }
  return out;
}

/** The way from one point to another, as a unit vector. */
function heading(a: { x: number; y: number }, b: { x: number; y: number }) {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

type Spot = { x: number; y: number };
type Soup = { positions: number[]; normals: number[]; uvs: number[]; indices: number[] };

/** The first `inside` metres of a line, begun `outside` metres before it. */
function endOf(points: Spot[], out: Spot, outside: number, inside: number) {
  const line: Spot[] = [];
  if (outside > 0) line.push({ x: points[0].x + out.x * outside, y: points[0].y + out.y * outside });
  line.push(points[0]);
  let left = inside;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const step = Math.hypot(b.x - a.x, b.y - a.y);
    if (step >= left) {
      line.push({ x: a.x + ((b.x - a.x) * left) / step, y: a.y + ((b.y - a.y) * left) / step });
      break;
    }
    line.push(b);
    left -= step;
  }
  return line;
}

/**
 * Which way is across a line at each of its points: mitred, so what's drawn
 * along it is as wide between the points as at its ends.
 */
function acrossOf(points: Spot[]) {
  return points.map((p, k) => {
    const before = k > 0 ? heading(points[k - 1], p) : heading(p, points[1]);
    const after = k < points.length - 1 ? heading(p, points[k + 1]) : before;
    const u = heading({ x: 0, y: 0 }, { x: before.x + after.x, y: before.y + after.y });
    const wide = Math.max(u.x * before.x + u.y * before.y, 0.5);
    return { x: -u.y / wide, y: u.x / wide };
  });
}

/** Adds the two strips of a curve. */
function addStrips({ positions, normals, indices }: Soup, points: Spot[]) {
  const across = acrossOf(points);
  const last = points.length - 1;
  const put = (k: number, z: number, y: number, normal: [number, number, number]) => {
    positions.push(points[k].x + across[k].x * z, y, points[k].y + across[k].y * z);
    normals.push(...normal);
  };
  for (const side of [1, -1]) {
    const hi = side > 0 ? STRIP_OUT : STRIP_THICK - STRIP_OUT;
    const lo = hi - STRIP_THICK;
    // Its faces, each from one edge to another: [across, up] and which way it looks.
    for (const [z0, y0, z1, y1, way] of [
      [hi, 0, hi, STRIP_H, 1],
      [hi, STRIP_H, lo, STRIP_H, 0],
      [lo, STRIP_H, lo, 0, -1],
    ]) {
      const base = positions.length / 3;
      points.forEach((_, k) => {
        const a = heading({ x: 0, y: 0 }, across[k]);
        const normal: [number, number, number] = way === 0 ? [0, 1, 0] : [a.x * way, 0, a.y * way];
        put(k, z0, y0, normal);
        put(k, z1, y1, normal);
        const p = base + k * 2;
        if (k < last) indices.push(p, p + 2, p + 1, p + 1, p + 2, p + 3);
      });
    }
    for (const k of [0, last]) {
      const base = positions.length / 3;
      const way = k === 0 ? -1 : 1;
      const normal: [number, number, number] = [across[k].y * way, 0, -across[k].x * way];
      for (const [z, y] of [[hi, 0], [hi, STRIP_H], [lo, STRIP_H], [lo, 0]]) put(k, z, y, normal);
      for (const v of k === 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) indices.push(base + v);
    }
  }
}

/**
 * The flexible barriers, from the Rug Racers' photos: the low rubber strip that
 * covers cables, flat underneath with sloping sides, in red and white bands. The
 * grey tape that holds it down sticks out from under it (the game's _build_hoses).
 */
function addHoses(keep: Keep, hall: THREE.Group, runs: Spot[][]) {
  if (runs.length === 0) return;
  const hose: Soup = { positions: [], normals: [], uvs: [], indices: [] };
  const section = [[0.5, 0], [0.5, 0.15], [0.25, 0.92], [0.2, 1], [-0.2, 1], [-0.25, 0.92], [-0.5, 0.15], [-0.5, 0], [0.5, 0]].map(([x, y]): [number, number] => [x * FLEX_WIDE, y * HOSE_H]);
  const skirts: FloorLine[] = [];
  for (const points of runs) {
    sweep(hose, points, FLEX_WIDE, HOSE_H, 0, section);
    const steps = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
    const total = steps.reduce((sum, s) => sum + s, 0);
    // Tape near both ends and about every 70 cm.
    const gaps = Math.max(1, Math.round(total / 0.7));
    for (let k = 0; k <= gaps; k += 1) {
      let at = Math.min(Math.max(total - 0.09, 0.09), Math.max(0.09, (total * k) / gaps));
      let i = 0;
      while (i < steps.length - 1 && at > steps[i]) at -= steps[i++];
      const u = heading(points[i], points[i + 1]);
      const far = Math.min(at, steps[i]);
      const mid = { x: points[i].x + u.x * far, y: points[i].y + u.y * far };
      skirts.push([[mid.x - u.x * 0.055, mid.y - u.y * 0.055], [mid.x + u.x * 0.055, mid.y + u.y * 0.055], FLEX_WIDE + 0.05, 0x5c5f64]);
    }
  }
  // Its bands, 15 cm each: half of TAPE_TILE.
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 64;
  const paint = canvas.getContext("2d")!;
  paint.fillStyle = "#eeece6";
  paint.fillRect(0, 0, 4, 32);
  paint.fillStyle = "#c41f22"; // (a canvas is the other way up)
  paint.fillRect(0, 32, 4, 32);
  const skin = keep(new THREE.CanvasTexture(canvas));
  skin.colorSpace = THREE.SRGBColorSpace;
  skin.wrapS = THREE.RepeatWrapping;
  skin.wrapT = THREE.RepeatWrapping;
  skin.anisotropy = 8;
  const mesh = new THREE.Mesh(keep(soupGeometry(hose)), keep(new THREE.MeshStandardMaterial({ map: skin, roughness: 0.45 })));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  hall.add(mesh);
  linesOnFloor(keep, hall, skirts, 0.0022, 0.6);
}

/** Adds a beam like beamGeometry's, bent along a line of points on the floor. */
function sweep({ positions, uvs, indices }: Soup, points: Spot[], wide: number, high: number, corner: number, section = beamSection(wide, high, corner)) {
  const n = section.length;
  const base = positions.length / 3;
  const along: number[] = [0];
  for (let i = 1; i < n; i += 1) along.push(along[i - 1] + Math.hypot(section[i][0] - section[i - 1][0], section[i][1] - section[i - 1][1]));
  const perimeter = along[n - 1];
  const across = acrossOf(points);
  let far = 0;
  points.forEach((p, k) => {
    if (k > 0) far += Math.hypot(p.x - points[k - 1].x, p.y - points[k - 1].y);
    section.forEach(([z, y], i) => {
      positions.push(p.x + across[k].x * z, y, p.y + across[k].y * z);
      uvs.push(along[i] / perimeter, far / TAPE_TILE);
    });
  });
  for (let k = 0; k < points.length - 1; k += 1) {
    for (let i = 0; i < n - 1; i += 1) {
      const p = base + k * n + i;
      indices.push(p, p + n, p + 1, p + 1, p + n, p + n + 1);
    }
  }
  for (const k of [0, points.length - 1]) {
    const start = positions.length / 3;
    positions.push(points[k].x, high / 2, points[k].y);
    uvs.push(0.5, 0);
    section.forEach(([z, y]) => {
      positions.push(points[k].x + across[k].x * z, y, points[k].y + across[k].y * z);
      uvs.push(0.5 + z / BEAM_W, y / TAPE_TILE);
    });
    for (let i = 0; i < n - 1; i += 1) {
      if (k === 0) indices.push(start, start + 1 + i, start + 2 + i);
      else indices.push(start, start + 2 + i, start + 1 + i);
    }
  }
}

function soupGeometry({ positions, normals, uvs, indices }: Soup) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  if (uvs.length > 0) geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  if (normals.length > 0) geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  else geometry.computeVertexNormals();
  return geometry;
}

/**
 * A square beam with rounded edges, lying along x, standing on y = 0. Its
 * texture goes once round it and covers `tile` metres along it.
 */
function beamGeometry(length: number, wide = BEAM_W, high = BEAM_H, corner = BEAM_CORNER, tile = TAPE_TILE, shift = 0) {
  const section = beamSection(wide, high, corner);
  const along: number[] = [0];
  for (let i = 1; i < section.length; i += 1) {
    along.push(along[i - 1] + Math.hypot(section[i][0] - section[i - 1][0], section[i][1] - section[i - 1][1]));
  }
  const perimeter = along[along.length - 1];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const end of [-1, 1]) {
    const x = (end * length) / 2;
    section.forEach(([z, y], i) => {
      positions.push(x, y, z);
      uvs.push(along[i] / perimeter, shift + x / tile);
    });
  }
  const n = section.length;
  // Wound so the faces point outwards (inward-facing sides showed the beam's
  // base, which then fought with the carpet and flickered).
  for (let i = 0; i < n - 1; i += 1) indices.push(i, n + i, i + 1, i + 1, n + i, n + i + 1);
  // End caps.
  for (const [end, flip] of [[-1, true], [1, false]] as Array<[number, boolean]>) {
    const start = positions.length / 3;
    const x = (end * length) / 2;
    positions.push(x, high / 2, 0);
    uvs.push(0.5, shift + x / tile);
    section.forEach(([z, y]) => {
      positions.push(x, y, z);
      uvs.push(0.5 + z / wide, shift + (x + y) / tile);
    });
    for (let i = 0; i < n - 1; i += 1) {
      if (flip) indices.push(start, start + 1 + i, start + 2 + i);
      else indices.push(start, start + 2 + i, start + 1 + i);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Scales a geometry's UVs so a shared tiling texture keeps a fixed real-world size. */
function scaleUv(geometry: THREE.BufferGeometry, su: number, sv: number) {
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
  return geometry;
}

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

/**
 * One crash mat, its middle at the origin, MAT_LONG along x: a foam block in a
 * vinyl cover, round at the edges, slightly plump and a bit creased.
 */
function makeCrashMat() {
  const h = [MAT_LONG / 2, MAT_HIGH / 2, MAT_THICK / 2];
  const r = 0.035;
  const steps = (half: number) => {
    const flat = half - r;
    const n = Math.max(2, Math.floor(flat / 0.04));
    return [
      ...[0, 0.3, 0.65].map((f) => -half + r * f),
      ...Array.from({ length: n + 1 }, (_, i) => -flat + (2 * flat * i) / n),
      ...[0.65, 0.3, 0].map((f) => half - r * f),
    ];
  };
  const out: number[] = [];
  for (let axis = 0; axis < 3; axis += 1) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
    const [us, vs] = [steps(h[u]), steps(h[v])];
    for (const way of [1, -1]) {
      const point = (i: number, j: number) => {
        const p = [0, 0, 0];
        p[axis] = h[axis] * way;
        p[u] = us[i];
        p[v] = vs[j];
        const core = p.map((c, k) => Math.max(-(h[k] - r), Math.min(h[k] - r, c)));
        const off = p.map((c, k) => c - core[k]);
        const far = Math.hypot(...off);
        const [x, y, z] = core.map((c, k) => c + (off[k] / far) * r);
        const crease = Math.sin(x * 9 + y * 5 + Math.sin(y * 7) * 1.3) + 0.6 * Math.sin(x * 4 - y * 11 + 1);
        const plump = Math.max(0, (1 - (x / h[0]) ** 2) * (1 - (y / h[1]) ** 2));
        return [x, y, z + (z / h[2]) * plump * (0.012 + 0.008 * crease)];
      };
      for (let i = 0; i < us.length - 1; i += 1) {
        for (let j = 0; j < vs.length - 1; j += 1) {
          const q = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)];
          for (const k of way > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) out.push(...q[k]);
        }
      }
    }
  }
  const soup = new THREE.BufferGeometry();
  soup.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  const geometry = mergeVertices(soup, 1e-4);
  geometry.computeVertexNormals();
  soup.dispose();
  return geometry;
}

function box(
  keep: Keep,
  parent: THREE.Object3D,
  material: THREE.Material,
  size: [number, number, number],
  position: [number, number, number],
  options: { cast?: boolean; receive?: boolean; rotationY?: number } = {}
) {
  const mesh = new THREE.Mesh(keep(new THREE.BoxGeometry(...size)), material);
  mesh.position.set(...position);
  if (options.rotationY) mesh.rotation.y = options.rotationY;
  mesh.castShadow = options.cast ?? false;
  mesh.receiveShadow = options.receive ?? false;
  parent.add(mesh);
  return mesh;
}

/** A tube between two points. */
function tube(
  keep: Keep,
  parent: THREE.Object3D,
  material: THREE.Material,
  radius: number,
  a: THREE.Vector3,
  b: THREE.Vector3,
  cast = false
) {
  const direction = new THREE.Vector3().subVectors(b, a);
  const length = direction.length();
  const mesh = new THREE.Mesh(keep(new THREE.CylinderGeometry(radius, radius, length, 10)), material);
  mesh.position.copy(a).addScaledVector(direction, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = cast;
  parent.add(mesh);
  return mesh;
}

export type HallBounds = { minX: number; maxX: number; minZ: number; maxZ: number; height: number };

/* ------------------------------------------------------------------ */
/* The venue                                                           */
/* ------------------------------------------------------------------ */

export function buildEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  track: BuiltTrack,
  trackLength: number,
  trackWidth: number,
  rostrumSide: RostrumSide,
  ownMargins: HallMargins | null = null,
  pitTables: PitTable[] = [],
  /** Height of the rostrum deck above the floor (metres). */
  rostrumHeight = ROSTRUM_STANDARD,
  hallKind: HallKind = "",
  /** The rostrum is across the hall from where the club has it. */
  hallTurned = false
) {
  const fod = hallKind === "fod";
  const holbeach = hallKind === "holbeach";
  const rug = hallKind === "rugracers";
  const ews = hallKind === "ews";
  const kettering = hallKind === "kettering";
  const umcc = hallKind === "umcc";
  const crewe = hallKind === "crewe";
  const stoke = hallKind === "stoke";
  const stAustell = hallKind === "staustell";
  const disposables: Array<{ dispose: () => void }> = [];
  const keep: Keep = (item) => {
    disposables.push(item);
    return item;
  };
  const random = seededRandom(99);
  const trackMargins = marginsWithMats(ownMargins, track.matsSide);
  const placement = rostrumPlacement(rostrumSide, trackLength, trackWidth, trackMargins, pitTables, hallKind);
  const ownTables = placedTables(pitTables, trackMargins, rostrumSide, trackLength, trackWidth).filter((t) => !underRostrum(t, placement, STEPS_RUN));

  // Hall size: the track plus the gap on each side. A track with no gaps of
  // its own gets a hall with room for all of the club's doors and so on.
  const margins = effectiveMargins(trackMargins, rostrumSide);
  const wallAt = (side: HallSide) => margins[side].gap + WALL_DEPTH;
  const bounds: HallBounds = {
    minX: -wallAt("left"),
    maxX: trackLength + wallAt("right"),
    minZ: -wallAt("top"),
    maxZ: trackWidth + wallAt("bottom"),
    height: 0,
  };
  // Extra length goes on the far side from the rostrum, extra width on both.
  const alongX = rostrumSide === "left" || rostrumSide === "right";
  const least = MIN_HALL + 2 * WALL_DEPTH;
  const [leastLength, leastWidth] = trackMargins ? [least, least] : [MIN_LENGTH, MIN_WIDTH];
  const shortX = Math.max(0, (alongX ? leastLength : leastWidth) - (bounds.maxX - bounds.minX));
  const shortZ = Math.max(0, (alongX ? leastWidth : leastLength) - (bounds.maxZ - bounds.minZ));
  const toMinX = { right: 1, left: 0, top: 0.5, bottom: 0.5 }[rostrumSide];
  const toMinZ = { bottom: 1, top: 0, left: 0.5, right: 0.5 }[rostrumSide];
  bounds.minX -= shortX * toMinX;
  bounds.maxX += shortX * (1 - toMinX);
  bounds.minZ -= shortZ * toMinZ;
  bounds.maxZ += shortZ * (1 - toMinZ);
  const hallW = bounds.maxX - bounds.minX;
  const hallD = bounds.maxZ - bounds.minZ;
  bounds.height = ridgeHeight(alongX ? hallD : hallW, alongX ? hallW : hallD, hallKind);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const hall = new THREE.Group();
  scene.add(hall);

  // Wooden sports floor: photo textures (Poly Haven "Wood Floor", CC0), with
  // the generated floor shown until they've loaded.
  const floorMaterial = keep(
    new THREE.MeshStandardMaterial({ map: keep(makeFloorTexture(renderer)), roughness: 0.32, metalness: 0 })
  );
  const loader = new THREE.TextureLoader();
  /** Every picture that's on its way, for `picturesReady`. */
  const pictures: Array<Promise<unknown>> = [];
  const picture = (path: string, colour: boolean) => {
    const loading = loadTexture(renderer, keep, path, colour);
    pictures.push(loading);
    return loading;
  };
  const photo = (file: string, colour: boolean) =>
    new Promise<THREE.Texture>((resolve, reject) =>
      loader.load(
        `/textures/wood_floor/${file}`,
        (texture) => {
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.RepeatWrapping;
          texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
          if (colour) texture.colorSpace = THREE.SRGBColorSpace;
          resolve(keep(texture));
        },
        undefined,
        reject
      )
    );
  const floorPhotos = fod || ews || umcc || crewe ? Promise.reject<THREE.Texture[]>(new Error("no wood here")) : Promise.all([
    photo("wood_floor_diff_2k.webp", true),
    photo("wood_floor_nor_gl_2k.webp", false),
    photo("wood_floor_arm_2k.webp", false),
  ]);
  if (!fod && !ews && !umcc && !crewe) pictures.push(floorPhotos);
  void floorPhotos
    .then(([diffuse, normal, arm]) => {
      floorMaterial.map = diffuse;
      floorMaterial.normalMap = normal;
      floorMaterial.normalScale.set(0.6, 0.6);
      // Varnished: the texture's roughness (green channel), scaled down.
      floorMaterial.roughnessMap = arm;
      floorMaterial.roughness = 0.55;
      if (holbeach) floorMaterial.color.setRGB(1, 0.78, 0.46); // golden, not pale
      else if (kettering) floorMaterial.color.setRGB(1.75, 1.7, 1.25); // golden maple
      else if (stoke) floorMaterial.color.setRGB(2.1, 2.55, 3.1); // pale maple
      else if (stAustell) floorMaterial.color.setRGB(1.67, 1.62, 1.4); // tan
      else if (rug) floorMaterial.color.setRGB(2.1, 2.7, 3.6); // paler and greyer
      else floorMaterial.color.set(0xfff4e6);
      floorMaterial.needsUpdate = true;
    })
    .catch(() => undefined);
  const floor = new THREE.Mesh(
    keep(scaleUv(new THREE.PlaneGeometry(hallW, hallD), hallW / FLOOR_TILE, hallD / FLOOR_TILE)),
    floorMaterial
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, -0.003, cz);
  floor.receiveShadow = true;
  hall.add(floor);

  // The race carpet ends at the track's edge, under the downpipe: the gaps to
  // the walls are bare floor.
  const carpetW = trackLength;
  const carpetD = trackWidth;

  /** How far the clubs' that carries on past the track to the walls does (left, right, top, bottom): not on the drivers' side, or anywhere the wall's far off. */
  const pastTrack = () =>
    (["left", "right", "top", "bottom"] as const).map((side) => (side !== rostrumSide && margins[side].gap <= 0.7 ? margins[side].gap + WALL_DEPTH : 0));

  // Court markings on the wood, only the parts outside the carpet: they are
  // pulled towards the camera, so they would show through it.
  const lineMaterials = [
    keep(new THREE.MeshStandardMaterial({ color: 0xf5f5f0, roughness: 0.4, ...DECAL })),
    keep(new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4, ...DECAL })),
    keep(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, ...DECAL })),
  ];
  const courtRect = (inset: number, material: THREE.Material, y: number) => {
    const x0 = bounds.minX + inset;
    const x1 = bounds.maxX - inset;
    const z0 = bounds.minZ + inset;
    const z1 = bounds.maxZ - inset;
    const w = 0.05;
    const add = (sx: number, sz: number, px: number, pz: number) => {
      const line = new THREE.Mesh(keep(new THREE.PlaneGeometry(sx, sz)), material);
      line.rotation.x = -Math.PI / 2;
      line.position.set(px, y, pz);
      line.receiveShadow = true;
      hall.add(line);
    };
    // A line from a to b, less what the carpet (from..to) covers of it.
    const pieces = (a: number, b: number, crosses: boolean, from: number, to: number) =>
      (crosses
        ? [
            [a, Math.min(b, from)],
            [Math.max(a, to), b],
          ]
        : [[a, b]]
      ).filter(([p, q]) => q > p);
    for (const z of [z0, z1])
      for (const [p, q] of pieces(x0, x1, z > 0 && z < carpetD, 0, carpetW))
        add(q - p, w, (p + q) / 2, z);
    for (const x of [x0, x1])
      for (const [p, q] of pieces(z0, z1, x > 0 && x < carpetW, 0, carpetD))
        add(w, q - p, x, (p + q) / 2);
  };
  if (!fod && !rug && !ews && !kettering && !umcc && !crewe && !stoke && !stAustell) {
    courtRect(0.9, lineMaterials[0], -0.002);
    if (!holbeach) courtRect(1.6, lineMaterials[1], -0.0021);
    if (!holbeach) courtRect(2.2, lineMaterials[2], -0.0022);
  }

  // The club's hall round it: walls, roof and everything on them. Too close
  // behind the drivers, the hoop is folded up out of their way.
  const behind = wallAt(rostrumSide) - 0.665 - Math.min(1.3, margins[rostrumSide].gap - 0.685);
  /** Which side of the track each wall is on. */
  const hallFrom = hallTurned ? OPPOSITE[rostrumSide] : rostrumSide; // (the side the hall itself faces from)
  const wallSides = {
    a: OPPOSITE[hallFrom],
    b: RIGHT_OF[hallFrom],
    c: hallFrom,
    d: OPPOSITE[RIGHT_OF[hallFrom]],
  };
  const gapAt = (wall: keyof typeof wallSides) => margins[wallSides[wall]].gap;
  const club = buildClubHall(hall, keep, {
    kind: hallKind,
    tables: ownTables.map((t) => new THREE.Vector3(t.x, 0, t.y)),
    stage: { x: placement.x, z: placement.y, long: placement.span, high: rostrumHeight },
    gaps: { a: gapAt("a"), b: gapAt("b"), c: gapAt("c"), d: gapAt("d") },
    picture,
    bounds,
    facing: placement.facing + (hallTurned ? Math.PI : 0),
    hoopFolded: behind < 1.3,
    track,
    trackLength,
    trackWidth,
    random: seededRandom(12),
    anisotropy: renderer.capabilities.getMaxAnisotropy(),
  });
  if (fod) floor.material = keep(barnFloor(club.noise, club.bare));
  if (ews) {
    // Painted green, with grey carpet down in the pits and beside the track.
    const { patches, lines } = ewsPitCarpet(rostrumSide, bounds, trackLength, trackWidth);
    floor.material = keep(barnFloor(club.noise, patches, { carpet: [0.036, 0.162, 0.023], bare: [0.15, 0.147, 0.136] }));
    if (lines.length > 0) linesOnFloor(keep, hall, lines, -0.0015, 0.7);
  }
  if (kettering) {
    const ahead: [number, number] = [Math.round(Math.cos(placement.facing)), Math.round(Math.sin(placement.facing))];
    const lines = ketteringCourts(bounds, ahead, trackLength, trackWidth);
    if (lines.length > 0) linesOnFloor(keep, hall, lines, -0.002, 0.4);
    // The floor goes on past the front of the store, to the doors in the end wall.
    const [w, d] = ahead[0] === 0 ? [KETTERING_STORE, hallD] : [hallW, KETTERING_STORE];
    const more = new THREE.Mesh(keep(scaleUv(new THREE.PlaneGeometry(w, d), w / FLOOR_TILE, d / FLOOR_TILE)), floorMaterial);
    more.rotation.x = -Math.PI / 2;
    more.position.set(cx - (ahead[1] * (hallW + KETTERING_STORE)) / 2, -0.003, cz + (ahead[0] * (hallD + KETTERING_STORE)) / 2);
    more.receiveShadow = true;
    hall.add(more);
  }
  if (crewe) {
    floorMaterial.map = null; // smooth vinyl
    floorMaterial.color.setRGB(...CREWE_FLOOR);
    floorMaterial.roughness = 0.42;
    const ahead: [number, number] = [Math.round(Math.cos(placement.facing)), Math.round(Math.sin(placement.facing))];
    linesOnFloor(keep, hall, creweLines(bounds, ahead, [0, 0, carpetW, carpetD]), -0.002, 0.4);
  }
  if (stoke) {
    const ahead: [number, number] = [Math.round(Math.cos(placement.facing)), Math.round(Math.sin(placement.facing))];
    linesOnFloor(keep, hall, stokeLines(bounds, ahead, [0, 0, carpetW, carpetD]), -0.002, 0.4);
  }
  if (stAustell) {
    const ahead: [number, number] = [Math.round(Math.cos(placement.facing)), Math.round(Math.sin(placement.facing))];
    linesOnFloor(keep, hall, stAustellLines(bounds, ahead, [0, 0, carpetW, carpetD]), -0.002, 0.4);
  }
  if (umcc) {
    floorMaterial.map = null; // vinyl, all one colour
    floorMaterial.color.setRGB(...UMCC_FLOOR);
    floorMaterial.roughness = 0.42;
    const ahead: [number, number] = [Math.round(Math.cos(placement.facing)), Math.round(Math.sin(placement.facing))];
    const [l, r, t, b] = pastTrack();
    linesOnFloor(keep, hall, umccLines(bounds, ahead, [-l, -t, carpetW + r, carpetD + b]), -0.002, 0.45);
  }
  /** Puts something where this is in a wall's own frame. */
  const stand = (object: THREE.Object3D, wall: keyof typeof wallSides, place: THREE.Matrix4) =>
    club.walls[wall].clone().multiply(place).decompose(object.position, object.quaternion, object.scale);

  /** The stretches of a wall with any of the tables placed one at a time within reach of it. */
  const onWall = (wall: keyof typeof wallSides, reach: number) => {
    const inverse = club.walls[wall].clone().invert();
    return ownTables.flatMap((t): Array<[number, number]> => {
      const h = tableHalf(t);
      const a = new THREE.Vector3(t.x - h.x, 0, t.y - h.y).applyMatrix4(inverse);
      const b = new THREE.Vector3(t.x + h.x, 0, t.y + h.y).applyMatrix4(inverse);
      return Math.min(a.z, b.z) < reach ? [[Math.min(a.x, b.x) - 0.1, Math.max(a.x, b.x) + 0.1]] : [];
    });
  };

  // The two crash mats, side by side at the end of the straight.
  const mats = track.mats;
  const matsWall = (["a", "b", "c", "d"] as const).find((wall) => wallSides[wall] === track.matsSide)!;
  const matsZone: Array<[number, number]> = [];
  if (mats) {
    const level = mats.side === "top" || mats.side === "bottom";
    const u = new THREE.Vector3(level ? mats.at : 0, 0, level ? 0 : mats.at).applyMatrix4(club.walls[matsWall].clone().invert()).x;
    const half = (mats.count * MAT_LONG + (mats.count - 1) * MAT_SPARE) / 2;
    matsZone.push([u - half - 0.1, u + half + 0.1]);
    const vinyl = keep(new THREE.MeshStandardMaterial({ color: 0x1b4a9c, roughness: 0.36 }));
    const trim = keep(new THREE.MeshStandardMaterial({ color: 0x102a5c, roughness: 0.5 }));
    const shape = keep(makeCrashMat());
    const [h, t] = [MAT_HIGH / 2, MAT_THICK / 2];
    for (let i = 0; i < mats.count; i += 1) {
      // Their top back edges rest on the columns; the foam gives on the floor.
      const group = new THREE.Group();
      stand(
        group,
        matsWall,
        new THREE.Matrix4()
          .makeRotationX(-MAT_LEAN)
          .setPosition(
            u - half + MAT_LONG / 2 + i * (MAT_LONG + MAT_SPARE),
            h * Math.cos(MAT_LEAN) + t * Math.sin(MAT_LEAN) - 0.008,
            WALL_DEPTH + h * Math.sin(MAT_LEAN) + t * Math.cos(MAT_LEAN)
          )
      );
      hall.add(group);
      const mat = new THREE.Mesh(shape, vinyl);
      mat.castShadow = true;
      mat.receiveShadow = true;
      group.add(mat);
      // The cover's seams, round the edges of both faces, and its handles.
      const [x, y] = [MAT_LONG / 2 - 0.006, h - 0.006];
      for (const z of [t - 0.006, 0.006 - t]) {
        for (const s of [-1, 1]) {
          box(keep, group, trim, [2 * x, 0.012, 0.012], [0, s * y, z]);
          box(keep, group, trim, [0.012, 2 * y, 0.012], [s * x, 0, z]);
        }
      }
      for (const s of [-0.5, 0.5]) box(keep, group, trim, [0.2, 0.012, 0.03], [s, h + 0.004, 0]);
    }
  }

  // Stretches of each side's wall with doors and so on, along the track's x or y.
  const wallClear: Partial<Record<HallSide, Array<[number, number]>>> = {};
  for (const wall of ["a", "b", "c", "d"] as const) {
    const side = wallSides[wall];
    const level = side === "top" || side === "bottom";
    const zones = [...club.keepClear[wall], ...club.noBoards[wall], ...(wall === "d" ? club.whiteboards : [])];
    wallClear[side] = zones.map((zone) => {
      const ends = zone.map((u) => new THREE.Vector3(u, 0, 0).applyMatrix4(club.walls[wall])).map((p) => (level ? p.x : p.z));
      return [Math.min(...ends), Math.max(...ends)];
    });
  }

  // Pit tables along the walls that have them, clear of the doors, the
  // rostrum and each other.
  const tableTop = keep(new THREE.MeshStandardMaterial({ color: 0xe7e7e2, roughness: 0.6 }));
  const tableLeg = keep(new THREE.MeshStandardMaterial({ color: 0x4b5058, roughness: 0.4, metalness: 0.6 }));
  const boxColours = [0xe11d48, 0x111827, 0x2563eb, 0xf59e0b, 0x16a34a, 0x9ca3af].map((c) =>
    keep(new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }))
  );
  const pits = new THREE.Group();
  hall.add(pits);
  const pitSpots: Array<{ wall: keyof typeof wallSides; place: THREE.Matrix4 }> = [];
  const withTables = HALL_SIDES.filter((side) => margins[side].pitTables).length;
  for (const wall of ["a", "b", "c", "d"] as const) {
    if (!margins[wallSides[wall]].pitTables) continue;
    const long = wall === "a" || wall === "c" ? club.width : club.length;
    // The ends stay clear, for the corner numbers, signs and the next wall's.
    const clear: Array<[number, number]> = [
      ...club.keepClear[wall],
      [-1, withTables === 1 ? 1.1 : 1.6],
      [long - (withTables === 1 ? 0.8 : 1.6), long + 1],
    ];
    if (wallSides[wall] === rostrumSide && gapAt(wall) < ROSTRUM_ROOM + TABLE_ROOM) {
      const mid = new THREE.Vector3(placement.x, 0, placement.y).applyMatrix4(club.walls[wall].clone().invert()).x;
      const half = placement.span / 2 + STEPS_ROOM + LANDING; // with its steps, and a way off them
      clear.push([mid - half, mid + half]);
    } else if ((wall === "b" || wall === "d") && !hallTurned) {
      // Beside the rostrum's steps, unless there's room to get off them.
      const off = new THREE.Vector3(placement.x, 0, placement.y).applyMatrix4(club.walls[wall].clone().invert()).z - placement.span / 2 - STEPS_ROOM;
      const deep = gapAt("c") + 0.3;
      if (club.width < 8 || off < 1 + LANDING) clear.push(wall === "b" ? [long - deep, long] : [0, deep]);
    }
    clear.push(...onWall(wall, 1.2));
    if (wall === matsWall) clear.push(...matsZone);
    clear.sort((a, b) => a[0] - b[0]);
    let from = clear[0][1];
    for (const [start, stop] of clear) {
      const room = start - from;
      const tables = room > 1.85 ? Math.max(1, Math.floor(room / 2.2)) : 0;
      for (let i = 0; i < tables; i += 1)
        pitSpots.push({ wall, place: new THREE.Matrix4().makeTranslation(from + (room * (i + 0.5)) / tables, 0, 0.6) });
      from = Math.max(from, stop);
    }
  }
  for (const spot of pitSpots) {
    const pit = new THREE.Group();
    stand(pit, spot.wall, spot.place);
    pits.add(pit);
    box(keep, pit, tableTop, [1.8, 0.04, 0.75], [0, 0.74, 0], { cast: true, receive: true });
    for (const lx of [-0.8, 0.8]) {
      for (const lz of [-0.3, 0.3]) box(keep, pit, tableLeg, [0.035, 0.72, 0.035], [lx, 0.36, lz]);
    }
    // Pit boxes, chargers and a car on a stand.
    for (let k = 0; k < 3; k += 1) {
      const w = 0.25 + random() * 0.3;
      const h = 0.08 + random() * 0.22;
      box(
        keep,
        pit,
        boxColours[Math.floor(random() * boxColours.length)],
        [w, h, 0.3],
        [-0.6 + k * 0.6, 0.76 + h / 2, random() * 0.15 - 0.1],
        { cast: true }
      );
    }
    // Chair.
    box(keep, pit, tableLeg, [0.45, 0.04, 0.45], [0, 0.45, 0.75], { cast: true });
    box(keep, pit, tableLeg, [0.45, 0.45, 0.04], [0, 0.7, 0.98]);
  }

  // Race carpet ----------------------------------------------------------
  const carpetTextures = makeCarpetTextures(renderer);
  keep(carpetTextures.map);
  keep(carpetTextures.bumpMap);
  // Standard (not physical/sheen) material: the carpet fills most of the
  // view, and a cheaper shader helps hold the frame rate in VR.
  const carpetMaterial = keep(
    new THREE.MeshStandardMaterial({
      map: carpetTextures.map,
      bumpMap: carpetTextures.bumpMap,
      bumpScale: 0.6,
      roughness: 0.9,
    })
  );
  const firstRoll = umcc ? UMCC_ROLLS.first! : 0;
  if (hallKind) tapedCarpet(carpetMaterial, club.noise, alongX, { bottom: trackWidth - firstRoll, right: trackLength - firstRoll, top: firstRoll, left: firstRoll }[rostrumSide], holbeach ? HOLBEACH_ROLLS : rug ? RUG_ROLLS : ews ? EWS_ROLLS : kettering ? KETTERING_ROLLS : umcc ? UMCC_ROLLS : crewe || stoke ? CREWE_ROLLS : stAustell ? ST_AUSTELL_ROLLS : FOD_ROLLS);
  const carpet = new THREE.Mesh(
    keep(scaleUv(new THREE.PlaneGeometry(carpetW, carpetD), carpetW / CARPET_TILE, carpetD / CARPET_TILE)),
    carpetMaterial
  );
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(carpetW / 2, 0, carpetD / 2);
  carpet.receiveShadow = true;
  hall.add(carpet);
  if (holbeach || umcc) {
    const [l, r, t, b] = pastTrack();
    for (const [x, z, w, d] of [[-l, -t, l, carpetD + t + b], [carpetW, -t, r, carpetD + t + b], [0, -t, carpetW, t], [0, carpetD, carpetW, b]]) {
      if (w <= 0 || d <= 0) continue;
      const strip = new THREE.Mesh(keep(scaleUv(new THREE.PlaneGeometry(w, d), w / CARPET_TILE, d / CARPET_TILE)), carpetMaterial);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(x + w / 2, 0, z + d / 2);
      strip.receiveShadow = true;
      hall.add(strip);
    }
  }
  void Promise.all([
    picture("/textures/carpet/carpet_diff.jpg", true),
    picture("/textures/carpet/carpet_nor_gl.jpg", false),
  ])
    .then(([colour, normal]) => {
      carpetMaterial.map = colour;
      carpetMaterial.normalMap = normal;
      carpetMaterial.normalScale.set(0.8, 0.8);
      if (holbeach || rug) carpetMaterial.color.setRGB(1.85, 1.92, 2.05); // black
      else if (kettering) carpetMaterial.color.setRGB(4.4, 4.05, 3.75); // dark grey
      else if (umcc) carpetMaterial.color.setRGB(2.25, 2.04, 1.88); // black, a touch warm
      else if (hallKind) carpetMaterial.color.setRGB(2.3, 2.2, 2.12); // black, without the club's touch of blue
      else carpetMaterial.color.setScalar(1.8); // the baked colour is a touch dark
      carpetMaterial.bumpMap = null;
      carpetMaterial.needsUpdate = true;
    })
    .catch(() => undefined);

  // The downpipe perimeter: its outside is along the track's edges, with the
  // lengths on each side stopping short of the corners, where the L-pieces
  // show. The last length on a side is cut to fit (a 19 m side has four and a
  // 2.8 m one).
  const plastic = keep(new THREE.MeshStandardMaterial({ color: 0xe6e6e2, roughness: 0.38 }));
  /** The track's edge at St Austell is black; its barriers are white. */
  const edge = stAustell ? keep(new THREE.MeshStandardMaterial({ color: ST_AUSTELL_PIPE, roughness: 0.38 })) : plastic;
  const wood = keep(new THREE.MeshStandardMaterial({ color: 0xc9a06a, roughness: 0.8 }));
  const joint = keep(new THREE.MeshStandardMaterial({ color: 0x555450, roughness: 0.8 }));
  for (const [material, file] of [[plastic, holbeach ? "pipe_worn" : rug ? "pipe_rug" : ews ? "pipe_ews" : kettering ? "pipe_kettering" : umcc ? "pipe_umcc" : "pipe_diff"], [wood, "pine_diff"]] as const) {
    picture(`/textures/downpipe/${file}.webp`, true)
      .then((map) => {
        material.map = map;
        material.color.set(0xffffff);
        material.needsUpdate = true;
      })
      .catch(() => undefined);
  }
  const half = PIPE / 2;
  const lit = { cast: true, receive: true };
  let pipeCount = 0;
  const pipeSides: Array<[number, number, number, number, number]> = [
    // where it starts (x, z), which way it goes, how long it is
    [0, half, 1, 0, trackLength],
    [trackLength - half, 0, 0, 1, trackWidth],
    [trackLength, trackWidth - half, -1, 0, trackLength],
    [half, trackWidth, 0, -1, trackWidth],
  ];
  for (const [x0, z0, ux, uz, side] of pipeSides) {
    const turn = -Math.atan2(uz, ux);
    const lengths = pipeLengths(side);
    let at = PIPE;
    lengths.forEach((size, i) => {
      // (a hair's gap where two lengths meet, with the joint inside showing)
      const pipe = new THREE.Mesh(keep(beamGeometry(size - 0.003, PIPE, PIPE, PIPE_CORNER, PIPE_LENGTH, pipeCount * 0.37)), edge);
      pipe.position.set(x0 + ux * (at + size / 2), 0, z0 + uz * (at + size / 2));
      pipe.rotation.y = turn;
      pipe.castShadow = true;
      pipe.receiveShadow = true;
      hall.add(pipe);
      pipeCount += 1;
      at += size;
      if (i < lengths.length - 1) box(keep, hall, joint, [0.1, PIPE_WOOD, PIPE_WOOD], [x0 + ux * at, half, z0 + uz * at], { rotationY: turn });
    });
    // The L-piece at this side's start: one arm into this side's pipe and one
    // (from the other arm's face) into the last side's.
    const spare = (PIPE - PIPE_WOOD) / 2;
    const reach = 0.15;
    const a = (spare + reach) / 2;
    box(keep, hall, wood, [reach - spare, PIPE_WOOD, PIPE_WOOD], [x0 + ux * a, half, z0 + uz * a], { ...lit, rotationY: turn });
    const b = (PIPE - spare + reach) / 2 - half;
    box(keep, hall, wood, [reach - PIPE + spare, PIPE_WOOD, PIPE_WOOD], [x0 + ux * half - uz * b, half, z0 + uz * half + ux * b], {
      ...lit,
      rotationY: turn - Math.PI / 2,
    });
  }

  const allPipes = fitted(track.pipes, trackLength, trackWidth);
  const pipes = allPipes.filter((pipe) => pipe.curve === undefined && pipe.flex === undefined);
  const curves = curvesOf(allPipes);
  addHoses(keep, hall, curvesOf(allPipes, "flex"));
  // Masking tape stuck to the floor.
  const taped = (tapes: Spot[][], wide: number, colour: number) => tapes.flatMap((t) => t.slice(1).map((p, i): FloorLine => [[t[i].x, t[i].y], [p.x, p.y], wide, colour]));
  const orange = taped(track.orangeTapes, ORANGE_WIDE, 0xdc3810);
  if (orange.length > 0) linesOnFloor(keep, hall, orange, 0.0016, 0.85);
  const strips = taped(track.tapes, TAPE_WIDE, 0xe6c86a);
  if (strips.length > 0) linesOnFloor(keep, hall, strips, 0.0019, 0.85);
  // Low white straights, and bot dots.
  const lows = track.lows.map(({ a, b }): FloorLine => [[a.x, a.y], [b.x, b.y], LOW_WIDE, 0xeeeeea]);
  if (lows.length > 0) linesOnFloor(keep, hall, lows, LOW_HIGH, 0.45);
  if (track.dots.length > 0) dotsOnFloor(keep, hall, track.dots, DOT_HIGH, 0.9);

  // Barrier pieces: square foam beams wrapped in glass-fibre filament tape,
  // screwed together, with a translucent strap loop ("woggle") on the end
  // of oval pieces.
  const barrierMaterial = keep(new THREE.MeshStandardMaterial({ color: ews ? 0x3a3d44 : 0xdcd9d0, roughness: ews ? 0.36 : 0.75 }));
  if (kettering) {
    // (black, with striped tape along the top)
    barrierMaterial.color.set(0x222326);
    barrierMaterial.roughness = 0.5;
    picture("/textures/tape/tape_kettering.jpg", true)
      .then((map) => {
        barrierMaterial.map = map;
        barrierMaterial.color.set(0xffffff);
        barrierMaterial.needsUpdate = true;
      })
      .catch(() => undefined);
  } else void Promise.all([
    picture("/textures/tape/tape_diff.jpg", true),
    picture("/textures/tape/tape_nor_gl.jpg", false),
  ])
    .then(([colour, normal]) => {
      barrierMaterial.map = colour;
      barrierMaterial.normalMap = normal;
      barrierMaterial.normalScale.set(0.35, 0.35); // fine fibre detail shimmers at a distance if stronger
      if (ews) barrierMaterial.color.set(0x3a3d44); // (theirs are wrapped in black)
      else barrierMaterial.color.setScalar(1.35);
      barrierMaterial.needsUpdate = true;
    })
    .catch(() => undefined);
  const woggleMaterial = keep(
    new THREE.MeshPhysicalMaterial({
      color: 0xf1efe8,
      roughness: 0.45,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    })
  );
  const woggleGeometry = keep(new THREE.CylinderGeometry(1, 1, BEAM_H * 0.9, 48, 1, true));
  const washerMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.35, metalness: 0.8 }));
  const screwMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.4, metalness: 0.6 }));
  const washerGeometry = keep(new THREE.CylinderGeometry(0.009, 0.009, 0.0015, 16));
  const screwGeometry = keep(new THREE.CylinderGeometry(0.0045, 0.005, 0.0025, 12));
  const fixings: THREE.Matrix4[] = [];
  const fixing = new THREE.Object3D();

  // Where piece ends meet, and in which directions the pieces leave.
  const endKey = (p: { x: number; y: number }) => `${Math.round(p.x * 200)},${Math.round(p.y * 200)}`;
  const ends = new Map<string, Array<{ x: number; y: number }>>();
  const addEnd = (p: { x: number; y: number }, dir: { x: number; y: number }) => ends.set(endKey(p), [...(ends.get(endKey(p)) ?? []), dir]);
  for (const points of curves) {
    addEnd(points[0], heading(points[0], points[1]));
    addEnd(points[points.length - 1], heading(points[points.length - 1], points[points.length - 2]));
  }
  for (const pipe of pipes) {
    const len = Math.hypot(pipe.b.x - pipe.a.x, pipe.b.y - pipe.a.y);
    if (len < 0.01) continue;
    const d = { x: (pipe.b.x - pipe.a.x) / len, y: (pipe.b.y - pipe.a.y) / len };
    addEnd(pipe.a, d);
    addEnd(pipe.b, { x: -d.x, y: -d.y });
  }
  /**
   * How far to extend a beam past its end point: enough to close up an
   * angled corner, but not at all where pieces carry on in a straight line
   * (overlapping, coplanar faces there flicker as they fight to be drawn).
   */
  const extension = (p: { x: number; y: number }, outward: { x: number; y: number }) => {
    const others = (ends.get(endKey(p)) ?? []).filter((dir) => Math.abs(dir.x + outward.x) + Math.abs(dir.y + outward.y) > 1e-6);
    if (others.length === 0) return 0;
    const straightOn = others.some((dir) => dir.x * outward.x + dir.y * outward.y > 0.985);
    return straightOn ? 0 : BEAM_W * 0.35;
  };
  let beamIndex = 0;

  for (const pipe of pipes) {
    const dx = pipe.b.x - pipe.a.x;
    const dz = pipe.b.y - pipe.a.y;
    const fullLength = Math.hypot(dx, dz);
    if (fullLength < 0.01) continue;
    const ux = dx / fullLength;
    const uz = dz / fullLength;
    const angle = Math.atan2(dz, dx);
    // Square beams overlap a little at the ends so corners close up; an oval
    // piece's beam stops where its strap loop begins.
    const startExtend = extension(pipe.a, { x: -ux, y: -uz });
    const startX = pipe.a.x - ux * startExtend;
    const startZ = pipe.a.y - uz * startExtend;
    const endTrim = pipe.oval ? OVAL_LOOP_RADIUS * 0.75 : -extension(pipe.b, { x: ux, y: uz });
    const endX = pipe.b.x - ux * endTrim;
    const endZ = pipe.b.y - uz * endTrim;
    const length = Math.hypot(endX - startX, endZ - startZ);

    // (the other clubs' are white pipe, like the edge's)
    const beam = hallKind && !ews && !kettering
      ? new THREE.Mesh(keep(beamGeometry(length, BEAM_W, BEAM_H, BEAM_CORNER, PIPE_LENGTH, beamIndex * 0.37)), plastic)
      : new THREE.Mesh(keep(beamGeometry(length)), barrierMaterial);
    beam.position.set((startX + endX) / 2, 0, (startZ + endZ) / 2);
    beam.rotation.y = -angle;
    // Alternate beams are a fraction of a millimetre bigger, so any faces
    // that still touch never sit exactly on top of each other.
    const grow = beamIndex % 2 === 0 ? 1 : 1.012;
    beam.scale.set(1, grow, grow);
    beamIndex += 1;
    beam.castShadow = true;
    beam.receiveShadow = true;
    hall.add(beam);

    // Screws with washers near each end, where the pieces are joined.
    for (const along of pipe.oval ? [0.09] : [0.09, fullLength - 0.09]) {
      if (along <= 0 || along >= fullLength) continue;
      fixing.position.set(pipe.a.x + ux * along, BEAM_H + 0.0008, pipe.a.y + uz * along);
      fixing.rotation.set(0, 0, 0);
      fixing.updateMatrix();
      fixings.push(fixing.matrix.clone());
    }

    if (pipe.oval) {
      const woggle = new THREE.Mesh(woggleGeometry, woggleMaterial);
      woggle.position.set(pipe.b.x, BEAM_H * 0.45, pipe.b.y);
      woggle.rotation.y = -angle;
      woggle.scale.set(OVAL_LOOP_RADIUS * 1.15, 1, OVAL_LOOP_RADIUS);
      woggle.castShadow = true;
      woggle.renderOrder = 1;
      hall.add(woggle);
    }
  }
  // Every curve's strips, dowels and tape: one mesh of each for all of them.
  if (curves.length > 0) {
    const soup = (): Soup => ({ positions: [], normals: [], uvs: [], indices: [] });
    const [strips, dowels, tape] = [soup(), soup(), soup()];
    let joins = 0;
    for (const points of curves) {
      const line = points.slice();
      let total = 0;
      for (let i = 1; i < points.length; i += 1) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      for (const end of [0, points.length - 1]) {
        const from = end === 0 ? points : points.slice().reverse();
        let out = heading(from[1], from[0]);
        let more = extension(from[0], out);
        line[end] = { x: from[0].x + out.x * more, y: from[0].y + out.y * more };
        sweep(dowels, endOf(from, out, more, Math.min(DOWEL_LONG, total * 0.4)), (STRIP_OUT - STRIP_THICK) * 2, DOWEL_H, 0.002);
        // Taped where it joins another piece: over both when that carries
        // straight on, else just round this one's end.
        let joined = false;
        for (const dir of ends.get(endKey(from[0])) ?? []) {
          if (Math.hypot(dir.x + out.x, dir.y + out.y) < 1e-4) continue;
          joined = true;
          if (dir.x * out.x + dir.y * out.y > 0.985) {
            out = dir;
            more = CURVE_TAPE;
          }
        }
        if (joined) {
          // (two curves' tapes can overlap: never quite the same size)
          const grow = joins % 2 === 0 ? 1.04 : 1.055;
          joins += 1;
          sweep(tape, endOf(from, out, more, Math.min(CURVE_TAPE, total * 0.3)), BEAM_W * grow, BEAM_H * grow, BEAM_CORNER);
        }
      }
      addStrips(strips, line);
    }
    const pvc = keep(new THREE.MeshStandardMaterial({ color: 0xf2ecd8, roughness: 0.35 }));
    const silver = keep(new THREE.MeshStandardMaterial({ color: 0xb4b6b8, roughness: 0.5 }));
    void picture("/textures/tape/tape_diff.jpg", true)
      .then((map) => {
        silver.map = map;
        silver.color.set(0xd6d8da);
        silver.needsUpdate = true;
      })
      .catch(() => undefined);
    for (const [parts, material] of [[strips, pvc], [dowels, wood], [tape, silver]] as const) {
      if (parts.positions.length === 0) continue;
      const mesh = new THREE.Mesh(keep(soupGeometry(parts)), material);
      mesh.castShadow = parts === strips;
      mesh.receiveShadow = true;
      hall.add(mesh);
    }
  }
  if (fixings.length > 0) {
    const washers = new THREE.InstancedMesh(washerGeometry, washerMaterial, fixings.length);
    const screws = new THREE.InstancedMesh(screwGeometry, screwMaterial, fixings.length);
    const lift = new THREE.Matrix4().makeTranslation(0, 0.0018, 0);
    fixings.forEach((matrix, i) => {
      washers.setMatrixAt(i, matrix);
      screws.setMatrixAt(i, matrix.clone().multiply(lift));
    });
    hall.add(washers, screws);
    disposables.push(washers, screws);
  }

  // Rubber corner markers: shallow dishes, flush at the rim and 10 mm high in
  // the middle (the same shape the physics drives over).
  const discProfile = [new THREE.Vector2(0, 0), new THREE.Vector2(BUMP_RADIUS, 0)];
  for (let k = 1; k <= 10; k += 1) {
    const rr = BUMP_RADIUS * (1 - k / 10);
    discProfile.push(new THREE.Vector2(rr, BUMP_HEIGHT * (1 - (rr * rr) / (BUMP_RADIUS * BUMP_RADIUS))));
  }
  const markerGeometry = keep(new THREE.LatheGeometry(discProfile, 40));
  const markerMaterials = {
    yellow: keep(new THREE.MeshStandardMaterial({ color: 0xf2c218, roughness: 0.55 })),
    red: keep(new THREE.MeshStandardMaterial({ color: 0xd9531e, roughness: 0.55 })),
  };
  for (const marker of track.markers) {
    const mesh = new THREE.Mesh(markerGeometry, markerMaterials[marker.colour]);
    mesh.position.set(marker.c.x, 0.0005, marker.c.y);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    hall.add(mesh);
  }

  // Start / finish line and a direction chevron --------------------------
  if (track.startLine) {
    const { a, b, dir, centre } = track.startLine;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const checker = keep(makeCheckerTexture());
    checker.repeat.set(Math.max(1, len / 0.16), 1);
    const line = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(len, 0.08)),
      keep(new THREE.MeshStandardMaterial({ map: checker, roughness: 0.9, ...DECAL }))
    );
    line.rotation.x = -Math.PI / 2;
    line.receiveShadow = true;
    const holder = new THREE.Group();
    holder.add(line);
    holder.position.set((a.x + b.x) / 2, 0.002, (a.y + b.y) / 2);
    holder.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
    hall.add(holder);

    const shape = new THREE.Shape();
    shape.moveTo(0.22, 0);
    shape.lineTo(-0.05, 0.16);
    shape.lineTo(0.02, 0);
    shape.lineTo(-0.05, -0.16);
    shape.closePath();
    const chevron = new THREE.Mesh(
      keep(new THREE.ShapeGeometry(shape)),
      keep(new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, roughness: 0.9, ...DECAL }))
    );
    chevron.rotation.x = -Math.PI / 2;
    const chevronHolder = new THREE.Group();
    chevronHolder.add(chevron);
    chevronHolder.position.set(centre.x + dir.x * 0.6, 0.002, centre.y + dir.y * 0.6);
    chevronHolder.rotation.y = -Math.atan2(dir.y, dir.x);
    hall.add(chevronHolder);
  }

  // The finals grid placed in the designer: a painted bracket per position.
  if (track.grid.length > 0) {
    const spots: number[] = [];
    for (const g of track.grid) {
      const u = { x: Math.cos(g.heading), y: Math.sin(g.heading) };
      for (const [x0, x1, y0, y1] of GRID_MARK) {
        const q = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [g.x + u.x * x - u.y * y, 0.002, g.y + u.y * x + u.x * y]);
        for (const k of [0, 2, 1, 0, 3, 2]) spots.push(...q[k]);
      }
    }
    const geometry = keep(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
    geometry.computeVertexNormals();
    const paint = new THREE.Mesh(geometry, keep(new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.9, ...DECAL })));
    paint.receiveShadow = true;
    hall.add(paint);
  }

  // Driver rostrum: aluminium staging with handrails and a club banner ----
  const rostrum = new THREE.Group();
  rostrum.position.set(placement.x, 0, placement.y);
  rostrum.rotation.y = -placement.facing;
  // Local frame: +x faces the track, z runs along the rostrum.
  const aluminium = keep(new THREE.MeshStandardMaterial({ color: 0xc4c9cf, roughness: 0.35, metalness: 0.8 }));
  const deckMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x3d3f42, roughness: 0.9 }));
  const span = placement.span;
  const rostrumFrame = new THREE.Group();
  rostrum.add(rostrumFrame);
  box(keep, rostrumFrame, deckMaterial, [1.3, 0.06, span], [0, rostrumHeight - 0.03, 0], { cast: true, receive: true });
  box(keep, rostrumFrame, aluminium, [1.32, 0.08, 0.04], [0, rostrumHeight - 0.06, span / 2]);
  box(keep, rostrumFrame, aluminium, [1.32, 0.08, 0.04], [0, rostrumHeight - 0.06, -span / 2]);
  const legs = Math.max(2, Math.round(span / 1.5) + 1);
  for (let i = 0; i < legs; i += 1) {
    const z = -span / 2 + 0.05 + ((span - 0.1) * i) / (legs - 1);
    for (const x of [-0.6, 0.6]) {
      tube(keep, rostrumFrame, aluminium, 0.024, new THREE.Vector3(x, 0, z), new THREE.Vector3(x, rostrumHeight - 0.06, z), true);
    }
    // Cross bracing.
    tube(keep, rostrumFrame, aluminium, 0.012, new THREE.Vector3(-0.6, 0.15, z), new THREE.Vector3(0.6, rostrumHeight - 0.15, z));
  }
  // Handrails (front and back) with posts.
  const posts = Math.max(2, Math.round(span / 1.2) + 1);
  for (const x of [0.62, -0.62]) {
    for (const h of [0.5, 1.0]) {
      tube(
        keep,
        rostrumFrame,
        aluminium,
        0.02,
        new THREE.Vector3(x, rostrumHeight + h, -span / 2),
        new THREE.Vector3(x, rostrumHeight + h, span / 2)
      );
    }
    for (let i = 0; i < posts; i += 1) {
      const z = -span / 2 + (span * i) / (posts - 1);
      tube(keep, rostrumFrame, aluminium, 0.02, new THREE.Vector3(x, rostrumHeight, z), new THREE.Vector3(x, rostrumHeight + 1.0, z));
    }
  }
  // The club's banner on the front rail (the game's tools/make_club_banner.py
  // draws it), tied to the outside of the rails.
  const bannerWide = Math.min(span * 0.6, 3.2);
  const bannerHigh = (bannerWide * 400) / 2048;
  const bannerMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xf4d21c, roughness: 0.6 }));
  if (!hallKind) picture("/textures/banner/frome_banner.webp", true)
    .then((texture) => {
      bannerMaterial.map = texture;
      bannerMaterial.color.set(0xf5f5f5);
      bannerMaterial.emissiveMap = texture;
      bannerMaterial.emissive.set(0xffffff);
      bannerMaterial.emissiveIntensity = 0.3;
      bannerMaterial.needsUpdate = true;
    })
    .catch(() => undefined);
  const banner = new THREE.Mesh(keep(new THREE.PlaneGeometry(bannerWide, bannerHigh)), bannerMaterial);
  banner.position.set(0.685, rostrumHeight + 0.99 - bannerHigh / 2, 0);
  banner.rotation.y = Math.PI / 2;
  rostrum.add(banner);
  // Plain back, so drivers don't see the lettering reversed.
  const bannerBack = new THREE.Mesh(
    banner.geometry,
    keep(new THREE.MeshStandardMaterial({ color: 0x2a2c2f, roughness: 0.8 }))
  );
  bannerBack.position.copy(banner.position).setX(banner.position.x - 0.004);
  bannerBack.rotation.y = -Math.PI / 2;
  rostrum.add(bannerBack);
  if (crewe || stoke || stAustell) rostrum.remove(banner, bannerBack); // (their banners were the makers' own)
  // Steps up at both ends, as many as it takes.
  const treads = rostrumTreads(rostrumHeight, STEPS_RUN);
  const foot = treads[0].out + treads[0].deep / 2;
  const buildSteps = (deck: THREE.Material, metal: THREE.Material) => {
    for (const end of [-1, 1]) {
      const at = (x: number, y: number, out: number) => new THREE.Vector3(x - 0.1, y, end * (span / 2 + out));
      for (const t of treads) {
        box(keep, rostrumFrame, deck, [0.8, 0.03, t.deep + 0.03], at(0, t.top - 0.015, t.out).toArray(), { cast: true, receive: true });
        box(keep, rostrumFrame, metal, [0.81, 0.02, 0.02], at(0, t.top - 0.01, t.out + t.deep / 2 + 0.015).toArray());
      }
      for (const x of [-0.42, 0.42]) {
        tube(keep, rostrumFrame, metal, 0.02, at(x, 0, foot), at(x, rostrumHeight, 0), true);
        tube(keep, rostrumFrame, metal, 0.022, at(x, 0, foot), at(x, 0.9, foot), true);
        tube(keep, rostrumFrame, metal, 0.022, at(x, 0.9, foot), at(x, rostrumHeight + 0.9, 0), true);
      }
    }
  };
  buildSteps(deckMaterial, aluminium);
  if (fod) hall.add(foldingStage());
  else if (holbeach) hall.add(trussStage());
  else if (rug) buildRugSide({ keep, hall, picture, placement, side: rostrumSide, margins, bounds, trackLength, trackWidth, rostrumHeight, tables: ownTables });
  else if (kettering) hall.add(lowBoxes());
  else if (umcc) hall.add(schoolStage());
  else if (!ews) hall.add(rostrum); // (the drivers are on its balcony)

  /**
   * The Kettering club's: low wooden boxes end to end, 30 cm deep, dark brown with an
   * aluminium edge along the front and a hand hole in each end.
   */
  function lowBoxes() {
    const DEEP = 0.3;
    const FRONT = 0.29; // (the drivers' feet are in the middle of it)
    const group = new THREE.Group();
    group.position.copy(rostrum.position);
    group.rotation.copy(rostrum.rotation);
    const paint = (color: number, roughness: number, metalness = 0) => keep(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
    const [brown, top, alu, hole] = [paint(0x35241e, 0.5), paint(0x2c211d, 0.6), paint(0xb4b6b8, 0.4, 0.55), paint(0x070708, 0.9)];
    const count = Math.max(1, Math.round(span / 1.5));
    const long = span / count;
    const mid = FRONT - DEEP / 2;
    for (let i = 0; i < count; i += 1) {
      const z = -span / 2 + (i + 0.5) * long;
      box(keep, group, brown, [DEEP, rostrumHeight - 0.012, long - 0.008], [mid, (rostrumHeight - 0.012) / 2, z], { cast: true, receive: true });
      box(keep, group, top, [DEEP - 0.002, 0.012, long - 0.01], [mid, rostrumHeight - 0.006, z], { receive: true });
      box(keep, group, alu, [0.03, 0.003, long - 0.012], [FRONT - 0.014, rostrumHeight + 0.0005, z]);
      box(keep, group, alu, [0.003, 0.03, long - 0.012], [FRONT + 0.001, rostrumHeight - 0.014, z]);
    }
    for (const s of [-1, 1]) box(keep, group, hole, [0.1, 0.035, 0.004], [mid, rostrumHeight * 0.72, s * (span / 2 - 0.003)]);
    return group;
  }

  /** These bars, all in one mesh: from, to, radius. */
  function rodsMesh(material: THREE.Material, rods: Array<[THREE.Vector3, THREE.Vector3, number]>) {
    const mesh = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(1, 1, 1, 8)), material, rods.length);
    rods.forEach(([p, q, radius], i) => {
      const along = q.clone().sub(p);
      const long = along.length();
      const turned = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.divideScalar(long));
      mesh.setMatrixAt(i, new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(0.5), turned, new THREE.Vector3(radius, long, radius)));
    });
    mesh.castShadow = true;
    return mesh;
  }

  /**
   * The Ulster Model Car Club's stage: black boards on folding aluminium legs, back against
   * the wall behind, with yellow tape round the edge and steps with dark handrails at the
   * drivers' left end.
   */
  function schoolStage() {
    const group = new THREE.Group();
    group.position.copy(rostrum.position);
    group.rotation.copy(rostrum.rotation);
    const front = UMCC_STAGE_FRONT;
    const behind = Math.abs(new THREE.Vector3(placement.x, 0, placement.y).applyMatrix4(club.walls.c.clone().invert()).z);
    const back = behind < 1.4 ? 0.02 - behind : -0.65;
    const deep = front - back;
    const mid = (front + back) / 2;
    const paint = (color: number, roughness: number, metalness = 0) => keep(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
    const [top, alu, yellow, steel] = [paint(0x262526, 0.75), paint(0xbcc0c4, 0.38, 0.55), paint(0xd9b422, 0.6), paint(0x1c1c1e, 0.45, 0.2)];
    const lit = { cast: true, receive: true };
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const units = Math.max(1, Math.round(span / 2));
    const wide = span / units;
    for (let i = 0; i < units; i += 1) box(keep, group, top, [deep, 0.03, wide - 0.008], [mid, rostrumHeight - 0.015, -span / 2 + (i + 0.5) * wide], lit);
    for (const x of [front, back]) box(keep, group, alu, [0.014, 0.08, span], [x, rostrumHeight - 0.042, 0], lit);
    for (const s of [-1, 1]) box(keep, group, alu, [deep, 0.08, 0.014], [mid, rostrumHeight - 0.042, (s * span) / 2]);
    for (const x of [front - 0.05, back + 0.05]) box(keep, group, yellow, [0.045, 0.002, span - 0.02], [x, rostrumHeight + 0.0005, 0]);
    // The legs: a pair at each joint, braced.
    const under = rostrumHeight - 0.06;
    const [f, b] = [front - 0.06, back + 0.06];
    const legs: Array<[THREE.Vector3, THREE.Vector3, number]> = [];
    for (let i = 0; i <= units; i += 1) {
      const z = -span / 2 + 0.06 + ((span - 0.12) * i) / units;
      for (const x of [f, b]) legs.push([v(x, 0, z), v(x, under, z), 0.022]);
      legs.push([v(f, 0.18, z), v(b, 0.18, z), 0.014]);
      if (i < units) legs.push([v(b, 0.12, z), v(b, under, z + (span - 0.12) / units), 0.012]);
    }
    group.add(rodsMesh(alu, legs));
    // The steps, and a rail each side of them that starts up on the deck.
    const count = Math.max(1, Math.round(rostrumHeight / ROSTRUM_RISE) - 1);
    const rise = rostrumHeight / (count + 1);
    const tread = Math.min(0.27, (STEPS_RUN - 0.04) / count);
    const STEP_WIDE = 0.75;
    const end = -span / 2;
    const at = front - 0.08 - STEP_WIDE / 2;
    for (let i = 0; i < count; i += 1) {
      const h = rise * (count - i); // the highest first, against the stage
      const z = end - 0.02 - tread * (i + 0.5);
      box(keep, group, top, [STEP_WIDE, 0.035, tread + 0.02], [at, h - 0.0175, z], lit);
      box(keep, group, yellow, [STEP_WIDE, 0.002, 0.03], [at, h + 0.0005, z - tread / 2 + 0.01]);
    }
    const last = end - 0.04 - tread * count;
    group.add(rodsMesh(steel, [-1, 1].flatMap((s): Array<[THREE.Vector3, THREE.Vector3, number]> => {
      const x = at + s * (STEP_WIDE / 2 + 0.03);
      return [
        [v(x, 0, last), v(x, 0.9, last), 0.022],
        [v(x, rostrumHeight - 0.3, end + 0.05), v(x, rostrumHeight + 0.9, end + 0.05), 0.022],
        [v(x, 0.88, last - 0.06), v(x, rostrumHeight + 0.88, end + 0.05), 0.026],
        [v(x, 0.42, last), v(x, rostrumHeight + 0.42, end + 0.05), 0.016],
        [v(x, 0.02, last), v(x, rostrumHeight - 0.05, end), 0.024],
      ];
    })));
    return group;
  }

  /** The Forest of Dean club stands on a black folding stage, against the hall's own. */
  function foldingStage() {
    const group = new THREE.Group();
    group.position.copy(rostrum.position);
    group.rotation.copy(rostrum.rotation);
    group.updateMatrix();
    const front = 0.65;
    // As deep as there's room for behind it, but never through anyone's table.
    const toStage = group.matrix.clone().invert();
    const open = !margins[rostrumSide].pitTables && !ownTables.some((t) => {
      const p = new THREE.Vector3(t.x, 0, t.y).applyMatrix4(toStage);
      return p.x < front && Math.abs(p.z) < span / 2 + 1.2;
    });
    const wallBehind = Math.abs(new THREE.Vector3(placement.x, 0, placement.y).applyMatrix4(club.walls.c.clone().invert()).z);
    const back = open ? -Math.min(1.55, Math.max(0.65, wallBehind - 0.35)) : -0.65;
    const deep = front - back;
    const mid = (front + back) / 2;
    const top = keep(new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.8 }));
    const black = keep(new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.45, metalness: 0.3 }));
    const edge = keep(new THREE.MeshStandardMaterial({ color: 0x9a9ea2, roughness: 0.4, metalness: 0.6 }));
    const yellow = keep(new THREE.MeshStandardMaterial({ color: 0xe8b412, roughness: 0.6 }));
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const units = Math.max(1, Math.round(span / 1.85));
    const wide = span / units;
    const under = rostrumHeight - 0.05;
    for (let i = 0; i < units; i += 1) {
      const z = -span / 2 + (i + 0.5) * wide;
      box(keep, group, top, [deep, 0.05, wide - 0.012], [mid, rostrumHeight - 0.025, z], { cast: true, receive: true });
      for (const x of [front - 0.005, back + 0.005]) box(keep, group, edge, [0.02, 0.05, wide - 0.012], [x, rostrumHeight - 0.03, z]);
      // Folding legs: two frames a unit, crossed underneath, on castors.
      for (const s of [-1, 1]) {
        const at = z + s * (wide / 2 - 0.12);
        tube(keep, group, black, 0.014, v(back + 0.12, 0.12, at), v(front - 0.12, 0.12, at));
        for (const x of [front - 0.12, back + 0.12]) {
          tube(keep, group, black, 0.02, v(x, 0, at), v(x, under, at), true);
          tube(keep, group, black, 0.012, v(x, 0.12, at), v(x, under, z));
          box(keep, group, black, [0.11, 0.1, 0.045], [x, 0.05, z + s * 0.2]);
        }
      }
      for (const x of [front - 0.12, back + 0.12]) box(keep, group, black, [0.04, 0.05, 0.6], [x, 0.13, z]);
    }
    // The steps, on the drivers' right, with yellow edges and a rail.
    const at = (x: number, y: number, out: number) => v(x - 0.1, y, span / 2 + out);
    for (const t of treads) {
      box(keep, group, top, [0.8, 0.03, t.deep + 0.03], at(0, t.top - 0.015, t.out).toArray(), { cast: true, receive: true });
      box(keep, group, yellow, [0.805, 0.034, 0.05], at(0, t.top - 0.015, t.out + t.deep / 2 - 0.005).toArray());
    }
    for (const x of [-0.42, 0.42]) tube(keep, group, black, 0.02, at(x, 0.02, foot), at(x, rostrumHeight, 0));
    tube(keep, group, black, 0.02, at(-0.42, 0, foot), at(-0.42, 0.95, foot));
    tube(keep, group, black, 0.02, at(-0.42, 0.95, foot), at(-0.42, rostrumHeight + 1, 0));
    tube(keep, group, black, 0.016, at(-0.42, 0.5, foot), at(-0.42, rostrumHeight + 0.5, 0));
    tube(keep, group, black, 0.02, at(-0.42, rostrumHeight, 0), at(-0.42, rostrumHeight + 1, 0));
    return group;
  }

  /**
   * The Holbeach club's staging: black boards edged in aluminium on folding
   * trusses, back against the wall between two heaters. At each end a black block
   * of steps, in front of the heater, leads up to the front of it.
   */
  function trussStage() {
    const group = new THREE.Group();
    group.position.copy(rostrum.position);
    group.rotation.copy(rostrum.rotation);
    const front = 0.6;
    const behind = Math.abs(new THREE.Vector3(placement.x, 0, placement.y).applyMatrix4(club.walls.c.clone().invert()).z);
    const back = behind < 1.3 ? 0.01 - behind : -0.6;
    const mid = (front + back) / 2;
    const top = keep(new THREE.MeshStandardMaterial({ color: 0x202123, roughness: 0.75 }));
    const alu = keep(new THREE.MeshStandardMaterial({ color: 0xc4c8cc, roughness: 0.38, metalness: 0.55 }));
    const lit = { cast: true, receive: true };
    const units = Math.max(1, Math.round(span));
    const wide = span / units;
    for (let i = 0; i < units; i += 1) box(keep, group, top, [front - back, 0.03, wide - 0.008], [mid, rostrumHeight - 0.015, -span / 2 + (i + 0.5) * wide], lit);
    for (const x of [front, back]) box(keep, group, alu, [0.012, 0.045, span], [x, rostrumHeight - 0.024, 0], lit);
    for (const s of [-1, 1]) box(keep, group, alu, [front - back, 0.045, 0.012], [mid, rostrumHeight - 0.024, (s * span) / 2], lit);
    // The trusses: a leg every half metre, crossed between, front and back, all in one mesh.
    const under = rostrumHeight - 0.04;
    const rods: Array<[THREE.Vector3, THREE.Vector3, number]> = [];
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const cells = units * 2;
    const [f, b] = [front - 0.04, back + 0.04];
    for (const x of [f, b])
      for (let i = 0; i <= cells; i += 1) {
        const z = -span / 2 + 0.03 + ((span - 0.06) * i) / cells;
        rods.push([v(x, 0, z), v(x, under, z), 0.009]);
        if (i === cells) continue;
        const next = z + (span - 0.06) / cells;
        rods.push([v(x, 0.01, z), v(x, under, next), 0.008], [v(x, under, z), v(x, 0.01, next), 0.008]);
      }
    for (let i = 0; i <= units; i += 1) {
      const z = -span / 2 + 0.03 + ((span - 0.06) * i) / units;
      rods.push([v(f, 0.01, z), v(b, under, z), 0.008], [v(f, under, z), v(b, 0.01, z), 0.008]);
    }
    const legs = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(1, 1, 1, 6)), alu, rods.length);
    rods.forEach(([p, q, radius], i) => {
      const along = q.clone().sub(p);
      const long = along.length();
      const turned = new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), along.divideScalar(long));
      legs.setMatrixAt(i, new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(0.5), turned, v(radius, long, radius)));
    });
    legs.castShadow = true;
    group.add(legs);
    // The steps: solid blocks, the last step up being the deck itself.
    const black = keep(new THREE.MeshStandardMaterial({ color: 0x191a1c, roughness: 0.7 }));
    const hole = keep(new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9 }));
    const count = Math.max(1, Math.round(rostrumHeight / ROSTRUM_RISE) - 1);
    const rise = rostrumHeight / (count + 1);
    const deep = Math.min(0.31, (STEPS_RUN - 0.04) / count);
    for (const s of [-1, 1]) {
      for (let i = 0; i < count; i += 1) {
        const h = rise * (count - i); // the highest first, against the stage
        const z = s * (span / 2 + 0.02 + deep * (i + 0.5));
        box(keep, group, black, [0.62, h, deep], [front - 0.33, h / 2, z], lit);
        box(keep, group, black, [0.64, 0.02, deep + 0.015], [front - 0.33, h - 0.01, z + s * 0.008]);
      }
      if (count > 1) box(keep, group, hole, [0.004, 0.035, 0.11], [front - 0.019, rise * count - 0.1, s * (span / 2 + 0.02 + deep / 2)]);
    }
    return group;
  }

  // Detailed pit set-ups and rostrum staging modelled in Blender
  // (tools/blender/build_props.py) replace the simple versions once loaded.
  let disposed = false;
  const propsReady = new Promise<boolean>((resolve) => {
    modelLoader().load(
      "/models/props.glb",
      (gltf) => {
        if (disposed) return resolve(false);
        gltf.scene.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          keep(mesh.geometry);
          (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => {
            keep(m);
            // Fully metallic tubes mirror the dark carpet; real staging reads as silver.
            if (m.name === "Aluminium" || m.name === "Steel") {
              const metal = m as THREE.MeshStandardMaterial;
              metal.metalness = 0.55;
              metal.roughness = 0.38;
            }
          });
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        });
        const find = (name: string) => gltf.scene.getObjectByName(name);
        const pitModels = [find("PitA"), find("PitB")].filter(Boolean) as THREE.Object3D[];
        const bay = find("RostrumBay");
        const steps = find("RostrumSteps");
        if (pitModels.length) {
          pits.clear();
          pitSpots.forEach((spot, i) => {
            const pit = pitModels[i % pitModels.length].clone();
            stand(pit, spot.wall, spot.place);
            pits.add(pit);
          });
        }
        if (bay && steps && !hallKind) {
          rostrumFrame.clear();
          const standard = rostrumHeight === ROSTRUM_STANDARD;
          const named: Record<string, THREE.Material> = {};
          bay.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            const material = mesh.material as THREE.Material;
            named[material.name] = material;
            if (standard) return;
            const points = mesh.geometry.getAttribute("position");
            for (let i = 0; i < points.count; i += 1) points.setY(i, rostrumHeightAt(points.getY(i), rostrumHeight));
            points.needsUpdate = true;
            mesh.geometry.computeBoundingBox();
            mesh.geometry.computeBoundingSphere();
          });
          const bayLength = 1.5;
          const count = Math.max(1, Math.ceil(span / bayLength - 0.15));
          for (let i = 0; i < count; i += 1) {
            const section = bay.clone();
            section.position.set(0, 0, -span / 2 + ((i + 0.5) * span) / count);
            section.scale.set(1, 1, span / (count * bayLength));
            rostrumFrame.add(section);
          }
          // The new steps have no baked shading (vertex colours) like the model's.
          const plain = (material: THREE.Material | undefined, other: THREE.Material) => {
            if (!material) return other;
            const own = keep(material.clone());
            own.vertexColors = false;
            return own;
          };
          if (!standard) buildSteps(plain(named.Deck, deckMaterial), plain(named.Aluminium, aluminium));
          else for (const end of [-1, 1]) {
            const stairs = steps.clone();
            stairs.position.set(-0.1, 0, (end * span) / 2);
            stairs.rotation.set(0, end > 0 ? Math.PI : 0, 0);
            stairs.scale.set(1, 1, STEPS_RUN / 1.2); // the model's run 1.2 m
            rostrumFrame.add(stairs);
          }
        }
        resolve(true);
      },
      undefined,
      () => resolve(false)
    );
  });

  // The tables placed one at a time (the game's tools/blender/make_pit_table.py).
  const tablesReady = new Promise<boolean>((resolve) => {
    if (!ownTables.length) return resolve(false);
    modelLoader().load(
      "/models/pit_table.glb",
      (gltf) => {
        if (disposed) return resolve(false);
        gltf.scene.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          keep(mesh.geometry);
          (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => keep(m));
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        });
        for (const t of ownTables) {
          const table = gltf.scene.clone();
          table.position.set(t.x, 0, t.y);
          table.rotation.y = t.turn === 90 ? Math.PI / 2 : 0;
          hall.add(table);
        }
        resolve(true);
      },
      undefined,
      () => resolve(false)
    );
  });

  return {
    /** Every picture has loaded (or failed) and is on its material. */
    picturesReady: Promise.allSettled(pictures).then(() => new Promise<void>((resolve) => setTimeout(resolve, 0))),
    propsReady: Promise.all([propsReady, tablesReady]).then((ready) => ready.some(Boolean)),
    rostrum: placement,
    bounds,
    margins,
    wallClear,
    hall,
    roof: club.roof,
    ground: [floor, carpet],
    /** The walls and the roof's sheets: behind everything else. */
    backdrop: club.backdrop,
    dispose: () => {
      disposed = true;
      disposables.forEach((item) => item.dispose());
    },
  };
}
