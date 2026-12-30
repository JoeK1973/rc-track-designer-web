// Checks flexible barriers, masking tape and the Rug Racers' timing board
// (lib/flexPiece.ts, lib/arcPiece.ts, trackGeometry.ts) against the Godot game's,
// with the cases its tools/design_model_test.gd wrote:
//   node tools/flexCheck.mjs [cases.json]
import { register } from "node:module";
import { readFileSync } from "node:fs";
register("./eventCrossLoader.mjs", import.meta.url);
const FP = await import("../lib/flexPiece.ts");
const AP = await import("../lib/arcPiece.ts");
const TG = await import("../components/drive/trackGeometry.ts");
const HB = await import("../lib/hallBoards.ts");
const HK = await import("../lib/hallKind.ts");

const cases = JSON.parse(readFileSync(process.argv[2] ?? new URL("./flexCases.json", import.meta.url), "utf8"));
let failures = 0;
let checks = 0;
/** Alike, but for the order of keys and the last digits of numbers. */
const same = (a, b, by) => {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < by;
  if (a && b && typeof a === "object" && typeof b === "object") {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => same(a[k], b[k], by));
  }
  return a === b;
};
const check = (what, got, want, by = 1e-9) => {
  checks += 1;
  if (same(got, want, by)) return;
  failures += 1;
  console.log(`FAIL  ${what}   got ${JSON.stringify(got)}   want ${JSON.stringify(want)}`);
};
const points = (flat) => FP.cleanPoints(flat);
const flat = (line) => line.flatMap((p) => [p.x, p.y]);

for (const c of cases.runs) {
  check(`${c.type} ${c.pts}`, flat(FP.runThrough(c.type, points(c.pts))), c.line);
  check(`${c.type} ${c.pts} middles`, FP.middlesOf(c.type, points(c.pts)).map((p) => [p.x, p.y]), c.middles, 1e-5); // (the game's are single precision)
}
for (const c of cases.saved) check(`${c.type} ${c.pts} saved`, FP.savedFlex(c.type, points(c.pts), c.length, c.width), c.saved);
for (const c of cases.rooms) {
  const sent = AP.piecesForRoom(c.pieces, c.length, c.width);
  check("sent to a room", sent, c.sent);
  check("its tape", FP.tapeForRoom(c.pieces), c.tape);
  const [flex, tape, straight] = c.pieces;
  const got = AP.piecesFromRoom(c.sent, c.tape);
  check("read from it", got, [flex, straight, tape]);
  check("read twice", AP.piecesFromRoom(got, c.tape), got);
  check("without the tape", AP.piecesFromRoom(c.sent), [flex, straight]);
  // The physics: what an older version makes of what's sent, what this one does, and the game.
  const now = TG.buildTrack(got, c.length, c.width, null);
  const old = TG.buildTrack(c.sent, c.length, c.width, null);
  check("the same barriers for older versions", now.segments, old.segments);
  check("the tape isn't one", now.segments, TG.buildTrack([flex, straight], c.length, c.width, null).segments);
  check("but it's on the floor", now.tapes.map(flat), [FP.flexPath(tape, c.length, c.width)].map(flat));
}
for (const c of cases.boards) {
  const boards = HB.normaliseBoards({ timing: { on: true, corner: c.corner } });
  const track = TG.buildTrack([], 28, 18, null, HK.marginsFor("rugracers", c.rostrum, 28, 18), c.rostrum, null, [], [], c.hall, boards);
  check(`board's feet ${c.hall} ${c.corner} ${c.rostrum}`, track.circles.flatMap((o) => [o.c.x, o.c.y, o.r]), c.circles, 1e-6);
}
console.log(`${checks} checks: ${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
