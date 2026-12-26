// Races the computer's drivers round a track without a browser and prints how
// they get on, to compare with the Godot game's (on Frome Track 4, club cars:
// about 12-13 s a lap on easy, 10.5 s on medium, 9-9.5 s on hard):
//   node tools/aiRaceCheck.mjs [track.json] [laps] [speed class]
import { register } from "node:module";
import { readFileSync } from "node:fs";
register("./eventCrossLoader.mjs", import.meta.url);
const TG = await import("../components/drive/trackGeometry.ts");
const CP = await import("../components/drive/carPhysics.ts");
const CS = await import("../components/drive/carSetup.ts");
const LL = await import("../components/drive/laneLine.ts");
const RL = await import("../components/drive/racingLine.ts");
const SS = await import("../components/drive/startSpots.ts");
const AI = await import("../components/drive/aiDriver.ts");

const [file = "components/drive/sampleTrack.json", laps = 10, speedClass = "club"] = process.argv.slice(2);
const d = JSON.parse(readFileSync(file, "utf8"));
const track = TG.buildTrack(d.placedPieces ?? d.pieces, d.trackLength, d.trackWidth, d.directionArrow ?? null, d.hallMargins ?? null,
  d.rostrum, TG.cleanStartLine(d.startLine), TG.cleanGrid(d.gridPositions), d.pitTables ?? []);
const field = LL.buildDistanceField(track, d.trackLength, d.trackWidth);
const middle = RL.buildRacingLine(field, track.startLine);
if (!middle) throw new Error("No way round this track");
const line = CP.carOf(speedClass) === "tc5" ? RL.widenedLine(middle, field, 0.36) : middle; // (as TrackDriveSim does)
const derived = CS.DEFAULT_DERIVED;
const DT = 1 / 500;
const { a, b, centre, dir } = track.startLine;
const side = (c) => (c.x - centre.x) * dir.x + (c.y - centre.y) * dir.y;
const within = (c) => {
  const t = ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2);
  return t >= -0.05 && t <= 1.05;
};
// The same races every time.
let seed = 7;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
console.log(`${d.name ?? file}: the line is ${(line.points.length * 0.1).toFixed(0)} m`);
for (const skill of ["easy", "medium", "hard"]) {
  const cars = AI.createOpponents(line, skill, speedClass, derived, SS.gridPoses(field, track.startLine, 5, track.grid), random);
  // (on the grid past the line, the first crossing completes lap 1)
  for (const c of cars) if (AI.nearestOnLine(line, c.car.x, c.car.y) < line.points.length / 2) c.lapStart = 0;
  let t = 0;
  let marshalled = 0;
  let tipped = 0;
  const began = performance.now();
  for (; t < 600 && cars.some((c) => c.laps < laps); t += DT) {
    for (const c of cars) {
      const before = side(c.car);
      if (c.step(DT, speedClass, track, derived)) marshalled += 1;
      else if (within(c.car) && before < 0 && side(c.car) >= 0) {
        if (c.lapStart !== null && t - c.lapStart > 2) {
          c.laps += 1;
          c.best = Math.min(c.best ?? Infinity, t - c.lapStart);
          if (c.laps === Number(laps)) c.cross = t;
        }
        c.lapStart ??= t;
        if (t - c.lapStart > 2) c.lapStart = t;
      }
      if (c.car.upright < 0.5) tipped += 1;
    }
    cars.forEach((c, i) => cars.slice(i + 1).forEach((other) => CP.collideCars(c.car, other.car)));
  }
  console.log(`${skill}: ${marshalled} marshalled, ${(tipped * DT).toFixed(1)} s tipped, ${(((performance.now() - began) / (t / DT)) * 1000).toFixed(0)} µs a step`);
  for (const c of cars) console.log(`  ${c.name.padEnd(6)} ${c.laps} laps  best ${c.best?.toFixed(2)}  average ${(c.cross / c.laps).toFixed(2)}`);
}
