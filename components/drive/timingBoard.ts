// The timing board in a corner of an indoor hall, turned to face the drivers (see
// cornerSpot in lib/hallBoards.ts): a tall LED board like the clubs', with the time,
// round, heat, leader's laps and the cars in first to tenth place. It stands on a
// tripod, as the clubs' does (Joe's photo), and shows what the race information board does.
//
// Its front is a picture (the game's tools/make_timing_board.py). The LEDs are one
// mesh whose texture coordinates point each segment at its digit's column and its
// own row in a little texture, so lighting a number only changes that. The Godot
// game's scripts/timing_board.gd is the same: keep them so.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TIMING_SIZE, TRIPOD, TRIPOD_BACK } from "@/lib/hallBoards";
import type { BoardState } from "@/lib/online/raceBoard";
import { boardDigits, DIGITS } from "./infoBoard";

const COLUMNS = 32;
const ROWS = 8;
const COLON = 31;
const AMBER = [255, 206, 48, 255];
const RED = [255, 75, 63, 255];
const AMBERS = new Set([1, 2, 3, 4, 7, 8, 9, 10, 11, COLON]);
/** The front, in pixels from its top left (as the picture's drawn). */
const [W, H] = [500, 1000];
/** From the floor to its bottom edge. */
const FEET = 0.95;

/** Where each digit is: x, y, height, in the order of timingDigits. */
const PLACES: Array<[number, number, number]> = [
  [40, 220, 90], [97, 56, 100], [173, 56, 100], [277, 56, 100], [353, 56, 100], [344, 220, 90], [410, 220, 90], [186, 365, 100], [258, 365, 100],
  ...Array.from({ length: 10 }, (_, i): [number, number, number] => [32 + 94 * (i % 5), 612 + 185 * Math.floor(i / 5), 108]),
];

/** Round, time, heat, laps, then the last figure of each car's number (car 10 is 0). */
export function timingDigits(state: BoardState) {
  const all = boardDigits(state);
  return all.slice(0, 9) + Array.from({ length: 10 }, (_, i) => all[10 + 2 * i]).join("");
}

function ledGeometry() {
  const unit = TIMING_SIZE[0] / W;
  const positions: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  const put = (points: Array<[number, number]>, column: number, row: number) => {
    for (let i = 1; i < points.length - 1; i += 1)
      for (const [x, y] of [points[0], points[i], points[i + 1]]) {
        positions.push((x - W / 2) * unit, (H / 2 - y) * unit, 0);
        uvs.push((column + 0.5) / COLUMNS, (row + 0.5) / ROWS);
        normals.push(0, 0, 1);
      }
  };
  PLACES.forEach(([left, top, h], column) => {
    const t = h * 0.13;
    const [x0, x1, y0, y1, mid] = [t / 2, h * 0.56 - t / 2, t / 2, h - t / 2, h / 2];
    [[x0, y0, x1, y0], [x1, y0, x1, mid], [x1, mid, x1, y1], [x0, y1, x1, y1], [x0, mid, x0, y1], [x0, y0, x0, mid], [x0, mid, x1, mid]].forEach(([ax, ay, bx, by], s) => {
      const long = Math.hypot(bx - ax, by - ay);
      const [ux, uy] = [(bx - ax) / long, (by - ay) / long];
      // Along it from its start, and to the side.
      const at = (from: number, side: number): [number, number] => [left + ax + ux * from - uy * side, top + ay + uy * from + ux * side];
      const [a, b, half] = [t * 0.15, long - t * 0.15, t / 2];
      put([at(a, 0), at(a + half, half), at(b - half, half), at(b, 0), at(b - half, -half), at(a + half, -half)], column, s);
    });
  });
  for (const y of [86, 126]) put([[246, y - 7], [260, y - 7], [260, y + 7], [246, y + 7]], COLON, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geometry;
}

/** The group's origin is on the floor under it, its front facing +Z. */
export function createTimingBoard(anisotropy: number) {
  const group = new THREE.Group();
  const [width, height] = TIMING_SIZE;
  const middle = FEET + height / 2;
  const painted = (part: THREE.BufferGeometry, hex: number) => {
    const colour = new THREE.Color(hex);
    part.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: 24 }, () => colour.toArray()).flat(), 3));
    return part;
  };
  /** A square black rod from a to b. */
  const rod = (a: THREE.Vector3, b: THREE.Vector3, thick: number) => {
    const along = b.clone().sub(a).normalize();
    const side = along.clone().cross(Math.abs(along.x) < 0.7 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const frame = new THREE.Matrix4().makeBasis(side, along, side.clone().cross(along)).setPosition(a.clone().add(b).multiplyScalar(0.5));
    return painted(new THREE.BoxGeometry(thick, a.distanceTo(b), thick).applyMatrix4(frame), 0x09090a);
  };
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // The tripod, behind it: a post, a bar under the board and three legs with their braces.
  const back = -TRIPOD_BACK;
  const parts = [
    painted(new THREE.BoxGeometry(width, height, 0.058).translate(0, middle, -0.03), 0x9e9e99),
    rod(at(0, 0.3, back), at(0, FEET + 0.95, back), 0.05),
    rod(at(-width / 2 - 0.04, FEET - 0.02, -0.05), at(width / 2 + 0.04, FEET - 0.02, -0.05), 0.045),
    rod(at(0, 0.72, back), at(0, 0.84, back), 0.085),
    rod(at(0, 0.3, back), at(0, 0.38, back), 0.075),
  ];
  for (let i = 0; i < 3; i += 1) {
    const [x, z] = [Math.sin((Math.PI * 2 * i) / 3), Math.cos((Math.PI * 2 * i) / 3)]; // (one straight ahead)
    const foot = at(x * TRIPOD, 0.02, back + z * TRIPOD);
    const top = at(x * 0.04, 0.8, back + z * 0.04);
    parts.push(rod(top, foot, 0.032), rod(at(0, 0.34, back), top.clone().lerp(foot, 0.55), 0.022), rod(at(foot.x, 0.005, foot.z), at(foot.x, 0.05, foot.z), 0.05));
  }
  const caseShape = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  const picture = new THREE.TextureLoader().load("/textures/timing_board.webp");
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = anisotropy;
  const front = new THREE.MeshStandardMaterial({ map: picture, roughness: 0.45 });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), front);
  face.position.set(0, middle, 0.001);
  const data = new Uint8Array(COLUMNS * ROWS * 4);
  const texture = new THREE.DataTexture(data, COLUMNS, ROWS);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const lights = new THREE.MeshStandardMaterial({ color: 0x302a28, roughness: 0.4, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 1.5, side: THREE.DoubleSide });
  const leds = new THREE.Mesh(ledGeometry(), lights);
  leds.position.set(0, middle, 0.004);
  group.add(new THREE.Mesh(caseShape, paint), face, leds);
  let shown = "";
  return {
    group,
    update(state: BoardState) {
      const digits = timingDigits(state);
      if (digits === shown) return;
      shown = digits;
      data.fill(0);
      const light = (column: number, row: number) => data.set(AMBERS.has(column) ? AMBER : RED, (row * COLUMNS + column) * 4);
      [...digits].forEach((digit, column) => {
        for (let s = 0; s < 7; s += 1) if ((DIGITS[digit] ?? 0) & (1 << s)) light(column, s);
      });
      if (digits[1] !== " ") light(COLON, 0);
      texture.needsUpdate = true;
    },
    dispose() {
      for (const d of [caseShape, paint, picture, front, face.geometry, texture, lights, leds.geometry]) d.dispose();
    },
  };
}
