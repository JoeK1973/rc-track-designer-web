// How races end (lib/raceEnd.ts): a race over laps online with a host and
// guests wired together, one of them on a version from before the flag, and
// what a replay makes of it: node tools/raceEndCheck.mjs
// The Godot game's tools/race_end_test.gd goes through the same.
import { register } from "node:module";
register("./eventCrossLoader.mjs", import.meta.url);
const { OnlineRace } = await import("../components/drive/onlineRace.ts");
const { finishesRace, racePlace } = await import("../lib/raceEnd.ts");
const { replayPlaces } = await import("../components/drive/replay.ts");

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
const h = join("h");
const g1 = join("g1");
const g2 = join("g2");

const ids = ["h", "g1", "g2"];
const everyone = (f) => ids.every((id) => f(rooms[id], rooms[id].getSnapshot()));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const order = (id) => rooms[id].getSnapshot().standings.map((r) => [r.id, r.laps, r.finished]);
let done = {};
/** A frame for everyone, their packets passed on. */
const frame = () => {
  for (const id of ids) {
    const r = rooms[id];
    r.lastSent = -1e9;
    r.update(performance.now(), pose, done[id]);
    for (const to of ids)
      if (to !== id) {
        const now = { ...pose, ...r.selfRace, finishTime: r.finishTimes.get(id) ?? -1 };
        rooms[to].samples.set(id, { heard: performance.now(), latest: () => now, pose: () => now });
      }
  }
};
const pass = (seconds) => ids.forEach((id) => (rooms[id].startAtHost -= seconds * 1000));
/** A race of 10 laps, with the clock at so many seconds. */
const race = (at) => {
  h.backToLobby();
  h.setLaps(10);
  h.askToStart();
  g1.setReady(true);
  g2.setReady(true);
  for (const id of ids) {
    const r = rooms[id];
    r.samples.clear();
    done[id] = { laps: 0, lastCross: -1 };
    r.markRacing();
    r.startAtHost = performance.now() + r.clockOffset - at * 1000;
  }
};

check("the laps done", finishesRace(10, 100, 10, -1) && !finishesRace(9, 100, 10, -1));
check("a lap down, after the winner", finishesRace(9, 100.1, 10, 100) && !finishesRace(9, 99.9, 10, 100));
check("first there ahead, more laps ahead of that", racePlace(9, 101, true, 0) > racePlace(9, 102, true, 0) && racePlace(9, 101, true, 0) < racePlace(9, 99, false, 9.4) && racePlace(8, 95, false, 8.9) < racePlace(9, 101, true, 0));

const before = () => ({ h: { laps: 9, lastCross: 92 }, g1: { laps: 9, lastCross: 90 }, g2: { laps: 8, lastCross: 91 } });
// g1 wins; the host's on the same lap; g2 is a lap down.
race(105);
done = before();
frame();
check("nobody's told to finish before there's a winner", everyone((r) => r.flagAt < 0 && r.endLeft() < 0));
done.g1 = { laps: 10, lastCross: 100 };
g1.finish(100, 10);
frame();
check("the flag's out for everyone", everyone((r) => r.flagAt === 100 && Math.abs(r.endLeft() - 40) < 1), ids.map((id) => rooms[id].endLeft()));
check("the others are still racing", phase("h") === "racing" && h.stillRacing() === 2);
done.g2 = { laps: 9, lastCross: 101.5 };
g2.finish(101.5, 9);
frame();
check("a lap down, home before second place", same(order("h"), [["g1", 10, true], ["h", 9, false], ["g2", 9, true]]), order("h"));
check("but it goes on", everyone((_, s) => s.phase === "racing"));
done.g2 = { laps: 10, lastCross: 104 };
frame();
check("slowing-down laps don't count", order("h").find((r) => r[0] === "g2")[1] === 9, order("h"));
h.finish(103, 10);
check("over when the last is home: laps, then time", everyone((_, s) => s.phase === "results") && ids.every((id) => same(order(id), [["g1", 10, true], ["h", 10, true], ["g2", 9, true]])), ids.map(order));

// g2's version doesn't know the flag: it just goes on driving.
race(105);
done = before();
frame();
g1.finish(100, 10);
h.finish(100.5, 10);
frame();
check("an older version that hasn't crossed since is waited for", phase("h") === "racing");
done.g2 = { laps: 9, lastCross: 104 };
frame();
frame();
check("and has finished when it does", phase("h") === "results" && same(order("g1")[2], ["g2", 9, true]), order("g1"));

// Someone's parked.
race(105);
done = { ...before(), g2: { laps: 3, lastCross: 40 } };
frame();
g1.finish(100, 10);
h.finish(100.5, 10);
pass(39);
frame();
check("they have 45 seconds", phase("h") === "racing" && h.endLeft() > 0, h.endLeft());
pass(1.5);
frame();
check("then it's over without them", everyone((_, s) => s.phase === "results") && same(order("g1"), [["g1", 10, true], ["h", 10, true], ["g2", 3, false]]), order("g1"));

// The last one racing leaves.
race(105);
frame();
g1.finish(100, 10);
h.finish(100.5, 10);
check("still one to come", phase("h") === "racing");
h.connection.drop("g2");
check("over when they leave", phase("h") === "results");

// A replay: car 2 is a lap down when car 1 wins, and car 1 drives on after.
const lap = (t, car, laps, best) => ({ t, car, laps, cross: t, time: -1, best });
const rec = { laps: 3, minutes: 0, cars: [{}, {}], events: [lap(10, 0, 1, 10), lap(15, 1, 1, 15), lap(20, 0, 2, 10), lap(30, 0, 3, 10), lap(31, 1, 2, 15), lap(41, 0, 4, 10)] };
const at = (t) => replayPlaces(rec, t).map((p) => [p.index, p.laps, p.finished]);
check("a replay: still racing", same(at(30.5), [[0, 3, true], [1, 1, false]]), at(30.5));
check("both home, and it stays that way", same(at(50), [[0, 3, true], [1, 2, true]]), at(50));
console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
