// Records made-up sessions with components/drive/replay.ts and checks they
// play back as they were driven, then writes one out for the Godot game's
// tools/replay_test.gd to compare with:
//   node tools/replayCheck.mjs [replay.json]
import { register } from "node:module";
import { writeFileSync } from "node:fs";
register("./eventCrossLoader.mjs", import.meta.url);
const R = await import("../components/drive/replay.ts");

let failures = 0;
const check = (what, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok    " : "FAIL  "}${what}${ok ? "" : `   ${JSON.stringify(detail)}`}`);
};
const near = (a, b, e = 1e-3) => Math.abs(a - b) <= e;
const info = (cars, more = {}) => ({
  what: "Race · 2 laps", track: { name: "T", pieces: [] }, speedClass: "club", minutes: 0, laps: 2,
  cars: Array.from({ length: cars }, (_, i) => ({ id: String(i + 1), car: i + 1, name: `D${i + 1}`, livery: "blaze", you: i === 0 })), ...more,
});
/** Round a 4 m circle at 8 m/s, i behind. */
const pose = (t, i) => {
  const a = Math.max(0, t - 5) * 2 - i * 0.2;
  const h = -a - Math.PI / 2;
  return [5 + 4 * Math.cos(a), 0, 5 + 4 * Math.sin(a), 0, Math.sin(h / 2), 0, Math.cos(h / 2), 0.1 * i, a * 100, 1];
};

// Frames at uneven times, as a screen draws them.
const rec = new R.ReplayRecorder();
rec.begin(info(3));
rec.setStart(105);
let t = 100;
let n = 0;
const laps = [[108.2, 0, 1, 3.2, 3.2, 3.2], [108.4, 1, 1, 3.4, 3.4, 3.4], [111.1, 1, 2, 6.1, 2.7, 2.7], [111.5, 0, 2, 6.5, 3.3, 3.2]];
while (t < 112) {
  rec.sample(t, [0, 1, 2].flatMap((i) => pose(t - 100, i)));
  while (laps.length && laps[0][0] <= t) rec.lap(...laps.shift());
  t += [0.007, 0.016, 0.031, 0.08][n++ % 4];
}
const r = rec.finish();
check("how long it is", near(r.seconds, 12, 0.11), r.seconds);
check("the start", near(r.start, 5), r.start);
let worst = 0;
for (let at = 0; at < r.seconds; at += 0.0137) {
  if (Math.abs(at - 5) < 0.15) continue; // (they go from nothing to 8 m/s at once there)
  for (const i of [0, 1, 2]) {
    const got = R.replayPose(r, i, at, []);
    const want = pose(at, i);
    worst = Math.max(worst, Math.hypot(got[0] - want[0], got[2] - want[2]));
  }
}
check("the cars are where they were, to 2 cm", worst < 0.02, worst);
check("and as fast", near(R.replaySpeed(r, 0, 8), 8, 0.1), R.replaySpeed(r, 0, 8));
const order = (at) => R.replayPlaces(r, at).map((p) => p.index).join("");
check("the order as it changed", order(1) === "012" && order(9) === "012" && order(11.2) === "102" && order(12) === "102", [order(1), order(9), order(11.2)]);
const p = R.replayPlaces(r, 12)[0];
check("the winner's race", p.finished && p.laps === 2 && near(p.best, 2.7) && near(p.last, 2.7), p);

// Put back on the track: it jumps rather than slides.
const jump = new R.ReplayRecorder();
jump.begin(info(1));
for (let k = 0; k <= 200; k += 1) jump.sample(k / 100, [k < 100 ? k / 10 : 30 + k / 10, 0, 0, 0, 0, 0, 1, 0, 0, 1]);
const j = jump.finish();
check("a jump isn't a slide", [0.96, 0.98, 1.0, 1.02].every((at) => { const x = R.replayPose(j, 0, at, [])[0]; return x < 10.1 || x > 39.9; }));
// Too little driving to keep.
const still = new R.ReplayRecorder();
still.begin(info(1));
for (let k = 0; k <= 200; k += 1) still.sample(k / 10, [0, 0, 0, 0, 0, 0, 1, 0, 0, 1]);
const slow = new R.ReplayRecorder();
slow.begin(info(1));
for (let k = 0; k <= 10; k += 1) slow.sample(k / 2, pose(5 + k / 2, 0));
check("a slow computer's session is", slow.finish() !== null);
check("a parked car isn't worth keeping", still.finish() === null);
// A long practice keeps its end.
const long = new R.ReplayRecorder();
long.begin(info(1, { laps: 0 }), R.REPLAY_LONGEST);
long.setStart(0);
for (let k = 0; k <= 45 * 60 * 10; k += 1) long.sample(k / 10, [(k / 10) % 20, 0, k / 10, 0, 0, 0, 1, 0, 0, 1]);
long.lap(2699, 0, 9, 2699, 10, 10);
const l = long.finish();
check("the last half hour of a long practice", l.seconds >= R.REPLAY_LONGEST && l.seconds < R.REPLAY_LONGEST + 180, l.seconds);
check("with its clock right", near(R.replayPose(l, 0, l.seconds, [])[2], 2700, 0.1) && near(l.seconds - l.start, 2700, 0.1), [l.start, l.seconds]);
check("and its laps", near(l.events[0].t, l.seconds - 1, 0.1), l.events);

if (process.argv[2]) {
  const at = [0, 3.33, 5.02, 7.777, 9.5, 11.2, 12];
  writeFileSync(process.argv[2], JSON.stringify({
    replay: { ...r, frames: [...r.frames] },
    want: at.map((x) => ({ t: x, poses: [0, 1, 2].map((i) => R.replayPose(r, i, x, [])), speed: R.replaySpeed(r, 1, x), places: R.replayPlaces(r, x) })),
  }));
}
console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
