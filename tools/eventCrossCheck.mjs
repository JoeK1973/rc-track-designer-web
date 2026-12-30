// The website's room code (components/drive/onlineRace.ts) against the Godot
// game's, for race events, with no network:
//   node tools/eventCrossCheck.mjs host <out.json>   runs a whole event with a
//       website host and two guests; writes what the host sent guest "g1"
//       and the host's final event (the game's event_room_test.gd replays it
//       into a Godot guest)
//   node tools/eventCrossCheck.mjs guest <log.json>  replays a Godot host's
//       messages into a website guest and checks it ends with the same event
import { register } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
register("./eventCrossLoader.mjs", import.meta.url);
const { OnlineRace } = await import("../components/drive/onlineRace.ts");
const RE = await import("../lib/online/raceEvent.ts");

let failures = 0;
const check = (what, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${ok ? "" : "   " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};

function fakeConnection(id, role) {
  const indices = new Map();
  return {
    role,
    code: "TEST01",
    peers: new Map(),
    sent: [],
    assignIndex(pid) {
      if (!indices.has(pid)) indices.set(pid, indices.size);
      return indices.get(pid);
    },
    setIndices(list) {
      for (const p of list) indices.set(p.id, p.index);
    },
    indexFor: (pid) => indices.get(pid),
    sendState() {},
    announce() {},
    sendControl(message, to) {
      const wire = JSON.stringify(message);
      for (const [pid, race] of this.peers) {
        if (to === undefined || to === pid) {
          if (pid === "g1") this.sent.push(JSON.parse(wire));
          race.handleControl(id, JSON.parse(wire));
        }
      }
    },
    close() {},
  };
}

const makeRace = (id, role) => new OnlineRace(fakeConnection(id, role), { id, name: "Name " + id, livery: "blaze" }, { name: "Test track", pieces: [] });

const mode = process.argv[2];
if (mode === "host") {
  const host = makeRace("h", "host");
  const guests = [makeRace("g1", "guest"), makeRace("g2", "guest")];
  for (const g of guests) {
    host.connection.peers.set(g.getSnapshot ? g.self?.id ?? "" : "", g);
  }
  host.connection.peers.clear();
  guests.forEach((g, i) => host.connection.peers.set(i === 0 ? "g1" : "g2", g));
  guests.forEach((g) => g.connection.peers.set("h", host));
  guests.forEach((g) => g.handleOpen("h"));
  let saves = 0;
  host.onEventSave = () => saves++;
  const starts = {};
  for (const [id, r] of [["h", host], ["g1", guests[0]], ["g2", guests[1]]]) r.onRaceStart = (slot, _at, _laps, minutes) => (starts[id] = [slot, minutes]);
  check("host sees 3 players", host.getSnapshot().players.length === 3);
  host.createEvent();
  host.setEventConfig({ rounds: 2, heatMinutes: 1, seeding: true, finalSize: 2, bumpUps: true, bumpCount: 1, aLegs: 2, aCountBest: 1 });
  host.eventStart();
  const skill = { h: 5, g1: 6, g2: 7 };
  const everyone = { h: host, g1: guests[0], g2: guests[1] };
  let guard = 0;
  while (host.getSnapshot().event.stage !== "done" && guard++ < 40) {
    if (host.getSnapshot().event.stage === "break") {
      host.eventStartFinals();
      continue;
    }
    const next = RE.nextRace(host.getSnapshot().event);
    host.startEventRace();
    check(`${RE.raceTitle(next)}: drivers race, others watch`, Object.keys(everyone).every((id) => (starts[id][0] >= 0) === next.drivers.includes(id)), starts);
    for (const id of next.drivers) everyone[id].finish(60 + 10 - skill[id], skill[id]);
    check(`${RE.raceTitle(next)}: results everywhere`, Object.values(everyone).every((r) => r.getSnapshot().phase === "results"));
    host.backToLobby();
  }
  const final = host.getSnapshot().event;
  check("event done", final.stage === "done");
  check("saved twice", saves === 2, saves);
  check("guests match the host", guests.every((g) => JSON.stringify(g.getSnapshot().event) === JSON.stringify(final)));
  check("overall g2, g1, h", JSON.stringify(RE.overall(final).map((r) => r.id)) === '["g2","g1","h"]', RE.overall(final));
  writeFileSync(process.argv[3], JSON.stringify({ messages: host.connection.sent, event: final }, null, 1));
} else if (mode === "guest") {
  const log = JSON.parse(readFileSync(process.argv[3], "utf8"));
  const g = makeRace("g1", "guest");
  let starts = 0;
  g.onRaceStart = () => starts++;
  for (const m of log.messages) g.handleControl("h", m);
  const ev = g.getSnapshot().event;
  check("website guest got the event", !!ev && ev.stage === "done", ev?.stage);
  const norm = (e) => JSON.stringify(e, Object.keys(e).sort()) && JSON.stringify(sortKeys(e));
  check("website guest's event matches the Godot host's", norm(ev) === norm(log.event));
  check("website guest was started for every race", starts === ev.races.length, [starts, ev.races.length]);
  check("overall from the website's rules", JSON.stringify(RE.overall(ev).map((r) => r.id)) === JSON.stringify(log.overall), [RE.overall(ev).map((r) => r.id), log.overall]);
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}
console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
