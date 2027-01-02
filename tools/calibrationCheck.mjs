// Setting up a transmitter (components/drive/controllerConfig.ts), with pretend
// readings: one that only sends a small part of the range, a normal one, and
// knocks: node tools/calibrationCheck.mjs
// The Godot game's tools/calibration_test.gd goes through the same.
import { register } from "node:module";
register("./eventCrossLoader.mjs", import.meta.url);
const { MovementDetector, listens, oneWayValue, steerValue, widenOneWay, widenSteer } = await import(
  "../components/drive/controllerConfig.ts"
);

let failures = 0;
const check = (what, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${ok ? "" : "   " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};

const FRAME = 1 / 60;
const ch = (steer, trigger, i = 0) => {
  const n = 0.008 * Math.sin(i * 2.1);
  return [0.05 + steer + n, -0.02 + trigger - n, n, 0];
};
const detector = (step, draft) => new MovementDetector(draft.rest, (c, o) => listens(step, draft, c, o));

function play(d, places, onTrigger, restSeconds = 1.5) {
  let i = 0;
  let at = 0;
  const feed = () => d.update(ch(onTrigger ? 0 : at, onTrigger ? at : 0, ++i), FRAME);
  for (const place of [...places, 0]) {
    for (let k = 1; k <= 30; k++) {
      at += (place - at) * (k / 30);
      const got = feed();
      if (got) return got;
    }
  }
  for (let k = 0; k < restSeconds / FRAME; k++) {
    const got = feed();
    if (got) return got;
  }
  return null;
}

for (const travel of [0.1, 0.17, 0.35, 1]) {
  const name = `${Math.round(travel * 100)}% of the range`;
  const draft = { rest: ch(0, 0) };
  for (const [step, to, onTrigger] of [["left", -travel, false], ["right", travel, false], ["throttle", travel, true], ["brake", -travel, true]]) {
    const got = play(detector(step, draft), [to], onTrigger);
    check(`${name}: ${step} is taken, to where it went`, got && Math.abs(got.full - got.rest - to) < 0.02, got);
    draft[step] = got;
  }
  const steer = { channel: draft.left.channel, centre: draft.left.rest, left: draft.left.full, right: draft.right.full };
  check(`${name}: full lock both ways`, steerValue(ch(travel, 0), steer, 0.03, false) > 0.88 && steerValue(ch(-travel, 0), steer, 0.03, false) < -0.88);
  check(`${name}: full throttle and brake`, oneWayValue(ch(0, travel), draft.throttle) > 0.88 && oneWayValue(ch(0, -travel), draft.brake) > 0.88);
}

{
  const draft = { rest: ch(0, 0) };
  check("jitter alone is never taken", play(detector("left", draft), [], false, 10) === null);
  const d = detector("left", draft);
  check("a knock waits a moment", play(d, [0.1], true, 0.3) === null);
  const got = play(d, [-0.9], false);
  check("and the real movement after it wins", got?.channel === 0 && got.full < -0.8, got);
  draft.left = play(detector("left", draft), [-1, 0.15], false);
  check("swinging past the middle doesn't change left", draft.left?.full < -0.9, draft.left);
  check("nor count as right", play(detector("right", draft), [0.15], false) === null);
  draft.throttle = play(detector("throttle", draft), [1], true);
  check("nor the trigger's as brake", play(detector("brake", draft), [-0.15], true) === null);
  check("a brake set to 40% is still taken", play(detector("brake", draft), [-0.4], true) !== null);
}

let steer = { channel: 0, centre: 0, left: -0.1, right: 0.1 };
for (const v of [0.17, 0.05, -0.2, 0]) steer = widenSteer([v], steer);
check("steering's ends move out only", steer.right === 0.17 && steer.left === -0.2, steer);
let pull = { channel: 0, rest: 0, full: -0.3 };
for (const v of [-0.5, 0.9, -0.2]) pull = widenOneWay([v], pull);
check("throttle's end moves out, its own way only", pull.full === -0.5, pull);

// The throttle's own deadband, and the setup sheet's exponential: the same numbers as the game's.
{
  const at = (v, dz) => oneWayValue([0, v], { channel: 1, rest: 0, full: 1 }, dz);
  check("a knock inside the throttle's deadband does nothing", at(0.14, 0.15) === 0 && at(0.14, 0.04) > 0);
  check("past it the throttle starts from nothing, and full is still full", at(0.16, 0.15) > 0 && at(0.16, 0.15) < 0.05 && Math.abs(at(1, 0.15) - 1) < 1e-9);
  const { expo } = await import("../components/drive/carSetup.ts");
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  check("exponential: gentler below 0, sharper above, full is always full",
    near(expo(0.5, -100), 0.125) && near(expo(0.5, 0), 0.5) && near(expo(-0.5, 100), -0.875) && near(expo(1, -100), 1) && near(expo(-1, 60), -1));
}
console.log(failures ? `${failures} FAILED` : "ALL PASSED");
process.exit(failures ? 1 : 0);
