// The car model for a 1/10 scale 4WD electric touring car: a line-for-line
// port of the Godot game's scripts/car_physics.gd (same numbers, step for
// step). Units are SI (metres, kilograms, seconds, newtons).
//
// A rigid body in 3D on four sprung wheels, so cars can pitch, roll, take
// off, land, tip over and end up on their roofs. The tyres use load transfer,
// load-sensitive grip, camber and a Pacejka-style lateral force curve, fed
// with the loads the springs actually carry. The car's setup (carSetup.ts)
// controls all of it.
//
// Frames: world x and y are the track's (x right, y down in the designer) and
// world Z = x × y points down into the carpet; `z` and `vz` in the state are
// height and climb rate (up positive). The body frame is x forward, y right,
// z down. The orientation is a unit quaternion (body → world). Heading: the
// car faces (cos heading, sin heading); positive steer / yaw rate turns it
// towards increasing heading, which is to the driver's right. Roll is
// positive leaning right, pitch positive nose up.

import type { CircleCollider, SegmentCollider } from "./trackGeometry";
import { FEELS, type CarId, type Feel, type FeelId } from "./carFeel";
import { DEFAULT_DERIVED, partOf, type DerivedSetup } from "./carSetup";

export type { CarId, FeelId };

export type SpeedClass = "beginner" | "club" | "pro" | "modified" | "frontie" | "mtc" | "f1" | "classic";

/**
 * Wheel speed (m/s) per motor kV: a 2S LiPo under load (7.7 V), the setup sheet's default
 * 5.5:1 final drive and 64 mm tyres. A class's maxSpeed is the motor's
 * no-load speed (the drive force falls to nothing there, like a motor's torque
 * curve); the setup's FDR scales it (maxSpeedFactor).
 */
const WHEEL_PER_KV = (1 / 5.5 / 60) * (Math.PI * 2) * 0.032; // and for each volt
const SPEED_PER_KV = 7.7 * WHEEL_PER_KV;
/** What the motors' power is rated at (V, squared), and the share of it a car with belts and diffs gets to the wheels. */
const RATED = 7.4 * 7.4;
const BELTS = 0.88;
/** Pull at a standstill per kg (m/s²) of a motor making so many watts at its best, which is at half its top speed. */
const pullOf = (watts: number, volts: number, kg: number, kv: number, tyre = 1) => (4 * watts * BELTS * volts) / (RATED * kg * kv * WHEEL_PER_KV * tyre);
/** The MTC's tyres against the others'. */
const MTC_TYRE = 0.0273 / 0.032;

export type ClassDef = {
  label: string;
  kv: number;
  volts?: number;
  maxSpeed: number;
  drive: number;
  steer: number;
  front: number;
  fwd?: boolean;
  rwd?: boolean;
  car?: CarId;
  feel?: FeelId;
  /** The most its speed controller lets the motor turn (rpm). */
  mostRevs?: number;
  /** The name its lap records go by, where it isn't the class's own (see boardOf). */
  board?: string;
};

/**
 * drive: pull at a standstill per kg (m/s²) before grip limits it.
 * steer: share of the steering lock the class gets; front: front tyre grip
 * (beginner cars run a gentler dual rate and a safer, understeery setup).
 * The motors are Hobbywing's (all but the formula cars'), by their kV and watts; volts is what the battery
 * gives in a race, on average. Where it all comes from is with SPEED_CLASSES in the game's car_physics.gd: keep the same.
 * Joe renamed two on 31 Dec 2026: "club" was Club and is Novice, "pro" was Pro 17.5T and is
 * Club Racer. The keys stay, as saved setups, replays and rooms go by them.
 */
export const SPEED_CLASSES: Record<SpeedClass, ClassDef> = {
  beginner: { label: "Beginner (25.5T)", kv: 1600, volts: 8.05, maxSpeed: 1600 * 8.05 * WHEEL_PER_KV, drive: pullOf(86, 8.05, 1.3, 1600), steer: 0.88, front: 0.92, board: "beginner2" },
  club: { label: "Novice (21.5T)", kv: 2600, volts: 7.9, maxSpeed: 2600 * 7.9 * WHEEL_PER_KV, drive: pullOf(166, 7.9, 1.3, 2600), steer: 1, front: 1, board: "club2" },
  // A touring car on a 17.5 turn motor, with its own handling (alsoPro in carFeel.ts).
  pro: { label: "Club Racer (17.5T)", kv: 3150, volts: 7.75, maxSpeed: 3150 * 7.75 * WHEEL_PER_KV, drive: pullOf(213, 7.75, 1.3, 3150), steer: 1, front: 1, feel: "pro", board: "pro2" },
  // Any motor (MODIFIED_MOTORS in carSetup.ts): these are the 5T's numbers, which it starts with.
  modified: { label: "Modified (Open)", kv: 6500, volts: 7.65, maxSpeed: 6500 * 7.65 * WHEEL_PER_KV, drive: pullOf(443, 7.65, 1.3, 6500), steer: 1, front: 1, board: "modified2" },
  // The front-wheel drive "frontie": a 17.5 turn motor, which its speed controller holds to 17,500 rpm (the BRCA's 2026 rules).
  frontie: { label: "Frontie (17.5T)", kv: 2450, volts: 7.8, maxSpeed: 2450 * 7.8 * WHEEL_PER_KV, drive: pullOf(157, 7.8, 1.3, 2450), steer: 1, front: 1, fwd: true, car: "fwd", mostRevs: 17500, board: "frontie2" },
  // The MTC: a small front-wheel drive car, with a 21.5 turn motor (4.9:1);
  // the setup sheet has a 17.5 turn one too (MOTORS in carSetup.ts).
  mtc: { label: "MTC (21.5T/17.5T)", kv: 2600, volts: 8.05, maxSpeed: 2600 * 8.05 * WHEEL_PER_KV * MTC_TYRE, drive: pullOf(166, 8.05, 1.2, 2600, MTC_TYRE), steer: 1, front: 1, fwd: true, car: "mtc", board: "mtc2" },
  // The F1 car: light, rear-wheel drive, with a 21.5 turn motor (2.9:1).
  f1: { label: "F1 Modern (21.5T)", kv: 1800, maxSpeed: 1800 * SPEED_PER_KV * 1.944, drive: 12.5, steer: 1, front: 1, rwd: true, car: "f1" },
  // The Formula Classic: rear-wheel drive, with a 21 turn brushed motor (4:1).
  classic: { label: "Formula Classic (21T brushed)", kv: 2700, maxSpeed: 2700 * SPEED_PER_KV * 1.17875, drive: 10.8, steer: 1, front: 1, rwd: true, car: "classic" },
};

/**
 * What each pulls with while it's turning: [pull at a standstill (m/s²), top speed (m/s)], which the setup's gears scale as
 * they do drive and maxSpeed. The new motors pull up to four times what the cars' handling was settled with, and held flat
 * out round a bend that took all their driven tyres had. This is the pull they had then, so they steer as they did; the
 * motor's own comes in as they straighten up. Keep the same as BENDS in the game's car_physics.gd.
 */
const BENDS: Partial<Record<SpeedClass, [number, number]>> = {
  beginner: [13.67, 7.11],
  club: [21.86, 11.85],
  pro: [26.8, 17.51], // (0.63 of its motor's, Joe's choice, 1 Jan 2027. At 38.46, 0.9, it ran wide out of corners)
  modified: [12.17, 36.62],
  frontie: [15.4, 13.11],
  mtc: [11.21 / 0.93, 11.31 / 0.95], // (for its 21.5T, MOTORS in carSetup.ts)
};
/**
 * A touring car's air drag when BENDS was settled (N at 1 m/s). It has less now, which let it run on faster, and so wider, when
 * it's held flat out round a bend: the difference comes off its pull there. It was 0.012; the rest makes up for the grip its
 * front lost when the downforce was measured.
 */
const BENDS_AIR = 0.015;
/**
 * How long the front-wheel drive and touring cars take to let it back in as the driver straightens up (s): it came back in a tenth of a second, like a
 * turbo cutting in. They turn as they did: their front tyres drive and steer, so with any more pull in the bend itself they'd run
 * straight on. The touring cars had the same jump. Keep the same as BENDS_BACK in the game's car_physics.gd.
 */
const BENDS_BACK: Partial<Record<SpeedClass, number>> = { mtc: 0.4, frontie: 0.4, beginner: 0.4, club: 0.4, pro: 0.4, modified: 0.55 };
const BENDS_IN = 0.1; // and it's held back over this long as they turn in
const BENDS_LEAST = 0.25; // and never less than this much of its standing pull

/** What a speed controller that holds the motor to so many revs lets through (0 to 1), at this share of the motor's own top speed. */
const underLimit = (cls: ClassDef, share: number) => clamp((cls.mostRevs! / (cls.kv * cls.volts!) - share) / 0.01, 0, 1);

/**
 * The name a class's lap records go by. Those with a new motor started a new leaderboard; the old one's times stay
 * stored, unseen. The same as the game's board_of; firestore.rules lists them all.
 */
export const boardOf = (speedClass: string): string => (speedClass in SPEED_CLASSES && SPEED_CLASSES[speedClass as SpeedClass].board) || speedClass;

/** Which car this class races. */
export const carOf = (speedClass: string): CarId => (speedClass in SPEED_CLASSES && SPEED_CLASSES[speedClass as SpeedClass].car) || "tc";

/** Whose handling it has (see partOf): its car's, or its own on the same car. */
export const feelOf = (speedClass: string): FeelId => (speedClass in SPEED_CLASSES && SPEED_CLASSES[speedClass as SpeedClass].feel) || carOf(speedClass);

/**
 * How far ahead of its centre of mass a class's car goes (m), where its weight isn't where its
 * model has it. It's drawn, and sent to other players, that much further on.
 */
export const aheadOf = (speedClass: string, derived: DerivedSetup) => partOf(derived, feelOf(speedClass)).shift - partOf(derived, carOf(speedClass)).shift;

export const CAR = {
  /** Nominal CG → front axle (for rendering). */
  a: 0.13,
  /** Nominal CG → rear axle (for rendering). */
  b: 0.127,
  width: 0.19,
  length: 0.41,
  wheelRadius: 0.032,
  tyreWidth: 0.026,
  /**
   * Maximum (average) front wheel angle. With positive Ackermann the inside
   * wheel reaches 25° and the outside wheel about 18°.
   */
  maxSteer: (21.5 * Math.PI) / 180,
  maxSteerInner: (25 * Math.PI) / 180,
  maxSteerOuter: (18 * Math.PI) / 180,
  /** Tyre grip falls as load rises: fraction lost per 100% extra load. */
  loadSensitivity: 0.35,
  /** Camber (deg) at which the loaded tyre grips best. */
  optimumCamber: -0.4,
  /** Share of longitudinal load transfer that goes straight through the links. */
  geometricPitch: 0.4,
};

/** Tyre squash once a wheel hangs at its droop stop (N/m, N s/m). */
const TYRE_K = 20000;
const TYRE_C = 5;
/** Below this cos(tilt) the suspension no longer holds the car up (blended over the next 0.2). */
export const UPRIGHT_LIMIT = 0.5;
/** Chassis, shell and sidewalls on the carpet: a stiff, well damped penalty spring per point, and sliding friction. */
const GROUND_K = 8000;
const GROUND_C = 40;
const SHELL_FRICTION = 0.4;
const TYRE_SIDE_FRICTION = 0.9;
const SLIDE_EPS = 0.05;
/** Barriers: low beams and the taller fence (r 0.05), and posts/markers. */
const BEAM_HEIGHT = 0.066;
const FENCE_HEIGHT = 0.1;
/** The hall's walls (r 0.04): too tall to climb. */
const TALL_HEIGHT = 3;
/**
 * The barriers are thin PVC guttering and downpipe held down with velcro, and
 * the car's bumper and shell flex too. A light knock is nearly all elastic, so
 * the car springs off; a harder one (GIVE_SPEED is half way, m/s into the
 * barrier) also shoves the barrier a few mm along its velcro and creases the
 * shell, which soaks energy up. Plastic slides along plastic easily, tyre
 * sidewalls less so.
 */
const HARD_BOUNCE = 0.45;
const GIVE_SPEED = 2.5;
const SHELL_SCRAPE = 0.1;
const TYRE_SCRAPE = 0.14;
/**
 * How high up the car a knock pushes, as a share of the contact's height from
 * the centre of mass. A light one is taken by the shell and rolls the car away
 * from the barrier (well over true, so it shows); in a harder one
 * (LIFT_SPEED is half way) the shell folds and the low bumper and chassis
 * carry the load, which keeps cars from flipping at every big hit.
 */
const LIGHT_LIFT = 2.6;
const HARD_LIFT = 0;
const LIFT_SPEED = 2;
/** Tall walls (brick, boards) neither give nor slide like that. */
const WALL_BOUNCE = 0.25;
const WALL_FRICTION = 0.25;
/**
 * Corner markers: rubber dishes 30 cm across and 10 mm high, flush with the
 * carpet at the rim, a shallow parabola to the middle. Cars drive over them.
 */
export const BUMP_RADIUS = 0.15;
export const BUMP_HEIGHT = 0.01;
/**
 * The flexible red and white strips: a low hump all along them. It's wider than
 * the strip, as a wheel starts to climb before its middle is over the edge.
 */
const STRIP_RADIUS = 0.06;
export const STRIP_HEIGHT = 0.012;
/** How far any collision sphere reaches from the car's centre (plus margin). */
const CAR_REACH = 0.3;
/** Seconds a car can lie on its side or roof before a marshal rights it. */
export const TIPPED_SECONDS = 3;

/** Ground contact points on the body: [x, y, height above the carpet at rest]. */
const BODY_POINTS = [
  [0.205, -0.05, 0.02], [0.205, 0.05, 0.02], // front bumper
  [-0.2, -0.06, 0.03], [-0.2, 0.06, 0.03], // rear bumper
];
const SHELL_POINTS = [
  [0.17, -0.09, 0.05], [0.17, 0.09, 0.05], [-0.17, -0.09, 0.05], [-0.17, 0.09, 0.05], // shoulders
  [0, -0.095, 0.06], [0, 0.095, 0.06], // sides
  [0.05, -0.06, 0.11], [0.05, 0.06, 0.11], [-0.07, -0.06, 0.11], [-0.07, 0.06, 0.11], // roof
  [-0.19, -0.08, 0.115], [-0.19, 0.08, 0.115], // wing
];

export type CarState = {
  x: number;
  y: number;
  /** Centre of mass above the carpet (m). */
  z: number;
  /** Yaw, unwrapped. */
  heading: number;
  vx: number;
  vy: number;
  /** Up positive. */
  vz: number;
  /** World angular velocity about Z (down) — the heading's rate, positive turns right — and about the track's x and y. */
  yawRate: number;
  wx: number;
  wy: number;
  qw: number;
  qx: number;
  qy: number;
  qz: number;
  /** Positive leaning right. */
  roll: number;
  /** Positive nose up. */
  pitch: number;
  /** cos of the tilt: 1 on its wheels, -1 on its roof. */
  upright: number;
  wheelsDown: number;
  /** Each wheel's travel from its ride height (m, up positive): FL FR RL RR. */
  travel: number[];
  placed: boolean;
  /** Centre of mass height on its wheels at rest. */
  restH: number;
  /** Seconds on its side or roof. */
  tipped: number;
  /** Collision spheres in the body frame: x, y, z (down), radius. */
  sph: number[];
  /** Its weight, inertia and bounce. */
  body: Feel;
  steer: number;
  /** Forward speed in the car's frame (m/s). */
  forwardSpeed: number;
  /** Accumulated wheel rotation (rad) for rendering. */
  wheelSpin: number;
  /** Strongest impact speed this frame, for sound/feedback. */
  impact: number;
  /** Rear lateral slip, used for tyre squeal. */
  slip: number;
  /** Throttle after the ESC's punch limit. */
  throttle: number;
  /** Heading-frame accelerations from the tyres in the last step (m/s²). */
  ax: number;
  ay: number;
  /** Last step's axle forces, for the load the suspension links carry. */
  fyF: number;
  fyR: number;
  fxT: number;
  /** The F1 car's back wheels under braking: 0 rolling, 1 locked and sliding. And a four-wheel drive car's front ones. */
  lock: number;
  lockF: number;
  /** How much of its motor's pull is held back for a bend (BENDS_BACK's cars). */
  turned: number;
};

export type CarInput = {
  /** 0..1 */
  throttle: number;
  /** 0..1 (brake only — the car has no reverse). */
  brake: number;
  /** -1 (left) .. 1 (right) */
  steer: number;
};

export function createCarState(x: number, y: number, heading: number): CarState {
  const c: CarState = {
    x, y, z: 0.0218, heading, vx: 0, vy: 0, vz: 0, yawRate: 0, wx: 0, wy: 0,
    qw: 1, qx: 0, qy: 0, qz: 0, roll: 0, pitch: 0, upright: 1, wheelsDown: 4,
    travel: [0, 0, 0, 0], placed: false, restH: 0.02175, tipped: 0, sph: [], body: FEELS.tc,
    steer: 0, forwardSpeed: 0, wheelSpin: 0, impact: 0, slip: 0, throttle: 0,
    ax: 0, ay: 0, fyF: 0, fyR: 0, fxT: 0, lock: 0, lockF: 0, turned: 0,
  };
  setOrientation(c, heading, 0, 0);
  c.sph = spheres(null, 0, 0.1285, 0.1285, 0.162, 0.162, 0.02175, 0.00525, 0.005, 0.0055);
  return c;
}

/** Puts the car on its wheels at its ride height (the first step does this). */
export function placeCar(car: CarState, s: DerivedSetup) {
  car.z = s.h;
  car.restH = s.h;
  car.vz = 0;
  car.wx = 0;
  car.wy = 0;
  setOrientation(car, car.heading, 0, 0);
  car.sph = spheres(s, s.shift + s.ahead, s.a, s.b, s.tf, s.tr, s.h, (s.rideF + s.rideR) / 2, s.rideF, s.rideR);
  car.placed = true;
}

/** Sets the orientation from heading, roll and pitch (as a remote car's packet gives them). */
export function setOrientation(car: CarState, heading: number, roll: number, pitch: number) {
  const cy = Math.cos(heading / 2);
  const sy = Math.sin(heading / 2);
  const cp = Math.cos(pitch / 2);
  const sp = Math.sin(pitch / 2);
  const cr = Math.cos(roll / 2);
  const sr = Math.sin(roll / 2);
  car.qw = cr * cp * cy + sr * sp * sy;
  car.qx = sr * cp * cy - cr * sp * sy;
  car.qy = cr * sp * cy + sr * cp * sy;
  car.qz = cr * cp * sy - sr * sp * cy;
  car.heading = heading;
  car.roll = roll;
  car.pitch = pitch;
  car.upright = Math.cos(roll) * Math.cos(pitch);
}

/** Back on its wheels where it is, stopped (the marshal for a car on its side or roof). The next step sets it down. */
export function rightCar(car: CarState) {
  car.vx = 0;
  car.vy = 0;
  car.vz = 0;
  car.yawRate = 0;
  car.wx = 0;
  car.wy = 0;
  car.tipped = 0;
  car.placed = false;
  setOrientation(car, car.heading, 0, 0);
}

/** Counts time on its side or roof; rights the car after TIPPED_SECONDS. True when it did. */
export function updateTipped(car: CarState, dt: number): boolean {
  if (car.upright < UPRIGHT_LIMIT) car.tipped += dt;
  else car.tipped = 0;
  if (car.tipped < TIPPED_SECONDS) return false;
  rightCar(car);
  return true;
}

/**
 * For drawing: the model's origin (the carpet under the centre of mass at
 * rest) and orientation as a three.js-style frame (x along track x, y up, z
 * along track y; the model faces +x with +z to its right). Quaternion order
 * x, y, z, w.
 */
export function viewPose(car: CarState) {
  const R = rot(car);
  const h = car.restH;
  const n = Math.hypot(car.qx, car.qz, car.qy, car.qw);
  return {
    x: car.x + R[2] * h,
    y: car.z - R[8] * h,
    z: car.y + R[5] * h,
    quat: [car.qx / n, -car.qz / n, car.qy / n, car.qw / n] as [number, number, number, number],
  };
}

/** s: the car (null: a standard touring car, until it is placed). */
function spheres(s: DerivedSetup | null, at: number, a: number, b: number, tf: number, tr: number, h: number, ride: number, rideF: number, rideR: number) {
  const out: number[] = [];
  const long = s?.long ?? 1;
  const wide = s?.wide ?? 1;
  const wheel = s?.wheel ?? CAR.wheelRadius;
  const back = s?.wheelBack ?? CAR.wheelRadius;
  const tyre = s?.tyre ?? CAR.tyreWidth;
  // The shell: two rows of three along the car, and the front bumper.
  for (const sx of [0.15, 0, -0.15]) for (const sy of [-0.045, 0.045]) out.push(sx * long + at, sy * wide, h - 0.055, 0.045);
  out.push(0.17 * long + at, 0, h - 0.025, 0.035);
  // The wheels, touching the outside of each tyre.
  const hubF = h - ride - wheel + rideF;
  const hubR = h - ride - back + rideR;
  const yf = tf / 2 + tyre / 2 - wheel;
  const yr = tr / 2 + tyre / 2 - back;
  out.push(a, -yf, hubF, wheel, a, yf, hubF, wheel);
  out.push(-b, -yr, hubR, back, -b, yr, hubR, back);
  return out;
}

const G = 9.81;
const TAU = Math.PI * 2;

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smooth(a: number, b: number, v: number) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

type AxleGrip = {
  /** Peak lateral force available (N). */
  peak: number;
  /** Cornering stiffness (N/rad). */
  stiffness: number;
  /** Load on the outside / inside wheel (N). */
  outer: number;
  inner: number;
  mu: number;
  /** What its tyres' grip is multiplied by (camber, and its set-up). */
  own: number;
};

const muAt = (mu0: number, fz: number, nominal: number) => mu0 * Math.max(0.55, 1 - CAR.loadSensitivity * (fz / nominal - 1));

/** Grip of one axle with a given total load and lateral load transfer. */
function axleGrip(load: number, transfer: number, mu0: number, cornerPerWheel: number, camberFactor: number, mass: number): AxleGrip {
  const nominal = (mass * G) / 4;
  let outer = load / 2 + Math.abs(transfer);
  let inner = load / 2 - Math.abs(transfer);
  if (inner < 0) {
    // Inside wheel in the air: all the load is on the outside tyre.
    outer = Math.max(0, load);
    inner = 0;
  }
  const peak = (muAt(mu0, outer, nominal) * outer + muAt(mu0, inner, nominal) * inner) * camberFactor;
  const stiffness =
    cornerPerWheel * (Math.pow(Math.max(0, outer) / nominal, 0.8) + Math.pow(Math.max(0, inner) / nominal, 0.8));
  return { peak, stiffness, outer, inner, mu: muAt(mu0, outer, nominal), own: camberFactor };
}

/** Lateral force (N) for a slip angle, with a rounded peak and a gentle fall-off past it. */
function lateralForce(alpha: number, peak: number, stiffness: number, shape: number) {
  if (peak <= 1e-6) return 0;
  const B = stiffness / (shape * peak);
  return -peak * Math.sin(shape * Math.atan(B * alpha));
}

/** Grip factor for the loaded tyre's effective camber (deg). */
function camberGrip(effectiveCamber: number) {
  const d = effectiveCamber - CAR.optimumCamber;
  return Math.max(0.85, 1 - 0.01 * d * d);
}

const phaseGrip = (grip: { mid: number; on: number; off: number }, onPower: number, offPower: number, extra: number) =>
  Math.max(0.6, grip.mid * (1 + onPower * grip.on + offPower * grip.off + extra));

function traction(grip: AxleGrip, lock: number) {
  const innerCap = grip.mu * grip.inner;
  const outerCap = grip.mu * grip.outer;
  return 2 * innerCap + lock * (outerCap - innerCap);
}

const remaining = (peak: number, longForce: number, share: number) => Math.sqrt(Math.max(0, peak * peak - longForce * share * longForce * share));

const LOCK_TIME = 0.06; // s for the F1 car's braked wheels to stop turning
const UNLOCK_TIME = 0.05; // and to roll again
const MOST_REAR_BRAKE = 0.7; // of its grip, the most the back of a 4WD touring car brakes with
const SPOOL_SLIP = 110; // N for each unit of slip, the front tyres a spool drags round
// What the air presses on a touring car's ends (N at 1 m/s), from airflow tests of our own shell with a wing as big as EFRA's
// rules allow, 1 Jan 2027: 16 g on the front and 117 g on the back at 15 m/s. (An estimate: see the game's car_physics.gd.)
const AERO_FRONT = 0.0007;
const AERO_REAR = 0.0051;

/**
 * One end's braked wheels: 0 rolling, 1 locked. Asked for more than its tyres can
 * hold, cornering as they are, they stop turning. Easing off lets them roll again.
 */
function locking(lock: number, force: number, most: number, side: number, u: number, dt: number) {
  const hold = Math.sqrt(Math.max(most * most - 0.49 * side * side, 0.1225 * most * most));
  if (Math.abs(u) > 0.3 && force > hold * (lock > 0.5 ? 0.8 : 1)) return Math.min(1, lock + dt / LOCK_TIME);
  return Math.max(0, lock - dt / UNLOCK_TIME);
}

/**
 * A formula car's solid back axle: what each of its wheels carries (N, along the
 * body). It heaves on the centre spring, and rolls against the side springs (the
 * Classic's plate, and its rubbing discs).
 */
function panAxle(s: DerivedSetup, comp: number[], rate: number[], m: number) {
  const c = (comp[2] + comp[3]) / 2;
  const cRate = (rate[2] + rate[3]) / 2;
  if (c <= -0.01) return [0, 0];
  const pre = Math.max(0, (m * G * s.a) / s.L - 2 * s.kWheelR * s.droopR);
  const f = pre + 2 * (c > 0 ? s.kWheelR * c + s.cWheelR * cRate : TYRE_K * c + TYRE_C * cRate);
  if (f <= 0) return [0, 0];
  const roll = (comp[2] - comp[3]) / s.tr;
  const rolling = (rate[2] - rate[3]) / s.tr;
  const turn =
    s.kSide * s.sideArm * (Math.max(0, s.sideGap + s.sideArm * roll) - Math.max(0, s.sideGap - s.sideArm * roll)) + (s.cSide * (rate[2] - rate[3])) / s.tr + (s.rub * rolling) / Math.sqrt(rolling * rolling + 0.09);
  // (no more than lifts the inside wheel)
  const more = clamp(turn / s.tr, -f / 2, f / 2);
  return [f / 2 + more, f / 2 - more];
}

// --- Rigid-body helpers -----------------------------------------------------------

/** The rotation matrix (body → world), row-major. */
function rot(c: CarState): number[] {
  const w = c.qw;
  const x = c.qx;
  const y = c.qy;
  const z = c.qz;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}

/** Inverse inertia (world frame) times a world vector. */
function invInertia(body: Feel, R: number[], x: number, y: number, z: number): [number, number, number] {
  const bx = (R[0] * x + R[3] * y + R[6] * z) / body.rollInertia;
  const by = (R[1] * x + R[4] * y + R[7] * z) / body.pitchInertia;
  const bz = (R[2] * x + R[5] * y + R[8] * z) / body.inertia;
  return [R[0] * bx + R[1] * by + R[2] * bz, R[3] * bx + R[4] * by + R[5] * bz, R[6] * bx + R[7] * by + R[8] * bz];
}

/** How much the contact point's velocity along n changes per unit impulse along n at arm a. */
function invMassAlong(body: Feel, R: number[], ax: number, ay: number, az: number, nx: number, ny: number, nz: number) {
  const cx = ay * nz - az * ny;
  const cy = az * nx - ax * nz;
  const cz = ax * ny - ay * nx;
  const i = invInertia(body, R, cx, cy, cz);
  return 1 / body.mass + (cx * i[0] + cy * i[1] + cz * i[2]);
}

/** Applies impulse J (world, Z down) at arm a. */
function applyImpulse(car: CarState, R: number[], ax: number, ay: number, az: number, jx: number, jy: number, jz: number) {
  car.vx += jx / car.body.mass;
  car.vy += jy / car.body.mass;
  car.vz -= jz / car.body.mass;
  const i = invInertia(car.body, R, ay * jz - az * jy, az * jx - ax * jz, ax * jy - ay * jx);
  car.wx += i[0];
  car.wy += i[1];
  car.yawRate += i[2];
}

/** Forces and torques (world frame, about the centre of mass) for one step. */
type Acc = { fx: number; fy: number; fz: number; tx: number; ty: number; tz: number };

function push(acc: Acc, ax: number, ay: number, az: number, fx: number, fy: number, fz: number) {
  acc.fx += fx;
  acc.fy += fy;
  acc.fz += fz;
  acc.tx += ay * fz - az * fy;
  acc.ty += az * fx - ax * fz;
  acc.tz += ax * fy - ay * fx;
}

/**
 * Height of the carpet surface (m, up) at x, y with the corner markers and
 * flexible strips (from nearBumps), and how fast it rises under something moving
 * at vx, vy: [h, dh/dt]. Where two overlap, the higher one counts.
 */
export function groundAt(bumps: number[], x: number, y: number, vx: number, vy: number): [number, number] {
  let top = 0;
  let rise = 0;
  for (let k = 0; k < bumps.length; k += 6) {
    let dx = x - bumps[k];
    let dy = y - bumps[k + 1];
    const ex = bumps[k + 2];
    const ey = bumps[k + 3];
    if (ex !== 0 || ey !== 0) {
      // A strip: from the nearest place along it.
      const t = clamp((dx * ex + dy * ey) / (ex * ex + ey * ey), 0, 1);
      dx -= ex * t;
      dy -= ey * t;
    }
    const r2 = bumps[k + 4];
    const d2 = dx * dx + dy * dy;
    if (d2 < r2) {
      const high = bumps[k + 5];
      const h = high * (1 - d2 / r2);
      if (h > top) {
        top = h;
        rise = ((-2 * high) / r2) * (dx * vx + dy * vy); // dh/dr / r
      }
    }
  }
  return [top, rise];
}

/**
 * The corner markers and flexible strips near the car this step (empty when none
 * are close): six numbers each, x, y, how far it runs from there (x, y), its half
 * width squared and its height.
 */
function nearBumps(car: CarState, bumps: number[], strips: number[]): number[] {
  const out: number[] = [];
  const reach = BUMP_RADIUS + CAR_REACH + 0.05;
  for (let k = 0; k < bumps.length; k += 2) {
    if (Math.abs(bumps[k] - car.x) < reach && Math.abs(bumps[k + 1] - car.y) < reach) out.push(bumps[k], bumps[k + 1], 0, 0, BUMP_RADIUS * BUMP_RADIUS, BUMP_HEIGHT);
  }
  for (let k = 0; k < strips.length; k += 4) {
    const [ax, ay, bx, by] = [strips[k], strips[k + 1], strips[k + 2], strips[k + 3]];
    if (Math.min(ax, bx) - reach > car.x || Math.max(ax, bx) + reach < car.x || Math.min(ay, by) - reach > car.y || Math.max(ay, by) + reach < car.y) continue;
    out.push(ax, ay, bx - ax, by - ay, STRIP_RADIUS * STRIP_RADIUS, STRIP_HEIGHT);
  }
  return out;
}

/** A body point (body frame) against the carpet: returns the load it takes. */
function groundPoint(car: CarState, R: number[], acc: Acc, bx: number, by: number, bz: number, scale: number, mu: number, bumps: number[] = []) {
  const ax = R[0] * bx + R[1] * by + R[2] * bz;
  const ay = R[3] * bx + R[4] * by + R[5] * bz;
  const az = R[6] * bx + R[7] * by + R[8] * bz;
  const pvx = car.vx + car.wy * az - car.yawRate * ay;
  const pvy = car.vy + car.yawRate * ax - car.wx * az;
  const ground = bumps.length === 0 ? [0, 0] : groundAt(bumps, car.x + ax, car.y + ay, pvx, pvy);
  const pen = az - car.z + ground[0]; // how far below the carpet
  if (pen <= 0) return 0;
  const pvz = -car.vz + car.wx * ay - car.wy * ax + ground[1];
  const n = Math.max(0, (GROUND_K * pen + GROUND_C * pvz) * scale);
  if (n <= 0) return 0;
  const f = (mu * n) / Math.max(Math.sqrt(pvx * pvx + pvy * pvy), SLIDE_EPS);
  push(acc, ax, ay, az, -pvx * f, -pvy * f, -n);
  return n;
}

function updateAngles(car: CarState, R: number[]) {
  const h = Math.atan2(R[3], R[0]);
  const d = h - car.heading;
  car.heading += d - TAU * Math.floor(d / TAU + 0.5);
  car.roll = Math.atan2(R[7], R[8]);
  car.pitch = Math.asin(clamp(-R[6], -1, 1));
  car.upright = R[8];
}

export function stepCar(
  car: CarState,
  input: CarInput,
  speedClass: SpeedClass,
  dt: number,
  segments: SegmentCollider[],
  circles: CircleCollider[],
  setup: DerivedSetup = DEFAULT_DERIVED,
  markerBumps: number[] = [],
  strips: number[] = []
) {
  const cls = SPEED_CLASSES[speedClass];
  const fwd = cls.fwd === true;
  const rwd = cls.rwd === true;
  const s = partOf(setup, feelOf(speedClass));
  const body = s.feel;
  car.body = body;
  if (!car.placed) placeCar(car, s);
  const m = body.mass;
  const R = rot(car);
  const dZ = R[8];
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  // Right-hand vector in track coordinates.
  const rx = -fy;
  const ry = fx;
  const acc: Acc = { fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0 };

  const u = car.vx * fx + car.vy * fy; // forward speed

  // Inputs -------------------------------------------------------------------
  const throttleIn = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  // ESC punch: throttle can only rise so fast; it drops instantly.
  car.throttle = throttleIn < car.throttle ? throttleIn : Math.min(throttleIn, car.throttle + s.punchRate * dt);
  const throttle = car.throttle;

  // Suspension -----------------------------------------------------------------
  // Each wheel slides along the body's z axis from its droop stop. The spring
  // is preloaded so that at rest it sits `droop` up from the stop carrying its
  // share of the weight; past the stop only the tyre squashes.
  const L = s.L;
  const blend = smooth(UPRIGHT_LIMIT, UPRIGHT_LIMIT + 0.2, dZ);
  const ride = (s.rideF + s.rideR) / 2;
  const comp = [0, 0, 0, 0];
  const rate = [0, 0, 0, 0];
  const arm: number[] = []; // each hub's arm from the centre of mass, world frame
  const bumps = nearBumps(car, markerBumps, strips);
  for (let i = 0; i < 4; i += 1) {
    const isFront = i < 2;
    const bx = isFront ? s.a : -s.b;
    const t = isFront ? s.tf : s.tr;
    const by = i % 2 === 0 ? -t / 2 : t / 2;
    const bz = s.h - ride - s.wheel + (isFront ? s.rideF : s.rideR) + (isFront ? s.droopF : s.droopR);
    const ax = R[0] * bx + R[1] * by + R[2] * bz;
    const ay = R[3] * bx + R[4] * by + R[5] * bz;
    const az = R[6] * bx + R[7] * by + R[8] * bz;
    arm.push(ax, ay, az);
    if (dZ > UPRIGHT_LIMIT) {
      // A corner marker under the tyre lifts it (and pushes the wheel up as
      // the car runs onto it).
      const ground = bumps.length === 0 ? [0, 0] : groundAt(bumps, car.x + ax, car.y + ay, car.vx - car.yawRate * ay, car.vy + car.yawRate * ax);
      comp[i] = (s.wheel + az - car.z + ground[0]) / dZ;
      rate[i] = (-car.vz + car.wx * ay - car.wy * ax + ground[1]) / dZ;
    } else {
      comp[i] = -1;
    }
  }
  const axle = s.pan ? panAxle(s, comp, rate, m) : null;
  const loads = [0, 0, 0, 0];
  let down = 0;
  for (let i = 0; i < 4; i += 1) {
    const isFront = i < 2;
    const droop = isFront ? s.droopF : s.droopR;
    const c = comp[i];
    let f = 0;
    if (axle && !isFront) f = axle[i - 2];
    else if (c > -0.01) {
      const k = isFront ? s.kWheelF : s.kWheelR;
      const pre = Math.max(0, (m * G * (isFront ? s.b : s.a)) / L / 2 - k * droop);
      if (c > 0) {
        const t = isFront ? s.tf : s.tr;
        const other = i % 2 === 0 ? comp[i + 1] : comp[i - 1];
        const bar = ((isFront ? s.kBarF : s.kBarR) / (t * t)) * (c - Math.max(0, other));
        f = pre + k * c + (isFront ? s.cWheelF : s.cWheelR) * rate[i] + bar;
      } else {
        f = pre + TYRE_K * c + TYRE_C * rate[i];
      }
    }
    const n = Math.max(0, f) * blend * dZ;
    loads[i] = n;
    // (one end of a solid axle can hang below where a wheel by itself would stop)
    car.travel[i] = clamp(c, axle && !isFront && axle[0] > 0 ? -0.004 : 0, droop + ride) - droop;
    if (n > 0) {
      down += 1;
      push(acc, arm[i * 3], arm[i * 3 + 1], arm[i * 3 + 2], 0, 0, -n);
    }
  }
  car.wheelsDown = down;

  // Loads the links carry straight to the tyres (from last step's forces):
  // lateral force acts at the roll centres, drive and braking at a height set
  // by the anti geometry, so only the rest goes through the springs.
  const anti = car.fxT < 0 || s.pan ? s.antiDiveFactor : 1;
  const hp = s.h * (1 - (1 - CAR.geometricPitch) * anti);
  let loadFront = loads[0] + loads[1];
  let loadRear = loads[2] + loads[3];
  const longShift = (car.fxT * hp) / L;
  if (loadFront > 0 && loadRear > 0) {
    const shift = clamp(longShift, -loadRear, loadFront);
    loadFront -= shift;
    loadRear += shift;
  }
  const latTransferF = (loads[0] - loads[1]) / 2 + (car.fyF * s.hrf) / s.tf;
  const latTransferR = (loads[2] - loads[3]) / 2 + (car.fyR * s.hrr) / s.tr;
  const ground = Math.min(1, (loadFront + loadRear) / (m * G));

  // Steering ---------------------------------------------------------------------
  // A speed-sensitive limit (like a transmitter's dual rate) keeps full lock
  // near the front tyres' peak slip, plus a servo-like slew rate.
  const frontNow = axleGrip(loadFront, latTransferF, s.mu, s.cornerF, 1, m);
  const peakSlip = (Math.tan(Math.PI / (2 * body.shape)) * body.shape * frontNow.peak) / Math.max(1, frontNow.stiffness);
  const maxSteer = body.maxSteer * s.steerLock * s.steerRate;
  let steerLimit = Math.min(maxSteer, (peakSlip * body.steerFast + (L * s.mu * G) / Math.max(1, u * u)) * s.steerLock);
  if (frontNow.peak <= 1e-6) steerLimit = maxSteer;
  const targetSteer = clamp(input.steer, -1, 1) * steerLimit * cls.steer;
  const servoRate = body.servo;
  car.steer += clamp(targetSteer - car.steer, -servoRate * dt, servoRate * dt);
  const delta = car.steer;

  // Handling phase from the car's longitudinal acceleration: accelerating =
  // on-power (corner exit), slowing = off-power/braking (corner entry),
  // neither = mid-corner.
  const onPower = clamp(car.ax / 3, 0, 1);
  const offPower = clamp(-car.ax / 3, 0, 1);

  // Camber: body roll tips the loaded tyre towards positive camber; caster
  // leans the steered front wheels into the corner.
  const rollDeg = Math.abs(car.roll) * (180 / Math.PI);
  const casterGain = s.caster * Math.abs(Math.sin(delta)) * 0.5;
  const camberF = camberGrip(s.camberF + rollDeg * s.rollCamberF - casterGain);
  const camberR = camberGrip(s.camberR + rollDeg * s.rollCamberR);

  const front = axleGrip(loadFront, latTransferF, s.mu, s.cornerF, camberF * phaseGrip(s.gripF, onPower, offPower, 0) * cls.front, m);
  const rear = axleGrip(loadRear, latTransferR, s.mu, s.cornerR, camberR * phaseGrip(s.gripR, onPower, offPower, brake * s.rearBrakeGrip), m);

  // Longitudinal forces ------------------------------------------------------------
  const maxSpeed = cls.maxSpeed * s.maxSpeedFactor;
  const four = !fwd && !rwd; // the four-wheel drive ones
  let driveFront = 0;
  let driveRear = 0;
  let frontSpin = 1;
  let rearSpin = 1;
  if (throttle > 0) {
    let headroom = Math.max(0, 1 - Math.max(0, u) / maxSpeed);
    if (cls.mostRevs) headroom *= underLimit(cls, Math.max(0, u) / maxSpeed);
    let pull = throttle * cls.drive * s.driveFactor * m * headroom;
    const bends = BENDS[speedClass];
    if (bends) {
      // Turning: its wheels are turned, or it's leaning on its tyres.
      let held = throttle * bends[0] * s.driveFactor * m * Math.max(BENDS_LEAST, 1 - Math.max(0, u) / (bends[1] * s.maxSpeedFactor));
      if (four) held = Math.max(0, held - throttle * Math.max(0, BENDS_AIR - body.drag) * u * Math.abs(u));
      // (As the driver lets the steering go the power's back with it, not once the car's finished turning.)
      const back = BENDS_BACK[speedClass];
      const wheels = Math.abs(car.steer) / Math.max(1e-6, steerLimit);
      const heldAt = !back ? wheels : input.steer * car.steer >= 0 ? Math.min(wheels, Math.abs(input.steer)) : 0;
      let turning = Math.max(
        smooth(0.08, 0.3, heldAt),
        smooth(0.12, 0.4, Math.abs(car.fyF + car.fyR) / Math.max(1, front.peak + rear.peak)) * (back ? smooth(0.02, 0.2, heldAt) : 1)
      );
      if (back) {
        const most = dt / (turning > car.turned ? BENDS_IN : back);
        car.turned += clamp(turning - car.turned, -most, most);
        turning = car.turned;
      }
      pull += (Math.min(pull, held) - pull) * turning;
    }
    // The belts turn a touring car's four wheels at one speed, so each end pulls by the weight that's on it: less at the
    // front as the weight moves back, which leaves its tyres more to steer with.
    let demand = pull * (fwd ? 1 : rwd ? 0 : clamp(loadFront / Math.max(1e-9, loadFront + loadRear), 0, 1));
    let demandR = fwd ? 0 : pull - demand;
    // A diff sends drive to the wheel with least grip; locking lets the
    // loaded outside wheel use more of it.
    let capF = traction(front, s.frontLock);
    let capR = traction(rear, s.rearLock);
    if (four) {
      // What one end can't hold goes to the other, and they only spin together.
      // (Each end's own share of grip counts for its pull as it does for its cornering.)
      capF *= front.own;
      capR = Math.max(0, capR * rear.own);
      const holds = Math.max(1e-6, capF + capR);
      demand = pull > holds ? (pull * capF) / holds : clamp(demand, pull - capR, capF);
      // (not a hair over what it holds by rounding, or it would count as spinning)
      demandR = pull > holds ? pull - demand : Math.min(pull - demand, capR);
    }
    driveFront = Math.min(demand, capF);
    driveRear = Math.min(demandR, capR);
    // Wheelspin uses up lateral grip.
    if (demand > capF) frontSpin = 0.75;
    if (demandR > capR && !fwd) rearSpin = 0.75;
  }
  let brakeForce = 0;
  if (Math.abs(u) > 0.05) {
    if (brake > 0) brakeForce = brake * s.brakeDecel * m;
    else if (throttle === 0) brakeForce = s.dragDecel * m; // ESC drag brake
  }
  const frontShare = clamp(loadFront / Math.max(1e-9, loadFront + loadRear) + body.brakeFront, 0, 1);
  // Four-wheel drive: the belts tie both ends to the motor, and the spool ties the front
  // wheels to each other, so asked for too much the front pair stops turning first and
  // the car goes straight on. The back ones, with a diff between them, keep some hold.
  if (four) car.lockF = locking(car.lockF, brakeForce * frontShare, front.peak, car.fyF, u, dt);
  if (rwd) car.lock = locking(car.lock, brakeForce, rear.peak, car.fyR, u, dt);
  brakeForce = Math.min(brakeForce, 0.98 * ((rwd ? 0 : front.peak) + (fwd ? 0 : rear.peak)));
  const brakeSign = Math.sign(u);
  // Brakes on all four wheels, shared by axle load (the motor does the
  // braking, so a front-wheel drive car's are on the front only, a rear-wheel drive one's on the back).
  let brakeFront = brakeForce * (fwd ? 1 : rwd ? 0 : frontShare);
  let brakeRear = brakeForce - brakeFront;
  if (four) {
    brakeFront = Math.min(brakeFront, 0.98 * front.peak);
    brakeRear = Math.min(brakeRear, MOST_REAR_BRAKE * rear.peak);
  }
  const rolling = (Math.abs(u) > 0.02 ? (body.rolling + s.toeDrag * Math.abs(u)) * Math.sign(u) : 0) * ground;
  let longFront = driveFront - brakeFront * brakeSign - rolling / 2;
  let longRear = driveRear - brakeRear * brakeSign - rolling / 2;
  const drag = body.drag * u * Math.abs(u); // air, at the centre of mass

  // Slip at each axle's contact patch (the ground under the axle), in the
  // car's heading frame.
  const gfx = R[2] * s.h;
  const gfy = R[5] * s.h;
  const gfz = R[8] * s.h;
  const pfx = R[0] * s.a + gfx;
  const pfy = R[3] * s.a + gfy;
  const pfz = R[6] * s.a + gfz;
  const prx = -R[0] * s.b + gfx;
  const pry = -R[3] * s.b + gfy;
  const prz = -R[6] * s.b + gfz;
  const vfx = car.vx + car.wy * pfz - car.yawRate * pfy;
  const vfy = car.vy + car.yawRate * pfx - car.wx * pfz;
  const vrx = car.vx + car.wy * prz - car.yawRate * pry;
  const vry = car.vy + car.yawRate * prx - car.wx * prz;
  const uf = vfx * fx + vfy * fy;
  const vf = vfx * rx + vfy * ry;
  const ur = vrx * fx + vry * fy;
  const vrLat = vrx * rx + vry * ry;

  // Lateral tyre forces, using what's left after longitudinal force (friction
  // ellipse, softened because 4WD shares the work).
  const cd = Math.cos(delta);
  const sd = Math.sin(delta);
  const vfLong = uf * cd + vf * sd;
  const vfLat = -uf * sd + vf * cd;
  const alphaF = Math.atan(vfLat / Math.max(Math.abs(vfLong), 0.35));
  const alphaR = Math.atan(vrLat / Math.max(Math.abs(ur), 0.35));
  let fyFront = lateralForce(alphaF, remaining(front.peak, longFront, body.shareFront) * frontSpin, front.stiffness, body.shape);
  let fyRear = lateralForce(alphaR, remaining(rear.peak, longRear, body.shareRear) * rearSpin, rear.stiffness, body.shape);
  car.slip = Math.abs(vrLat);
  // Locked, a tyre only drags against the way it's going: the front ones no longer
  // steer, the back ones no longer hold the car in line.
  if (car.lockF > 0) {
    const skid = (front.peak * body.lockGrip) / Math.max(Math.sqrt(vfLong * vfLong + vfLat * vfLat), 0.35);
    longFront += (-skid * vfLong - longFront) * car.lockF;
    fyFront += (-skid * vfLat - fyFront) * car.lockF;
    car.slip = Math.max(car.slip, 0.4 * car.lockF * Math.abs(uf));
  }
  if (car.lock > 0) {
    const skid = (rear.peak * body.lockGrip) / Math.max(Math.sqrt(ur * ur + vrLat * vrLat), 0.35);
    longRear += (-skid * ur - longRear) * car.lock;
    fyRear += (-skid * vrLat - fyRear) * car.lock;
    car.slip = Math.max(car.slip, 0.4 * car.lock * Math.abs(ur));
  }

  // Heading-frame forces at each axle: lateral at the roll centre,
  // longitudinal at the anti-geometry height.
  let bodyFxF = longFront * cd - fyFront * sd;
  let bodyFyF = longFront * sd + fyFront * cd;
  if (loadFront > 0) {
    const zl = s.h - s.hrf;
    push(acc, R[0] * s.a + R[2] * zl, R[3] * s.a + R[5] * zl, R[6] * s.a + R[8] * zl, bodyFyF * rx, bodyFyF * ry, 0);
    const zp = s.h - hp;
    push(acc, R[0] * s.a + R[2] * zp, R[3] * s.a + R[5] * zp, R[6] * s.a + R[8] * zp, bodyFxF * fx, bodyFxF * fy, 0);
  } else {
    bodyFxF = 0;
    bodyFyF = 0;
  }
  if (loadRear > 0) {
    const zl = s.h - s.hrr;
    push(acc, -R[0] * s.b + R[2] * zl, -R[3] * s.b + R[5] * zl, -R[6] * s.b + R[8] * zl, fyRear * rx, fyRear * ry, 0);
    const zp = s.h - hp;
    push(acc, -R[0] * s.b + R[2] * zp, -R[3] * s.b + R[5] * zp, -R[6] * s.b + R[8] * zp, longRear * fx, longRear * fy, 0);
  } else {
    fyRear = 0;
    longRear = 0;
  }
  car.fyF = bodyFyF;
  car.fyR = fyRear;
  car.fxT = bodyFxF + longRear;
  acc.fx -= drag * fx;
  acc.fy -= drag * fy;
  acc.tz -= s.yawDamping * car.yawRate * ground;
  if (four) {
    if (throttle <= 0 && body.spool > 0 && loadFront > 0) {
      // Off the power the spool makes both front wheels turn at one speed, though the
      // outside one has further to go: they drag the car straight.
      const tied = Math.min(body.spool * s.frontLock * front.peak, (SPOOL_SLIP * Math.abs(car.yawRate) * s.tf) / 2 / Math.max(1, Math.abs(u)));
      acc.tz -= Math.sign(car.yawRate) * tied * s.tf * (1 - car.lockF) * ground;
    }
    if (body.downFront > 0 || body.downRear > 0) {
      // The air presses the shell and its wing down, nearly all of it on the back.
      push(acc, R[0] * s.a, R[3] * s.a, R[6] * s.a, 0, 0, AERO_FRONT * body.downFront * u * u);
      push(acc, -R[0] * s.b, -R[3] * s.b, -R[6] * s.b, 0, 0, AERO_REAR * body.downRear * u * u);
    }
  }
  car.ax = (car.fxT - drag) / m;
  car.ay = (bodyFyF + fyRear) / m;

  // Chassis, shell and tyre sidewalls on the carpet ---------------------------
  const plate = s.h - ride;
  const at = s.shift + s.ahead; // the middle of the body
  for (const px of [0.15, -0.15]) for (const py of [-0.07, 0.07]) groundPoint(car, R, acc, px * s.long + at, py * s.wide, plate, 1, SHELL_FRICTION, bumps);
  for (const p of BODY_POINTS) groundPoint(car, R, acc, p[0] * s.long + at, p[1] * s.wide, s.h - p[2], 1, SHELL_FRICTION, bumps);
  if (dZ < 0.9) for (const p of SHELL_POINTS) groundPoint(car, R, acc, p[0] * s.long + at, p[1] * s.wide, s.h - p[2], 1, SHELL_FRICTION, bumps);
  if (blend < 1) {
    // The lowest point of each tyre's outer face.
    const len = Math.sqrt(R[6] * R[6] + R[8] * R[8]);
    const dx = len > 1e-3 ? R[6] / len : 0;
    const dz = len > 1e-3 ? R[8] / len : 0;
    for (let i = 0; i < 4; i += 1) {
      const isFront = i < 2;
      const t = isFront ? s.tf : s.tr;
      const by = (t / 2 + s.tyre / 2) * (i % 2 === 0 ? -1 : 1);
      const wheel = isFront ? s.wheel : s.wheelBack;
      const hub = s.h - ride - wheel + (isFront ? s.rideF : s.rideR);
      groundPoint(car, R, acc, (isFront ? s.a : -s.b) + wheel * dx, by, hub + wheel * dz, 1 - blend, TYRE_SIDE_FRICTION, bumps);
    }
  }

  acc.fz += m * G;

  // Integrate -------------------------------------------------------------------
  car.vx += (acc.fx / m) * dt;
  car.vy += (acc.fy / m) * dt;
  car.vz -= (acc.fz / m) * dt;
  // Angular: in the body frame, with the gyroscopic term.
  const wz = car.yawRate;
  let p = R[0] * car.wx + R[3] * car.wy + R[6] * wz;
  let q = R[1] * car.wx + R[4] * car.wy + R[7] * wz;
  let r = R[2] * car.wx + R[5] * car.wy + R[8] * wz;
  const tbx = R[0] * acc.tx + R[3] * acc.ty + R[6] * acc.tz;
  const tby = R[1] * acc.tx + R[4] * acc.ty + R[7] * acc.tz;
  const tbz = R[2] * acc.tx + R[5] * acc.ty + R[8] * acc.tz;
  const lx = body.rollInertia * p;
  const ly = body.pitchInertia * q;
  const lz = body.inertia * r;
  p += ((tbx - (q * lz - r * ly)) / body.rollInertia) * dt;
  q += ((tby - (r * lx - p * lz)) / body.pitchInertia) * dt;
  r += ((tbz - (p * ly - q * lx)) / body.inertia) * dt;
  car.wx = R[0] * p + R[1] * q + R[2] * r;
  car.wy = R[3] * p + R[4] * q + R[5] * r;
  car.yawRate = R[6] * p + R[7] * q + R[8] * r;

  // Brakes stop the car dead rather than reversing it; settle completely when
  // stopped on its wheels with no throttle so it doesn't creep.
  const forward = car.vx * fx + car.vy * fy;
  if (throttle === 0 && down === 4 && Math.abs(forward) < 0.05 && Math.sqrt(car.vx * car.vx + car.vy * car.vy) < 0.08) {
    car.vx = 0;
    car.vy = 0;
    car.yawRate *= 0.5;
  }

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.z += car.vz * dt;
  integrateOrientation(car, dt);
  resolveCollisions(car, segments, circles);

  car.forwardSpeed = car.vx * Math.cos(car.heading) + car.vy * Math.sin(car.heading);
  car.wheelSpin += (car.forwardSpeed / s.wheelBack) * dt;
}

function integrateOrientation(car: CarState, dt: number) {
  const wx = car.wx;
  const wy = car.wy;
  const wz = car.yawRate;
  const qw = car.qw;
  const qx = car.qx;
  const qy = car.qy;
  const qz = car.qz;
  car.qw = qw - 0.5 * dt * (wx * qx + wy * qy + wz * qz);
  car.qx = qx + 0.5 * dt * (qw * wx + wy * qz - wz * qy);
  car.qy = qy + 0.5 * dt * (qw * wy + wz * qx - wx * qz);
  car.qz = qz + 0.5 * dt * (qw * wz + wx * qy - wy * qx);
  const n = Math.sqrt(car.qw * car.qw + car.qx * car.qx + car.qy * car.qy + car.qz * car.qz);
  car.qw /= n;
  car.qx /= n;
  car.qy /= n;
  car.qz /= n;
  updateAngles(car, rot(car));
}

// --- Barriers ------------------------------------------------------------------------
// Each collision sphere against the barriers as solids: a segment is a rounded
// beam (its radius) BEAM_HEIGHT tall, or FENCE_HEIGHT for the fence; a circle
// is a post that tall. A sphere above the top can catch the edge and ride up,
// which is how cars climb barriers and tip.

export function barrierHeight(radius: number) {
  if (Math.abs(radius - 0.04) < 1e-6) return TALL_HEIGHT;
  return Math.abs(radius - 0.05) < 1e-6 ? FENCE_HEIGHT : BEAM_HEIGHT;
}

function closestOnSegment(ax: number, ay: number, bx: number, by: number, px: number, py: number): [number, number] {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-12) return [ax, ay];
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  return [ax + abx * t, ay + aby * t];
}

function resolveCollisions(car: CarState, segments: SegmentCollider[], circles: CircleCollider[]) {
  let R: number[] | null = null;
  const count = segments.length + circles.length;
  for (let idx = 0; idx < count; idx += 1) {
    const isSeg = idx < segments.length;
    const seg = isSeg ? segments[idx] : null;
    const circ = isSeg ? null : circles[idx - segments.length];
    const rb = seg ? seg.r : circ!.r;
    const top = seg ? barrierHeight(rb) : BEAM_HEIGHT;
    const closest = (px: number, py: number): [number, number] =>
      seg ? closestOnSegment(seg.a.x, seg.a.y, seg.b.x, seg.b.y, px, py) : [circ!.c.x, circ!.c.y];
    // Too far from the car's centre for any sphere to touch.
    const q = closest(car.x, car.y);
    const ddx = car.x - q[0];
    const ddy = car.y - q[1];
    if (ddx * ddx + ddy * ddy > (CAR_REACH + rb) * (CAR_REACH + rb)) continue;
    if (!R) R = rot(car);
    let w = 0;
    let maxPen = 0;
    let mx = 0;
    let my = 0;
    let mz = 0;
    let mnx = 0;
    let mny = 0;
    let mnz = 0;
    let mmu = 0;
    for (let si = 0; si < car.sph.length / 4; si += 1) {
      const sx = car.sph[si * 4];
      const sy = car.sph[si * 4 + 1];
      const sz = car.sph[si * 4 + 2];
      const sr = car.sph[si * 4 + 3];
      const ax = R[0] * sx + R[1] * sy + R[2] * sz;
      const ay = R[3] * sx + R[4] * sy + R[5] * sz;
      const az = R[6] * sx + R[7] * sy + R[8] * sz;
      const cx = car.x + ax;
      const cy = car.y + ay;
      const hc = car.z - az; // the sphere centre's height
      const p = closest(cx, cy);
      const dx = cx - p[0];
      const dy = cy - p[1];
      const d = Math.sqrt(dx * dx + dy * dy);
      let hx = 0;
      let hy = 0;
      if (d < 1e-6) {
        hx = -Math.cos(car.heading);
        hy = -Math.sin(car.heading);
      } else {
        hx = dx / d;
        hy = dy / d;
      }
      let nx = 0;
      let ny = 0;
      let nz = 0;
      let dist = 0;
      if (hc <= top) {
        dist = d - rb;
        nx = hx;
        ny = hy;
      } else if (d <= rb) {
        dist = hc - top;
        nz = -1;
      } else {
        const ex = d - rb;
        const ez = hc - top;
        dist = Math.sqrt(ex * ex + ez * ez);
        nx = (hx * ex) / dist;
        ny = (hy * ex) / dist;
        nz = -ez / dist;
      }
      if (dist >= sr) continue;
      // Gather every sphere touching this barrier into one contact (weighted
      // by depth), so a square hit stays square instead of whichever sphere is
      // handled first twisting the car.
      const pen = sr - dist;
      w += pen;
      maxPen = Math.max(maxPen, pen);
      mx += (ax - nx * sr) * pen;
      my += (ay - ny * sr) * pen;
      mz += (az - nz * sr) * pen;
      mnx += nx * pen;
      mny += ny * pen;
      mnz += nz * pen;
      mmu += (si < 7 ? SHELL_SCRAPE : TYRE_SCRAPE) * pen;
    }
    if (w <= 0) continue;
    const nl = Math.sqrt(mnx * mnx + mny * mny + mnz * mnz);
    if (nl < 1e-9) continue;
    mnx /= nl;
    mny /= nl;
    mnz /= nl;
    car.x += mnx * maxPen;
    car.y += mny * maxPen;
    car.z -= mnz * maxPen;
    barrierImpulse(car, R, mx / w, my / w, mz / w, mnx, mny, mnz, mmu / w, top >= TALL_HEIGHT);
  }
}

function barrierImpulse(car: CarState, R: number[], ax: number, ay: number, az: number, nx: number, ny: number, nz: number, scrape: number, wall: boolean) {
  if (!wall && nz > -0.5) {
    // (not landing on top of it)
    const into = ((car.vx - car.yawRate * ay) * nx + (car.vy + car.yawRate * ax) * ny) / LIFT_SPEED;
    az *= HARD_LIFT + (LIGHT_LIFT - HARD_LIFT) / (1 + into * into);
  }
  const pvx = car.vx + car.wy * az - car.yawRate * ay;
  const pvy = car.vy + car.yawRate * ax - car.wx * az;
  const pvz = -car.vz + car.wx * ay - car.wy * ax;
  const vn = pvx * nx + pvy * ny + pvz * nz;
  if (vn >= 0) return;
  const hard = (vn / GIVE_SPEED) * (vn / GIVE_SPEED);
  const e = wall ? WALL_BOUNCE : HARD_BOUNCE + (car.body.lightBounce - HARD_BOUNCE) / (1 + hard);
  const mu = wall ? WALL_FRICTION : scrape;
  const j = (-(1 + e) * vn) / invMassAlong(car.body, R, ax, ay, az, nx, ny, nz);
  let jx = j * nx;
  let jy = j * ny;
  let jz = j * nz;
  // Scrape friction along the barrier.
  const tvx = pvx - vn * nx;
  const tvy = pvy - vn * ny;
  const tvz = pvz - vn * nz;
  const vt = Math.sqrt(tvx * tvx + tvy * tvy + tvz * tvz);
  if (vt > 1e-9) {
    const tx = tvx / vt;
    const ty = tvy / vt;
    const tz = tvz / vt;
    const jt = Math.min(vt / invMassAlong(car.body, R, ax, ay, az, tx, ty, tz), mu * j);
    jx -= jt * tx;
    jy -= jt * ty;
    jz -= jt * tz;
  }
  applyImpulse(car, R, ax, ay, az, jx, jy, jz);
  car.impact = Math.max(car.impact, -vn);
}

// --- Car against car ----------------------------------------------------------
// Two movable bodies: equal and opposite impulses at the contact between two
// of their collision spheres, from the relative velocity of the contact
// points (momentum is conserved), with the spin each impulse gives each car in
// all three axes: a wheel striking another car's side above its centre of
// mass can roll it over. Polycarbonate shells over foam bumpers give a soft
// knock: less bounce than a barrier, and the shells grip a little as they
// rub. The tyres (stepCar) then fight the sideways slide.

const CAR_RESTITUTION = 0.2;
const CAR_FRICTION = 0.3;

/**
 * Resolves contact between cars a and b (same mass and inertia). With moveB
 * false, b is someone else's car (online): only a is changed, by its share of
 * the impulse, and a takes all of the push out of overlap.
 */
export function collideCars(a: CarState, b: CarState, moveB = true): void {
  const dx0 = a.x - b.x;
  const dy0 = a.y - b.y;
  const dz0 = a.z - b.z;
  if (dx0 * dx0 + dy0 * dy0 + dz0 * dz0 > 0.36) return; // further apart than any spheres can reach
  const Ra = rot(a);
  const Rb = rot(b);
  const na = a.sph.length / 4;
  const nb = b.sph.length / 4;
  // Every touching pair of spheres goes into one contact, weighted by depth
  // (see resolveCollisions).
  let w = 0;
  let maxPen = 0;
  let mx = 0;
  let my = 0;
  let mz = 0;
  let mnx = 0;
  let mny = 0;
  let mnz = 0;
  for (let i = 0; i < na; i += 1) {
    const sx = a.sph[i * 4];
    const sy = a.sph[i * 4 + 1];
    const sz = a.sph[i * 4 + 2];
    const ra = a.sph[i * 4 + 3];
    // Sphere centre (world, Z down).
    const acx = a.x + Ra[0] * sx + Ra[1] * sy + Ra[2] * sz;
    const acy = a.y + Ra[3] * sx + Ra[4] * sy + Ra[5] * sz;
    const acz = -a.z + Ra[6] * sx + Ra[7] * sy + Ra[8] * sz;
    for (let k = 0; k < nb; k += 1) {
      const tx = b.sph[k * 4];
      const ty = b.sph[k * 4 + 1];
      const tz = b.sph[k * 4 + 2];
      const rb = b.sph[k * 4 + 3];
      const bcx = b.x + Rb[0] * tx + Rb[1] * ty + Rb[2] * tz;
      const bcy = b.y + Rb[3] * tx + Rb[4] * ty + Rb[5] * tz;
      const bcz = -b.z + Rb[6] * tx + Rb[7] * ty + Rb[8] * tz;
      let nx = acx - bcx;
      let ny = acy - bcy;
      let nz = acz - bcz;
      const dist = Math.sqrt(nx * nx + ny * ny + nz * nz);
      const minDist = ra + rb;
      if (dist >= minDist) continue;
      if (dist < 1e-6) {
        nx = Math.cos(a.heading);
        ny = Math.sin(a.heading);
        nz = 0;
      } else {
        nx /= dist;
        ny /= dist;
        nz /= dist;
      }
      const pen = minDist - dist;
      w += pen;
      maxPen = Math.max(maxPen, pen);
      // The contact point, between the two spheres' surfaces.
      mx += (acx - nx * ra + (bcx + nx * rb)) * 0.5 * pen;
      my += (acy - ny * ra + (bcy + ny * rb)) * 0.5 * pen;
      mz += (acz - nz * ra + (bcz + nz * rb)) * 0.5 * pen;
      mnx += nx * pen;
      mny += ny * pen;
      mnz += nz * pen;
    }
  }
  if (w <= 0) return;
  const nl = Math.sqrt(mnx * mnx + mny * mny + mnz * mnz);
  if (nl < 1e-9) return;
  const nx = mnx / nl;
  const ny = mny / nl;
  const nz = mnz / nl;
  const cx = mx / w;
  const cy = my / w;
  const cz = mz / w;
  // Arms from each car's centre of mass to the contact.
  const rax = cx - a.x;
  const ray = cy - a.y;
  const raz = cz + a.z;
  const rbx = cx - b.x;
  const rby = cy - b.y;
  const rbz = cz + b.z;
  // Push apart (half each, or all on a).
  const share = moveB ? 0.5 : 1;
  a.x += nx * maxPen * share;
  a.y += ny * maxPen * share;
  a.z -= nz * maxPen * share;
  if (moveB) {
    b.x -= nx * maxPen * 0.5;
    b.y -= ny * maxPen * 0.5;
    b.z += nz * maxPen * 0.5;
  }
  const rvx = a.vx + a.wy * raz - a.yawRate * ray - (b.vx + b.wy * rbz - b.yawRate * rby);
  const rvy = a.vy + a.yawRate * rax - a.wx * raz - (b.vy + b.yawRate * rbx - b.wx * rbz);
  const rvz = -a.vz + a.wx * ray - a.wy * rax - (-b.vz + b.wx * rby - b.wy * rbx);
  const vn = rvx * nx + rvy * ny + rvz * nz;
  if (vn >= 0) return;
  const kn = invMassAlong(a.body, Ra, rax, ray, raz, nx, ny, nz) + invMassAlong(b.body, Rb, rbx, rby, rbz, nx, ny, nz);
  const j = (-(1 + CAR_RESTITUTION) * vn) / kn;
  let ix = j * nx;
  let iy = j * ny;
  let iz = j * nz;
  // Rubbing along the shells, limited by the knock.
  const tvx = rvx - vn * nx;
  const tvy = rvy - vn * ny;
  const tvz = rvz - vn * nz;
  const vt = Math.sqrt(tvx * tvx + tvy * tvy + tvz * tvz);
  if (vt > 1e-9) {
    const ux = tvx / vt;
    const uy = tvy / vt;
    const uz = tvz / vt;
    const kt = invMassAlong(a.body, Ra, rax, ray, raz, ux, uy, uz) + invMassAlong(b.body, Rb, rbx, rby, rbz, ux, uy, uz);
    const jt = Math.min(vt / kt, CAR_FRICTION * j);
    ix -= jt * ux;
    iy -= jt * uy;
    iz -= jt * uz;
  }
  applyImpulse(a, Ra, rax, ray, raz, ix, iy, iz);
  a.impact = Math.max(a.impact, -vn);
  if (moveB) {
    applyImpulse(b, Rb, rbx, rby, rbz, -ix, -iy, -iz);
    b.impact = Math.max(b.impact, -vn);
  }
}
