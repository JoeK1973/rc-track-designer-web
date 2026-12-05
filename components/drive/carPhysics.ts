// 2D vehicle model for a 1/10 scale 4WD electric touring car.
// Units are SI (metres, kilograms, seconds, newtons).
//
// Heading convention: the car faces (cos heading, sin heading) in track
// coordinates (x right, y down in the designer). Positive steer / yaw rate
// turns the car towards increasing heading, which is to the driver's right.
//
// Each axle's tyres are modelled with load transfer (lateral and
// longitudinal), load-sensitive grip, camber, and a Pacejka-style lateral
// force curve. The car's setup (carSetup.ts) controls all of it.

import {
  closestPointOnSegment,
  type CircleCollider,
  type SegmentCollider,
} from "./trackGeometry";
import { DEFAULT_DERIVED, type DerivedSetup } from "./carSetup";

export type SpeedClass = "beginner" | "club" | "modified";

export const SPEED_CLASSES: Record<SpeedClass, { label: string; maxSpeed: number; drive: number }> = {
  beginner: { label: "Beginner", maxSpeed: 7, drive: 5.5 },
  club: { label: "Club (17.5T)", maxSpeed: 13, drive: 8 },
  modified: { label: "Modified", maxSpeed: 20, drive: 11 },
};

export const CAR = {
  mass: 1.5,
  /** Yaw moment of inertia (mass is concentrated near the middle). */
  inertia: 0.02,
  /** Nominal CG → front axle (for rendering). */
  a: 0.13,
  /** Nominal CG → rear axle (for rendering). */
  b: 0.127,
  width: 0.19,
  length: 0.41,
  wheelRadius: 0.032,
  /**
   * Maximum (average) front wheel angle. With positive Ackermann the inside
   * wheel reaches 25° and the outside wheel about 18°.
   */
  maxSteer: (21.5 * Math.PI) / 180,
  maxSteerInner: (25 * Math.PI) / 180,
  maxSteerOuter: (18 * Math.PI) / 180,
  /** Roll and pitch inertia of the sprung chassis. */
  rollInertia: 0.0024,
  pitchInertia: 0.01,
  /** Tyre grip falls as load rises: fraction lost per 100% extra load. */
  loadSensitivity: 0.35,
  /** Camber (deg) at which the loaded tyre grips best. */
  optimumCamber: -0.4,
  /** Share of longitudinal load transfer that goes straight through the links. */
  geometricPitch: 0.4,
  drag: 0.012,
  rolling: 0.35,
  /** Collision circles along the car's centreline (local x positions). */
  hitCircles: [0.14, 0, -0.14],
  hitRadius: 0.095,
};

export type CarState = {
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
  yawRate: number;
  steer: number;
  /** Forward speed in the car's frame (m/s). */
  forwardSpeed: number;
  /** Accumulated wheel rotation (rad) for rendering. */
  wheelSpin: number;
  /** Strongest impact speed this frame, for sound/feedback. */
  impact: number;
  /** Rear lateral slip, used for tyre squeal. */
  slip: number;
  /** Chassis roll (rad, positive = leaning to the right) and pitch (positive = nose up). */
  roll: number;
  rollRate: number;
  pitch: number;
  pitchRate: number;
  /** Throttle after the ESC's punch limit. */
  throttle: number;
  /** Body-frame accelerations from the last step (m/s²). */
  ax: number;
  ay: number;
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
  return {
    x,
    y,
    heading,
    vx: 0,
    vy: 0,
    yawRate: 0,
    steer: 0,
    forwardSpeed: 0,
    wheelSpin: 0,
    impact: 0,
    slip: 0,
    roll: 0,
    rollRate: 0,
    pitch: 0,
    pitchRate: 0,
    throttle: 0,
    ax: 0,
    ay: 0,
  };
}

const G = 9.81;
/** Pacejka shape factor: how rounded the lateral force curve is. */
const SHAPE = 1.3;
const PEAK_SLIP_TERM = Math.tan(Math.PI / (2 * SHAPE));

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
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
};

/** Grip of one axle with a given total load and lateral load transfer. */
function axleGrip(load: number, transfer: number, mu0: number, cornerPerWheel: number, camberFactor: number): AxleGrip {
  const nominal = (CAR.mass * G) / 4;
  let outer = load / 2 + Math.abs(transfer);
  let inner = load / 2 - Math.abs(transfer);
  if (inner < 0) {
    // Inside wheel in the air: all the load is on the outside tyre.
    outer = Math.max(0, load);
    inner = 0;
  }
  const muAt = (fz: number) => mu0 * Math.max(0.55, 1 - CAR.loadSensitivity * (fz / nominal - 1));
  const peak = (muAt(outer) * outer + muAt(inner) * inner) * camberFactor;
  const stiffness =
    cornerPerWheel * (Math.pow(Math.max(0, outer) / nominal, 0.8) + Math.pow(Math.max(0, inner) / nominal, 0.8));
  return { peak, stiffness, outer, inner, mu: muAt(outer) };
}

/** Lateral force (N) for a slip angle, with a rounded peak and a gentle fall-off past it. */
function lateralForce(alpha: number, peak: number, stiffness: number) {
  if (peak <= 1e-6) return 0;
  const B = stiffness / (SHAPE * peak);
  return -peak * Math.sin(SHAPE * Math.atan(B * alpha));
}

/** Grip factor for the loaded tyre's effective camber (deg). */
function camberGrip(effectiveCamber: number) {
  const d = effectiveCamber - CAR.optimumCamber;
  return Math.max(0.85, 1 - 0.01 * d * d);
}

export function stepCar(
  car: CarState,
  input: CarInput,
  speedClass: SpeedClass,
  dt: number,
  segments: SegmentCollider[],
  circles: CircleCollider[],
  setup: DerivedSetup = DEFAULT_DERIVED
) {
  const cls = SPEED_CLASSES[speedClass];
  const s = setup;
  const m = CAR.mass;
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  // Right-hand vector in track coordinates.
  const rx = -fy;
  const ry = fx;

  const u = car.vx * fx + car.vy * fy; // forward speed
  const v = car.vx * rx + car.vy * ry; // lateral speed (positive = right)
  const r = car.yawRate;

  // Inputs -------------------------------------------------------------------
  const throttleIn = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  // ESC punch: throttle can only rise so fast; it drops instantly.
  car.throttle = throttleIn < car.throttle ? throttleIn : Math.min(throttleIn, car.throttle + s.punchRate * dt);
  const throttle = car.throttle;

  // Load transfer --------------------------------------------------------------
  const L = s.L;
  const loadFrontStatic = (m * G * s.b) / L;
  const loadRearStatic = (m * G * s.a) / L;

  // Pitch: part of the transfer goes straight through the suspension links,
  // the rest through the springs and dampers, limited by droop and bottoming.
  const pitchMoment = m * car.ax * s.h * (1 - CAR.geometricPitch) * (car.ax < 0 ? s.antiDiveFactor : 1);
  const pitchAccel = (pitchMoment - s.kPitch * car.pitch - s.cPitch * car.pitchRate) / CAR.pitchInertia;
  car.pitchRate += pitchAccel * dt;
  car.pitch += car.pitchRate * dt;
  if (car.pitch > s.pitchUpMax) {
    car.pitch = s.pitchUpMax;
    car.pitchRate = Math.min(0, car.pitchRate);
  } else if (car.pitch < -s.pitchDownMax) {
    car.pitch = -s.pitchDownMax;
    car.pitchRate = Math.max(0, car.pitchRate);
  }
  // Positive = load moved to the rear.
  const longTransfer =
    (CAR.geometricPitch * m * car.ax * s.h + s.kPitch * car.pitch + s.cPitch * car.pitchRate) / L;
  const loadFront = Math.max(0.05 * m * G, loadFrontStatic - longTransfer);
  const loadRear = Math.max(0.05 * m * G, loadRearStatic + longTransfer);

  // Roll: geometric transfer through the roll centres acts instantly; the
  // rest goes through roll stiffness (springs + bars) and the dampers.
  const rollAxis = (s.b * s.hrf + s.a * s.hrr) / L;
  const rollMoment = m * car.ay * Math.max(0, s.h - rollAxis);
  const kRoll = s.kRollF + s.kRollR;
  const cRoll = s.cRollF + s.cRollR;
  const rollAccel = (rollMoment - kRoll * car.roll - cRoll * car.rollRate) / CAR.rollInertia;
  car.rollRate += rollAccel * dt;
  car.roll += car.rollRate * dt;
  const rollLimit = 0.06;
  if (Math.abs(car.roll) > rollLimit) {
    car.roll = Math.sign(car.roll) * rollLimit;
    car.rollRate = 0;
  }
  const latTransferF = ((m * car.ay * s.b * s.hrf) / L + s.kRollF * car.roll + s.cRollF * car.rollRate) / s.tf;
  const latTransferR = ((m * car.ay * s.a * s.hrr) / L + s.kRollR * car.roll + s.cRollR * car.rollRate) / s.tr;

  // Steering ---------------------------------------------------------------------
  // A speed-sensitive limit (like a transmitter's dual rate) keeps full lock
  // near the front tyres' peak slip, plus a servo-like slew rate.
  const frontNow = axleGrip(loadFront, latTransferF, s.mu, s.cornerF, 1);
  const peakSlip = (PEAK_SLIP_TERM * SHAPE * frontNow.peak) / Math.max(1, frontNow.stiffness);
  const maxSteer = CAR.maxSteer * s.steerRate;
  const steerLimit = Math.min(maxSteer, peakSlip * 1.05 + (L * s.mu * G) / Math.max(1, u * u));
  const targetSteer = clamp(input.steer, -1, 1) * steerLimit;
  const servoRate = 6.5; // rad/s
  car.steer += clamp(targetSteer - car.steer, -servoRate * dt, servoRate * dt);
  const delta = car.steer;

  // Handling phase from the car's longitudinal acceleration: accelerating =
  // on-power (corner exit), slowing = off-power/braking (corner entry),
  // neither = mid-corner.
  const onPower = clamp(car.ax / 3, 0, 1);
  const offPower = clamp(-car.ax / 3, 0, 1);
  const phaseGrip = (grip: { mid: number; on: number; off: number }, extra = 0) =>
    Math.max(0.6, grip.mid * (1 + onPower * grip.on + offPower * grip.off + extra));

  // Camber: body roll tips the loaded tyre towards positive camber; caster
  // leans the steered front wheels into the corner.
  const rollDeg = Math.abs(car.roll) * (180 / Math.PI);
  const casterGain = s.caster * Math.abs(Math.sin(delta)) * 0.5;
  const camberF = camberGrip(s.camberF + rollDeg * 0.7 - casterGain);
  const camberR = camberGrip(s.camberR + rollDeg * 0.7);

  const front = axleGrip(loadFront, latTransferF, s.mu, s.cornerF, camberF * phaseGrip(s.gripF));
  const rear = axleGrip(loadRear, latTransferR, s.mu, s.cornerR, camberR * phaseGrip(s.gripR, brake * s.rearBrakeGrip));

  // Longitudinal forces ------------------------------------------------------------
  const maxSpeed = cls.maxSpeed * s.maxSpeedFactor;
  let driveFront = 0;
  let driveRear = 0;
  let frontSpin = 1;
  let rearSpin = 1;
  if (throttle > 0) {
    const headroom = Math.max(0, 1 - Math.max(0, u) / maxSpeed);
    const demand = (throttle * cls.drive * s.driveFactor * m * headroom) / 2;
    // A diff sends drive to the wheel with least grip; locking lets the
    // loaded outside wheel use more of it.
    const traction = (grip: AxleGrip, lock: number) => {
      const innerCap = grip.mu * grip.inner;
      const outerCap = grip.mu * grip.outer;
      return 2 * innerCap + lock * (outerCap - innerCap);
    };
    const capF = traction(front, s.frontLock);
    const capR = traction(rear, s.rearLock);
    driveFront = Math.min(demand, capF);
    driveRear = Math.min(demand, capR);
    // Wheelspin uses up lateral grip.
    if (demand > capF) frontSpin = 0.75;
    if (demand > capR) rearSpin = 0.75;
  }
  let brakeForce = 0;
  if (Math.abs(u) > 0.05) {
    if (brake > 0) brakeForce = brake * s.brakeDecel * m;
    else if (throttle === 0) brakeForce = s.dragDecel * m; // ESC drag brake
  }
  brakeForce = Math.min(brakeForce, 0.98 * (front.peak + rear.peak));
  const brakeSign = Math.sign(u);
  // Brakes on all four wheels, shared by axle load.
  const brakeFront = brakeForce * (loadFront / (loadFront + loadRear));
  const brakeRear = brakeForce - brakeFront;
  const resist = CAR.drag * u * Math.abs(u) + (Math.abs(u) > 0.02 ? (CAR.rolling + s.toeDrag * Math.abs(u)) * Math.sign(u) : 0);
  const longFront = driveFront - brakeFront * brakeSign - resist / 2;
  const longRear = driveRear - brakeRear * brakeSign - resist / 2;

  // Lateral tyre forces, using what's left after longitudinal force (friction
  // ellipse, softened because 4WD shares the work).
  const remaining = (peak: number, longForce: number) => Math.sqrt(Math.max(0, peak * peak - longForce * 0.6 * longForce * 0.6));
  const cd = Math.cos(delta);
  const sd = Math.sin(delta);
  const vfLong = u * cd + (v + s.a * r) * sd;
  const vfLat = -u * sd + (v + s.a * r) * cd;
  const alphaF = Math.atan(vfLat / Math.max(Math.abs(vfLong), 0.35));
  const vrLat = v - s.b * r;
  const alphaR = Math.atan(vrLat / Math.max(Math.abs(u), 0.35));
  const fyFront = lateralForce(alphaF, remaining(front.peak, longFront) * frontSpin, front.stiffness);
  const fyRear = lateralForce(alphaR, remaining(rear.peak, longRear) * rearSpin, rear.stiffness);
  car.slip = Math.abs(vrLat);

  // Body-frame resultant.
  const bodyFx = longFront * cd - fyFront * sd + longRear;
  const bodyFy = longFront * sd + fyFront * cd + fyRear;
  const torque = s.a * (longFront * sd + fyFront * cd) - s.b * fyRear - s.yawDamping * r;

  car.ax = bodyFx / m;
  car.ay = bodyFy / m;
  car.vx += ((bodyFx * fx + bodyFy * rx) / m) * dt;
  car.vy += ((bodyFx * fy + bodyFy * ry) / m) * dt;
  car.yawRate += (torque / CAR.inertia) * dt;

  // Brakes stop the car dead rather than reversing it; settle completely when
  // stopped with no throttle so it doesn't creep.
  const forward = car.vx * fx + car.vy * fy;
  if (throttle === 0 && Math.abs(forward) < 0.05 && Math.hypot(car.vx, car.vy) < 0.08) {
    car.vx = 0;
    car.vy = 0;
    car.yawRate *= 0.5;
  }

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.heading += car.yawRate * dt;

  resolveCollisions(car, segments, circles);

  car.forwardSpeed = car.vx * Math.cos(car.heading) + car.vy * Math.sin(car.heading);
  car.wheelSpin += (car.forwardSpeed / CAR.wheelRadius) * dt;
}

function resolveCollisions(car: CarState, segments: SegmentCollider[], circles: CircleCollider[]) {
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const restitution = 0.35;
  const friction = 0.25;

  for (const offset of CAR.hitCircles) {
    const p = { x: car.x + fx * offset, y: car.y + fy * offset };

    const contact = (qx: number, qy: number, otherRadius: number) => {
      let nx = p.x - qx;
      let ny = p.y - qy;
      const dist = Math.hypot(nx, ny);
      const minDist = CAR.hitRadius + otherRadius;
      if (dist >= minDist) return;
      if (dist < 1e-6) {
        nx = -fx;
        ny = -fy;
      } else {
        nx /= dist;
        ny /= dist;
      }

      // Push out of penetration.
      const pen = minDist - Math.max(dist, 0);
      car.x += nx * pen;
      car.y += ny * pen;
      p.x += nx * pen;
      p.y += ny * pen;

      // Velocity of the contact point.
      const armX = p.x - car.x;
      const armY = p.y - car.y;
      const vpx = car.vx - car.yawRate * armY;
      const vpy = car.vy + car.yawRate * armX;
      const vn = vpx * nx + vpy * ny;
      if (vn >= 0) return;

      const armCrossN = armX * ny - armY * nx;
      const invMass = 1 / CAR.mass + (armCrossN * armCrossN) / CAR.inertia;
      const j = (-(1 + restitution) * vn) / invMass;
      car.vx += (j * nx) / CAR.mass;
      car.vy += (j * ny) / CAR.mass;
      car.yawRate += (j * armCrossN) / CAR.inertia;

      // Scrape friction along the barrier.
      const tx = -ny;
      const ty = nx;
      const vt = vpx * tx + vpy * ty;
      const armCrossT = armX * ty - armY * tx;
      const invMassT = 1 / CAR.mass + (armCrossT * armCrossT) / CAR.inertia;
      const jt = clamp(-vt / invMassT, -friction * j, friction * j);
      car.vx += (jt * tx) / CAR.mass;
      car.vy += (jt * ty) / CAR.mass;
      car.yawRate += (jt * armCrossT) / CAR.inertia;

      car.impact = Math.max(car.impact, -vn);
    };

    for (const s of segments) {
      const q = closestPointOnSegment(p, s.a, s.b);
      contact(q.x, q.y, s.r);
    }
    for (const c of circles) {
      contact(c.c.x, c.c.y, c.r);
    }
  }
}

// --- Car against car ----------------------------------------------------------
// Two movable bodies: equal and opposite impulses at the contact, from the
// relative velocity of the two contact points (momentum is conserved), with
// the spin each impulse gives about each car's centre of mass. Polycarbonate
// shells over foam bumpers give a soft knock: much less bounce than a barrier,
// and the shells grip a little as they rub. The tyres (stepCar) then fight the
// sideways slide. The same as the Godot game's CarPhysics.collide_cars.

const CAR_RESTITUTION = 0.2;
const CAR_FRICTION = 0.3;

/**
 * Resolves contact between cars a and b (same mass and inertia). With moveB
 * false, b is someone else's car (online): only a is changed, by its share of
 * the impulse, and a takes all of the push out of overlap.
 */
export function collideCars(a: CarState, b: CarState, moveB = true): void {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  if (dx * dx + dy * dy > 0.36) return; // further apart than any hit circles can reach
  const afx = Math.cos(a.heading);
  const afy = Math.sin(a.heading);
  const bfx = Math.cos(b.heading);
  const bfy = Math.sin(b.heading);
  const minDist = CAR.hitRadius * 1.9; // cars meet a touch inside their hit circles, as before
  const m = CAR.mass;
  const inertia = CAR.inertia;
  for (const oa of CAR.hitCircles) {
    for (const ob of CAR.hitCircles) {
      const pax = a.x + afx * oa;
      const pay = a.y + afy * oa;
      const pbx = b.x + bfx * ob;
      const pby = b.y + bfy * ob;
      let nx = pax - pbx;
      let ny = pay - pby;
      const dist = Math.hypot(nx, ny);
      if (dist >= minDist) continue;
      if (dist < 1e-6) {
        nx = afx;
        ny = afy;
      } else {
        nx /= dist;
        ny /= dist;
      }
      // Push apart (half each, or all on a).
      const pen = minDist - dist;
      const share = moveB ? 0.5 : 1;
      a.x += nx * pen * share;
      a.y += ny * pen * share;
      if (moveB) {
        b.x -= nx * pen * 0.5;
        b.y -= ny * pen * 0.5;
      }
      // The contact point, between the two circles' surfaces.
      const cx = (pax + pbx) * 0.5;
      const cy = (pay + pby) * 0.5;
      const rax = cx - a.x;
      const ray = cy - a.y;
      const rbx = cx - b.x;
      const rby = cy - b.y;
      const rvx = a.vx - a.yawRate * ray - (b.vx - b.yawRate * rby);
      const rvy = a.vy + a.yawRate * rax - (b.vy + b.yawRate * rbx);
      const vn = rvx * nx + rvy * ny;
      if (vn >= 0) continue;
      const raN = rax * ny - ray * nx;
      const rbN = rbx * ny - rby * nx;
      const k = 2 / m + (raN * raN + rbN * rbN) / inertia;
      const j = (-(1 + CAR_RESTITUTION) * vn) / k;
      // Rubbing along the shells, limited by the knock.
      const tx = -ny;
      const ty = nx;
      const vt = rvx * tx + rvy * ty;
      const raT = rax * ty - ray * tx;
      const rbT = rbx * ty - rby * tx;
      const kt = 2 / m + (raT * raT + rbT * rbT) / inertia;
      const jt = Math.max(-CAR_FRICTION * j, Math.min(CAR_FRICTION * j, -vt / kt));
      const ix = j * nx + jt * tx;
      const iy = j * ny + jt * ty;
      a.vx += ix / m;
      a.vy += iy / m;
      a.yawRate += (rax * iy - ray * ix) / inertia;
      a.impact = Math.max(a.impact, -vn);
      if (moveB) {
        b.vx -= ix / m;
        b.vy -= iy / m;
        b.yawRate -= (rbx * iy - rby * ix) / inertia;
        b.impact = Math.max(b.impact, -vn);
      }
    }
  }
}
