// Checks flexible barriers, tape, low straights, bot dots and the Rug Racers' timing board
// (lib/flexPiece.ts, lib/arcPiece.ts, trackGeometry.ts) against the Godot game's,
// with the cases its tools/design_model_test.gd wrote:
//   node tools/flexCheck.mjs [cases.json]
import { register } from "node:module";
import { readFileSync } from "node:fs";
register("./eventCrossLoader.mjs", import.meta.url);
const FP = await import("../lib/flexPiece.ts");
const FL = await import("../lib/floorPiece.ts");
const AP = await import("../lib/arcPiece.ts");
const TG = await import("../components/drive/trackGeometry.ts");
const LL = await import("../components/drive/laneLine.ts");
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
  check("what's laid on its floor", FP.laidForRoom(c.pieces), c.laid);
  const [flex, tape, orange, straight] = c.pieces;
  const got = AP.piecesFromRoom(c.sent, c.laid);
  check("read from it", got, [straight, flex, tape, orange]);
  check("read twice", AP.piecesFromRoom(got, c.laid), got);
  check("an older version leaves those out", AP.piecesFromRoom(c.sent), [straight]);
  // The physics: what an older version makes of what's sent, what this one does, and the game.
  const now = TG.buildTrack(got, c.length, c.width, null);
  const old = TG.buildTrack(c.sent, c.length, c.width, null);
  check("the same things to hit for older versions", now.segments, old.segments);
  check("cars ride over the barrier", now.strips, c.strips);
  check("the tape isn't a bump", now.strips, TG.buildTrack([flex, straight], c.length, c.width, null).strips);
  check("the orange kind too", now.orangeTapes.map(flat), [FP.flexPath(orange, c.length, c.width)].map(flat));
  check("but it's on the floor", now.tapes.map(flat), [FP.flexPath(tape, c.length, c.width)].map(flat));
}
for (const c of cases.dots) check(`dots ${c.pts}`, flat(FL.dotsAlong(FP.runThrough("orange-dots", points(c.pts)))), c.dots);
for (const c of cases.flat) {
  check("the flat ones laid on a room's floor", FP.laidForRoom(c.pieces), c.laid);
  const sent = AP.piecesForRoom(c.pieces, c.length, c.width);
  check("and not among its barriers", sent.length + c.laid.length, c.pieces.length);
  const now = TG.buildTrack(AP.piecesFromRoom(sent, c.laid), c.length, c.width, null);
  check("the same dots", now.dots.map((d) => [d.c.x, d.c.y, d.r, d.colour]), c.dots, 1e-5); // (single precision in the game)
  check("nothing more to hit or feel", [now.segments.length, now.strips.length, now.bumps.length], [c.segments, 0, 0]);
  // Computer drivers' field against the edges the game keeps them off (it's in 5 cm squares).
  const field = LL.buildDistanceField(now, c.length, c.width);
  let worst = 0;
  for (let i = 0; i < 400; i += 1) {
    const p = { x: -0.3 + 0.05 * ((i * 37) % 400), y: -0.3 + 0.05 * ((i * 11) % 200) };
    let d = Infinity;
    for (let k = 0; k < c.edges.length; k += 5) {
      const q = TG.closestPointOnSegment(p, { x: c.edges[k], y: c.edges[k + 1] }, { x: c.edges[k + 2], y: c.edges[k + 3] });
      d = Math.min(d, Math.hypot(p.x - q.x, p.y - q.y) - c.edges[k + 4]);
    }
    worst = Math.max(worst, Math.abs(d - field.at(p.x, p.y)));
  }
  check("computer drivers keep off the same", worst, 0, 1e-4);
}
for (const c of cases.boards) {
  const boards = HB.normaliseBoards({ timing: { on: true, corner: c.corner } });
  const track = TG.buildTrack([], 28, 18, null, HK.marginsFor("rugracers", c.rostrum, 28, 18), c.rostrum, null, [], [], c.hall, boards);
  check(`board's feet ${c.hall} ${c.corner} ${c.rostrum}`, track.circles.flatMap((o) => [o.c.x, o.c.y, o.r]), c.circles, 1e-6);
}
console.log(`${checks} checks: ${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
