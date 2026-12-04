// Checks lib/online/raceEvent.ts against the Godot game's rules: replays the
// cases the game's tools/race_event_test.gd wrote (raceEventCases.json) and
// compares the tables. Run: node tools/raceEventCheck.mjs
import { readFileSync } from "node:fs";
import * as RE from "../lib/online/raceEvent.ts";

const cases = JSON.parse(readFileSync(new URL("./raceEventCases.json", import.meta.url), "utf8"));
let failures = 0;
const check = (what, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${ok ? "" : "   " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const c of cases) {
  const ev = RE.newEvent(c.entries, c.config);
  RE.startEvent(ev);
  let ok = true;
  for (const step of c.log) {
    while (ev.stage === "break") RE.startFinals(ev);
    const race = RE.nextRace(ev);
    if (!race || !same(race.drivers, step.drivers)) {
      ok = false;
      check(`${c.name}: race drivers`, false, { want: step.drivers, got: race?.drivers });
      break;
    }
    RE.record(ev, step.results);
  }
  check(`${c.name}: same races`, ok);
  check(`${c.name}: qualifying order`, same(RE.qualifyingTable(ev).map((r) => r.id), c.expect.qualifying), RE.qualifyingTable(ev).map((r) => r.id));
  const finals = (list) => list.map((f) => [f.letter, f.drivers]);
  check(`${c.name}: finals`, same(finals(ev.finals), finals(c.expect.finals)), ev.finals);
  check(`${c.name}: race order`, same(ev.races.map(RE.raceTitle), c.expect.order), ev.races.map(RE.raceTitle));
  check(`${c.name}: overall`, same(RE.overall(ev).map((r) => r.id), c.expect.overall), RE.overall(ev).map((r) => r.id));
}
check("format", RE.formatResult({ id: "x", laps: 18, time: 303.45 }) === "18 laps in 5:03.45");
console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
