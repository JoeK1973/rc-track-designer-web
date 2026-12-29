// Checks what the race boards and the announcer say (lib/online/raceBoard.ts,
// lib/online/announcer.ts, lib/hallBoards.ts) against the Godot game's, with
// the cases its tools/race_board_test.gd wrote:
//   node tools/raceBoardCheck.mjs [cases.json]
import { register } from "node:module";
import { readFileSync } from "node:fs";
register("./eventCrossLoader.mjs", import.meta.url);
const RB = await import("../lib/online/raceBoard.ts");
const { Announcer } = await import("../lib/online/announcer.ts");
const HB = await import("../lib/hallBoards.ts");

const cases = JSON.parse(readFileSync(process.argv[2] ?? new URL("./raceBoardCases.json", import.meta.url), "utf8"));
let failures = 0;
/** Alike, but for the order of keys and the last digits of numbers. */
const same = (a, b) => {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-6;
  if (a && b && typeof a === "object" && typeof b === "object") {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => same(a[k], b[k]));
  }
  return a === b;
};
const check = (what, got, want) => {
  const ok = same(got, want);
  if (!ok) failures++;
  if (!ok) console.log(`FAIL  ${what}   got ${JSON.stringify(got)}   want ${JSON.stringify(want)}`);
};

for (const c of cases.orders) {
  const race = c.event.races[c.index];
  check(`${c.name} order`, RB.startOrder(c.event, race), c.order);
  check(`${c.name} number`, RB.raceNumber(c.event, race), c.number);
  check(`${c.name} round`, RB.roundNumber(race), c.round);
  check(`${c.name} name`, RB.spokenName(race), c.name);
  check(`${c.name} rows`, RB.boardRows(c.cars, c.total, c.event, c.index), c.rows);
  check(`${c.name} line-up`, RB.lineUp(c.event, race), c.lineUp);
}
for (const c of cases.announcer) {
  // The same race the game played: its gap, the race and its results, 20 times a second.
  const a = new Announcer();
  const log = [];
  for (let k = 0; k <= Math.floor((c.startAt + c.overAt + c.pause + 2) * 20); k += 1) {
    const t = k / 20;
    const since = t - c.startAt;
    const now = { ...c.race, left: since < 0 ? c.gap - t : null, since, standings: c.race.order, over: null };
    now.finished = c.finishes.filter((f) => since >= f[0]).map((f) => f[1]);
    if (since >= c.overAt) Object.assign(now, c.next, { over: { id: c.race.id, order: c.race.order }, left: c.gap + c.pause - (since - c.overAt), since: null });
    for (const e of a.tick(now)) log.push(`${t.toFixed(2)} ${e.say ?? e.beep}${e.now ? " (now)" : ""}`);
  }
  check(`announcer ${c.race.name}`, log, c.log);
}
for (const c of cases.boards) check(`boards ${c.rostrum}`, HB.placeBoards(HB.normaliseBoards(c.boards), c.rostrum, c.hall, c.clear), c.spots);
for (const c of cases.corners) {
  const spot = HB.cornerSpot(HB.normaliseBoards({ timing: { on: true, corner: c.corner } }), c.rostrum, c.hall, { x: c.aim[0], y: c.aim[1] });
  check(`corner ${c.rostrum} ${c.corner}`, spot, c.spot);
}
console.log(`${cases.orders.length} races, ${cases.announcer.length} announcements, ${cases.boards.length} halls: ${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
