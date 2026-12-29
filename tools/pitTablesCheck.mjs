// Checks the pit tables, where the rostrum goes round them, the drivers'
// places on it and the lap files against the Godot game's, with the cases its
// tools/pit_tables_test.gd wrote:
//   node tools/pitTablesCheck.mjs cases.json
import { register } from "node:module";
import { readFileSync } from "node:fs";
register("./eventCrossLoader.mjs", import.meta.url);
const PT = await import("../lib/pitTables.ts");
const TG = await import("../components/drive/trackGeometry.ts");
const VP = await import("../lib/viewPoints.ts");
const { hallBounds } = await import("../lib/hallBoards.ts");
const { addPitTable } = await import("../components/addPitTable.ts");
const LL = await import("../lib/lapLog.ts");

const cases = JSON.parse(readFileSync(process.argv[2], "utf8"));
let failures = 0;
/** Alike, but for the order of keys and the last digits of numbers (the game's points are 32 bit). */
const same = (a, b) => {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-5;
  if (a && b && typeof a === "object" && typeof b === "object") {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => same(a[k], b[k]));
  }
  return a === b;
};
const check = (what, got, want) => {
  if (same(got, want)) return;
  failures++;
  if (failures < 10) console.log(`FAIL  ${what}   got ${JSON.stringify(got)}   want ${JSON.stringify(want)}`);
};
for (const [i, c] of cases.halls.entries()) {
  check(`${i} tables`, PT.placedTables(c.tables, c.margins, c.rostrum, c.length, c.width), c.placed);
  check(`${i} rostrum`, TG.rostrumPlacement(c.rostrum, c.length, c.width, c.margins, c.tables, c.hall), c.stand);
  check(`${i} points`, c.points.map((p) => VP.fitViewPoint(p, hallBounds(c.margins, c.rostrum, c.length, c.width), c.stand, TG.STEPS_RUN)), c.stood);
  const track = TG.buildTrack([], c.length, c.width, c.arrow, c.given, c.rostrum, null, [], c.tables, c.hall);
  check(`${i} crash mats`, track.mats, c.mats);
  check(`${i} their walls`, track.segments.slice(-3).flatMap((s) => [s.a.x, s.a.y, s.b.x, s.b.y, s.r]), c.walls);
  check(`${i} added`, addPitTable(c.tables, c.margins, c.rostrum, c.length, c.width, c.hall)?.at(-1) ?? null, c.added);
}
for (const c of cases.places) check("places", c.at.map((_, i) => TG.standPlace(i, c.count, c.limit)), c.at);
for (const c of cases.files) {
  const sessions = c.sessions.map(({ speed_class, ...s }) => ({ ...s, speedClass: speed_class }));
  check("file", LL.lapCsv(sessions), c.csv);
  check("file name", LL.lapFileName(sessions), c.name);
}
console.log(`${cases.halls.length} halls, ${failures} failures`);
process.exit(failures ? 1 : 0);
