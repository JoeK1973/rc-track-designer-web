// What the clubs' own halls (fodHall.ts, holbeachHall.ts) are both built with:
// flat patches, curtains, door frames, exit signs, and keeping count of what's
// on each wall. (In the Godot game holbeach_hall.gd gets these from fod_hall.gd.)

import * as THREE from "three";
import type { ClubHallTools, Frame, MaterialName, Pair, Triple, WallName } from "./clubHall";

const PAINTED = 0xe6e5de;
const BLACK = 0x17181a;
const WHITE = 0xe8e8e4;
const RED = 0xb82226;

/** A colour part of the way to white (above 0) or black (below). */
export function shade(colour: number, by: number) {
  const part = (v: number) => Math.round(by > 0 ? v + (255 - v) * by : v * (1 + by));
  return (part(colour >> 16) << 16) | (part((colour >> 8) & 255) << 8) | part(colour & 255);
}

/** head: the height of the tops of the doors. */
export function hallFittings(tools: ClubHallTools, HEAD: number) {
  const { length, width, keepClear, noBoards, batch, add, box, bar, runningMan, arrow, shapes } = tools;
  const taken: Record<WallName, Pair[]> = { a: [], b: [], c: [], d: [] };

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

  const exitBox = (side: Frame, u: number, y: number) => {
    box("matte", side, WHITE, [u, y, 0.025], [0.44, 0.19, 0.05]);
    box("glow", side, 0x088047, [u, y, 0.051], [0.41, 0.16, 0.004], false, 0.96);
    runningMan(side, u - 0.1, y, 0.12, 0xf2ffff, "glow", 0.055, 1.04);
    arrow(side, u + 0.05, y, 0.1, 0xf2ffff, "glow", 0.055, 1.04);
  };

  /** A pleated curtain from u0 to u1, standing z off the wall, with a hem (this light: 1 is the same). */
  const curtain = (side: Frame, u0: number, u1: number, low: number, high: number, z: number, colour: number, hem = 0.12) => {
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
      for (const [y, lit] of [[low, hem], [low + 0.07, hem], [low + 0.07, 1], [high, 0.9]]) {
        const at = new THREE.Vector3(u, y, z + 0.035 * fold).applyMatrix4(side);
        paint.setHex(shade(colour, (0.62 + 0.38 * (fold * 0.5 + 0.5)) * lit - 1));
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

  const extinguisher = (side: Frame, u: number) => {
    const stand = new THREE.Matrix4().makeScale(0.075, 0.42, 0.075).setPosition(u, 0.72, 0.09);
    add("satin", side.clone().multiply(stand), shapes.disc, RED, false);
    box("satin", side, BLACK, [u, 0.98, 0.09], [0.05, 0.1, 0.09]);
    bar("satin", side, BLACK, [u + 0.03, 0.98, 0.1], [u + 0.09, 0.62, 0.12], [0.02, 0.02]);
    box("matte", side, RED, [u, 1.36, 0.004], [0.1, 0.17, 0.008]);
    box("matte", side, 0x224ca0, [u, 1.53, 0.004], [0.1, 0.12, 0.008]);
  };

  return { taken, poly, room, frameRound, exitBox, curtain, extinguisher };
}
