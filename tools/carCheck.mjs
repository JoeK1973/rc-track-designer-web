// Do the website's cars drive as the game's do? Drives each class the same way
// and compares with where the game's went (carCases.json, made by carCases.gd):
//   node tools/carCheck.mjs
import { register } from "node:module";
import { readFileSync } from "node:fs";
register("./eventCrossLoader.mjs", import.meta.url);
const P = await import("../components/drive/carPhysics.ts");
const CS = await import("../components/drive/carSetup.ts");

const given = JSON.parse(readFileSync(new URL("./carCases.json", import.meta.url), "utf8"));
const every = (list, n) => Array.from({ length: list.length / n }, (_, i) => list.slice(i * n, i * n + n));
const box = [
  every(given.box.segments, 5).map(([ax, ay, bx, by, r]) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, r })),
  every(given.box.circles, 3).map(([x, y, r]) => ({ c: { x, y }, r })),
  given.box.bumps,
];
const NAMES = ["x", "y", "z", "heading", "speed", "roll", "pitch", "wheels"];
let failures = 0;
for (const { class: cls, what, ahead, out } of given.cases) {
  const s = CS.deriveSetup(what === "motor" ? CS.forClass(given.motor[cls], cls) : what === "sheet" || what === "tight" ? CS.forClass(what === "sheet" ? given.setup : given.tight, cls) : CS.baselineFor(cls));
  const [segments, circles, bumps] = what === "box" ? box : [[], [], []];
  const c = P.createCarState(0, 0, 0);
  let most = Math.abs(P.aheadOf(cls, s) - ahead);
  let where = "ahead";
  for (let i = 0; i < out.length * 500; i += 1) {
    const t = i / 500;
    P.stepCar(c, { throttle: t % 1.4 < 0.9 ? 1 : 0, brake: t % 2.8 > 2.5 ? 0.7 : 0, steer: t > 0.4 ? Math.sin(t * 2.3) * 0.7 : 0 }, cls, 0.002, segments, circles, s, bumps, what === "strips" ? given.strips : []);
    if (i % 500 !== 499) continue;
    const now = [c.x, c.y, c.z, c.heading, c.forwardSpeed, c.roll, c.pitch, c.wheelSpin];
    now.forEach((v, k) => {
      const off = Math.abs(v - out[(i + 1) / 500 - 1][k]);
      if (!(off <= most)) [most, where] = [off, `${NAMES[k]} at ${(i + 1) / 500} s`];
    });
  }
  const ok = most < 1e-6;
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"}  ${cls} ${what}: ${ok ? `the same to ${most.toExponential(1)}` : `${most} out, ${where}`}`);
}
console.log(failures ? `${failures} FAILED` : "All the same");
process.exit(failures ? 1 : 0);
