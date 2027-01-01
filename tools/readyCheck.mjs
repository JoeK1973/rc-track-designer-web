// Races waiting for drivers who aren't ready (components/drive/onlineRace.ts),
// with a host and two guests wired together: node tools/readyCheck.mjs
// The Godot game's tools/ready_test.gd goes through the same.
import { register } from "node:module";
register("./eventCrossLoader.mjs", import.meta.url);
const { OnlineRace, DRIVES } = await import("../components/drive/onlineRace.ts");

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

const h = join("h");
join("g1");
join("g2");
check("nobody's ready to begin with", h.notReady().length === 3);
rooms.g1.setReady(true);
check("everyone sees who's ready", ["h", "g1", "g2"].every((s) => ready(s, "g1") === true && ready(s, "g2") === false));
h.askToStart();
check("the host is ready by asking, but it waits", ready("g2", "h") === true && phase("h") === "lobby" && rooms.g1.getSnapshot().waiting);
check("everyone's told who for", rooms.g1.waitText() === "Name g2 isn't ready", rooms.g1.waitText());
rooms.g2.setReady(true);
check("it starts when the last one is", ["h", "g1", "g2"].every((id) => phase(id) === "countdown") && !rooms.g1.getSnapshot().waiting);
check("with everyone in it", JSON.stringify([h.slots, rooms.g1.slots, rooms.g2.slots]) === "[[0],[1],[2]]");
check("and they're asked again next time", ["h", "g1", "g2"].every((s) => ready(s, "g1") === false));
rooms.g1.setReady(true);
check("not during a race", ready("h", "g1") === false);
h.backToLobby();

h.askToStart();
rooms.g1.setReady(true);
h.leaveOut("g2");
check("the host can race without one", phase("h") === "countdown" && rooms.g2.slots.at(-1) === -1 && rooms.g1.slots.at(-1) === 1, [phase("h"), rooms.g2.slots]);
h.backToLobby();
h.askToStart();
h.stopWaiting();
rooms.g1.setReady(true);
rooms.g2.setReady(true);
check("the host can change their mind", phase("h") === "lobby");
h.askToStart();
check("everyone ready: straight away", phase("h") === "countdown");
h.backToLobby();

h.createEvent();
check("no one to wait for while it's set up", h.dueDrivers().length === 0 && !rooms.g1.asksReady());
h.setEventConfig({ rounds: 1, heatMinutes: 1, finalSize: 6 });
h.eventStart();
check("the heat's drivers are asked", h.dueDrivers().length === 3 && rooms.g1.asksReady() && !rooms.g1.selfReady);
rooms.g1.setReady(true);
h.nextAt = performance.now() + 29000;
tick();
let s = rooms.g2.getSnapshot();
check("its countdown is held", phase("h") === "lobby" && s.waiting && s.nextHeld === 30000 && s.nextAt === 0, s);
check("and the boards say so", h.boardState().caption === "Name h and Name g2 aren't ready", h.boardState().caption);
h.eventHold(false);
check("carrying on isn't a way round it", h.getSnapshot().nextHeld === 30000);
h.setReady(true);
h.leaveOut("g2");
s = rooms.g2.getSnapshot();
check("it goes on without them", s.phase === "countdown" && s.drivers.length === 2 && rooms.g2.slots.at(-1) === -1, s);
check("they're still in the event", s.event.entries.length === 3);
rooms.h.finish(61, 5);
rooms.g1.finish(62, 5);
check("the break", h.getSnapshot().event.stage === "break");
h.eventStartFinals();
h.eventSkip();
check("starting early waits too", phase("h") !== "countdown" && h.getSnapshot().waiting && ready("g1", "h") === true);
rooms.g1.setReady(true);
h.removePlayer("g2");
await new Promise((done) => setTimeout(done, 400));
check("taking one out of the room", h.getSnapshot().players.length === 2 && phase("h") === "countdown", phase("h"));
check("they're told", rooms.g2.getSnapshot().message === "The host took you out of the room.", rooms.g2.getSnapshot().message);
h.backToLobby();
h.endEvent();

// A driver whose version can't say isn't waited for.
const old = join("g3");
old.connection.peers.get("h").handleControl("g3", { t: "hello", name: "Old", livery: "blaze", drives: DRIVES });
check("an older version: not asked, not waited for", h.getSnapshot().players.find((p) => p.id === "g3").ready === null && !old.asksReady() && !h.notReady().some((p) => p.id === "g3"));

console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
