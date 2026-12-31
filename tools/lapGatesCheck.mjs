// Are the gates a lap has to go through (components/drive/lapGates.ts) the game's? The
// same places, and the same said of the same laps (lapGateCases.json, made by lapGateCases.gd):
//   node tools/lapGatesCheck.mjs [another cases file]
import { register } from "node:module";
import { readFileSync } from "node:fs";
register("./eventCrossLoader.mjs", import.meta.url);
const { LapGates } = await import("../components/drive/lapGates.ts");
const { buildDistanceField } = await import("../components/drive/laneLine.ts");
const { buildRacingLine } = await import("../components/drive/racingLine.ts");

let failures = 0;
const check = (what, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${ok ? "" : "   " + JSON.stringify(detail)}`);
  if (!ok) failures += 1;
};
const every = (list, n) => Array.from({ length: list.length / n }, (_, i) => list.slice(i * n, i * n + n));

for (const c of JSON.parse(readFileSync(process.argv[2] ?? new URL("./lapGateCases.json", import.meta.url), "utf8"))) {
  const [ax, ay, bx, by, cx, cy, dx, dy] = c.line;
  const track = {
    segments: every(c.segments, 5).map(([x1, y1, x2, y2, r]) => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, r })),
    circles: every(c.circles, 3).map(([x, y, r]) => ({ c: { x, y }, r })),
    strips: c.strips,
    lows: [],
    dots: [],
    startLine: { a: { x: ax, y: ay }, b: { x: bx, y: by }, centre: { x: cx, y: cy }, dir: { x: dx, y: dy } },
  };
  const field = buildDistanceField(track, c.length, c.width);
  const g = new LapGates({ points: c.points.map(([x, y]) => ({ x, y })), curvature: [] }, field, track);
  const off = c.gates.map(([at, lx, ly, rx, ry], k) => {
    const mine = g.gates[k];
    return !mine || mine.at !== at ? Infinity : Math.max(Math.hypot(mine.left.x - lx, mine.left.y - ly), Math.hypot(mine.right.x - rx, mine.right.y - ry));
  });
  check(`${c.name}: ${c.gates.length} gates in the game's places (to ${(Math.max(...off) * 1000).toFixed(1)} mm)`, g.ok && g.gates.length === c.gates.length && Math.max(...off) < 0.051, off.map((d, k) => [k, d]).filter(([, d]) => !(d < 0.051)));
  for (const d of c.drives) {
    g.begin();
    let wrong = null;
    d.said.forEach(([done, cut, now, back], i) => {
      const p = (k) => ({ x: d.path[k][0], y: d.path[k][1] });
      const said = g.moved(p(i), p(i + 1));
      const b = g.backTo(p(i + 1));
      const same = b === null ? back === null : back !== null && Math.hypot(b.x - back[0], b.y - back[1]) < 0.001 && Math.cos(b.heading - back[2]) > 0.9999;
      if (!wrong && !(g.done === done && g.cut === cut && said === now && same)) wrong = { i, game: [done, cut, now, back], here: [g.done, g.cut, said, b] };
    });
    check(`${c.name}, ${d.what}: the same all the way (${d.round ? "counts" : "a cut"})`, !wrong && g.round() === d.round, wrong);
  }
  const puts = c.puts.filter(([k, x, y, done]) => {
    g.begin();
    g.done = k;
    g.putAt({ x, y });
    return g.done !== done;
  });
  check(`${c.name}: put down by the marshal, the same gates count`, c.puts.length > 0 && puts.length === 0, puts);
  // And with the line worked out here: a lap round it counts.
  const own = buildRacingLine(field, track.startLine);
  const mine = new LapGates(own, field, track);
  const n = own?.points.length ?? 0;
  mine.begin();
  let cuts = 0;
  const first = own ? own.points.findIndex((p, i) => (p.x - cx) * dx + (p.y - cy) * dy >= 0 && (own.points[(i - 1 + n) % n].x - cx) * dx + (own.points[(i - 1 + n) % n].y - cy) * dy < 0 && Math.hypot(p.x - cx, p.y - cy) < 3) : -1;
  for (let k = 0; first >= 0 && k < n - 1; k += 1) cuts += Number(mine.moved(own.points[(first + k) % n], own.points[(first + k + 1) % n]));
  check(`${c.name}: a lap of the website's own racing line counts`, mine.ok && cuts === 0 && mine.round() && mine.gates.length === c.gates.length, { ok: mine.ok, cuts, done: mine.done, gates: mine.gates.length });
}
console.log(failures ? `${failures} FAILED` : "All the same");
process.exit(failures ? 1 : 0);
