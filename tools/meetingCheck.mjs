// Race meetings with classes and computer drivers, from a website host
// (components/drive/onlineRace.ts and roomDrivers.ts), with a guest and one on
// an older version, no browser and a clock of its own:
//   node tools/meetingCheck.mjs
// The game's tools/event_page_test.gd and meeting_test.gd go through the same.
import { register } from "node:module";
import { readFileSync } from "node:fs";
register("./eventCrossLoader.mjs", import.meta.url);
let clock = 1000;
performance.now = () => clock;
const { OnlineRace } = await import("../components/drive/onlineRace.ts");
const RE = await import("../lib/online/raceEvent.ts");
const CS = await import("../components/drive/carSetup.ts");
const TG = await import("../components/drive/trackGeometry.ts");
const LL = await import("../components/drive/laneLine.ts");
const RL = await import("../components/drive/racingLine.ts");
const SS = await import("../components/drive/startSpots.ts");
const { RoomDrivers } = await import("../components/drive/roomDrivers.ts");

let failures = 0;
const check = (what, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${ok ? "" : "   " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};

const rooms = {};
let oldVersion = "";
function connection(id, role) {
  const at = new Map();
  const taken = () => new Set(at.values());
  return {
    role,
    code: "TEST01",
    got: [],
    assignIndex(p) {
      let n = 0;
      if (!at.has(p)) {
        while (taken().has(n)) n += 1;
        at.set(p, n);
      }
      return at.get(p);
    },
    freeIndex: (p) => at.delete(p),
    setIndices(list) {
      at.clear();
      list.forEach((p) => at.set(p.id, p.index));
    },
    indexFor: (p) => at.get(p),
    announce() {},
    sendState(packet) {
      const index = new Uint8Array(packet)[0];
      for (const [p, r] of Object.entries(rooms)) {
        if (p === id) continue;
        const from = r.connection.role === "host" ? id : r.connection.idAt(index);
        if (from && from !== p) r.handleState(from, packet.slice(0));
      }
    },
    idAt: (n) => [...at].find(([, i]) => i === n)?.[0],
    sendControl(message, to) {
      const m = JSON.parse(JSON.stringify(message));
      if (m.t === "hello" && id === oldVersion) (delete m.meeting, delete m.classes);
      for (const [p, r] of Object.entries(rooms)) {
        if (p === id || (role === "guest" && p !== "h") || (to !== undefined && to !== p)) continue;
        r.connection.got.push(m.t);
        r.handleControl(id, m);
      }
    },
    close() {},
  };
}
const join = (id) => {
  const r = new OnlineRace(connection(id, id === "h" ? "host" : "guest"), { id, name: "Name " + id, livery: "blaze" }, { name: "Test", pieces: [] });
  rooms[id] = r;
  if (id !== "h") r.handleOpen("h");
  return r;
};
const h = join("h");
const g = join("g");
oldVersion = "o";
const o = join("o");
const ev = (r) => r.getSnapshot().event;

h.speedClass = "frontie";
h.createEvent();
check("a meeting is for the class the host's driving", RE.LEVELS && ev(h).config.classes.join() === "frontie", ev(h).config.classes);
check("an older version isn't in it, or sent it", ev(h).entries.map((e) => e.id).join() === "h,g" && ev(o) === null && !o.connection.got.includes("event"));
check("no Pro 17.5T while someone here hasn't got it", !h.classChoices().includes("pro") && !h.knowsMeetings("o"));
h.meetingOf.delete("o"); // (as if they'd left)
check("... and there is once everyone has", h.classChoices().includes("pro"));
h.setEventConfig({ classes: ["frontie", "pro"] });
h.meetingOf.set("n", { version: 2, classes: [] });
check("someone who joins without it can only watch, and it stays in the meeting", !h.knowsMeetings("n") && h.knowsMeetings("g") && h.classChoices().includes("pro"));
h.setEventConfig({ classes: ["frontie"] });
check("without it, they can race", h.knowsMeetings("n") && !h.classChoices().includes("pro"));
h.meetingOf.delete("n");
h.meetingOf.set("o", { version: 0, classes: [] });
check("no 1:5 cars", !h.classChoices().includes("tc5") && h.classChoices().includes("f1"));
h.setEventConfig({ classes: ["club", "frontie", "tc5"], limits: { frontie: { minFdr: 6.5 } }, fill: true, rounds: 1, gapSeconds: 30, heatMinutes: 1, finalMinutes: 1, finalSize: 4 });
check("two classes, no 1:5", ev(g).config.classes.join() === "club,frontie", ev(g).config.classes);
check("both are in the frontie", g.meetingClass() === "frontie");
g.eventEnter("club", true);
check("the guest goes in for both, and tries the new one", RE.entryOf(ev(h), "g").classes.length === 2 && g.meetingClass() === "club");
g.tryClass("frontie");
check("or the other", g.meetingClass() === "frontie");
check("heats of 8", ev(h).heats.length === 2 && ev(h).heats.every((x) => x.drivers.length === 8), ev(h).heats);
const bots = ev(h).heats[0].drivers.filter((id) => RE.isComputer(ev(h), id));
g.eventLevel(bots[0], "hard");
check("a guest can't set a level", RE.entryOf(ev(h), bots[0]).ai === "medium");
h.eventLevel(bots[0], "hard");
h.eventLevel(bots[1], "easy");
check("the host can", RE.entryOf(ev(g), bots[0]).ai === "hard" && RE.entryOf(ev(g), bots[1]).ai === "easy");
check("the rules hold a car", CS.heldTo(CS.baselineFor("frontie"), "frontie", g.limits("frontie")).fdr === 6.5 && CS.heldTo({ ...CS.baselineFor("frontie"), fdr: 7 }, "frontie", g.limits("frontie")).fdr === 7);
check("... and the Classic's tyres", CS.heldTo(CS.baselineFor("classic"), "classic", { tyres: "rubber" }).classic.tyreKind === "rubber");

// The track, and the computer's cars on it.
const d = JSON.parse(readFileSync(new URL("../components/drive/sampleTrack.json", import.meta.url), "utf8"));
const track = TG.buildTrack(d.placedPieces ?? d.pieces, d.trackLength, d.trackWidth, d.directionArrow ?? null, d.hallMargins ?? null, d.rostrum, TG.cleanStartLine(d.startLine), TG.cleanGrid(d.gridPositions), d.pitTables ?? [], d.hall ?? "");
const field = LL.buildDistanceField(track, d.trackLength, d.trackWidth);
const { a, b, centre, dir } = track.startLine;
const drivers = new RoomDrivers(track, RL.buildRacingLine(field, track.startLine), {
  side: (x, y) => (x - centre.x) * dir.x + (y - centre.y) * dir.y,
  within(x, y) {
    const t = ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2);
    return t >= -0.05 && t <= 1.05;
  },
});
const parked = { x: 0, y: -50, heading: 0, vx: 0, vy: 0, yawRate: 0, steer: 0, wheelSpin: 0, z: 0, roll: 0, pitch: 0 };
h.onRaceStart = (slot, startAt) => {
  const rolling = h.rolling;
  const poses = rolling ? SS.queuePoses(field, track.startLine, h.gridSize) : SS.gridPoses(field, track.startLine, h.gridSize, track.grid);
  const want = ev(h).races[h.raceIndex].drivers.length;
  check(`${want} places`, poses.length === want && h.gridSize === want && new Set(poses.map((p) => `${p.x} ${p.y}`)).size === want, [poses.length, h.gridSize]);
  check("the computer's cars start", drivers.begin(h, { poses, ahead: () => !rolling }, startAt, clock));
};
/** Runs a race to its results; the people in it finish near the end, wherever they are. */
const run = () => {
  h.startEventRace();
  const race = ev(h).races[h.raceIndex];
  const who = h.computers();
  let worst = 0;
  for (let i = 0; i < 60 * 260 && h.getSnapshot().phase !== "results"; i += 1) {
    clock += 1000 / 60;
    for (const r of [h, g, o]) if (r.getSnapshot().phase === "countdown" && clock >= r.startAtLocal) r.markRacing();
    drivers.step(1 / 60, clock, []);
    for (const r of [h, g, o]) r.update(clock, parked, { laps: 0, lastCross: -1 });
    if (i % 60 === 0) for (const c of g.remoteCars(clock)) if (h.live.has(c.id)) worst = Math.max(worst, Math.hypot(c.pose.x - h.live.get(c.id).x, c.pose.y - h.live.get(c.id).y));
    if (clock - h.startAtLocal > 100000) for (const id of ["h", "g"]) if (race.drivers.includes(id) && h.getSnapshot().phase === "racing") rooms[id].finish(70, 0);
  }
  return { race: ev(h).races.find((r) => RE.raceTitle(r) === RE.raceTitle(race)), who, worst };
};
h.eventStart();
const club = run();
console.log("      " + club.race.results.map((r) => `${r.id} ${r.laps}/${r.time.toFixed(2)}`).join(", "));
// What's next waits for the announcer, and 5 seconds more.
{
  const left = (r) => (r.getSnapshot().nextAt - clock) / 1000;
  const from = clock;
  while (clock - from < 20000) {
    clock += 100;
    h.announcing(true);
    if (left(g) < 32) break;
  }
  check("still talking 20 seconds on: the countdown hasn't begun, for the guest too", clock - from >= 20000, [clock - from, left(g)]);
  h.announcing(false);
  check("5 seconds after it stops, it does", left(h) === 35 && left(g) === 35, [left(h), left(g)]);
  clock += 3000;
  h.announcing(true);
  check("what's said later doesn't hold it up", left(h) === 32);
}
const place = (id) => club.race.results.findIndex((r) => r.id === id);
check("7 of the computer's in the club heat, on their class's car", club.who.length === 7 && g.getSnapshot().players.filter((p) => p.ai).every((p) => p.car === "tc"));
check("all finished, past the time", club.who.every((w) => club.race.results.some((r) => r.id === w.id && r.laps >= 3 && r.time >= 60)));
check("the hard one beat the easy one", place(bots[0]) < place(bots[1]));
check(`the guest saw them where they were (${club.worst.toFixed(2)} m)`, club.worst > 0 && club.worst < 2);
check("the same results for the guest", JSON.stringify(ev(g)) === JSON.stringify(ev(h)));
check("the older version could watch", o.getSnapshot().phase === "results" && o.getSnapshot().players.length === 10);
const next = RE.nextRace(ev(h));
check("the next is the frontie, for both", next.cls === "frontie" && h.meetingClass() === "frontie" && g.meetingClass() === "frontie");
h.backToLobby();
const front = run();
check("the computer's cars are fronties", g.getSnapshot().players.filter((p) => p.ai).every((p) => p.car === "fwd") && front.who.length === 6);
check("qualifying's over", ev(h).stage === "break");
h.backToLobby();
h.eventStartFinals();
const alone = ev(h).races.filter((r) => r.kind === "final" && r.results);
check("no race for nobody but the computer's", !RE.nextRace(ev(h)) || !RE.onlyComputers(ev(h), RE.nextRace(ev(h))));
console.log("      worked out instead: " + (alone.map(RE.raceTitle).join(", ") || "none"));
if (RE.nextRace(ev(h))) {
  const final = run();
  check("a final from the grid", final.race.kind === "final" && final.race.results.length === 4, final.race);
}
h.endEvent();
check("they're gone from the room", h.getSnapshot().players.length === 3 && g.getSnapshot().players.length === 3);
console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
