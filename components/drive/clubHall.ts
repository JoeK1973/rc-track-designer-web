// The indoor hall itself, modelled on a real club's: blockwork walls, a
// pitched steel roof, and the doors, grills, hoops, painted corner numbers and
// so on in their real places (scripts/club_hall.gd in the Godot game is the
// same thing). hallScene.ts adds the floor, carpet, barriers, rostrum and pits.
//
// The four walls, clockwise as seen from above:
//   C  gable end behind the drivers' rostrum, whichever side the track has it
//   D  long side on the drivers' left as they face the track
//   A  gable end opposite the rostrum
//   B  long side on the drivers' right
//
// The hall's length (C to A) and width come from the track. Everything on the
// walls is real size and placed from the corners and the steel columns, so a
// bigger hall gets more bays of plain wall, not stretched doors.
//
// Everything is merged into one mesh per material: the whole hall is about a
// dozen draw calls.

import * as THREE from "three";
import { buildFodHall, fodBays, fodRidge, PAINTED_WALL, viewMaterial } from "./fodHall";
import { buildHolbeachHall, HOLBEACH_VIEW, HOLBEACH_WALL, holbeachBays, holbeachRidge } from "./holbeachHall";
import { buildEwsHall, EWS_SHEET, EWS_WALL, ewsBays, ewsRidge } from "./ewsHall";
import { buildCreweHall, CREWE_GLOW, CREWE_ROOF, CREWE_WALL, creweBays, creweRidge, creweSigns } from "./creweHall";
import { buildStAustellHall, ST_AUSTELL_GLOW, ST_AUSTELL_ROOF, ST_AUSTELL_WALL, stAustellBays, stAustellRidge } from "./stAustellHall";
import { buildStokeHall, STOKE_GLOW, STOKE_ROOF, STOKE_WALL, stokeBays, stokeRidge } from "./stokeHall";
import { buildKetteringHall, KETTERING_GLOW, KETTERING_ROOF, KETTERING_WALL, ketteringBays, ketteringRidge, ketteringSigns, streetMaterial } from "./ketteringHall";
import { buildRugHall, rugDim, rugLight, RUG_ROOF, RUG_SHEET, RUG_WALL, rugBays, rugRidge } from "./rugHall";
import { buildUmccHall, UMCC_GLOOM, UMCC_GLOW, UMCC_LAMP_CUT, UMCC_WALL, umccRidge, umccSigns } from "./umccHall";
import { HALL_LIGHT, LAMP_ON_BLOCKS, lampLit } from "./hallLight";
import type { HallKind } from "@/lib/hallKind";
import type { BuiltTrack } from "./trackGeometry";

type Keep = <T extends { dispose: () => void }>(item: T) => T;
export type Pair = [number, number];
export type Triple = [number, number, number];
export type Frame = THREE.Matrix4;

/**
 * Too short or narrow for the real hall's features below this (metres): tiny
 * tracks that don't say otherwise stand in a hall this big.
 */
export const MIN_LENGTH = 16;
export const MIN_WIDTH = 10;
/** Where the walls of the long sides end and the roof starts. */
const EAVES = 6.4;
const PITCH = (15 * Math.PI) / 180;
const MAX_RISE = 5;

// Courses, floor to door head: nine blocks, then the thin grey course level
// with the door heads. Door lintels stand on top of that.
const DOOR_TOP = 2.1;
const LINTEL_TOP = 2.325;
/** The bay of wall D with two double doors side by side needs this much. */
const DOOR_BAY = 4.2;
const BAY = 4;
const DOUBLE_DOOR = 1.6; // with its frame
const SINGLE_DOOR = 1.04;
const DOOR_GAP = 0.6;

const SAGE = 0x8f9b7f;
const STEEL = 0x6a6e64;
const PALE_STEEL = 0x97a092;
const LINER = 0xd3cbbf;
const FRAME = 0x232a2f;
const OAK = 0xc49866;
const PALE_OAK = 0xcba478;
const BLACK = 0x17181a;
const WHITE = 0xe8e8e4;
const PLASTIC = 0xd9d6ca;
const STAINLESS = 0xb4b9be;
const DULL_STAINLESS = 0x878b8f;
const SKIRTING = 0x332525;
const RED = 0xb82226;
const GREEN = 0x146b3c;

/** How high the ridge of a hall this wide is. */
export const ridgeHeight = (hallWidth: number, hallLength: number, kind: HallKind = "") =>
  kind === "staustell" ? stAustellRidge() : kind === "stoke" ? stokeRidge() : kind === "crewe" ? creweRidge() : kind === "umcc" ? umccRidge() : kind === "kettering" ? ketteringRidge(hallLength) : kind === "ews" ? ewsRidge(hallWidth) : kind === "rugracers" ? rugRidge(hallLength) : kind === "holbeach" ? holbeachRidge(hallLength) : kind === "fod" ? fodRidge(hallWidth) : EAVES + Math.min(MAX_RISE, (hallWidth / 2) * Math.tan(PITCH));

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */

/** Soft noise that tiles, 0 to 1, for the blocks and the oak. */
function makeNoiseTexture(random: () => number, anisotropy: number) {
  const N = 256;
  const values = new Float32Array(N * N);
  for (let octave = 0; octave < 4; octave += 1) {
    const cells = 4 << octave;
    const lattice = Float32Array.from({ length: cells * cells }, random);
    const at = (x: number, y: number) => lattice[(y % cells) * cells + (x % cells)];
    const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    for (let y = 0; y < N; y += 1) {
      for (let x = 0; x < N; x += 1) {
        const gx = (x * cells) / N;
        const gy = (y * cells) / N;
        const ix = Math.floor(gx);
        const iy = Math.floor(gy);
        const tx = ease(gx - ix);
        const ty = ease(gy - iy);
        const low = at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx;
        const high = at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx;
        values[y * N + x] += (low * (1 - ty) + high * ty) / (1 << octave);
      }
    }
  }
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  const data = new Uint8Array(N * N * 4);
  values.forEach((v, i) => data.fill(Math.round((255 * (v - min)) / (max - min)), i * 4, i * 4 + 4));
  const texture = new THREE.DataTexture(data, N, N);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** Expanded-metal mesh: pale strands round flat diamond holes. */
function makeMeshTexture(anisotropy: number) {
  const N = 128;
  const data = new Uint8Array(N * N * 4);
  const part = (v: number) => v - Math.floor(v);
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      const a = part(x / 32 + y / 16);
      const b = part(x / 32 - y / 16);
      const d = Math.min(a, 1 - a, b, 1 - b);
      const v = 255 * (1 - 0.85 * THREE.MathUtils.smoothstep(d, 0.1, 0.18));
      data.set([v, v, v, 255], (y * N + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, N, N);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** The lettering painted on the walls and signs: where each bit is in one texture. */
const LETTERING = ["1", "2", "3", "4", "5", "Fire", "exit"];
const LETTER_CELL = 128;
function makeLetteringTexture(anisotropy: number) {
  const element = document.createElement("canvas");
  element.width = LETTER_CELL * 8;
  element.height = LETTER_CELL;
  const ctx = element.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  LETTERING.forEach((text, i) => {
    ctx.font = `bold ${text.length > 1 ? 58 : 130}px "Arial Narrow", Arial, Helvetica, sans-serif`;
    const box = ctx.measureText(text);
    const middle = (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2;
    ctx.fillText(text, (i + 0.5) * LETTER_CELL, LETTER_CELL / 2 + middle);
  });
  const texture = new THREE.CanvasTexture(element);
  texture.anisotropy = anisotropy;
  return texture;
}

// The blockwork, worked out from the wall's own measurements (uv is metres
// along and up the wall), so blocks are the same real size on a hall of any
// size: big tan and brown blocks with pale mortar, and a thin course of light
// grey bricks at door-head height. Mortar lines fade out with distance instead
// of shimmering. info: x = a soldier-brick lintel instead of blocks, y = blocks
// drilled for climbing holds, z = which wall a lintel is on, w = which wall (5 +
// how far along it starts, for a lintel).
const WALL_VERTEX_HEAD = `
attribute vec4 info;
flat varying float vWallId;
flat varying float vLintel;
varying vec2 vLight;
varying vec2 vAlong;
varying vec3 vRight;
varying vec3 vUp;
`;
const WALL_VERTEX = `
vWallId = info.w;
vLintel = info.x;
vLight = info.yz;
vAlong = uv;
vRight = normalMatrix * cross(vec3(0.0, 1.0, 0.0), normal);
vUp = normalMatrix * vec3(0.0, 1.0, 0.0);
`;
const WALL_FRAGMENT_HEAD = `
uniform sampler2D macroNoise;
flat varying float vWallId;
flat varying float vLintel;
varying vec2 vLight;
varying vec2 vAlong;
varying vec3 vRight;
varying vec3 vUp;
vec2 blockTilt = vec2(0.0);

float blockHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// How much of a pixel (w wide, centred on x) the joint at each whole number
// covers; halfWidth is half the joint's width. All in block units.
float joint(float x, float w, float halfWidth) {
  float d = abs(fract(x + 0.5) - 0.5);
  return clamp((halfWidth - d) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * halfWidth / w);
}

vec3 blockwork() {
  const float BAND_BOTTOM = 2.025;
  const float BAND_HEIGHT = 0.075;
  vec2 p = vAlong;
  vec2 pixel = max(fwidth(p), vec2(1e-5));
  float lintel = step(0.5, vLintel);
  float above = step(BAND_BOTTOM + BAND_HEIGHT, p.y);
  float inBand = step(BAND_BOTTOM, p.y) * (1.0 - above) * (1.0 - lintel);

  // Courses are counted from the floor, and again from the top of the band.
  vec2 size = vec2(0.45, 0.225);
  vec2 q = vec2(p.x, p.y - above * (BAND_BOTTOM + BAND_HEIGHT));
  if (inBand > 0.5) {
    size = vec2(0.225, BAND_HEIGHT);
    q.y = p.y - BAND_BOTTOM;
  } else if (lintel > 0.5) {
    size = vec2(0.075, 0.225);
  }
  vec2 g = q / size;
  float row = floor(g.y);
  // Running bond; a lintel's bricks stand side by side.
  g.x += (1.0 - lintel) * (mod(row + above, 2.0) * 0.5 + inBand * 0.25);
  vec2 id = vec2(floor(g.x), row + above * 40.0 + inBand * 90.0 + vWallId * 131.0);

  vec2 w = max(pixel / size, vec2(1e-4));
  // Slightly ragged joints.
  // (PLAIN is a headset on its own: the pattern without its finest detail)
#ifdef PLAIN
  float ragged = 0.0;
#else
  float ragged = texture2D(macroNoise, p * 1.7 + vWallId * 0.3).r - 0.5;
#endif
  vec2 halfJoint = vec2(0.0075) * (1.0 + ragged * 0.9) / size;
  float mortar = max(joint(g.x, w.x, halfJoint.x), joint(g.y, w.y, halfJoint.y));

  // Each block its own shade, between warm tan and dark brown. Its place in
  // the noise jumps at the joints, so the mip level comes from p instead.
  float h1 = blockHash(id);
  float big = texture2D(macroNoise, p / 11.0 + vWallId * 0.37).r;
#ifdef PLAIN
  float h2 = fract(h1 * 57.31);
  float h3 = fract(h1 * 131.7);
  float mid = 0.5;
  float grain = 0.5;
#else
  float h2 = blockHash(id + 17.3);
  float h3 = blockHash(id + 41.9);
  vec2 dx = dFdx(p);
  vec2 dy = dFdy(p);
  float mid = textureGrad(macroNoise, p / 1.3 + vec2(0.37, 0.71) + h1, dx / 1.3, dy / 1.3).r;
  float grain = textureGrad(macroNoise, p * 2.9 + h2, dx * 2.9, dy * 2.9).r;
#endif
  vec3 base = mix(vec3(0.232, 0.160, 0.095), vec3(0.425, 0.312, 0.178),
    clamp(h1 * 0.75 + (big - 0.5) * 0.9 + 0.08, 0.0, 1.0));
  base = mix(base, vec3(0.275, 0.212, 0.112), h2 * 0.5);
  base = mix(base, vec3(0.330, 0.195, 0.120), step(0.965, h3) * 0.5); // the odd reddish one
  vec3 grey = mix(vec3(0.38, 0.355, 0.33), vec3(0.52, 0.495, 0.465), h1);
  base = mix(base, grey, max(inBand, lintel));
  // Darker towards the edges of a block, mottled in the middle.
  vec2 e = abs(fract(g) - 0.5) * 2.0;
  float face = 1.0 - 0.16 * smoothstep(0.55, 1.0, max(e.x, e.y)) * (1.0 - smoothstep(0.1, 0.5, w.x));
  base *= face * (0.84 + 0.22 * mid + 0.16 * (grain - 0.5));
  // Holes for climbing holds, one in the middle of each block.
  vec2 centre = (fract(g) - 0.5) * size;
  float hole = (1.0 - smoothstep(0.004, 0.008 + pixel.x, length(centre))) * vLight.x * (1.0 - lintel) * (1.0 - inBand);
  base *= 1.0 - 0.6 * hole * clamp(0.008 / pixel.x, 0.0, 1.0);

  vec3 colour = mix(base, vec3(0.62, 0.55, 0.43) * (0.85 + 0.3 * grain), mortar);

  // Grime and scuffs along the bottom.
#ifdef PLAIN
  float scuff = 0.5;
#else
  float scuff = texture2D(macroNoise, vec2(p.x / 0.9, p.y / 0.25) + vec2(0.13, 0.4)).r;
#endif
  colour *= 1.0 - 0.2 * (1.0 - smoothstep(0.0, 0.8, p.y)) * smoothstep(0.35, 0.75, scuff);

  // This sim's tone mapping keeps colours stronger than the game's does.
  colour = mix(vec3(dot(colour, vec3(0.2126, 0.7152, 0.0722))), colour, 0.8);

#ifndef PLAIN
  // Joints are raked back a little: tilt the normal at the block edges.
  vec2 c = fract(g) - 0.5;
  vec2 toEdge = (0.5 - abs(c)) * size;
  vec2 lip = (1.0 - smoothstep(vec2(0.008), vec2(0.016), toEdge)) * smoothstep(vec2(0.003), vec2(0.008), toEdge);
  blockTilt = sign(c) * lip * 0.5 * (1.0 - smoothstep(0.05, 0.3, w.y));
#endif
  return colour;
}
`;

// Everything in the roof (steel, liner sheets, rooflights) in one material.
// info.x says what it is: 0 = steel, 0.5 = rooflight, 1 = liner sheet; uv is
// metres along the hall and up the slope on the sheets. Nothing lights a roof
// from below in the sim, so the light bounced up off the floor is added here.
const ROOF_GLOW = 0.34;
const ROOF_FRAGMENT_HEAD = `
varying float vKind;
varying vec2 vAlong;
float lines(float x, float spacing, float width) {
  float w = max(fwidth(x), 1e-4) / spacing;
  float halfWidth = 0.5 * width / spacing;
  float d = abs(fract(x / spacing + 0.5) - 0.5);
  return clamp((halfWidth - d) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * halfWidth / w);
}
`;
const ROOF_FRAGMENT = `
float ribs = (1.0 - 0.10 * lines(vAlong.x, 0.2, 0.03)) * (1.0 - 0.06 * lines(vAlong.y, 1.1, 0.01));
float panes = (1.0 - 0.22 * lines(vAlong.x, 0.076, 0.012)) * (1.0 - 0.18 * lines(vAlong.y, 0.11, 0.012))
  * (1.0 + 0.35 * lines(vAlong.x + 0.2, 0.5, 0.03));
if (vKind > 0.75) diffuseColor.rgb *= ribs;
else if (vKind > 0.25) diffuseColor.rgb *= panes;
`;

const OAK_FRAGMENT = `
float wander = texture2D(macroNoise, vAlong * vec2(0.5, 0.35)).r;
float broad = texture2D(macroNoise, vec2(vAlong.x * 1.6 + wander * 0.12, vAlong.y * 0.11)).r;
float fine = texture2D(macroNoise, vec2(vAlong.x * 9.0 + wander * 0.5, vAlong.y * 0.3)).r;
diffuseColor.rgb *= 0.72 + 0.34 * broad + 0.22 * fine;
`;

type Patch = { vertexHead: string; vertex: string; fragmentHead: string; colour: string; normal?: string; glow?: number; uniforms?: Record<string, THREE.IUniform>; key?: string };

/** A standard material with bits of its own in its shader. */
function patched(name: string, settings: THREE.MeshStandardMaterialParameters, noise: THREE.Texture, patch: Patch) {
  const material = new THREE.MeshStandardMaterial(settings);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.macroNoise = { value: noise };
    Object.assign(shader.uniforms, patch.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${patch.vertexHead}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${patch.vertex}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${patch.fragmentHead}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${patch.colour}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${patch.normal ?? ""}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${patch.glow ? `totalEmissiveRadiance += diffuseColor.rgb * ${patch.glow.toFixed(2)};` : ""}`);
  };
  material.customProgramCacheKey = () => `club-hall-${name}${patch.key ?? ""}`;
  if (patch.glow) material.userData.glow = patch.glow; // (for headset.ts, which leaves `glow` out)
  return material;
}

/* ------------------------------------------------------------------ */
/* The hall                                                            */
/* ------------------------------------------------------------------ */

export type MaterialName = "wall" | "roof" | "glow" | "oak" | "matte" | "satin" | "metal" | "clear" | "mesh" | "letters" | "sign" | "view";
type Batch = {
  material: MaterialName;
  roof: boolean;
  positions: number[];
  normals: number[];
  colours: number[];
  uvs: number[];
  info: number[];
  indices: number[];
};
export type WallName = "a" | "b" | "c" | "d";

export type ClubHallOptions = {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** The way the drivers look (radians, from +x towards +z). */
  facing: number;
  /** The hoop behind the rostrum is folded up, clear of the drivers' heads. */
  hoopFolded: boolean;
  /** For the sketch on the whiteboard. */
  track: BuiltTrack;
  trackLength: number;
  trackWidth: number;
  random: () => number;
  anisotropy: number;
  /** Which hall: the other clubs' walls and roofs are in fodHall.ts, holbeachHall.ts, rugHall.ts, ewsHall.ts, ketteringHall.ts, umccHall.ts, creweHall.ts, stokeHall.ts and stAustellHall.ts. */
  kind?: HallKind;
  /** The middles of the track's own tables. */
  tables?: THREE.Vector3[];
  /** The rostrum: its middle, and how long and high it is. */
  stage: { x: number; z: number; long: number; high: number };
  /** The gap between the track and each wall (m). */
  gaps: Record<WallName, number>;
  /** Loads one of the site's pictures. */
  picture: (path: string, colour: boolean) => Promise<THREE.Texture>;
};

/** What fodHall.ts, holbeachHall.ts and rugHall.ts build with. */
export type ClubHallTools = {
  walls: Record<WallName, Frame>;
  length: number;
  width: number;
  ridge: number;
  bays: number[];
  keepClear: Record<WallName, Pair[]>;
  noBoards: Record<WallName, Pair[]>;
  batch: (material: MaterialName, roof: boolean) => Batch;
  add: (material: MaterialName, frame: Frame, shape: THREE.BufferGeometry, colour: number, roof: boolean) => void;
  box: (material: MaterialName, frame: Frame, colour: number, pos: Triple, dims: Triple, roof?: boolean, brightness?: number) => void;
  bar: (material: MaterialName, frame: Frame, colour: number, from: Triple, to: Triple, dims: Pair, roof?: boolean, brightness?: number) => void;
  disc: (frame: Frame, colour: number, pos: Triple, radius: number, deep: number, material?: MaterialName) => void;
  runningMan: (side: Frame, u: number, v: number, height: number, colour: number, material: MaterialName, z: number, brightness?: number) => void;
  arrow: (side: Frame, u: number, v: number, height: number, colour: number, material: MaterialName, z: number, brightness?: number) => void;
  letters: (frame: Frame, text: string, colour: number, pos: Triple, height: number) => void;
  /** Says a lamp is here, for the light on the walls. */
  lampAt: (frame: Frame) => void;
  shapes: { disc: THREE.BufferGeometry; ball: THREE.BufferGeometry };
};

export function buildClubHall(parent: THREE.Object3D, keep: Keep, options: ClubHallOptions) {
  const { bounds, facing, hoopFolded, track, trackLength, trackWidth, random, anisotropy, kind = "", stage, gaps, picture } = options;
  const fod = kind === "fod";
  const holbeach = kind === "holbeach";
  const rug = kind === "rugracers";
  const ews = kind === "ews";
  const kettering = kind === "kettering";
  const umcc = kind === "umcc";
  const crewe = kind === "crewe";
  const stoke = kind === "stoke";
  const stAustell = kind === "staustell";

  // A frame for each wall: origin at its left-hand bottom corner as seen from
  // inside the hall, x along it to the right, y up, z into the hall.
  const f = new THREE.Vector3(Math.round(Math.cos(facing)), 0, Math.round(Math.sin(facing)));
  const r = new THREE.Vector3(-f.z, 0, f.x);
  const size = new THREE.Vector3(bounds.maxX - bounds.minX, 0, bounds.maxZ - bounds.minZ);
  const centre = new THREE.Vector3((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2);
  /** Length of the hall from the rostrum wall to the far gable, and its width. */
  const length = Math.abs(f.dot(size));
  const width = Math.abs(r.dot(size));
  const ridge = ridgeHeight(width, length, kind);
  const up = new THREE.Vector3(0, 1, 0);
  const wallFrame = (along: THREE.Vector3, into: THREE.Vector3, ahead: number, right: number): Frame =>
    new THREE.Matrix4()
      .makeBasis(along, up, into)
      .setPosition(centre.clone().addScaledVector(f, (ahead * length) / 2).addScaledVector(r, (right * width) / 2));
  const back = f.clone().negate();
  const left = r.clone().negate();
  const walls: Record<WallName, Frame> = {
    a: wallFrame(r, back, 1, -1),
    b: wallFrame(back, left, 1, 1),
    c: wallFrame(left, f, -1, 1),
    d: wallFrame(f, r, -1, -1),
  };
  /** Stretches of each wall, along it, where nothing can stand: its doors. */
  const keepClear: Record<WallName, Pair[]> = { a: [], b: [], c: [], d: [] };
  /** Stretches the boards keep off too, though tables needn't: windows and so on. */
  const noBoards: Record<WallName, Pair[]> = { a: [], b: [], c: [], d: [] };
  /** Where wall d's whiteboard is (empty: there isn't one). */
  const whiteboards: Pair[] = [];

  // Columns: five bays like the real hall, more if it's longer. The second bay
  // from the rostrum end is the one with the two double doors. Shorter halls
  // have fewer bays, and leave out what no longer fits.
  let count = Math.max(5, Math.round((length - DOOR_BAY) / BAY) + 1);
  if (length < MIN_LENGTH) count = THREE.MathUtils.clamp(Math.trunc((length - DOOR_BAY) / 2.6) + 1, 3, 5);
  const doorBay = length >= DOOR_BAY + 3.6;
  if (!doorBay) count = 2;
  const plain = doorBay ? (length - DOOR_BAY) / (count - 1) : length / 2;
  /** Distances from the rostrum wall of the corners and the columns between. */
  const bays = fod ? fodBays(length) : holbeach ? holbeachBays(width) : rug ? rugBays(width) : ews ? ewsBays(length) : kettering ? ketteringBays(width) : umcc ? [0, width] : crewe ? creweBays(width) : stoke ? stokeBays(width) : stAustell ? stAustellBays(length) : [0];
  for (let i = 0; i < count && !kind; i += 1) bays.push(bays[i] + (i === 1 && doorBay ? DOOR_BAY : plain));

  // Merged geometry -----------------------------------------------------

  const batches = new Map<string, Batch>();
  const batch = (material: MaterialName, roof: boolean) => {
    const key = material + (roof ? "_roof" : "");
    let b = batches.get(key);
    if (!b) {
      b = { material, roof, positions: [], normals: [], colours: [], uvs: [], info: [], indices: [] };
      batches.set(key, b);
    }
    return b;
  };
  const boxShape = new THREE.BoxGeometry(1, 1, 1);
  const discShape = new THREE.CylinderGeometry(1, 1, 1, 16);
  const ballShape = new THREE.SphereGeometry(1, 10, 6);
  const paint = new THREE.Color();
  const point = new THREE.Vector3();
  const turn = new THREE.Matrix3();

  /** Adds a shape to a batch. Its uv is metres along and up from the wall's corner. */
  const add = (
    material: MaterialName,
    frame: Frame,
    shape: THREE.BufferGeometry,
    colour: number,
    roof: boolean,
    uvOffset: Pair = [0, 0],
    uvScale: Pair = [1, 1],
    brightness = 1
  ) => {
    const b = batch(material, roof);
    const first = b.positions.length / 3;
    const position = shape.getAttribute("position");
    const normal = shape.getAttribute("normal");
    turn.getNormalMatrix(frame);
    paint.setHex(colour).multiplyScalar(brightness);
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i);
      b.uvs.push(uvOffset[0] + point.x * uvScale[0], uvOffset[1] + point.y * uvScale[1]);
      point.applyMatrix4(frame);
      b.positions.push(point.x, point.y, point.z);
      point.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      b.normals.push(point.x, point.y, point.z);
      b.colours.push(paint.r, paint.g, paint.b);
      b.info.push(0, 0, 0, 0);
    }
    const index = shape.getIndex()!;
    for (let i = 0; i < index.count; i += 1) b.indices.push(first + index.getX(i));
  };

  /** A flat four-sided patch: corners anticlockwise as seen from its front. */
  const quad = (
    b: Batch,
    frame: Frame,
    corners: Triple[],
    normal: Triple,
    uvs: Pair[],
    colour: number,
    info: Array<[number, number, number, number]>
  ) => {
    const first = b.positions.length / 3;
    const n = new THREE.Vector3(...normal).transformDirection(frame);
    paint.setHex(colour);
    corners.forEach((corner, i) => {
      point.set(...corner).applyMatrix4(frame);
      b.positions.push(point.x, point.y, point.z);
      b.normals.push(n.x, n.y, n.z);
      b.colours.push(paint.r, paint.g, paint.b);
      b.uvs.push(...uvs[i]);
      b.info.push(...info[i]);
    });
    b.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };

  const scaled = (frame: Frame, pos: Triple, scale: Triple) =>
    frame
      .clone()
      .multiply(new THREE.Matrix4().makeScale(...scale).setPosition(...pos));
  const offset = (frame: Frame, x: number, y: number, z: number) =>
    frame.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z));

  const box = (
    material: MaterialName,
    frame: Frame,
    colour: number,
    pos: Triple,
    dims: Triple,
    roof = false,
    brightness = 1
  ) => add(material, scaled(frame, pos, dims), boxShape, colour, roof, [pos[0], pos[1]], [dims[0], dims[1]], brightness);
  const roofBox = (frame: Frame, colour: number, pos: Triple, dims: Triple) =>
    box("roof", frame, colour, pos, dims, true);

  /** A square bar between two points; dims is how wide and how deep. */
  const bar = (
    material: MaterialName,
    frame: Frame,
    colour: number,
    from: Triple,
    to: Triple,
    dims: Pair,
    roof = false,
    brightness = 1
  ) => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const long = a.distanceTo(b);
    const along = b.clone().sub(a).normalize();
    // Lines drawn on a wall lie flat on it; anything else has its width level.
    const across = along.clone().cross(Math.abs(b.z - a.z) < 1e-5 ? new THREE.Vector3(0, 0, 1) : up);
    if (across.length() < 1e-3) across.set(1, 0, 0);
    across.normalize();
    const deep = across.clone().cross(along).normalize();
    const lie = new THREE.Matrix4()
      .makeBasis(across.multiplyScalar(dims[0]), along.multiplyScalar(long), deep.multiplyScalar(dims[1]))
      .setPosition(a.add(b).multiplyScalar(0.5));
    add(material, frame.clone().multiply(lie), boxShape, colour, roof || material === "roof", [0, 0], [1, 1], brightness);
  };

  /** A disc standing this deep off pos. */
  const disc = (
    frame: Frame,
    colour: number,
    pos: Triple,
    radius: number,
    deep: number,
    material: MaterialName = "matte"
  ) => {
    const lie = new THREE.Matrix4()
      .makeRotationX(Math.PI / 2)
      .scale(new THREE.Vector3(radius, deep, radius))
      .setPosition(pos[0], pos[1], pos[2] + deep / 2);
    add(material, frame.clone().multiply(lie), discShape, colour, false);
  };

  /** Painted lettering centred on pos; height is that of a figure or capital. */
  const letters = (frame: Frame, text: string, colour: number, pos: Triple, height: number) => {
    const cell = LETTERING.indexOf(text);
    const half = (height / (text.length > 1 ? 0.33 : 0.73)) / 2;
    quad(
      batch("letters", false),
      frame,
      [
        [pos[0] - half, pos[1] - half, pos[2]],
        [pos[0] + half, pos[1] - half, pos[2]],
        [pos[0] + half, pos[1] + half, pos[2]],
        [pos[0] - half, pos[1] + half, pos[2]],
      ],
      [0, 0, 1],
      [
        [cell / 8, 0],
        [(cell + 1) / 8, 0],
        [(cell + 1) / 8, 1],
        [cell / 8, 1],
      ],
      colour,
      [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]
    );
  };

  // The shell -------------------------------------------------------------

  /** Blockwork from u0 to u1 along a wall, with its top at h0 and h1. */
  const wallStrip = (
    frame: Frame,
    u0: number,
    u1: number,
    h0: number,
    h1: number,
    id: number,
    drilled: number
  ) => {
    const info: [number, number, number, number] = [0, drilled, 0, id];
    quad(
      batch("wall", false),
      frame,
      [[u0, 0, 0], [u1, 0, 0], [u1, h1, 0], [u0, h0, 0]],
      [0, 0, 1],
      [[u0, 0], [u1, 0], [u1, h1], [u0, h0]],
      0xffffff,
      [info, info, info, info]
    );
  };

  /** Grey bricks on end over an opening. */
  const lintel = (frame: Frame, u0: number, u1: number) => {
    const wall = (["a", "b", "c", "d"] as const).findIndex((name) => walls[name] === frame);
    const info: [number, number, number, number] = [1, 0, wall, 5 + u0];
    quad(
      batch("wall", false),
      frame,
      [[u0, DOOR_TOP, 0.004], [u1, DOOR_TOP, 0.004], [u1, LINTEL_TOP, 0.004], [u0, LINTEL_TOP, 0.004]],
      [0, 0, 1],
      [[0, DOOR_TOP], [u1 - u0, DOOR_TOP], [u1 - u0, LINTEL_TOP], [0, LINTEL_TOP]],
      0xffffff,
      [info, info, info, info]
    );
  };

  const column = (frame: Frame, u: number, top: number) => {
    box("matte", frame, SAGE, [u, top / 2, 0.045], [0.16, top, 0.09]);
    box("matte", frame, 0x4a2c24, [u, 0.05, 0.05], [0.2, 0.1, 0.11]);
  };
  const skirting = (frame: Frame, long: number) =>
    box("matte", frame, SKIRTING, [long / 2, 0.055, 0.012], [long, 0.11, 0.024]);

  /** Height of the liner sheets above a point this far across the hall. */
  const roofAt = (across: number) => EAVES + (ridge - EAVES) * (1 - Math.abs((2 * across) / width - 1));

  const buildWalls = () => {
    // Long sides, a strip for each bay.
    for (const name of ["b", "d"] as const) {
      const side = walls[name];
      const onD = name === "d";
      const id = onD ? 3 : 1;
      for (let i = 0; i < bays.length - 1; i += 1) {
        const from = onD ? bays[i] : length - bays[i + 1];
        const to = onD ? bays[i + 1] : length - bays[i];
        // Wall D's first bay is drilled for climbing holds.
        const drilled = onD && i === 0 ? 1 : 0;
        wallStrip(side, from, to, EAVES, EAVES, id, drilled);
        if (from > 0.01) column(side, from, EAVES - 0.4);
      }
      box("matte", side, SAGE, [length / 2, EAVES - 0.5, 0.03], [length, 0.16, 0.06]);
      skirting(side, length);
    }

    // Gables: an odd number of bays, so the hoop is in the middle of one.
    const gableBays = width >= 6 ? Math.max(3, Math.floor(Math.floor(width / 5) / 2) * 2 + 1) : 1;
    for (const name of ["a", "c"] as const) {
      const side = walls[name];
      const edges = Array.from({ length: gableBays + 1 }, (_, i) => (width * i) / gableBays);
      edges.splice((gableBays - 1) / 2 + 1, 0, width / 2);
      for (let i = 0; i < edges.length - 1; i += 1) {
        const [u0, u1] = [edges[i], edges[i + 1]];
        wallStrip(side, u0, u1, roofAt(u0), roofAt(u1), name === "a" ? 0 : 2, name === "c" ? 1 : 0);
      }
      for (let i = 1; i < gableBays; i += 1) {
        const u = (width * i) / gableBays;
        column(side, u, roofAt(u) - 0.2);
      }
      box("matte", side, SAGE, [width / 2, EAVES - 0.7, 0.035], [width, 0.2, 0.07]);
      skirting(side, width);
      // Two small dark vents, high up under the rafters.
      for (const u of [width * 0.22, width * 0.78]) {
        box("matte", side, PLASTIC, [u, EAVES - 0.35, 0.02], [0.48, 0.46, 0.04]);
        box("matte", side, 0x24272c, [u, EAVES - 0.35, 0.03], [0.41, 0.39, 0.04]);
      }
    }
  };

  /** Roof sheeting, seen from below. */
  const sheet = (frame: Frame, x0: number, z0: number, x1: number, z1: number, y: number, colour: number, kind: number) => {
    const info: [number, number, number, number] = [kind, 0, 0, 0];
    quad(
      batch("roof", true),
      frame,
      [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]],
      [0, -1, 0],
      [[x0, z0], [x1, z0], [x1, z1], [x0, z1]],
      colour,
      [info, info, info, info]
    );
  };

  /** Where the lamps are, for the light on the walls. */
  const lampPlaces: THREE.Vector3[] = [];
  const lampAt = (frame: Frame) => void lampPlaces.push(new THREE.Vector3().setFromMatrixPosition(frame));
  const lamp = (frame: Frame) => {
    lampAt(frame);
    roofBox(frame, PALE_STEEL, [0, 0.08, 0], [0.12, 0.16, 0.12]);
    for (const x of [-0.17, 0.17]) {
      roofBox(frame, 0xb8bcbe, [x, 0, 0], [0.27, 0.06, 0.7]);
      box("glow", frame, 0xf5faff, [x, -0.032, 0], [0.22, 0.012, 0.64], true, 6.8);
    }
  };

  const buildRoof = () => {
    const rise = ridge - EAVES;
    const slope = Math.hypot(width / 2, rise);
    // A frame for each slope: x along the hall, y out through the roof, z up
    // the slope from the eaves. The right-hand one runs back from the far end.
    const slopeFrame = (along: number, across: number, x: number, z: number) => {
      const xAxis = new THREE.Vector3(along, 0, 0);
      const zAxis = new THREE.Vector3(0, rise, (across * width) / 2).normalize();
      return walls.d
        .clone()
        .multiply(new THREE.Matrix4().makeBasis(xAxis, zAxis.clone().cross(xAxis), zAxis).setPosition(x, EAVES, z));
    };
    const slopes = [slopeFrame(1, 1, 0, 0), slopeFrame(-1, -1, length, width)];
    const PURLIN = 0.15;
    const RAFTER = 0.36;
    const purlins = Math.max(4, Math.round(slope / 1.15));
    const lamps = Math.max(1, Math.round(slope / 5.5));
    slopes.forEach((t, s) => {
      const from = (i: number) => (s === 0 ? bays[i] : length - bays[i + 1]);
      const to = (i: number) => (s === 0 ? bays[i + 1] : length - bays[i]);
      sheet(t, 0, 0, length, slope, 0, LINER, 1);
      // Purlins, with a pair either side of the ridge.
      const at = [slope - 0.22];
      for (let i = 0; i < purlins; i += 1) at.push(((slope - 0.22) * (i + 0.25)) / purlins);
      for (const z of at) roofBox(t, STEEL, [length / 2, -PURLIN / 2, z], [length, PURLIN, 0.055]);
      for (let i = 0; i < bays.length - 1; i += 1) {
        const mid = (from(i) + to(i)) / 2;
        // Rooflights between the purlins on both slopes, and a joint.
        sheet(t, mid - 0.95, slope * 0.36, mid + 0.05, slope * 0.8, -0.015, 0xa2a19a, 0.5);
        for (const x of [mid - 0.97, mid + 0.07]) roofBox(t, STEEL, [x, -0.02, slope * 0.58], [0.04, 0.04, slope * 0.44]);
        roofBox(t, STEEL, [mid + 0.6, -PURLIN - 0.01, slope / 2], [0.02, 0.02, slope]);
      }
      // Portal frames: I-beams with a haunch at the eaves, paler on the gables.
      bays.forEach((bay, i) => {
        const v = THREE.MathUtils.clamp(bay, 0.1, length - 0.1);
        const x = s === 0 ? v : length - v;
        const gable = i === 0 || i === bays.length - 1;
        const colour = gable ? PALE_STEEL : STEEL;
        roofBox(t, colour, [x, -PURLIN - RAFTER / 2, slope / 2], [gable ? 0.14 : 0.03, RAFTER, slope]);
        for (const y of [-PURLIN - 0.01, -PURLIN - RAFTER]) roofBox(t, colour, [x, y, slope / 2], [0.18, 0.02, slope]);
        if (gable) return;
        bar("roof", t, colour, [x, -PURLIN - RAFTER - 0.3, 0], [x, -PURLIN - RAFTER, 1.5], [0.18, 0.02]);
        roofBox(t, colour, [x, -PURLIN - RAFTER - 0.1, 0.35], [0.03, 0.24, 0.7]);
        // Lamps under the frames: a pair of LED panels on the ridge (shared
        // between the slopes) and more down each slope.
        if (s === 0) lamp(offset(walls.d, v, ridge - 0.72, width / 2));
        for (let n = 0; n < lamps; n += 1)
          lamp(offset(t, x, -PURLIN - RAFTER - 0.12, (slope * (n + 0.42)) / (lamps + 0.25)));
      });
      // Cross bracing in the two end bays: two crosses up each slope.
      for (const end of [0, bays.length - 2]) {
        for (const k of [0, 1]) {
          const z0 = slope * (0.03 + 0.47 * k);
          const z1 = slope * (0.5 + 0.47 * k);
          bar("roof", t, STEEL, [from(end), -0.2, z0], [to(end), -0.2, z1], [0.06, 0.06]);
          bar("roof", t, STEEL, [from(end), -0.27, z1], [to(end), -0.27, z0], [0.06, 0.06]);
        }
      }
    });
    // Movement sensors on the frames, and two balls that never came down.
    for (let i = 1; i < bays.length - 1; i += 1)
      roofBox(slopes[i % 2 === 1 ? 0 : 1], WHITE, [i % 2 === 1 ? bays[i] : length - bays[i], -0.62, slope * 0.66], [0.16, 0.22, 0.12]);
    const far = bays[bays.length - 2];
    add("roof", scaled(slopes[0], [far - 0.1, -0.36, slope * 0.86], [0.1, 0.1, 0.1]), ballShape, 0xb52e42, true);
    add("roof", scaled(slopes[0], [far - 0.1, -0.36, slope * 0.74], [0.1, 0.1, 0.1]), ballShape, 0xc9a82a, true);
  };

  // What's on the walls ------------------------------------------------------

  const doorFrame = (side: Frame, u: number, wide: number) => {
    const T = 0.07;
    for (const x of [u - wide / 2 + T / 2, u + wide / 2 - T / 2])
      box("satin", side, FRAME, [x, DOOR_TOP / 2, 0.035], [T, DOOR_TOP, 0.07]);
    box("satin", side, FRAME, [u, DOOR_TOP - T / 2, 0.035], [wide - 2 * T, T, 0.07]);
    // The dark gap round the leaves.
    box("matte", side, BLACK, [u, DOOR_TOP / 2, 0.015], [wide - T, DOOR_TOP - T, 0.03]);
  };

  /**
   * Oak double door in a dark frame: two long narrow windows in each leaf, one
   * above the other, push plates in the middle and steel kick plates.
   */
  const doubleDoor = (side: Frame, u: number) => {
    doorFrame(side, u, DOUBLE_DOOR);
    const leaf = DOUBLE_DOOR / 2 - 0.07 - 0.005;
    for (const s of [-1, 1]) {
      const cu = u + s * (leaf / 2 + 0.003);
      box("oak", side, OAK, [cu, 1.018, 0.028], [leaf, 2.016, 0.03]);
      box("metal", side, STAINLESS, [cu, 0.085, 0.044], [leaf - 0.01, 0.15, 0.006]);
      const wu = u + s * 0.205;
      for (const [low, high] of [[1.2, 1.88], [0.24, 0.94]]) {
        const y = (low + high) / 2;
        box("oak", side, PALE_OAK, [wu, y, 0.034], [0.145, high - low + 0.035, 0.028]);
        box("satin", side, 0x1b2229, [wu, y, 0.037], [0.11, high - low, 0.028]);
      }
      box("metal", side, 0x8b7f72, [u + s * 0.062, 1.16, 0.044], [0.07, 0.46, 0.006]);
    }
    disc(side, STAINLESS, [u + 0.06, 0.82, 0.04], 0.025, 0.02, "metal");
  };

  /** Dark double door to the outside: steel, two tall panels, push bars. */
  const outsideDoor = (side: Frame, u: number) => {
    doorFrame(side, u, DOUBLE_DOOR);
    const navy = 0x34404c;
    const leaf = DOUBLE_DOOR / 2 - 0.07 - 0.005;
    for (const s of [-1, 1]) {
      const cu = u + s * (leaf / 2 + 0.003);
      box("satin", side, navy, [cu, 1.018, 0.022], [leaf, 2.016, 0.03]);
      // A raised rim round each leaf leaves a tall sunk panel.
      for (const x of [-1, 1]) box("satin", side, navy, [cu + x * (leaf / 2 - 0.06), 1.018, 0.033], [0.12, 2.016, 0.034]);
      for (const y of [0.11, 1.93]) box("satin", side, navy, [cu, y, 0.033], [leaf - 0.24, 0.2, 0.034]);
      box("metal", side, DULL_STAINLESS, [cu, 1, 0.085], [leaf - 0.14, 0.035, 0.03]);
      for (const x of [-1, 1]) box("metal", side, DULL_STAINLESS, [cu + x * (leaf / 2 - 0.08), 1, 0.065], [0.05, 0.08, 0.06]);
      box("matte", side, GREEN, [cu, 1.12, 0.041], [0.24, 0.05, 0.006]);
    }
  };

  /** Plain oak leaf, no window. */
  const singleDoor = (side: Frame, u: number) => {
    doorFrame(side, u, SINGLE_DOOR);
    const leaf = SINGLE_DOOR - 0.15;
    box("oak", side, OAK, [u, 1.018, 0.028], [leaf, 2.016, 0.03]);
    box("metal", side, STAINLESS, [u, 0.085, 0.044], [leaf - 0.01, 0.15, 0.006]);
    box("metal", side, STAINLESS, [u + leaf / 2 - 0.08, 1.02, 0.044], [0.045, 0.2, 0.006]);
    box("metal", side, STAINLESS, [u + leaf / 2 - 0.13, 1.04, 0.085], [0.13, 0.02, 0.02]);
    box("metal", side, STAINLESS, [u + leaf / 2 - 0.08, 1.04, 0.065], [0.02, 0.02, 0.05]);
  };

  /** The black numbers painted on the blocks, one course high. */
  const number = (side: Frame, text: string, u: number) => letters(side, text, BLACK, [u, 1.6875, 0.005], 0.23);

  /**
   * Basketball hoop: clear backboard in a black frame on a folding bracket.
   * Folded, the whole thing is up the wall with the board close against it.
   */
  const hoop = (side: Frame, u: number, folded = false) => {
    const t = offset(side, u, folded ? 0.95 : 0, 0);
    const W = 1.4;
    const LOW = 2.95;
    const HIGH = 3.75;
    const Z = folded ? 0.2 : 0.62;
    const mid = (LOW + HIGH) / 2;
    const pad = 0x2c3137;
    for (const s of [-1, 1]) {
      box("satin", t, BLACK, [s * (W / 2 - 0.02), mid, Z], [0.04, HIGH - LOW, 0.04], true);
      // The bracket: rails on the wall, rails behind the board, arms between.
      box("satin", t, BLACK, [s * 0.22, 3.5, 0.03], [0.06, 0.95, 0.06], true);
      box("satin", t, BLACK, [s * 0.22, 3.43, Z - 0.05], [0.05, 0.8, 0.05], true);
      for (const y of [3.2, 3.7]) bar("satin", t, BLACK, [s * 0.22, y + 0.12, 0.05], [s * 0.22, y, Z - 0.05], [0.04, 0.05], true);
      // Target square, and the pads on the bottom corners.
      box("satin", t, BLACK, [s * 0.28, 3.31, Z], [0.04, 0.42, 0.03], true);
      box("satin", t, pad, [s * (W / 2 - 0.01), LOW + 0.07, Z], [0.07, 0.16, 0.08], true);
    }
    box("satin", t, BLACK, [0, HIGH - 0.02, Z], [W, 0.04, 0.04], true);
    box("satin", t, pad, [0, LOW + 0.02, Z], [W + 0.06, 0.06, 0.07], true);
    for (const y of [3.1, 3.52]) box("satin", t, BLACK, [0, y, Z], [0.6, 0.04, 0.03], true);
    box("satin", t, BLACK, [0, 3.84, Z - 0.06], [0.5, 0.04, 0.04], true);
    box("satin", t, BLACK, [0, 3.45, Z - 0.06], [0.07, 0.75, 0.04], true);
    box("clear", t, 0xd9e6f2, [0, mid, Z], [W - 0.08, HIGH - LOW - 0.06, 0.008], true);
    // Rim and net.
    const RIM = 0.228;
    const yellow = 0xffd224;
    const ring = (angle: number, radius: number, drop: number): Triple => [
      Math.cos(angle) * radius,
      3.05 - drop,
      Z + 0.11 + RIM + Math.sin(angle) * radius,
    ];
    box("satin", t, yellow, [0, 3.04, Z + 0.06], [0.16, 0.1, 0.1], true);
    const turnBy = Math.PI * 2;
    for (let i = 0; i < 24; i += 1)
      bar("satin", t, yellow, ring((turnBy * i) / 24, RIM, 0), ring((turnBy * (i + 1)) / 24, RIM, 0), [0.02, 0.02], true);
    const STRANDS = 12;
    const ROWS = 5;
    const radii = [RIM, 0.2, 0.17, 0.145, 0.13, 0.14];
    for (let k = 0; k < ROWS; k += 1) {
      for (let i = 0; i < STRANDS; i += 1) {
        const a = (turnBy * (i + 0.5 * (k % 2))) / STRANDS;
        for (const dir of [-0.5, 0.5])
          bar(
            "matte",
            t,
            WHITE,
            ring(a, radii[k], (0.43 * k) / ROWS),
            ring(a + (dir * turnBy) / STRANDS, radii[k + 1], (0.43 * (k + 1)) / ROWS),
            [0.007, 0.007],
            true
          );
      }
    }
  };

  /** Stainless plate with two columns of seven slots. */
  const slattedGrill = (side: Frame, u: number) => {
    const Y = 2.64;
    box("metal", side, STAINLESS, [u, Y, 0.008], [0.68, 0.62, 0.016]);
    for (const c of [-0.155, 0.155]) {
      for (let i = 0; i < 7; i += 1) {
        const y = Y + (i - 3) * 0.077;
        box("matte", side, BLACK, [u + c, y, 0.011], [0.24, 0.034, 0.016]);
        for (const e of [-0.12, 0.12]) disc(side, BLACK, [u + c + e, y, 0.003], 0.017, 0.016);
      }
    }
    for (const x of [-0.31, 0.31]) for (const y of [-0.28, 0.28]) disc(side, 0x707478, [u + x, Y + y, 0.009], 0.006, 0.01);
  };

  /** Expanded-metal grill at floor level in a wooden frame. */
  const meshGrill = (side: Frame, u: number) => {
    const W = 0.74;
    const H = 0.54;
    const wood = 0x7a4527;
    const grey = 0x86847e;
    for (const x of [-1, 1]) {
      box("satin", side, wood, [u + x * (W / 2 - 0.02), H / 2, 0.03], [0.04, H, 0.06]);
      box("satin", side, 0x3a3f47, [u + x * (W / 2 - 0.065), H / 2, 0.02], [0.05, H - 0.08, 0.04]);
      box("matte", side, grey, [u + x * (W / 2 - 0.1), H / 2, 0.02], [0.025, H - 0.08, 0.03]);
    }
    for (const y of [0.02, H - 0.02]) box("satin", side, wood, [u, y, 0.03], [W, 0.04, 0.06]);
    for (const y of [0.055, H - 0.055]) box("matte", side, grey, [u, y, 0.02], [W - 0.18, 0.03, 0.03]);
    // The mesh itself: a texture that repeats every 16 cm.
    const hx = W / 2 - 0.09;
    const hy = H / 2 - 0.04;
    const corners: Pair[] = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]];
    quad(
      batch("mesh", false),
      side,
      corners.map(([x, y]): Triple => [u + x, H / 2 + y, 0.03]),
      [0, 0, 1],
      corners.map(([x, y]): Pair => [x / 0.16, y / 0.16]),
      grey,
      corners.map(() => [0, 0, 0, 0])
    );
  };

  /** Pale grill in two halves with sideways slats; some of them open. */
  const louvreGrill = (side: Frame, u: number, v: number) => {
    const W = 0.76;
    const H = 0.36;
    const pale = 0xb9bdbf;
    box("matte", side, 0x25282c, [u, v, 0.004], [W - 0.02, H - 0.02, 0.008]);
    for (const y of [-1, 1]) box("satin", side, pale, [u, v + y * (H / 2 - 0.015), 0.015], [W, 0.03, 0.03]);
    for (const x of [-1, 0, 1]) box("satin", side, pale, [u + x * (W / 2 - 0.015), v, 0.014], [0.03, H, 0.03]);
    for (const half of [-1, 1]) {
      for (let i = 0; i < 13; i += 1) {
        const open = half < 0 && i > 5;
        box("satin", side, open ? 0x949799 : pale, [u + half * 0.18, v + (i - 6) * 0.0235, 0.014], [0.33, open ? 0.006 : 0.014, 0.02]);
      }
    }
  };

  /** A line drawn on the wall, or on something standing off it by z. */
  const pen = (
    side: Frame,
    colour: number,
    a: Pair,
    b: Pair,
    wide: number,
    material: MaterialName = "matte",
    z = 0.022,
    brightness = 1
  ) => {
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.001)
      bar(material, side, colour, [a[0], a[1], z], [b[0], b[1], z], [wide, 0.002], false, brightness);
  };

  const whiteboard = (side: Frame, u: number) => {
    const W = 1.3;
    const H = 0.86;
    const Y = 1.42;
    const pink = 0x8c2452;
    box("satin", side, 0xeef0f1, [u, Y, 0.01], [W - 0.04, H - 0.04, 0.02]);
    for (const s of [-1, 1]) {
      box("satin", side, pink, [u + s * (W / 2 - 0.015), Y, 0.015], [0.03, H, 0.03]);
      box("satin", side, pink, [u, Y + s * (H / 2 - 0.015), 0.015], [W, 0.03, 0.03]);
    }
    // Today's track, sketched in marker pen the way round the designer draws it.
    const k = Math.min((W - 0.3) / trackLength, (H - 0.26) / trackWidth);
    const toBoard = (x: number, y: number): Pair => [u + (x - trackLength / 2) * k, Y - (y - trackWidth / 2) * k];
    const edge: Pair[] = [[0, 0], [trackLength, 0], [trackLength, trackWidth], [0, trackWidth]];
    edge.forEach((from, i) => pen(side, 0x6b6e77, toBoard(...from), toBoard(...edge[(i + 1) % 4]), 0.004));
    for (const pipe of track.pipes) pen(side, 0x2c303c, toBoard(pipe.a.x, pipe.a.y), toBoard(pipe.b.x, pipe.b.y), 0.007);
  };

  const cage = (side: Frame, u: number, v: number, dims: Triple, colour: number) => {
    const WIRE = 0.005;
    const nx = Math.round(dims[0] / 0.035);
    const ny = Math.round(dims[1] / 0.035);
    for (let i = 0; i <= nx; i += 1) {
      const x = u + dims[0] * (i / nx - 0.5);
      box("satin", side, colour, [x, v, dims[2]], [WIRE, dims[1], WIRE]);
      for (const s of [-1, 1]) box("satin", side, colour, [x, v + (s * dims[1]) / 2, dims[2] / 2], [WIRE, WIRE, dims[2]]);
    }
    for (let j = 0; j <= ny; j += 1) {
      const y = v + dims[1] * (j / ny - 0.5);
      box("satin", side, colour, [u, y, dims[2]], [dims[0], WIRE, WIRE]);
      for (const s of [-1, 1]) box("satin", side, colour, [u + (s * dims[0]) / 2, y, dims[2] / 2], [WIRE, WIRE, dims[2]]);
    }
  };

  const cagedFitting = (side: Frame, u: number, v: number) => {
    box("matte", side, PLASTIC, [u - 0.02, v, 0.05], [0.15, 0.17, 0.1]);
    disc(side, BLACK, [u + 0.03, v + 0.02, 0.09], 0.035, 0.03);
    cage(side, u, v, [0.28, 0.28, 0.18], 0x3c3b38);
  };

  /** The running figure on exit signs, this tall, heading left. */
  const runningMan = (side: Frame, u: number, v: number, height: number, colour: number, material: MaterialName, z: number, brightness = 1) => {
    const k = height / 10;
    const strokes: Array<[Pair, Pair, number]> = [
      [[-1.2, 2.6], [0.6, -0.8], 2], // body
      [[0.4, -0.6], [-1.8, -1.9], 1.2], [[-1.7, -1.6], [-1.4, -4.4], 1.1], // front leg
      [[0.6, -0.6], [1.6, -3], 1.2], [[1.4, -2.8], [3.8, -3.6], 1.1], // back leg
      [[-1.2, 2.6], [-3.4, 1], 0.9], [[-0.6, 2.6], [2.2, 1.2], 0.9], // arms
    ];
    for (const [a, b, wide] of strokes)
      pen(side, colour, [u + a[0] * k, v + a[1] * k], [u + b[0] * k, v + b[1] * k], wide * k, material, z, brightness);
    box(material, side, colour, [u - 1.9 * k, v + 4.2 * k, z], [1.7 * k, 1.7 * k, 0.002], false, brightness);
  };

  const arrow = (side: Frame, u: number, v: number, height: number, colour: number, material: MaterialName, z: number, brightness = 1) => {
    const tip: Pair = [u, v - height / 2];
    pen(side, colour, [u, v + height / 2], tip, height * 0.12, material, z, brightness);
    for (const s of [-1, 1])
      pen(side, colour, tip, [u + s * height * 0.28, tip[1] + height * 0.3], height * 0.12, material, z, brightness);
  };

  /** Lit exit sign in a wire cage. */
  const exitLight = (side: Frame, u: number) => {
    const Y = 2.66;
    const white = 0xf2ffff;
    box("matte", side, WHITE, [u, Y, 0.04], [0.42, 0.22, 0.08]);
    box("glow", side, 0x0dad99, [u, Y, 0.081], [0.38, 0.18, 0.004], false, 1.4);
    runningMan(side, u - 0.1, Y, 0.14, white, "glow", 0.085, 1.9);
    arrow(side, u + 0.03, Y, 0.12, white, "glow", 0.085, 1.9);
    box("glow", side, white, [u + 0.13, Y, 0.084], [0.06, 0.13, 0.003], false, 1.9);
    cage(side, u, Y, [0.5, 0.3, 0.13], 0xc9cece);
  };

  /** Green "Fire exit" sign on the lintel. */
  const fireExitSign = (side: Frame, u: number) => {
    const Y = (DOOR_TOP + LINTEL_TOP) / 2;
    const cream = 0xd8dfb4;
    box("matte", side, cream, [u, Y, 0.008], [0.46, 0.17, 0.008]);
    box("matte", side, GREEN, [u, Y, 0.01], [0.45, 0.16, 0.01]);
    letters(side, "Fire", cream, [u - 0.15, Y + 0.037, 0.018], 0.05);
    letters(side, "exit", cream, [u - 0.15, Y - 0.033, 0.018], 0.05);
    runningMan(side, u + 0.05, Y, 0.12, cream, "matte", 0.018);
    arrow(side, u + 0.17, Y, 0.11, cream, "matte", 0.018);
  };

  /** "Fire action" notice: blue heading, red and green panels. */
  const fireAction = (side: Frame, u: number) => {
    box("matte", side, WHITE, [u, 1.66, 0.004], [0.21, 0.36, 0.008]);
    box("matte", side, 0x234a9a, [u, 1.79, 0.006], [0.19, 0.06, 0.008]);
    for (const [y, colour] of [[1.725, RED], [1.67, GREEN], [1.615, GREEN], [1.55, RED]]) {
      box("matte", side, colour, [u, y, 0.006], [0.19, 0.045, 0.008]);
      box("matte", side, WHITE, [u + 0.02, y, 0.008], [0.11, 0.006, 0.008]);
    }
    box("matte", side, WHITE, [u - 0.03, 1.38, 0.004], [0.09, 0.13, 0.008]);
    box("matte", side, RED, [u - 0.03, 1.41, 0.006], [0.07, 0.05, 0.008]);
  };

  /**
   * Light switch, notice and fire call point beside a corner. dir: 1 at a
   * wall's left-hand end, -1 at its right.
   */
  const smallSigns = (side: Frame, u: number, dir: number) => {
    box("metal", side, DULL_STAINLESS, [u - dir * 0.2, 1.42, 0.012], [0.09, 0.09, 0.024]);
    box("matte", side, WHITE, [u, 1.38, 0.004], [0.16, 0.24, 0.008]);
    box("matte", side, 0xc03a7c, [u, 1.285, 0.006], [0.15, 0.035, 0.008]);
    for (let i = 0; i < 4; i += 1) box("matte", side, 0x7c869c, [u + 0.01, 1.46 - i * 0.035, 0.006], [0.1, 0.008, 0.008]);
    box("matte", side, RED, [u, 1.18, 0.025], [0.1, 0.1, 0.05]);
    box("matte", side, WHITE, [u, 1.18, 0.027], [0.055, 0.035, 0.052]);
  };

  const socket = (side: Frame, u: number, y: number, double: boolean) => {
    box("metal", side, DULL_STAINLESS, [u, y, 0.015], [double ? 0.15 : 0.09, 0.09, 0.03]);
    if (double) for (const x of [-0.038, 0.038]) box("matte", side, WHITE, [u + x, y - 0.008, 0.018], [0.045, 0.05, 0.032]);
    else box("matte", side, BLACK, [u, y, 0.018], [0.02, 0.035, 0.034]);
  };

  /** Climbing holds, bolted to the drilled blocks from above door height up. */
  const climbingHolds = (side: Frame, u0: number, u1: number, number_: number) => {
    const colours = [0x2b2d31, 0x3c3e42, 0x9b968a, 0xc2bdae, 0x9a843c, 0x6b675d];
    const columns = Math.max(1, Math.trunc((u1 - u0) / 0.45));
    const between = (low: number, high: number) => low + random() * (high - low);
    const used = new Set<string>();
    for (let i = 0; i < number_; i += 1) {
      const row = 2 + Math.floor(random() * 13);
      const col = Math.floor(random() * columns);
      // The holes are in the middle of the blocks, half a block along on every
      // other course.
      const u = (Math.ceil(u0 / 0.45) + col + (row % 2 === 1 ? 0.5 : 0)) * 0.45;
      if (used.has(`${col},${row}`) || u > u1) continue;
      used.add(`${col},${row}`);
      const radius = between(0.035, 0.07);
      const lie = new THREE.Matrix4()
        .makeRotationZ(random() * Math.PI * 2)
        .scale(new THREE.Vector3(radius * between(0.8, 1.5), radius, radius * between(0.7, 1.1)))
        .setPosition(u, DOOR_TOP + (row + 0.5) * 0.225, 0.015);
      add("matte", side.clone().multiply(lie), ballShape, colours[Math.floor(random() * colours.length)], false);
    }
  };

  // Features as numbered on the club's photos, clockwise from the hoop
  // opposite the drivers.

  /** Gable opposite the rostrum: hoop, number 4. */
  const buildWallA = () => {
    hoop(walls.a, width / 2);
    number(walls.a, "4", 0.45);
    smallSigns(walls.a, width - 0.36, -1);
  };

  /**
   * Long side on the drivers' right: outside door, number 1, slatted grill,
   * number 5, mesh grill, double door, number 2.
   */
  const buildWallB = () => {
    const side = walls.b;
    let door = 0.72 + DOUBLE_DOOR / 2;
    keepClear.b.push([0, door + DOUBLE_DOOR / 2 + 0.1]);
    fireAction(side, 0.17);
    number(side, "1", 0.5);
    outsideDoor(side, door);
    lintel(side, door - DOUBLE_DOOR / 2 - 0.05, door + DOUBLE_DOOR / 2 + 0.05);
    exitLight(side, door + 0.1);
    fireExitSign(side, door + 0.1);

    // The middle bay.
    if (doorBay) {
      const i = Math.floor((bays.length - 1) / 2);
      const mid = length - (bays[i] + bays[i + 1]) / 2;
      slattedGrill(side, mid);
      number(side, "5", mid + 0.06);
      meshGrill(side, mid);
      socket(side, mid - 1.1, 0.42, true);
    }

    if (length < 5.4) return;
    keepClear.b.push([length - 0.82 - DOUBLE_DOOR, length]);
    door = length - 0.72 - DOUBLE_DOOR / 2;
    doubleDoor(side, door);
    lintel(side, door - DOUBLE_DOOR / 2 - 0.05, door + DOUBLE_DOOR / 2 + 0.05);
    exitLight(side, door + 0.05);
    fireExitSign(side, door + 0.05);
    cagedFitting(side, door - 0.65, 2.7);
    number(side, "2", length - 0.52);
    fireAction(side, length - 0.2);
  };

  /** Gable behind the rostrum: hoop, number 3, and the climbing wall. */
  const buildWallC = () => {
    smallSigns(walls.c, 0.36, 1);
    hoop(walls.c, width / 2, hoopFolded);
    number(walls.c, "3", width - 0.45);
    if (width >= 5) climbingHolds(walls.c, width - Math.min(3.4, width / 2 - 1.6), width - 0.25, 26);
  };

  /**
   * Long side on the drivers' left: two double doors, two grills, whiteboard,
   * another grill, single door.
   */
  const buildWallD = () => {
    const side = walls.d;
    climbingHolds(side, 0.25, bays[1] - 0.3, 20);
    socket(side, bays[1] - 0.45, 0.62, true);
    box("matte", side, PLASTIC, [bays[1] - 0.46, 1.5, 0.03], [0.13, 0.13, 0.06]);
    box("matte", side, BLACK, [bays[1] - 0.27, 1.5, 0.025], [0.09, 0.12, 0.05]);

    const n = bays.length - 1;
    if (doorBay) {
      // The two double doors, 60 cm apart, under one long lintel.
      const from = bays[1] + 0.08;
      const to = bays[2] - 0.08;
      keepClear.d.push([from, to]);
      const first = (from + to) / 2 - (DOOR_GAP + DOUBLE_DOOR) / 2 + 0.04;
      const second = first + DOUBLE_DOOR + DOOR_GAP;
      const panel = first - DOUBLE_DOOR / 2 - from;
      lintel(side, from, to);
      doubleDoor(side, first);
      doubleDoor(side, second);
      box("matte", side, WHITE, [from + panel / 2, DOOR_TOP / 2, 0.01], [panel, DOOR_TOP, 0.03]);
      louvreGrill(side, second - 0.35, 2.84);
      box("matte", side, WHITE, [second + 0.06, 2.48, 0.035], [0.38, 0.11, 0.07]);
      box("glow", side, 0xd9f2eb, [second + 0.06, 2.48, 0.071], [0.33, 0.07, 0.004], false, 0.9);
      box("glow", side, 0x33ff80, [second + 0.19, 2.45, 0.074], [0.02, 0.012, 0.004], false, 2.4);
      disc(side, WHITE, [second + 0.62, 2.62, 0], 0.065, 0.06);
      disc(side, WHITE, [second + 0.62, 2.62, 0], 0.05, 0.09);
    }

    if (n >= 5) {
      // Next bay: a grill over a bricked-up opening, a switch, a dark vent up high.
      const w = bays[3] - bays[2];
      louvreGrill(side, bays[2] + w * 0.62, 2.96);
      lintel(side, bays[2] + w * 0.42, bays[2] + w * 0.9);
      socket(side, bays[2] + 0.3, 1.4, false);
      box("matte", side, PLASTIC, [bays[2] + w * 0.55, 4.6, 0.02], [0.8, 0.6, 0.04]);
      box("matte", side, 0x2b2d30, [bays[2] + w * 0.55, 4.6, 0.03], [0.72, 0.52, 0.04]);
    }

    if (n >= 4) {
      // Last bay but one: the whiteboard, with a grill above.
      const board = (bays[n - 2] + bays[n - 1]) / 2 - 0.1;
      whiteboard(side, board);
      whiteboards.push([board - 0.7, board + 0.7]);
      louvreGrill(side, board + 0.15, 2.9);
      socket(side, bays[n - 2] - 0.2, 1.3, false);
    }

    // Last bay: the single door, right beside the column, then a caged fitting.
    const door = bays[n - 1] + 0.1 + SINGLE_DOOR / 2;
    keepClear.d.push([bays[n - 1], door + SINGLE_DOOR / 2 + 0.2]);
    singleDoor(side, door);
    lintel(side, door - SINGLE_DOOR / 2, door + SINGLE_DOOR / 2 + 0.08);
    box("matte", side, BLACK, [door + SINGLE_DOOR / 2 + 0.12, 1.5, 0.03], [0.09, 0.14, 0.06]);
    if (length - door < 1.3) return;
    box("matte", side, 0x8d8c84, [door + 1, 2.36, 0.04], [0.12, 0.17, 0.08]);
    cagedFitting(side, length - 0.75, 3.75);
  };

  /** Bare concrete showing on the floor, as [x, z, x, z]. */
  let bare: Array<[number, number, number, number]> = [];
  /** What the lamps give the walls. */
  let wallLight: THREE.DataTexture;
  const light = rug || umcc ? null : HALL_LIGHT[kind || "club"];
  if (kind) {
    const tools = { walls, length, width, ridge, bays, keepClear, noBoards, batch, add, box, bar, disc, runningMan, arrow, letters, lampAt, shapes: { disc: discShape, ball: ballShape } };
    if (holbeach) buildHolbeachHall(tools, stage);
    else if (rug) lampPlaces.push(...buildRugHall(tools));
    else if (ews) buildEwsHall(tools, gaps, options.tables ?? []);
    else if (kettering) buildKetteringHall(tools, gaps);
    else if (crewe) buildCreweHall(tools, gaps);
    else if (stoke) buildStokeHall(tools, gaps);
    else if (stAustell) buildStAustellHall(tools);
    else if (umcc) lampPlaces.push(...buildUmccHall(tools, stage));
    else bare = buildFodHall(tools, gaps);
  } else {
    buildWalls();
    buildRoof();
    buildWallA();
    buildWallB();
    buildWallC();
    buildWallD();
  }
  wallLight = keep(rugLight(lampPlaces, walls, length, width, ridge, light ? light.cut : umcc ? UMCC_LAMP_CUT : undefined));

  // One mesh per material -----------------------------------------------------

  const noise = keep(makeNoiseTexture(random, anisotropy));
  const along = "varying vec2 vAlong;\n";
  const painted = holbeach ? HOLBEACH_WALL : rug ? RUG_WALL : ews ? EWS_WALL : kettering ? KETTERING_WALL : umcc ? UMCC_WALL : crewe ? CREWE_WALL : stoke ? STOKE_WALL : stAustell ? ST_AUSTELL_WALL : PAINTED_WALL;
  const materials: Record<MaterialName, () => THREE.Material> = {
    wall: () =>
      patched(kind ? `painted-${kind}` : "wall", { roughness: kind ? 0.8 : 0.92 }, noise, {
        vertexHead: WALL_VERTEX_HEAD,
        vertex: WALL_VERTEX,
        fragmentHead: `uniform sampler2D lampMap;\nuniform vec3 hallSize;\n${kind ? WALL_FRAGMENT_HEAD.replace(/vec3 blockwork\(\) \{[\s\S]*$/, `vec3 blockwork() {${light ? lampLit(painted, light) : painted}}`) : lampLit(WALL_FRAGMENT_HEAD, HALL_LIGHT.club, LAMP_ON_BLOCKS)}`,
        colour: "diffuseColor.rgb = blockwork();",
        normal: "normal = normalize(normal + normalize(vRight) * blockTilt.x + normalize(vUp) * blockTilt.y);",
        uniforms: { lampMap: { value: wallLight }, hallSize: { value: new THREE.Vector3(width, length, ridge) } },
      }),
    roof: () =>
      patched("roof", { vertexColors: true, roughness: 0.7 }, noise, {
        vertexHead: `attribute vec4 info;\nvarying float vKind;\n${along}`,
        vertex: "vKind = info.x;\nvAlong = uv;",
        fragmentHead: ROOF_FRAGMENT_HEAD,
        // (daylight still comes in at a rooflight)
        colour: `${kettering || umcc ? KETTERING_ROOF : crewe ? CREWE_ROOF : stoke ? STOKE_ROOF : stAustell ? ST_AUSTELL_ROOF : ROOF_FRAGMENT}\nif (vKind < 0.25 || vKind > 0.75) diffuseColor.rgb *= ${(light?.roof ?? (rug ? RUG_ROOF : 1)).toFixed(2)};`,
        key: `-${kind}`,
        glow: kettering ? KETTERING_GLOW : umcc ? UMCC_GLOW : crewe ? CREWE_GLOW : stoke ? STOKE_GLOW : stAustell ? ST_AUSTELL_GLOW : ROOF_GLOW,
      }),
    oak: () =>
      patched("oak", { vertexColors: true, roughness: 0.45 }, noise, {
        vertexHead: along,
        vertex: "vAlong = uv;",
        fragmentHead: `uniform sampler2D macroNoise;\n${along}`,
        colour: OAK_FRAGMENT,
      }),
    glow: () => new THREE.MeshBasicMaterial({ vertexColors: true }),
    matte: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
    satin: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 }),
    metal: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.6 }),
    clear: () =>
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, transparent: true, opacity: 0.1, depthWrite: false }),
    mesh: () =>
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, map: keep(makeMeshTexture(anisotropy)) }),
    view: () => (kettering ? streetMaterial(noise) : viewMaterial(noise, holbeach ? HOLBEACH_VIEW : undefined)),
    sign: () => {
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
      if (kettering) material.map = keep(ketteringSigns(anisotropy));
      else if (umcc) material.map = keep(umccSigns(anisotropy));
      else if (crewe) material.map = keep(creweSigns(anisotropy));
      else picture(rug ? RUG_SHEET : ews ? EWS_SHEET : "/textures/banner/forest_oak_barn.webp", true)
        .then((map) => {
          material.map = map;
          material.needsUpdate = true;
        })
        .catch(() => undefined);
      return material;
    },
    letters: () =>
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.85,
        map: keep(makeLetteringTexture(anisotropy)),
        transparent: true,
        depthWrite: false,
      }),
  };
  const made = new Map<MaterialName, THREE.Material>();
  /** The roof, lamps and hoops: out of the way for the top-down camera. */
  const roof = new THREE.Group();
  parent.add(roof);
  const backdrop: THREE.Mesh[] = [];
  for (const b of batches.values()) {
    if ((!light || light.gloom) && !["wall", "roof", "glow", "sign"].includes(b.material)) rugDim(b.positions, b.colours, light ? light.gloom : umcc ? UMCC_GLOOM : undefined);
    const geometry = keep(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(b.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(b.normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(b.uvs, 2));
    if (b.material !== "wall") geometry.setAttribute("color", new THREE.Float32BufferAttribute(b.colours, 3));
    if (b.material === "wall" || b.material === "roof")
      geometry.setAttribute("info", new THREE.Float32BufferAttribute(b.info, 4));
    geometry.setIndex(b.indices);
    let material = made.get(b.material);
    if (!material) {
      material = keep(materials[b.material]());
      made.set(b.material, material);
    }
    const mesh = new THREE.Mesh(geometry, material);
    if (b.material === "wall" || b.material === "roof") backdrop.push(mesh);
    mesh.userData.noBake = true; // walls and roof don't shade the floor
    (b.roof ? roof : parent).add(mesh);
  }
  for (const shape of [boxShape, discShape, ballShape]) shape.dispose();

  return { length, width, bays, walls, keepClear, noBoards, whiteboards, roof, backdrop, bare, noise };
}
