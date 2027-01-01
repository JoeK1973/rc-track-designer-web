// How each car feels to drive: the numbers the physics step uses straight from
// here (the rest are worked out from the setup sheet, in carSetup.ts). Keep the
// same as Feel, _standard and PRO in the game's scripts/car_feel.gd, whose Test
// mode has a slider for each (the website hasn't got one).

import type { DerivedSetup } from "./carSetup";

/** The cars: the touring car, the front-wheel drive "frontie", the small front-wheel drive MTC, the rear-wheel drive F1 car and the Formula Classic, an older kind. */
export type CarId = "tc" | "fwd" | "mtc" | "f1" | "classic";
/** Whose handling: a car's, or a class's own on the same car. */
export type FeelId = CarId | "pro";

export type Feel = {
  /** kg, and moments of inertia (kg m²): yaw, roll, pitch. */
  mass: number;
  inertia: number;
  rollInertia: number;
  pitchInertia: number;
  /** The most the front wheels turn (rad), how far past the tyres' best angle at speed, and how fast the servo is (rad/s). */
  maxSteer: number;
  steerFast: number;
  servo: number;
  /** Pacejka shape factor: how rounded the lateral force curve is. */
  shape: number;
  /** How much of each end's pull comes out of its cornering grip. */
  shareFront: number;
  shareRear: number;
  /** What a locked tyre keeps of its grip. */
  lockGrip: number;
  /** Extra share of the braking on the front (four-wheel drive). */
  brakeFront: number;
  /** How hard a front spool drags the car straight off the power, and the shell's downforce, front and rear (1: standard). */
  spool: number;
  downFront: number;
  downRear: number;
  rolling: number;
  /** Air drag, N for each (m/s)². */
  drag: number;
  /** How much of a light knock a barrier gives back. */
  lightBounce: number;
};

const rad = (degrees: number) => (degrees * Math.PI) / 180;
const PLAIN: Feel = {
  mass: 1.3, inertia: 0.012, rollInertia: 0.0043, pitchInertia: 0.0165, // (battery and motor sit near the middle)
  maxSteer: rad(21.5), steerFast: 1.1, servo: 10.5, // (a 0.10 s/60° servo)
  shape: 1.3, shareFront: 0.6, shareRear: 0.6, lockGrip: 0.75,
  brakeFront: 0, spool: 0, downFront: 0, downRear: 0, rolling: 0.35, drag: 0.012, lightBounce: 0.8,
};
const TOURING_DRAG = 0.0055; // a touring car shell: about 0.021 m² from the front, with a drag coefficient near 0.43
const TC: Feel = { ...PLAIN, spool: 0.1, downFront: 1, downRear: 1, drag: 0.0058 }; // (measured with a full-size wing: see AERO_REAR in carPhysics.ts)

/** The standard cars' (shared: never change them). */
export const FEELS: Record<FeelId, Feel> = {
  tc: TC,
  // The Club Racer (once Pro 17.5T) is a touring car with a test driver's own numbers (28 Dec 2026); see alsoPro.
  // (his rear grip off the power does the spool's work)
  pro: {
    ...TC, spool: 0, inertia: 0.02, rollInertia: 0.0074, pitchInertia: 0.014,
    maxSteer: rad(25), steerFast: 0.85, shareFront: 0.8, shareRear: 0.25, shape: 1.2, brakeFront: 0.1, lightBounce: 0.45,
  },
  // (from a test driver's report, as are the F1 car's and the Formula Classic's)
  fwd: { ...PLAIN, drag: TOURING_DRAG, shareFront: 1.2, shareRear: 0.4, maxSteer: rad(25), servo: 30, shape: 1.19 },
  mtc: { ...PLAIN, shareFront: 1.2, mass: 1.2, inertia: 0.0085, rollInertia: 0.003, pitchInertia: 0.0115 },
  // (their back tyres do all the pushing and stopping)
  f1: {
    ...PLAIN, mass: 1.05, inertia: 0.0095, rollInertia: 0.0032, pitchInertia: 0.0135, maxSteer: rad(30), steerFast: 1.04, servo: 30,
    shape: 1.19, shareFront: 0.45, shareRear: 1, lockGrip: 0.7, rolling: 0.21,
  },
  classic: { ...PLAIN, mass: 0.95, inertia: 0.0105, rollInertia: 0.0034, pitchInertia: 0.0145, maxSteer: rad(29), servo: 30, shareRear: 1 },
};

/** The Club Racer: the touring car's setup, with the rest of its own handling (PRO and apply() in the game's car_feel.gd). */
export function alsoPro(tc: DerivedSetup): DerivedSetup {
  const feel = FEELS.pro;
  const back = (tc.L * -5) / 100; // 45% of the weight on the front, not 50: its centre of mass moves, the wheels don't
  const d: DerivedSetup = {
    ...tc,
    feel,
    a: tc.a - back,
    b: tc.b + back,
    shift: tc.shift - back,
    h: tc.h + (19.25 - 21.75) / 1000,
    yawDamping: tc.yawDamping * 1.3,
    cornerF: tc.cornerF * 0.95,
    mu: tc.mu * 1.05,
    gripF: { mid: tc.gripF.mid, on: tc.gripF.on + 4 / 100, off: tc.gripF.off + 18 / 100 },
    gripR: { mid: tc.gripR.mid * 1.4, on: tc.gripR.on - 2 / 100, off: tc.gripR.off + 20 / 100 },
    punchRate: tc.punchRate * 1.3,
    brakeDecel: tc.brakeDecel * 1.45,
  };
  // (more damping than this shakes the car at the physics' 500 steps a second)
  const halfTrack = Math.max(d.tf, d.tr) / 2;
  const halfLength = Math.max(d.a, d.b);
  const most = 0.8 * 500 * Math.min(feel.mass / 4, feel.rollInertia / (4 * halfTrack * halfTrack), feel.pitchInertia / (4 * halfLength * halfLength));
  d.cWheelF = Math.min(d.cWheelF, most);
  d.cWheelR = Math.min(d.cWheelR, most);
  return d;
}
