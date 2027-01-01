// What the host of an ordinary room can do (components/drive/onlineRace.ts):
// timed practice, the grid, races over minutes, restarting and finishing one,
// with a host and guests wired together: node tools/hostCheck.mjs
// The Godot game's tools/host_test.gd goes through the same.
import { register } from "node:module";
register("./eventCrossLoader.mjs", import.meta.url);
const { OnlineRace, DRIVES } = await import("../components/drive/onlineRace.ts");

const { outdoorName } = await import("../lib/online/outdoorRoom.ts");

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
    announce() {},
    sendControl(message, to) {
      for (const [p, race] of [...this.peers]) if (to === undefined || to === p) race.handleControl(id, JSON.parse(JSON.stringify(message)));
    },
    drop(p) {
      const race = this.peers.get(p);
      this.peers.delete(p);
      if (role === "guest") race.connection.peers.delete(id);
      (role === "host" ? rooms[id] : race).handleClose(role === "host" ? p : id);
      (role === "host" ? race : rooms[id]).handleClose("h");
    },
    close() {},
    // (the room's document: `saved`, or no connection)
    async changeTrack(track) {
      await null;
      if (!store.online) throw new Error("offline");
      store.saved = track;
    },
    async reload() {
      await null;
      return store.online ? { track: JSON.parse(JSON.stringify(store.saved)) } : null;
    },
  };
}
const rooms = {};
const store = { online: true, saved: {} };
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

// Another track.
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const moved = {};
for (const id of ids) rooms[id].onTrack = (t) => (moved[id] = [...(moved[id] ?? []), t.name]);
h.startPractice();
store.online = false;
check("no connection: it says so, and stays", (await h.changeTrack({ name: "Nowhere", pieces: [] })) !== "" && h.track.name === "Test" && h.getSnapshot().trackNo === 0 && !h.getSnapshot().changingTrack);
store.online = true;
h.askToStart();
const going = h.changeTrack({ name: "Second", pieces: [] });
h.askToStart();
h.startPractice();
check("nothing starts while it's changing", h.getSnapshot().changingTrack && !h.getSnapshot().waiting && phase("h") === "lobby");
await going;
await settle();
check("everyone's moved", ids.every((id) => moved[id]?.join() === "Second" && rooms[id].track.name === "Second") && everyone((_, s) => s.practice === null && s.players.every((p) => p.at === 1)), moved);
// (one of them slow to load)
h.players.get("g1").at = 0;
h.askToStart();
g1.setReady(true);
g2.setReady(true);
check("a race waits for whoever's loading", phase("h") === "lobby" && h.notReady().some((p) => p.id === "g1"), h.notReady());
h.players.get("g1").at = 1;
h.publishRoster();
g1.setReady(true);
g2.setReady(true);
check("then it starts", everyone((_, s) => s.phase === "countdown"), h.getSnapshot().players);
check("not during a race", h.cantChangeTrack() !== "" && (await h.changeTrack({ name: "Third", pieces: [] })) !== "");
h.backToLobby();
// (one after another: straight to the last)
void h.changeTrack({ name: "Third", pieces: [] }).then(() => h.changeTrack({ name: "Fourth", pieces: [] }));
await settle();
check("two changes at once end on the last", ids.every((id) => rooms[id].track.name === "Fourth") && everyone((_, s) => s.trackNo === 3 && s.players.every((p) => p.at === 3)), moved);
// Someone who joins afterwards has read the new track already.
const later = new OnlineRace(connection("g3", "guest"), { id: "g3", name: "Late", livery: "blaze" }, store.saved);
later.loadedTrack = JSON.stringify(store.saved);
later.onTrack = () => (moved.g3 = true);
h.connection.peers.set("g3", later);
later.connection.peers.set("h", h);
rooms.g3 = later;
later.handleOpen("h");
await settle();
check("a late one isn't moved twice", !moved.g3 && h.players.get("g3").at === 3, h.getSnapshot().players);
h.handleControl("g3", { t: "hello", name: "Olga", livery: "blaze", ready: false, drives: DRIVES });
check("an older version can't follow", h.cantChangeTrack().includes("Olga"), h.cantChangeTrack());
h.connection.drop("g3");
check("so not with them here", h.cantChangeTrack() === "", h.cantChangeTrack());

// Cars that drive differently can't share a room: an older guest, then an older host.
for (const hello of [{}, { drives: DRIVES - 1 }, { drives: DRIVES + 1 }]) {
  const other = join("g4");
  const let_in = h.players.has("g4");
  h.handleControl("g4", { t: "hello", name: "Otto", livery: "blaze", ready: false, ...hello });
  await new Promise((done) => setTimeout(done, 400));
  check(`another version of the cars isn't let in ${JSON.stringify(hello)}`, let_in && !h.players.has("g4") && h.getSnapshot().message.includes("Otto couldn't join") && other.getSnapshot().message.includes("latest version"), other.getSnapshot().message);
}
const same = join("g5");
check("the same one is", h.players.has("g5") && same.players.has("h"));
same.handleControl("h", { t: "roster", players: [], laps: 5 });
check("and we leave a host with another version", !h.players.has("g5") && !same.getSnapshot().connected && same.getSnapshot().message.includes("latest version"), same.getSnapshot().message);

// Rooms on outdoor tracks, which only the game has.
const outdoors = { name: "Colchester: Friday night", outdoor: { track: "cmcc", version: "x", layout: { name: "Friday night", barriers: [] } }, pieces: null };
check("an indoor room isn't an outdoor one", outdoorName({ name: "Test", pieces: [] }) === null && outdoorName(null) === null && outdoorName({ name: "Test", outdoor: null, pieces: [] }) === null);
check("an outdoor one says where it is", outdoorName(outdoors) === "Colchester: Friday night", outdoorName(outdoors));
const before = store.saved;
store.saved = outdoors;
g1.handleControl("h", { t: "track", n: 99 });
await settle();
check("a room that's gone outdoors isn't followed", g1.getSnapshot().message.includes("Colchester: Friday night") && g1.track.name === "Fourth" && !moved.g1.includes("Colchester: Friday night"), g1.getSnapshot().message);
store.saved = before;
g2.handleControl("h", { t: "removed", why: "Outdoors: get the game." });
g2.handleClose("h");
check("taken out, with the reason", g2.getSnapshot().message === "Outdoors: get the game.", g2.getSnapshot().message);
g2.handleOpen("h");

// Coming in during a race, and during a meeting.
h.backToLobby();
h.players.get("g2").at = 3;
start();
pass(10);
h.markRacing();
const comes = (id) => {
  const r = join(id);
  return new Promise((done) => setTimeout(() => done(r), 20));
};
const during = await comes("g4");
check("someone joining during a race watches it", during.getSnapshot().phase === "countdown" && during.slots.join() === "-1" && !during.isRacing("g4") && !h.isRacing("g4"), during.getSnapshot());
check("on the race's own clock", Math.abs(during.startAtLocal - h.startMessage.startAt) < 50, [during.startAtLocal, h.startMessage.startAt]);
check("nobody else's race is touched", phase("h") === "racing" && h.getSnapshot().drivers.length === 3);
check("the list hears of it", h.listing().state === "racing" && h.listing().players === 4, h.listing());
h.backToLobby();
h.setPassword("  carpet ");
check("the host can set a password", h.connection.password === "carpet" && h.getSnapshot().password === "carpet");
g1.setPassword("mine");
check("a guest can't", !g1.connection.password);
h.removePlayer("g4");
await new Promise((done) => setTimeout(done, 400));
h.createEvent();
h.setEventConfig({ rounds: 2 });
h.eventStart();
let told = "";
h.onLateDriver = (name) => (told = name);
const newcomer = await comes("g5");
check("the host hears of someone coming in during a meeting", told === "Name g5" && newcomer.getSnapshot().event !== null, told);
const free = h.eventPlaces("g5");
check("and where they can go", free.length === 2 && free[0].title === "Heat 1", free);
h.eventPlace("g5", free[0]);
check("they're in it, for everyone", ["h", "g1", "g5"].every((id) => rooms[id].getSnapshot().event.races[0].drivers.includes("g5")));
h.removePlayer("g5");
await new Promise((done) => setTimeout(done, 400));
h.endEvent();

h.startPractice();
h.createEvent();
check("a race meeting ends it", everyone((_, s) => s.practice === null));
h.startPractice();
check("and has no ordinary practice", !h.getSnapshot().practice);

console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
