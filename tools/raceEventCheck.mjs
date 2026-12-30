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

const sorted = (v) =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
const alike = (a, b) => same(sorted(a), sorted(b)); // (whatever order the keys are in)

for (const c of cases) {
  if (c.old) {
    check(`${c.name}: brought up to date`, alike(RE.upgradeEvent(c.old), c.upgraded), c.old);
    continue;
  }
  if (c.late) {
    // (who joins part way, and where the host puts them)
    const ev = RE.newEvent(c.late, c.config);
    const does = {
      start: () => RE.startEvent(ev),
      place: ([id, name, to], running) => RE.place(ev, id, name, to, running),
      record: (a) => RE.record(ev, a),
      remove: (a) => RE.removeDriver(ev, a),
      finals: () => RE.startFinals(ev),
    };
    const state = () => Object.fromEntries(Object.keys(c.steps[0].after).map((k) => [k, ev[k]]));
    const wrong = c.steps.findIndex((s) => {
      const ok = does[s.op](s.with, s.running);
      return (s.op === "place" && ok !== s.ok) || !alike(state(), s.after) || !alike(RE.places(ev, "late", s.running), s.places);
    });
    check(`${c.name}: ${c.steps.length} steps the same`, wrong < 0, wrong < 0 ? "" : { step: wrong, op: c.steps[wrong].op, with: c.steps[wrong].with, got: [state(), RE.places(ev, "late", c.steps[wrong].running)], want: [c.steps[wrong].after, c.steps[wrong].places] });
    continue;
  }
  if (c.steps) {
    const ev = RE.newEvent(c.start, { classes: ["club"], fill: true });
    const does = {
      "": () => undefined,
      add: (a) => RE.addPerson(ev, ...a),
      level: (a) => RE.setLevel(ev, ...a),
      levels: (a) => RE.setAllLevels(ev, a),
      config: (a) => RE.setConfig(ev, { ...ev.config, ...a }),
      move: (a) => RE.moveDriver(ev, ...a),
      enter: (a) => RE.enter(ev, ...a),
      remove: (a) => RE.removeDriver(ev, a),
    };
    c.steps.forEach((s, i) => {
      does[s.op](s.with);
      const got = { entries: ev.entries, heats: ev.heats, config: ev.config };
      check(`${c.name}, step ${i}: ${s.op} ${JSON.stringify(s.with)}`, alike(got, { entries: s.entries, heats: s.heats, config: s.config }), got);
    });
    continue;
  }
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
  const finals = (list) => list.map((f) => [f.cls, f.letter, f.drivers]);
  check(`${c.name}: finals`, same(finals(ev.finals), finals(c.expect.finals)), ev.finals);
  check(`${c.name}: race order`, same(ev.races.map(RE.raceTitle), c.expect.order), ev.races.map(RE.raceTitle));
  check(`${c.name}: overall`, same(RE.overall(ev).map((r) => r.id), c.expect.overall), RE.overall(ev).map((r) => r.id));
  if (c.expect2) {
    const { cls, qualifying, overall } = c.expect2;
    check(`${c.name}: the other class`, same(RE.qualifyingTable(ev, cls).map((r) => r.id), qualifying) && same(RE.overall(ev, cls).map((r) => r.id), overall));
  }
}
check("format", RE.formatResult({ id: "x", laps: 18, time: 303.45 }) === "18 laps in 5:03.45");
console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
