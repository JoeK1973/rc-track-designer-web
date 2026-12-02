// A small 2D rigid-body "bicycle model" for a 1/10 scale electric touring car.
// Units are SI (metres, kilograms, seconds, newtons).
//
// Heading convention: the car faces (cos heading, sin heading) in track
// coordinates (x right, y down in the designer). Positive steer / yaw rate
// turns the car towards increasing heading, which is to the driver's right.

import {
  closestPointOnSegment,
  type CircleCollider,
  type SegmentCollider,
} from "./trackGeometry";

export type SpeedClass = "beginner" | "club" | "modified";

export const SPEED_CLASSES: Record<SpeedClass, { label: string; maxSpeed: number; drive: number }> = {
  beginner: { label: "Beginner", maxSpeed: 7, drive: 5.5 },
  club: { label: "Club (17.5T)", maxSpeed: 13, drive: 8 },
  modified: { label: "Modified", maxSpeed: 20, drive: 11 },
};

export const CAR = {
  mass: 1.5,
  /** Yaw moment of inertia. */
  inertia: 0.028,
  /** CG → front axle. */
  a: 0.13,
  /** CG → rear axle. */
  b: 0.127,
  width: 0.19,
  length: 0.41,
  wheelRadius: 0.032,
  maxSteer: (28 * Math.PI) / 180,
  /** Tyre grip coefficients on carpet (rear slightly higher = stable at the limit). */
  muFront: 1.2,
  muRear: 1.35,
  /** Front slip angle (rad) the steering assist aims for at speed. */
  peakSlip: 0.13,
  /** Cornering stiffness per axle (N/rad). */
  cornerFront: 55,
  cornerRear: 72,
  brakeDecel: 11,
  /** Deceleration from the ESC's drag brake when off throttle (m/s²). */
  dragBrake: 2.2,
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
};

export type CarInput = {
  /** 0..1 */
  throttle: number;
  /** 0..1; also reverse once stopped. */
  brake: number;
  /** -1 (left) .. 1 (right) */
  steer: number;
};

export function createCarState(x: number, y: number, heading: number): CarState {
  return { x, y, heading, vx: 0, vy: 0, yawRate: 0, steer: 0, forwardSpeed: 0, wheelSpin: 0, impact: 0, slip: 0 };
}

const G = 9.81;

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function stepCar(
  car: CarState,
  input: CarInput,
  speedClass: SpeedClass,
  dt: number,
  segments: SegmentCollider[],
  circles: CircleCollider[]
) {
  const cls = SPEED_CLASSES[speedClass];
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  // Right-hand vector in track coordinates.
  const rx = -fy;
  const ry = fx;

  const u = car.vx * fx + car.vy * fy; // forward speed
  const v = car.vx * rx + car.vy * ry; // lateral speed (positive = right)
  const r = car.yawRate;

  // Steering: a speed-sensitive limit (like a transmitter's dual rate) so full
  // lock at speed asks for roughly the grip the front tyres have, plus a
  // servo-like slew rate.
  const wheelbase = CAR.a + CAR.b;
  const steerLimit = Math.min(
    CAR.maxSteer,
    CAR.peakSlip + (wheelbase * CAR.muFront * G) / Math.max(1, u * u)
  );
  const targetSteer = clamp(input.steer, -1, 1) * steerLimit;
  const servoRate = 6.5; // rad/s
  car.steer += clamp(targetSteer - car.steer, -servoRate * dt, servoRate * dt);
  const delta = car.steer;

  // Static axle loads.
  const loadFront = (CAR.mass * G * CAR.b) / wheelbase;
  const loadRear = (CAR.mass * G * CAR.a) / wheelbase;

  // Longitudinal force (4WD, split evenly between axles).
  let drive = 0;
  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  if (throttle > 0) {
    const headroom = Math.max(0, 1 - Math.max(0, u) / cls.maxSpeed);
    drive += throttle * cls.drive * CAR.mass * headroom;
  }
  if (brake > 0) {
    if (u > 0.35) {
      drive -= brake * CAR.brakeDecel * CAR.mass;
    } else {
      // Reverse (slower, like a real ESC).
      const reverseMax = cls.maxSpeed * 0.35;
      const headroom = Math.max(0, 1 - Math.max(0, -u) / reverseMax);
      drive -= brake * cls.drive * 0.6 * CAR.mass * headroom;
    }
  }
  if (throttle === 0 && brake === 0 && Math.abs(u) > 0.05) {
    // ESC drag brake when off throttle.
    drive -= CAR.dragBrake * CAR.mass * Math.sign(u);
  }
  drive -= CAR.drag * u * Math.abs(u);
  if (Math.abs(u) > 0.02) drive -= CAR.rolling * Math.sign(u);

  const driveFront = drive / 2;
  const driveRear = drive / 2;

  // Lateral tyre forces with a friction ellipse.
  const tyre = (
    vLong: number,
    vLat: number,
    stiffness: number,
    load: number,
    mu: number,
    longForce: number
  ) => {
    const alpha = Math.atan(vLat / Math.max(Math.abs(vLong), 0.35));
    const maxTotal = mu * load;
    // Softened friction ellipse: 4WD shares traction, so throttle only
    // partly reduces cornering grip.
    const used = longForce * 0.6;
    const maxLat = Math.sqrt(Math.max(0, maxTotal * maxTotal - used * used));
    return clamp(-stiffness * alpha, -maxLat, maxLat);
  };

  // Front wheel frame.
  const cd = Math.cos(delta);
  const sd = Math.sin(delta);
  const vfLong = u * cd + (v + CAR.a * r) * sd;
  const vfLat = -u * sd + (v + CAR.a * r) * cd;
  const fyFront = tyre(vfLong, vfLat, CAR.cornerFront, loadFront, CAR.muFront, driveFront);

  const vrLat = v - CAR.b * r;
  const fyRear = tyre(u, vrLat, CAR.cornerRear, loadRear, CAR.muRear, driveRear);
  car.slip = Math.abs(vrLat);

  // Body-frame resultant.
  const bodyFx = driveFront * cd - fyFront * sd + driveRear;
  const bodyFy = driveFront * sd + fyFront * cd + fyRear;
  const torque = CAR.a * (driveFront * sd + fyFront * cd) - CAR.b * fyRear;

  car.vx += ((bodyFx * fx + bodyFy * rx) / CAR.mass) * dt;
  car.vy += ((bodyFx * fy + bodyFy * ry) / CAR.mass) * dt;
  car.yawRate += (torque / CAR.inertia) * dt;

  // Settle completely when stopped with no input, so it doesn't creep.
  const speed = Math.hypot(car.vx, car.vy);
  if (throttle === 0 && brake === 0 && speed < 0.05) {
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
