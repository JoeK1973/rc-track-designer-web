// The track sets the designer offers (lib/trackSets.ts): node tools/trackSetsCheck.mjs
// The Godot game's tools/track_sets_test.gd goes through the same.
import { register } from "node:module";
register("./eventCrossLoader.mjs", import.meta.url);
const { copiedSet, copyOf, offeredSets, setLabel } = await import("../lib/trackSets.ts");

let failures = 0;
const check = (what, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${ok ? "" : "   " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
const PIECE = { id: "a", type: "straight", length: 2, quantity: 4 };
const set = (id, name, ownerId, more = {}) => ({ id, name, ownerId, pieces: [PIECE], ...more });
const own = [set("m10", "Mine 10", "me"), set("m2", "Mine 2", "me")];
const shared = [
  set("z", "Zed hall", "joe", { ownerUsername: "Joe" }), set("m2", "Mine 2", "me"), set("a", "Arena", "sam", { ownerName: "Sam" }),
  set("o", "Official", "club", { officialClubTrackSet: true }), set("e", "Empty", "sam", { pieces: [] }),
  set("b", "Bad", "sam", { pieces: [PIECE, "x", { type: 3 }, { type: "oval", length: "long" }] }),
];
const got = offeredSets(own, shared, "me");
check("yours first, then official ones, then the rest by name", got.map((s) => s.id).join() === "m2,m10,o,a,b,z", got.map((s) => s.id));
check("other people's say whose they are", got.map((s) => setLabel(s, "me")).join("|") ===
  "Mine 2|Mine 10|Official · another player|Arena · Sam|Bad · another player|Zed hall · Joe", got.map((s) => setLabel(s, "me")));
check("pieces that make no sense are left out", got[4].pieces.length === 1, got[4]);
const bad = { ...got[4], pieces: [PIECE, { type: "t-piece" }] }; // a part with no length or quantity
let ids = 0;
const copy = copiedSet(bad, { uid: "me", name: "Me", username: "me1" }, () => `n${++ids}`);
check("a copy is yours, private and says where it's from", copy.ownerId === "me" && copy.ownerUsername === "me1" && copy.visibility === "private" &&
  copy.officialClubTrackSet === false && copy.copiedFrom === "b" && copy.name === "Bad (Copy)", copy);
check("with every piece, and nothing the database refuses", JSON.stringify(copy.pieces) === JSON.stringify([
  { id: "n1", type: "straight", length: 2, quantity: 4 }, { id: "n2", type: "t-piece", length: 0, quantity: 1 }]) &&
  !Object.values(copy).includes(undefined), copy.pieces);
const mine = { ...copy, id: "c" };
check("the same set isn't copied twice", copyOf(bad, [...got, mine], "me")?.id === "c");
check("but it is once your copy has been changed", copyOf(bad, [{ ...mine, pieces: [PIECE] }], "me") === undefined);
check("and somebody else's copy doesn't count", copyOf(bad, [{ ...mine, ownerId: "sam" }], "me") === undefined);
console.log(failures ? `FAILED ${failures}` : "all passed");
process.exit(failures ? 1 : 0);
