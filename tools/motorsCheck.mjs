// The real motors' setups: what each class starts geared at, old gears moved
// once, and the leaderboards' names: node tools/motorsCheck.mjs
// The Godot game's tools/gears_test.gd and lap_records_test.gd go through the same.
import { register } from "node:module";
register("./eventCrossLoader.mjs", import.meta.url);
const S = await import("../components/drive/carSetup.ts");
const P = await import("../components/drive/carPhysics.ts");

let failures = 0;
const check = (what, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${ok ? "" : "   " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
const kept = new Map();
globalThis.window = { localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } };
const near = (a, b) => Math.abs(a - b) <= 0.03;
const key = (cls) => `rc-sim-setup-current-${cls}`;
const START = { beginner: 3.5, club: 3.5, pro: 4, modified: 7.5, frontie: 4.5, mtc: 4.9 };

for (const [cls, fdr] of Object.entries(START)) check(`${cls} starts on ${fdr}`, near(S.baselineFor(cls).fdr, fdr), S.baselineFor(cls).fdr);
check("a new player hears nothing", (S.moveOldGears(), S.gearsNews() === null));

// Setups from before: gears nobody chose move, once; anyone's own stay.
kept.clear();
const old = (cls, fdr, more = {}) => kept.set(key(cls), JSON.stringify({ ...S.baselineFor(cls), gearPinion: undefined, gearSpur: undefined, fdr, car: cls, ...more }));
old("club", 4.8, { frontDamping: 500 });
old("pro", 5.5);
old("modified", 6.2);
old("frontie", 4);
old("mtc", 5.5);
const loaded = S.loadCurrentSetups();
check("the ones it started with move", near(loaded.club.fdr, 3.5) && near(loaded.pro.fdr, 4) && near(loaded.mtc.fdr, 4.9), [loaded.club.fdr, loaded.pro.fdr, loaded.mtc.fdr]);
check("your own stay", near(loaded.modified.fdr, 6.2), loaded.modified.fdr);
check("unless they're lower than the rules have now", near(loaded.frontie.fdr, 4.5), loaded.frontie.fdr);
check("it says which", Object.keys(S.gearsNews()).sort().join() === "club,frontie,mtc,pro" && S.gearsNews().club.from === 4.8, S.gearsNews());
check("they're saved", near(JSON.parse(kept.get(key("club"))).fdr, 3.5));
S.gearsNewsSeen();
old("club", 4.8);
check("only once", near(S.loadCurrentSetups().club.fdr, 4.8) && S.gearsNews() === null, S.loadCurrentSetups().club.fdr);
// One from before each class had its own, for every touring class.
kept.clear();
kept.set("rc-sim-setup-current", JSON.stringify({ ...S.baselineFor("club"), gearPinion: undefined, gearSpur: undefined, car: undefined, fdr: 5.5 }));
const plain = S.loadCurrentSetups();
check("the old one for every class too", near(plain.club.fdr, 3.5) && near(plain.modified.fdr, 7.5) && near(plain.frontie.fdr, 4.5), [plain.club.fdr, plain.modified.fdr, plain.frontie.fdr]);

// Motors, and what the sheet shows.
check("Modified starts on the 5T", S.baselineFor("modified").motor === "5T" && S.forClass({ motor: "7.5T" }, "modified").motor === "7.5T" && S.forClass({ motor: "17.5T" }, "modified").motor === "5T");
check("the MTC keeps its two", S.forClass({ motor: "17.5T" }, "mtc").motor === "17.5T" && S.forClass({ motor: "7.5T" }, "mtc").motor === "21.5T");
const fields = S.SETUP_SECTIONS.flatMap((s) => s.fields);
const motor = fields.find((f) => f.key === "motor");
const timing = fields.find((f) => f.key === "motorTiming");
const on = (field, cls) => S.hasField(field, S.baselineFor(cls), cls);
check("only the MTC and Modified choose a motor", Object.keys(P.SPEED_CLASSES).filter((cls) => on(motor, cls)).join() === "modified,mtc");
check("each from its own", S.ownField(motor, "modified").options.length === 9 && S.ownField(motor, "mtc").options.length === 2);
check("the Frontie's timing is shown, not set", on(timing, "frontie") && S.ownField(timing, "frontie").fixed && S.baselineFor("frontie").motorTiming === 45 && !S.ownField(timing, "mtc").fixed && !on(timing, "club"));

check("new leaderboards for the new motors", Object.keys(P.SPEED_CLASSES).map(P.boardOf).join() === "beginner2,club2,pro2,modified2,frontie2,mtc2,f1,classic", Object.keys(P.SPEED_CLASSES).map(P.boardOf));
const { readFileSync } = await import("node:fs");
const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
check("the database takes them all", Object.keys(P.SPEED_CLASSES).every((cls) => rules.includes(`'${P.boardOf(cls)}'`) && rules.includes(`'${cls}'`)));
console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
