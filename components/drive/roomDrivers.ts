// Computer drivers in a race meeting: the host drives them. To everyone (the
// host's own boards and results as well) they're cars like any other player's:
// their packets go out 30 times a second (onlineRace.ts, sendComputer), and
// they're timed and finish as the players do. Each drives at its own level, on
// its class's baseline setup held to the meeting's limits, and is as good all
// meeting. The Godot game's scripts/online/room_drivers.gd does the same.

import { createDriver, type AiDriver } from "./aiDriver";
import { aheadOf, collideCars, stepCar, updateTipped, type CarState, type SpeedClass } from "./carPhysics";
import { baselineFor, deriveSetup, heldTo, type DerivedSetup } from "./carSetup";
import type { CarPose, OnlineRace } from "./onlineRace";
import type { RacingLine } from "./racingLine";
import { RELEASE_MS, type Pose } from "./startSpots";
import type { BuiltTrack } from "./trackGeometry";

const DT = 1 / 500;
const SEND_MS = 1000 / 30;

type Racer = { id: string; d: AiDriver; from: number; go: boolean; ahead: boolean; lapFrom: number | null; laps: number; cross: number; was: CarPose };
/** Which side of the timing line a place is (m), and whether it's level with the line. */
export type LineSense = { side: (x: number, y: number) => number; within: (x: number, y: number) => boolean };

/** 0 to 1, always the same for the same words. */
function fixed(words: string) {
  let h = 2166136261;
  for (let i = 0; i < words.length; i += 1) h = Math.imul(h ^ words.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

const poseOf = (c: CarState): CarPose => ({
  x: c.x,
  y: c.y,
  heading: c.heading,
  vx: c.vx,
  vy: c.vy,
  yawRate: c.yawRate,
  steer: c.steer,
  wheelSpin: c.wheelSpin,
  z: c.z,
  roll: c.roll,
  pitch: c.pitch,
});
const turn = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export class RoomDrivers {
  private racers: Racer[] = [];
  private online: OnlineRace | null = null;
  private cls: SpeedClass = "club";
  private derived: DerivedSetup | null = null;
  private left = 0; // s not stepped yet
  private sent = -Infinity;

  constructor(
    private readonly track: BuiltTrack,
    private readonly line: RacingLine | null,
    private readonly sense: LineSense
  ) {}

  get count() {
    return this.racers.length;
  }

  /** Puts the race's computer drivers in their places. False if the cars can't find their way round this track. */
  begin(online: OnlineRace, spots: { poses: Pose[]; ahead: (slot: number) => boolean }, startAt: number, now: number): boolean {
    this.stop();
    const who = online.computers();
    if (who.length === 0) return true;
    if (!this.line) return false;
    this.online = online;
    this.cls = online.meetingClass() as SpeedClass;
    this.derived = deriveSetup(heldTo(baselineFor(this.cls), this.cls, online.limits(this.cls)));
    const id = online.getSnapshot().event?.id ?? "";
    for (const bot of who) {
      const d = createDriver(bot.name, this.line, bot.level, fixed(`${id} ${bot.id}`), this.cls, this.derived, spots.poses[bot.slot]);
      d.previousSide = this.sense.side(d.car.x, d.car.y);
      this.racers.push({
        id: bot.id,
        d,
        from: startAt + (online.rolling ? bot.slot * RELEASE_MS : 0),
        go: false,
        ahead: spots.ahead(bot.slot),
        lapFrom: null,
        laps: 0,
        cross: -1,
        was: poseOf(d.car),
      });
    }
    this.send(now, 1);
    return true;
  }

  stop() {
    this.racers = [];
    this.left = 0;
    this.sent = -Infinity;
    this.online?.live.clear();
    this.online = null;
  }

  /** Every frame. now: local time (ms); others: the cars people drive (each moved by its own game). */
  step(dt: number, now: number, others: CarState[]) {
    if (this.racers.length === 0 || !this.online) return;
    const { phase } = this.online.getSnapshot();
    if (phase !== "countdown" && phase !== "racing") {
      this.stop();
      return;
    }
    this.left += dt;
    while (this.left >= DT) {
      this.left -= DT;
      this.oneStep(now - this.left * 1000, others);
    }
    this.send(now, this.left / DT);
  }

  private oneStep(at: number, others: CarState[]) {
    const { track, cls, racers } = this;
    const derived = this.derived!;
    for (const r of racers) {
      const { d } = r;
      if (!r.go && at >= r.from) {
        r.go = true;
        if (r.ahead && !this.online!.rolling) r.lapFrom = at;
      }
      r.was = poseOf(d.car);
      let putBack = false;
      if (r.go) putBack = d.step(DT, cls, track, derived);
      else {
        stepCar(d.car, { throttle: 0, brake: 1, steer: 0 }, cls, DT, track.segments, track.circles, derived, track.bumps, track.strips);
        updateTipped(d.car, DT);
      }
      const side = this.sense.side(d.car.x, d.car.y);
      if (putBack) r.was = poseOf(d.car);
      else if (r.go && d.previousSide < 0 && side >= 0 && this.sense.within(d.car.x, d.car.y)) this.crossed(r, at);
      d.previousSide = side;
    }
    racers.forEach((r, i) => {
      for (let k = i + 1; k < racers.length; k += 1) collideCars(r.d.car, racers[k].d.car);
      for (const o of others) collideCars(r.d.car, o, false);
    });
  }

  private crossed(r: Racer, at: number) {
    if (r.lapFrom === null) {
      r.lapFrom = at;
      return;
    }
    if (at - r.lapFrom <= 2000 || r.d.finished) return;
    r.laps += 1;
    r.cross = (at - r.from) / 1000;
    r.lapFrom = at;
    const { minutes } = this.online!.getSnapshot();
    if (minutes > 0 && r.cross >= minutes * 60) {
      r.d.finished = true;
      this.online!.computerFinish(r.id, r.cross, r.laps);
    }
  }

  private send(now: number, alpha: number) {
    const online = this.online!;
    const due = now - this.sent >= SEND_MS;
    if (due) this.sent = now;
    // (its weight may not be where its model has it)
    const ahead = aheadOf(this.cls, this.derived!);
    const moved = (p: CarPose) => ({ ...p, x: p.x + Math.cos(p.heading) * ahead, y: p.y + Math.sin(p.heading) * ahead });
    for (const r of this.racers) {
      const p = poseOf(r.d.car);
      if (due) online.sendComputer(r.id, moved(p), { laps: r.laps, lastCross: r.cross });
      // Drawn between its last two steps, as the other cars are.
      const w = r.was;
      if (Math.hypot(p.x - w.x, p.y - w.y) < 0.1) {
        p.x = w.x + (p.x - w.x) * alpha;
        p.y = w.y + (p.y - w.y) * alpha;
        p.heading = turn(w.heading, p.heading, alpha);
        p.z = w.z + (p.z - w.z) * alpha;
        p.roll = turn(w.roll, p.roll, alpha);
        p.pitch = w.pitch + (p.pitch - w.pitch) * alpha;
      }
      online.live.set(r.id, moved(p));
    }
  }
}
