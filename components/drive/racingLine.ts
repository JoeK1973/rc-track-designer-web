// The racing line drawn on the carpet (toggled with a key, L by default): the
// same line as the Godot game's computer drivers (ai_driver.gd RacingLine)
// and the same colouring (racing_line_view.gd): red brake, blue coast, green
// power, or one colour.
//
// The line: the cheapest route on a 10 cm grid from just past the start line
// back to just before it (the line itself is blocked, so the route has to go
// the whole way round in the race direction), keeping clear of barriers,
// then pulled tight inside the lane and shaped for the quickest lap (wide
// entries, late apexes). What to do along it comes from a speed
// plan for the player's car: the fastest each point can be taken (corner
// grip), how fast the car can get there from behind (the motor's pull, which
// fades towards top speed) and how fast it can be and still brake in time.
// Braking sets the speed: red. Everywhere else: green (held at a corner's
// limit is still part throttle). Blue only for the short coast into a slow
// corner after a long run on power, as a quick driver does.

import * as THREE from "three";
import type { DistanceField } from "./laneLine";
import type { StartLine, Vec2 } from "./trackGeometry";
import type { LineStyle } from "./simPrefs";

export { LINE_STYLES, type LineStyle } from "./simPrefs";

const GRID = 0.1; // m, the route search's grid
const MIN_CLEAR = 0.14; // m from a barrier: room for half the car
const G = 9.81;
const GRIP_G = 1.85; // cornering the plan allows (the car manages about 2.1 g)
const BRAKE_DECEL = 9; // m/s² the plan brakes at
const COAST_SLOW = 0.6; // a corner is slow if its apex is under this share of the speed in
const COAST_RUN = 2; // m of power before it that makes it worth a coast
const COAST_TIME = 0.12; // s of coasting
// The car the line is optimised for (a quick club car: cornering g, braking
// m/s², standing pull m/s², top speed m/s) and how close to a barrier the
// line may go.
const OPT_GRIP = 2.0;
const OPT_BRAKE = 9;
const OPT_DRIVE = 16;
const OPT_TOP = 14.9;
const OPT_MARGIN = 0.23;
const WIDTH = 0.05; // m
const HEIGHT = 0.0025; // m above the carpet

export type RacingLine = { points: Vec2[]; curvature: number[] };

export const BRAKE = 0;
export const COAST = 1;
export const POWER = 2;

const PHASE_COLOURS = [0xf2291f, 0x338cff, 0x26e64d];
const STYLE_COLOURS: Record<Exclude<LineStyle, "multi">, number> = {
  white: 0xf2f2f2,
  yellow: 0xffd91a,
  cyan: 0x1ae6ff,
  magenta: 0xff40d9,
  orange: 0xff800d,
};


/** A binary min-heap of (key, value) for the route search. */
class MinHeap {
  keys: number[] = [];
  values: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, value: number) {
    const k = this.keys;
    const v = this.values;
    k.push(key);
    v.push(value);
    let i = k.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (k[parent] <= k[i]) break;
      [k[parent], k[i]] = [k[i], k[parent]];
      [v[parent], v[i]] = [v[i], v[parent]];
      i = parent;
    }
  }
  pop(): [number, number] {
    const k = this.keys;
    const v = this.values;
    const top: [number, number] = [k[0], v[0]];
    const lastK = k.pop()!;
    const lastV = v.pop()!;
    if (k.length > 0) {
      k[0] = lastK;
      v[0] = lastV;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len = abx * abx + aby * aby;
  if (len < 1e-12) return a;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len));
  return { x: a.x + abx * t, y: a.y + aby * t };
}

function resample(pts: Vec2[], spacing: number): Vec2[] {
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = dist(a, b);
    let d = spacing - carry;
    while (d <= seg) {
      out.push(lerp(a, b, d / seg));
      d += spacing;
    }
    carry = seg - (d - spacing);
  }
  return out;
}

/** The racing line for a track, or null if there's no start line or no way round. */
export function buildRacingLine(field: DistanceField, line: StartLine | null): RacingLine | null {
  if (!line || !field.bounds) return null;
  const g = GRID;
  const { x0: gx0, y0: gy0 } = field.bounds;
  const w = Math.floor((field.bounds.x1 - gx0) / g);
  const h = Math.floor((field.bounds.y1 - gy0) / g);
  const clear = new Float32Array(w * h);
  // Close the start line (a little past its ends).
  const alen = dist(line.a, line.b);
  const along = { x: (line.b.x - line.a.x) / alen, y: (line.b.y - line.a.y) / alen };
  const la = { x: line.a.x - along.x * 0.15, y: line.a.y - along.y * 0.15 };
  const lb = { x: line.b.x + along.x * 0.15, y: line.b.y + along.y * 0.15 };
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const p = { x: gx0 + i * g, y: gy0 + j * g };
      clear[j * w + i] = dist(closestOnSegment(p, la, lb), p) < 0.09 ? -1 : field.at(p.x, p.y);
    }
  }
  const centre = lerp(la, lb, 0.5);
  const cell = (p: Vec2) => {
    const i = Math.round((p.x - gx0) / g);
    const j = Math.round((p.y - gy0) / g);
    return i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i;
  };
  const source = cell({ x: centre.x + line.dir.x * 0.3, y: centre.y + line.dir.y * 0.3 });
  const goal = cell({ x: centre.x - line.dir.x * 0.3, y: centre.y - line.dir.y * 0.3 });
  if (source < 0 || goal < 0 || clear[source] < MIN_CLEAR || clear[goal] < MIN_CLEAR) return null;
  // Dijkstra; the cost rises near barriers, so the route keeps to the middle of narrow lanes.
  const best = new Float64Array(w * h).fill(Infinity);
  const from = new Int32Array(w * h).fill(-1);
  const heap = new MinHeap();
  best[source] = 0;
  heap.push(0, source);
  const steps = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
  while (heap.size > 0) {
    const [d0, c] = heap.pop();
    if (d0 > best[c]) continue;
    if (c === goal) break;
    const ci = c % w;
    const cj = Math.floor(c / w);
    for (const [di, dj, len] of steps) {
      const ni = ci + di;
      const nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
      const n = nj * w + ni;
      const room = clear[n];
      if (room < MIN_CLEAR) continue;
      const nd = d0 + len * g * (1 + 0.25 / Math.max(room - 0.1, 0.03));
      if (nd < best[n]) {
        best[n] = nd;
        from[n] = c;
        heap.push(nd, n);
      }
    }
  }
  if (from[goal] < 0) return null;
  const path: Vec2[] = [];
  for (let k = goal; k >= 0; k = from[k]) path.push({ x: gx0 + (k % w) * g, y: gy0 + Math.floor(k / w) * g });
  path.reverse();
  if (path.length < 30) return null;
  // Close the loop across the line, then smooth.
  path.push(path[0]);
  let points = resample(path, 0.1);
  points.pop();
  points = tighten(field, points);
  points = optimise(field, points);
  if (points.length <= 20) return null;
  return { points, curvature: measure(points) };
}

/** Lap time (s) round a closed line for the car the line is optimised for. */
function lapTime(pts: Vec2[], curv: number[]): number {
  const n = pts.length;
  const ds = pts.map((p, i) => dist(p, pts[(i + 1) % n]));
  const lim = curv.map((k) => Math.min(OPT_TOP, Math.sqrt((OPT_GRIP * G) / Math.max(k, 1e-3))));
  const v = lim.slice();
  // Start the passes from the slowest point so one lap closes the loop.
  let slow = 0;
  for (let i = 0; i < n; i += 1) if (lim[i] < lim[slow]) slow = i;
  for (let k = 0; k < n; k += 1) {
    const j = (slow + k) % n;
    const i = (j + 1) % n;
    const a = OPT_DRIVE * Math.max(0, 1 - v[j] / OPT_TOP);
    v[i] = Math.min(lim[i], Math.sqrt(v[j] * v[j] + 2 * a * ds[j]));
  }
  for (let k = 0; k < n; k += 1) {
    const i = (slow - k + n) % n;
    const j = (i + 1) % n;
    v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * OPT_BRAKE * ds[i]));
  }
  let t = 0;
  for (let i = 0; i < n; i += 1) t += ds[i] / Math.max(0.3, v[i]);
  return t;
}

function menger(a: Vec2, b: Vec2, c: Vec2): number {
  const ab = dist(a, b);
  const bc = dist(b, c);
  const ca = dist(c, a);
  const area2 = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  return ab * bc * ca < 1e-9 ? 0 : (2 * area2) / (ab * bc * ca);
}

/**
 * Moves the line sideways, a bump at a time, wherever that makes the lap
 * quicker: wide entries, late apexes and straighter exits rather than the
 * shortest way. Works on a coarse copy (30 cm) and resamples back to 10 cm.
 */
function optimise(field: DistanceField, points: Vec2[]): Vec2[] {
  let coarse: Vec2[] = [];
  for (let i = 0; i < points.length; i += 3) coarse.push(points[i]);
  const n = coarse.length;
  if (n < 20) return points;
  let curv = coarse.map((p, i) => menger(coarse[(i - 1 + n) % n], p, coarse[(i + 1) % n]));
  let best = lapTime(coarse, curv);
  const weights = [1, 0.8, 0.45, 0.15];
  let step = 0.06;
  for (let sweep = 0; sweep < 40; sweep += 1) {
    let improved = false;
    for (let c = 0; c < n; c += 1) {
      const p0 = coarse[(c - 1 + n) % n];
      const p1 = coarse[(c + 1) % n];
      const tl = dist(p0, p1) || 1;
      const nrm = { x: -(p1.y - p0.y) / tl, y: (p1.x - p0.x) / tl };
      for (const dir of [1, -1]) {
        const trial = coarse.slice();
        let clear = true;
        for (let k = -3; k <= 3; k += 1) {
          const i = (c + k + n) % n;
          const d = step * dir * weights[Math.abs(k)];
          const q = { x: trial[i].x + nrm.x * d, y: trial[i].y + nrm.y * d };
          if (field.at(q.x, q.y) < OPT_MARGIN) {
            clear = false;
            break;
          }
          trial[i] = q;
        }
        if (!clear) continue;
        const tc = curv.slice();
        for (let k = -4; k <= 4; k += 1) {
          const i = (c + k + n) % n;
          tc[i] = menger(trial[(i - 1 + n) % n], trial[i], trial[(i + 1) % n]);
        }
        const lt = lapTime(trial, tc);
        if (lt < best - 1e-5) {
          best = lt;
          coarse = trial;
          curv = tc;
          improved = true;
          break;
        }
      }
    }
    if (!improved) {
      if (step < 0.02) break;
      step *= 0.5;
    }
  }
  coarse.push(coarse[0]);
  let fine = resample(coarse, 0.1);
  fine.pop();
  // Smooth out the coarse corners for the curvature estimate.
  const m = fine.length;
  for (let it = 0; it < 6; it += 1) {
    fine = fine.map((p, i) => {
      const a = fine[(i - 1 + m) % m];
      const b = fine[(i + 1) % m];
      const q = { x: (a.x + p.x * 2 + b.x) * 0.25, y: (a.y + p.y * 2 + b.y) * 0.25 };
      return field.at(q.x, q.y) >= OPT_MARGIN - 0.02 ? q : p;
    });
  }
  return fine;
}

/** Pulls the line tight (shorter, straighter) while keeping the car's half width plus a margin away from the barriers. */
function tighten(field: DistanceField, start: Vec2[]): Vec2[] {
  const n = start.length;
  const centre = start;
  const room = centre.map((p) => Math.max(0, field.at(p.x, p.y) - 0.26));
  let points = start;
  for (let it = 0; it < 120; it += 1) {
    const next: Vec2[] = new Array(n);
    for (let i = 0; i < n; i += 1) {
      const mid = lerp(points[(i - 1 + n) % n], points[(i + 1) % n], 0.5);
      let q = lerp(points[i], mid, 0.5);
      const ox = q.x - centre[i].x;
      const oy = q.y - centre[i].y;
      const off = Math.hypot(ox, oy);
      if (off > room[i]) q = { x: centre[i].x + (ox / off) * room[i], y: centre[i].y + (oy / off) * room[i] };
      next[i] = q;
    }
    points = next;
  }
  // A little smoothing for the curvature estimate.
  for (let it = 0; it < 4; it += 1) {
    points = points.map((p, i) => {
      const a = points[(i - 1 + n) % n];
      const b = points[(i + 1) % n];
      return { x: (a.x + p.x * 2 + b.x) * 0.25, y: (a.y + p.y * 2 + b.y) * 0.25 };
    });
  }
  return points;
}

/** Menger curvature of each point with the points three either side. */
function measure(points: Vec2[]): number[] {
  const n = points.length;
  return points.map((b, i) => {
    const a = points[(i - 3 + n) % n];
    const c = points[(i + 3) % n];
    const ab = dist(a, b);
    const bc = dist(b, c);
    const ca = dist(c, a);
    const area2 = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    return ab * bc * ca < 1e-9 ? 0 : (2 * area2) / (ab * bc * ca);
  });
}

/** What to do at each point (BRAKE, COAST or POWER) for a car with this top speed (m/s) and standing-start pull (m/s²). */
/** The same line for a wider car: moved over wherever it's closer than margin (m) to a barrier (widened in the game's ai_driver.gd). */
export function widenedLine(line: RacingLine, field: DistanceField, margin: number): RacingLine {
  const { points } = line;
  const n = points.length;
  const E = 0.04;
  let pts = points;
  for (let it = 0; it < 90; it += 1) {
    const from = pts;
    pts = from.map((own, i) => {
      const a = from[(i - 2 + n) % n];
      const b = from[(i + 2) % n];
      const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const side = { x: (b.y - a.y) / long, y: -(b.x - a.x) / long };
      let { x, y } = own;
      if (it < 80 || it % 2 === 0) {
        // (straightened out, evenly)
        const p = from[(i - 1 + n) % n];
        const q = from[(i + 1) % n];
        x = (p.x + x * 2 + q.x) * 0.25;
        y = (p.y + y * 2 + q.y) * 0.25;
        x += (points[i].x - x) * 0.02;
        y += (points[i].y - y) * 0.02;
      }
      const room = field.at(x, y);
      if (room < margin) {
        // To whichever side there's more room on.
        const up = field.at(x + side.x * E, y + side.y * E) - field.at(x - side.x * E, y - side.y * E);
        const move = Math.max(-1, Math.min(1, up / (2 * E))) * Math.min(margin - room, 0.03);
        x += side.x * move;
        y += side.y * move;
      }
      return { x, y };
    });
  }
  return { points: pts, curvature: measure(pts) };
}

export function linePhases(line: RacingLine, topSpeed: number, drive: number): number[] {
  const pts = line.points;
  const n = pts.length;
  const ds = pts.map((p, i) => dist(p, pts[(i + 1) % n]));
  const limit = line.curvature.map((k) => Math.min(topSpeed, Math.sqrt((GRIP_G * G) / Math.max(k, 1e-3))));
  // Forward: how fast the car can get there under power. Backward: how fast
  // it can be and still brake in time. Two laps each so the loop closes.
  const fwd = limit.slice();
  const bwd = limit.slice();
  for (let lap = 0; lap < 2; lap += 1) {
    for (let j = 0; j < n; j += 1) {
      const i = (j + 1) % n;
      const a = drive * Math.max(0, 1 - fwd[j] / topSpeed);
      fwd[i] = Math.min(limit[i], Math.sqrt(fwd[j] * fwd[j] + 2 * a * ds[j]));
    }
    for (let k = 0; k < n; k += 1) {
      const i = n - 1 - k;
      const j = (i + 1) % n;
      bwd[i] = Math.min(limit[i], Math.sqrt(bwd[j] * bwd[j] + 2 * BRAKE_DECEL * ds[i]));
    }
  }
  const v = fwd.map((f, i) => Math.min(f, bwd[i]));
  const out = new Array<number>(n);
  for (let i = 0; i < n; i += 1) out[i] = bwd[i] < fwd[i] - 0.05 && v[(i + 1) % n] < v[i] - 1e-4 ? BRAKE : POWER;
  // A short coast after the brakes into a slow corner reached from a long
  // run on power: from where braking ends towards the apex.
  const marks = out.slice();
  const at = (i: number) => ((i % n) + n) % n;
  for (let e = 0; e < n; e += 1) {
    if (out[e] !== BRAKE || out[at(e + 1)] === BRAKE) continue;
    let s = e;
    while (out[at(s - 1)] === BRAKE && s > e - n) s -= 1;
    let run = 0;
    let k = s - 1;
    while (out[at(k)] === POWER && run < COAST_RUN && k > s - n) {
      run += ds[at(k)];
      k -= 1;
    }
    // The apex: the slowest point after the brakes.
    let apex = e + 1;
    while (v[at(apex + 1)] < v[at(apex)] && apex < e + n) apex += 1;
    if (run < COAST_RUN || v[at(apex)] > COAST_SLOW * v[at(s)]) continue;
    const want = Math.max(0.15, v[at(apex)] * COAST_TIME);
    let d = 0;
    for (let i = e + 1; d < want && i <= apex; i += 1) {
      marks[at(i)] = COAST;
      d += ds[at(i)];
    }
  }
  return marks;
}

/** The ribbon on the carpet (three.js: x along track x, y up, z along track y). */
export function makeRacingLineMesh(line: RacingLine, topSpeed: number, drive: number, style: LineStyle): THREE.Mesh {
  const pts = line.points;
  const n = pts.length;
  const phase = style === "multi" ? linePhases(line, topSpeed, drive) : null;
  const colour = new THREE.Color();
  const positions: number[] = [];
  const colours: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= n; i += 1) {
    const k = i % n;
    const p = pts[k];
    const a = pts[(k - 1 + n) % n];
    const b = pts[(k + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const sx = (-(b.y - a.y) / len) * (WIDTH / 2);
    const sy = ((b.x - a.x) / len) * (WIDTH / 2);
    positions.push(p.x + sx, HEIGHT, p.y + sy, p.x - sx, HEIGHT, p.y - sy);
    colour.setHex(phase ? PHASE_COLOURS[phase[k]] : STYLE_COLOURS[style as Exclude<LineStyle, "multi">]);
    colours.push(colour.r, colour.g, colour.b, colour.r, colour.g, colour.b);
    if (i < n) {
      const v = i * 2;
      index.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 1;
  return mesh;
}
