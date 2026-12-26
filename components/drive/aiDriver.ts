// The computer's drivers for single player races: each steers along the
// racing line (the line's bend plus corrections for being off it) and brakes
// for the speed ahead, driving the same car physics as you. Drivers have an
// ability within their level: the best are quicker and make fewer, smaller
// mistakes. The Godot game's scripts/ai_driver.gd is the same: change both
// together (tools/aiRaceCheck.mjs races them without a browser).

import { CAR, SPEED_CLASSES, UPRIGHT_LIMIT, carOf, createCarState, stepCar, updateTipped, type CarState, type SpeedClass } from "./carPhysics";
import { CARS, partOf, type DerivedSetup } from "./carSetup";
import type { Pose } from "./startSpots";
import type { RacingLine } from "./racingLine";
import type { BuiltTrack } from "./trackGeometry";
import type { LiveryId } from "./carModel";
import type { Skill } from "./simPrefs";

type Pair = [number, number];
type Level = { grip: Pair; brake: Pair; lineNoise: Pair; paceNoise: Pair; mistake: Pair; mistakeSize: Pair };

/**
 * How each level drives. Pairs are [the weakest driver, the best], so a field
 * has a spread. grip: cornering the speed plan uses (g; the car manages about
 * 2.1); brake: m/s² the plan brakes at; lineNoise: m they wander off the line;
 * paceNoise: how much each corner's speed varies; mistake: chance of a proper
 * mistake at a corner (in too hot, an apex missed, a lift) and mistakeSize:
 * how big.
 */
const LEVELS: Record<Skill, Level> = {
  easy: { grip: [0.8, 0.92], brake: [3.5, 4.5], lineNoise: [0.09, 0.06], paceNoise: [0.06, 0.045], mistake: [0.22, 0.14], mistakeSize: [0.3, 0.22] },
  medium: { grip: [1.2, 1.36], brake: [5.5, 6.5], lineNoise: [0.055, 0.04], paceNoise: [0.04, 0.03], mistake: [0.12, 0.07], mistakeSize: [0.22, 0.15] },
  hard: { grip: [1.66, 1.82], brake: [8.0, 9.0], lineNoise: [0.035, 0.012], paceNoise: [0.022, 0.008], mistake: [0.06, 0.015], mistakeSize: [0.1, 0.05] },
};

export const MOST_OPPONENTS = 5;
const NAMES = ["Max", "Lena", "Ravi", "Sofia", "Tom"];
const LIVERIES: LiveryId[] = ["venom", "scarlet", "sunburst", "silver", "venom"];

const G = 9.81;
/**
 * Steering: how much of the line's bend to steer for up front, then per metre
 * off the line and per radian of travel across it (at a standstill; gentler as
 * the speed rises).
 */
const STEER_FEED = 0.5;
const STEER_OFF = 8;
const STEER_COURSE = 3.5;
// However far off the line, come back at no more than this angle to it (rad): any
// more and a car that turns tightly goes round and round instead of rejoining.
const STEER_REJOIN = 1.0;
/** Cornering (g) past which the car starts to run wide or spin. */
const LIMIT_G = 1.92;
/** m from the line: further than this for a while and the driver is marshalled. */
const LOST_DISTANCE = 3;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The nearest point of the line to p, searching around a previous index (or everywhere). */
export function nearestOnLine(line: RacingLine, x: number, y: number, around = -1): number {
  const n = line.points.length;
  let best = 0;
  let bestD = Infinity;
  for (let k = around < 0 ? 0 : -30; k < (around < 0 ? n : 60); k += 1) {
    const i = around < 0 ? k : (around + k + n) % n;
    const dx = line.points[i].x - x;
    const dy = line.points[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** One computer driver and its car. */
export class AiDriver {
  car: CarState;
  /** The last control(): what the car is being told to do. */
  input = { throttle: 0, brake: 0, steer: 0 };
  // Lap counting, as yours (race times in seconds from the start signal).
  laps = 0;
  lapStart: number | null = null;
  best: number | null = null;
  cross = -1;
  finished = false;
  previousSide = 0;
  /** The line point it's at, or -1 before it has moved. */
  index = -1;

  private readonly speeds: number[];
  /** Where braking for each corner starts. */
  private readonly corners: number[] = [];
  private readonly lineNoise: number;
  private readonly paceNoise: number;
  private readonly mistake: number;
  private readonly mistakeSize: number;
  /** The fastest an ordinary corner gets (speed factor). */
  private readonly paceCap: number;
  private readonly wheelbase: number;
  /** The hardest it presses the brake (less in a corner). */
  private readonly pedal: number;
  /** The 1:5 car. */
  private readonly big: boolean;
  private nextCorner = 0;
  private cornerPace = 1;
  private wander = 0; // m: the slow drift off the line
  private miss = 0; // a missed apex: m to the side, fading
  private hesitate = 0; // s left of a lift
  private stuck = 0;
  private steps = 0;

  /** ability: 0 to 1, the weakest to the best at this level. topSpeed: the fastest the car gets on a straight (m/s). */
  constructor(
    readonly name: string,
    readonly livery: LiveryId,
    private readonly line: RacingLine,
    level: Level,
    ability: number,
    topSpeed: number,
    pose: Pose,
    private readonly random: () => number,
    size = CARS.tc
  ) {
    this.car = createCarState(pose.x, pose.y, pose.heading);
    const at = ([weakest, best]: Pair) => weakest + (best - weakest) * ability;
    const levelGrip = at(level.grip);
    const grip = levelGrip * size.grip;
    this.wheelbase = size.length;
    this.big = size.length > 0.4;
    this.pedal = size.pedal ?? 1;
    const brake = Math.min(at(level.brake), size.brake ?? Infinity);
    this.paceCap = Math.sqrt(LIMIT_G / levelGrip);
    this.lineNoise = at(level.lineNoise);
    this.paceNoise = at(level.paceNoise);
    this.mistake = at(level.mistake);
    this.mistakeSize = at(level.mistakeSize);
    // Speed for every point: the corner's limit, then braking distance backwards.
    const pts = line.points;
    const n = pts.length;
    const speeds = line.curvature.map((k) => Math.min(topSpeed, Math.sqrt((G * grip) / Math.max(k, 1e-3))));
    for (let k = 2 * n - 1; k >= 0; k -= 1) {
      const i = k % n;
      const j = (i + 1) % n;
      const ds = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
      speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[j] * speeds[j] + 2 * brake * ds));
    }
    this.speeds = speeds;
    // Corners: where the plan starts to slow by a useful amount.
    for (let i = 0; i < n; ) {
      if (speeds[(i + 1) % n] < speeds[i] - 1e-3 && speeds[i] >= speeds[(i - 1 + n) % n] - 1e-4) {
        let lo = speeds[i];
        let k = i;
        while (speeds[(k + 1) % n] <= speeds[k % n] + 1e-4 && k < i + n) {
          k += 1;
          lo = Math.min(lo, speeds[k % n]);
        }
        if (speeds[i] - lo > 0.5) this.corners.push(i);
        i = Math.max(k, i + 1);
      } else i += 1;
    }
  }

  private normal() {
    return Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random());
  }

  /**
   * What this driver does at the corner just reached: a little quicker or
   * slower than the plan, and now and then a proper mistake. Ordinary
   * variation stays within what the car can do; only a mistake takes it past.
   */
  private newCorner() {
    this.cornerPace = Math.min(1 + this.normal() * this.paceNoise, this.paceCap);
    if (this.random() >= this.mistake) return;
    const size = this.mistakeSize * (0.5 + 0.5 * this.random());
    const kind = Math.floor(this.random() * 3);
    if (kind === 0) this.cornerPace += size; // in too hot
    else if (kind === 1) this.miss = this.random() < 0.5 ? size : -size; // turns in early or late and misses the apex
    else {
      // lifts: unsure of the braking point
      this.hesitate = 0.15 + size * 1.5;
      this.cornerPace -= size * 0.5;
    }
  }

  /** A physics step. True when a marshal had to put the car back on the line. */
  step(dt: number, speedClass: SpeedClass, track: BuiltTrack, derived: DerivedSetup): boolean {
    this.steps += 1;
    if (this.steps % 5 === 0) this.control(dt * 5);
    stepCar(this.car, this.input, speedClass, dt, track.segments, track.circles, derived, track.bumps);
    if (!updateTipped(this.car, dt)) return this.checkStuck(dt);
    this.backOnLine();
    return true;
  }

  /** Decides the throttle, brake and steering for now (dt: s since last asked). */
  private control(dt: number) {
    const { car } = this;
    const pts = this.line.points;
    const n = pts.length;
    const at = (i: number) => pts[(i + n) % n];
    const was = this.index;
    this.index = nearestOnLine(this.line, car.x, car.y, was);
    const { index, corners } = this;
    // Reached the next corner?
    if (corners.length > 0) {
      if (was < 0) this.nextCorner = Math.max(0, corners.findIndex((c) => c >= index));
      else {
        const c = corners[this.nextCorner];
        const quarter = Math.floor(n / 4);
        if ((index - c + n) % n < quarter && (was - c + n) % n >= quarter) {
          this.newCorner();
          this.nextCorner = (this.nextCorner + 1) % corners.length;
        }
      }
    }
    // The slow wander off the line, and any missed apex fading away.
    this.wander += (-this.wander / 0.8) * dt + this.lineNoise * Math.sqrt((2 / 0.8) * dt) * this.normal();
    this.miss = Math.sign(this.miss) * Math.max(0, Math.abs(this.miss) - dt * 0.25);
    const u = car.forwardSpeed;
    const au = Math.abs(u);
    // Where the line goes a moment ahead (the servo and the car take a moment
    // to respond), and how sharply it turns there (+ as + steer does).
    const i = (index + clamp(Math.floor((au * 0.06) / 0.1), 1, 8)) % n;
    const ahead = Math.atan2(at(i + 1).y - at(i - 1).y, at(i + 1).x - at(i - 1).x);
    const bend = (at(i).x - at(i - 3).x) * (at(i + 3).y - at(i).y) - (at(i).y - at(i - 3).y) * (at(i + 3).x - at(i).x);
    const k = this.line.curvature[i] * (bend >= 0 ? 1 : -1);
    // How far off the line the car is (+ to the side + steer turns towards),
    // and which way it's travelling compared with the line.
    const here = Math.atan2(at(index + 1).y - at(index - 1).y, at(index + 1).x - at(index - 1).x);
    const off = (car.y - at(index).y) * Math.cos(here) - (car.x - at(index).x) * Math.sin(here) - (this.wander + this.miss);
    const course = Math.hypot(car.vx, car.vy) > 0.5 ? Math.atan2(car.vy, car.vx) : car.heading;
    const across = Math.atan2(Math.sin(course - ahead), Math.cos(course - ahead));
    const courseGain = STEER_COURSE / (1 + au * 0.15);
    const back = clamp((STEER_OFF / (1 + au * 0.25)) * (this.big ? 0.6 : 1) * off, -courseGain * STEER_REJOIN, courseGain * STEER_REJOIN);
    const steer = (STEER_FEED * Math.atan(this.wheelbase * k)) / CAR.maxSteer - back - courseGain * across;
    // Speed: what the line allows a little ahead (time to react), at this corner's pace.
    let target = this.speeds[(index + Math.floor(Math.max(2, au * 0.8))) % n] * this.cornerPace;
    if (this.hesitate > 0) {
      this.hesitate -= dt;
      target = Math.min(target, au * 0.97);
    }
    const err = target - u;
    let brake = err < -0.25 ? clamp(-err * 0.8, 0, 1) : 0;
    if (this.pedal < 1) {
      // Its brakes can lock: gently, and gentler still while turning.
      const used = car.ay / (1.8 * G);
      brake = Math.min(brake, this.pedal * Math.sqrt(Math.max(0.04, 1 - used * used)));
    }
    let throttle = err > 0 ? clamp(err * 0.9 + 0.15, 0, 1) : 0;
    if (this.big) {
      // A lot of engine for two tyres: feed it in, and catch a slide before anything else.
      const used = Math.abs(car.ay) / (1.45 * G);
      const sliding = au > 2 ? Math.abs(Math.atan2(Math.sin(course - car.heading), Math.cos(course - car.heading))) : 0;
      throttle = Math.min(throttle, clamp(1.15 - used * used - sliding * 3, 0.12, 1));
      brake = Math.min(brake, clamp(1 - used * 0.9 - sliding * 3, 0.1, 1));
    }
    this.input = {
      throttle,
      brake,
      steer: clamp(steer, -1, 1),
    };
  }

  /** Puts the car back if it has been stuck against something, or well off the line. True when it did. */
  private checkStuck(dt: number): boolean {
    const { car, index } = this;
    const at = index >= 0 ? this.line.points[index] : car;
    const lost = Math.hypot(car.x - at.x, car.y - at.y) > LOST_DISTANCE;
    // (on its side or roof, updateTipped deals with it)
    if ((Math.abs(car.forwardSpeed) < 0.25 || lost) && car.upright >= UPRIGHT_LIMIT) this.stuck += dt;
    else this.stuck = 0;
    if (this.stuck < 1.5) return false;
    this.backOnLine();
    return true;
  }

  /** A marshal puts the car on the line, facing along it. */
  backOnLine() {
    this.stuck = 0;
    const pts = this.line.points;
    const n = pts.length;
    const i = (nearestOnLine(this.line, this.car.x, this.car.y, this.index) + 4) % n;
    const next = pts[(i + 1) % n];
    this.car = createCarState(pts[i].x, pts[i].y, Math.atan2(next.y - pts[i].y, next.x - pts[i].x));
    this.index = i;
  }
}

/** The computer's cars on these grid places: a spread of abilities, weakest to best, in a random order. */
export function createOpponents(
  line: RacingLine,
  skill: Skill,
  speedClass: SpeedClass,
  derived: DerivedSetup,
  poses: Pose[],
  random: () => number = Math.random
): AiDriver[] {
  // Most of the motor's no-load speed, as a car really reaches on a straight.
  const top = SPEED_CLASSES[speedClass].maxSpeed * partOf(derived, carOf(speedClass)).maxSpeedFactor * 0.92;
  const abilities = poses.map((_, i) => (i + random()) / poses.length);
  for (let i = abilities.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [abilities[i], abilities[j]] = [abilities[j], abilities[i]];
  }
  return poses.map((pose, i) => new AiDriver(NAMES[i], LIVERIES[i], line, LEVELS[skill], abilities[i], top, pose, random, CARS[carOf(speedClass)]));
}
