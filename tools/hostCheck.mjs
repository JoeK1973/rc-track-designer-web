// What the host of an ordinary room can do (components/drive/onlineRace.ts):
// timed practice, the grid, races over minutes, restarting and finishing one,
// with a host and guests wired together: node tools/hostCheck.mjs
// The Godot game's tools/host_test.gd goes through the same.
import { register } from "node:module";
register("./eventCrossLoader.mjs", import.meta.url);
const { OnlineRace } = await import("../components/drive/onlineRace.ts");

let failures = 0;
const check = (what, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${ok ? "" : "   " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};

function connection(id, role) {
  const at = new Map();
  return {
    role,
    code: "TEST01",
    peers: new Map(),
    assignIndex: (p) => at.get(p) ?? (at.set(p, at.size), at.get(p)),
    setIndices: (list) => list.forEach((p) => at.set(p.id, p.index)),
    indexFor: (p) => at.get(p),
    sendState() {},
    sendControl(message, to) {
      for (const [p, race] of [...this.peers]) if (to === undefined || to === p) race.handleControl(id, JSON.parse(JSON.stringify(message)));
    },
    drop(p) {
      const race = this.peers.get(p);
      this.peers.delete(p);
      rooms.h.handleClose(p);
      race.handleClose("h");
    },
    close() {},
  };
}
const rooms = {};
const join = (id) => {
  const r = new OnlineRace(connection(id, id === "h" ? "host" : "guest"), { id, name: "Name " + id, livery: "blaze" }, { name: "Test", pieces: [] });
  r.slots = [];
  r.onRaceStart = (slot) => r.slots.push(slot);
  r.onPractice = (slot, count) => (r.place = [slot, count]);
  if (id !== "h") {
    rooms.h.connection.peers.set(id, r);
    r.connection.peers.set("h", rooms.h);
    r.handleOpen("h");
  }
  return (rooms[id] = r);
};
const phase = (id) => rooms[id].getSnapshot().phase;
const ready = (seen, id) => rooms[seen].getSnapshot().players.find((p) => p.id === id)?.ready;
const pose = { x: 0, y: 0, heading: 0, vx: 0, vy: 0, yawRate: 0, steer: 0, wheelSpin: 0, z: 0, roll: 0, pitch: 0 };
const tick = () => rooms.h.update(performance.now(), pose, { laps: 0, lastCross: -1 });

const ids = ["h", "g1", "g2"];
const everyone = (f) => ids.every((id) => f(rooms[id], rooms[id].getSnapshot()));
const grid = () => [...ids].sort((a, b) => rooms[a].slots.at(-1) - rooms[b].slots.at(-1)).join();
const start = () => {
  h.askToStart();
  rooms.g1.setReady(true);
  rooms.g2.setReady(true);
};
/** As if so many seconds had gone by. */
const pass = (seconds) => {
  const p = h.getSnapshot().practice;
  if (p) h.emit({ practice: { ...p, endsAt: p.endsAt - seconds * 1000 } });
  h.startAtHost -= seconds * 1000;
};

const h = join("h");
const g1 = join("g1");
const g2 = join("g2");

// Timed practice.
g1.startPractice();
check("a guest can't start one", !h.getSnapshot().practice);
h.setPracticeMinutes(10);
h.startPractice();
check("everyone's practice starts", everyone((r, s) => r.practiceOn && s.practice.minutes === 10 && Math.abs(r.practiceLeft() - 600) < 1));
check("each has their own place", JSON.stringify(ids.map((id) => rooms[id].place)) === "[[0,3],[1,3],[2,3]]");
g1.practiceLap(14.2);
g2.practiceLap(13.9);
h.practiceLap(15);
h.practiceLap(14);
check("everyone sees the best laps", everyone((_, s) => JSON.stringify(s.practice.rows.map((x) => [x.id, x.laps, x.best])) === '[["g2",1,13.9],["h",2,14],["g1",1,14.2]]'), g1.getSnapshot().practice);
const board = g1.boardState();
check("the boards have them", board.caption === "Practice · 10 min" && board.rows[0].best === "13.90" && board.timer > 598, board);
const late = join("g3");
check("someone joining late has them too", late.practiceOn && late.getSnapshot().practice.rows.length === 3);
h.removePlayer("g3");
await new Promise((done) => setTimeout(done, 400));
pass(595);
h.practiceLap(14.5);
check("a lap begun in time counts", h.getSnapshot().practice.rows[1].laps === 3);
pass(6);
tick();
check("it ends by itself", !h.practiceOn && h.getSnapshot().practice.over);
pass(60);
h.practiceLap(12);
check("one begun after doesn't", h.getSnapshot().practice.rows[1].best === 14);
h.startPractice();
check("a new one starts afresh", everyone((r, s) => r.practiceOn && s.practice.rows.length === 0));
h.practiceLap(14);
g1.practiceLap(13);
h.endPractice();
check("the host can end it", everyone((r, s) => !r.practiceOn && s.practice.rows.length === 2));

// The grid.
start();
check("room order", grid() === "h,g1,g2", grid());
check("a race clears the practice", everyone((_, s) => s.practice === null));
h.backToLobby();
h.setGrid("practice");
start();
check("practice times: who had none at the back", grid() === "g1,h,g2", grid());

// During a race.
pass(10);
h.markRacing();
g1.finish(9, 5);
check("one's finished", h.finishTimes.has("g1"));
h.restartRace();
check("restarted for everyone", everyone((r, s) => s.phase === "countdown" && r.finishTimes.size === 0));
check("on the same grid", grid() === "g1,h,g2", grid());
g2.finish(8, 5);
check("a finish from before it doesn't count", h.finishTimes.size === 0);
g2.finishTimes.clear();
h.finishNow();
check("not finished before it starts", phase("h") === "countdown");
pass(10);
for (const id of ids) rooms[id].markRacing();
g2.finish(9, 5);
h.finishNow();
check("finished early: results for all", everyone((_, s) => s.phase === "results" && s.standings[0].id === "g2" && s.standings[0].finished));
h.setGrid("result");
h.raceAgain();
check("race again waits for everyone", phase("h") === "lobby" && h.getSnapshot().waiting);
g1.setReady(true);
g2.setReady(true);
check("the winner's at the front", phase("h") === "countdown" && grid().startsWith("g2"), grid());
h.backToLobby();
h.setGrid("reversed");
start();
check("or at the back", grid().endsWith("g2"), grid());
h.backToLobby();
h.setGrid("random");
start();
check("random has everyone once", ids.map((id) => rooms[id].slots.at(-1)).sort().join() === "0,1,2", grid());
h.backToLobby();

// Over minutes.
h.setRaceMinutes(5);
h.setLaps(10);
check("guests know how long", g1.getSnapshot().raceMinutes === 5 && g1.getSnapshot().laps === 10);
start();
check("a timed race", everyone((r, s) => s.phase === "countdown" && s.minutes === 5 && r.boardState().caption === "5 minute race"), g1.boardState());
pass(400);
for (const id of ids) rooms[id].markRacing();
h.finish(301, 20);
g1.finish(302, 21);
g2.finish(303, 20);
check("laps, then time", everyone((_, s) => s.phase === "results" && s.standings.map((x) => x.id).join() === "g1,h,g2"), g1.getSnapshot().standings);
h.backToLobby();

h.startPractice();
h.createEvent();
check("a race meeting ends it", everyone((_, s) => s.practice === null));
h.startPractice();
check("and has no ordinary practice", !h.getSnapshot().practice);

console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
