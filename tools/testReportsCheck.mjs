// What the Admin page says of Test mode's reports (lib/testReports.ts):
//   node tools/testReportsCheck.mjs
import { register } from "node:module";
register("./eventCrossLoader.mjs", import.meta.url);
const { compare, forGitHub } = await import("../lib/testReports.ts");

let failures = 0;
const check = (what, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${ok ? "" : "   " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
let n = 0;
const move = (key, value, standard = 100) => ({ key, label: key[0].toUpperCase() + key.slice(1), value, standard, span: 100, unit: "%" });
const report = (who, moved, more = {}) => ({ id: String(++n), who, owner: `Driver ${who}`, created: n, class: "club", label: "Novice", name: "", notes: `secret of ${who}`, version: "0.80.0",
  drives: "6.8", title: "", best: null, laps: 0, moved, setup: {}, ...more });

const all = [
  report("a", [move("grip", 200)]), // (an old one: a's later one counts instead)
  report("a", [move("grip", 110), move("brakes", 90), move("mass", 130)]),
  report("b", [move("grip", 120), move("brakes", 105)]),
  report("c", [move("grip", 104), move("drag", 100)]),
  report("a", [move("grip", 50)], { drives: "5.7", version: "0.79.0" }),
  report("a", [], { class: "mtc", label: "MTC", drives: "6.10" }),
];
const groups = compare(all);
check("a group for each class and physics, the newest first", groups.map((g) => `${g.class} ${g.drives}`).join() === "mtc 6.10,club 6.8,club 5.7", groups.map((g) => g.drives));
const club = groups[1];
const row = (key) => club.rows.find((r) => r.key === key);
check("each driver counts once, with their latest", club.reports.length === 3 && row("grip").by.length === 3 && row("grip").most === 120, row("grip"));
check("all one way: they agree", row("grip").verdict === "agree" && row("grip").up === 3 && row("grip").least === 104 && row("grip").middle === 110);
check("both ways: they don't", row("brakes").verdict === "split" && row("brakes").up === 1 && row("brakes").down === 1 && row("brakes").middle === 97.5);
check("one driver isn't agreement", row("mass").verdict === "one");
check("left where it was isn't a change", row("drag") === undefined);
check("what's agreed is first", club.rows.map((r) => r.verdict).join() === "agree,split,one");
const text = forGitHub(club);
check("for GitHub: what's agreed, and what isn't", /\*\*Grip\*\*: 3 of 3 raised it, to between 104% and 120%, middle 110% \(standard 100%\)/.test(text) && /don't agree on: brakes\./.test(text), text);
check("but nobody's name or notes", !/Driver|secret/.test(text));
check("nothing agreed says so", /Nothing yet/.test(forGitHub(groups[0])) && compare([]).length === 0);
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
