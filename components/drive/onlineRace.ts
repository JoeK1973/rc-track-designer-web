// An online race in a private room: who's in it, everyone's car (smoothed
// from their state packets), the shared race clock, and the lobby -> countdown
// -> race -> results flow. The connection itself is lib/online/room.ts.
//
// Races are a number of laps, or timed ("minutes": when the time is up each
// driver finishes the lap they're on; the result is laps plus time). A race
// can be for some of the room only ("drivers"); the others watch. On top of
// that the host can run a race event (heats, qualifying, finals: see
// lib/online/raceEvent.ts), sent to everyone as { t: "event" }. The Godot game
// speaks the same messages (scripts/online/online_race.gd).

import { RoomConnection, type LinkStatus, type RoomTrack } from "@/lib/online/room";
import * as RE from "@/lib/online/raceEvent";
import { LIVERIES, type LiveryId } from "./carModel";

export type Player = { id: string; name: string; livery: LiveryId; index: number };
export type Phase = "lobby" | "countdown" | "racing" | "results";
export type Standing = {
  id: string;
  name: string;
  laps: number;
  finished: boolean;
  /** Race time of the finish (s), when finished. */
  time: number | null;
  self: boolean;
};

export type OnlineSnapshot = {
  code: string;
  role: "host" | "guest";
  connected: boolean;
  players: Player[];
  phase: Phase;
  laps: number;
  /** The race's length when timed (0: a number of laps). */
  minutes: number;
  /** Who's racing (empty: everyone). */
  drivers: string[];
  raceTitle: string;
  /** The race event, or null. */
  event: RE.RaceEvent | null;
  /** Local time (performance.now()) the event's comfort break ends (0: none). */
  breakEndsAt: number;
  standings: Standing[];
  message: string;
  /** Connection progress per link (guest: the host; host: each guest). */
  links: Array<{ id: string; name: string; status: LinkStatus }>;
};

export type CarPose = {
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
  yawRate: number;
  steer: number;
  wheelSpin: number;
  /** Height of the centre of mass (m), roll (+ leaning right) and pitch (+ nose up). */
  z: number;
  roll: number;
  pitch: number;
};

type Sample = CarPose & { at: number; laps: number; lastCross: number; finishTime: number };

const LIVERY_IDS = Object.keys(LIVERIES) as LiveryId[];
const SEND_INTERVAL_MS = 1000 / 30;
/** Remote cars are drawn this far in the past, so there is always a packet either side to blend between. */
const INTERPOLATION_DELAY_MS = 100;
const COUNTDOWN_MS = 4000;
/** After the first car finishes, the others have this long. */
const FINISH_WINDOW_MS = 45000;
/** A timed race: once the time is up, drivers have this long to finish their lap. */
const TIMED_FINISH_WINDOW_MS = 40000;
/** Rolling starts: the gap between cars leaving the queue, and time allowed for the last one to reach the line. */
const RELEASE_MS = 1000;
const ROLL_IN_MS = 15000;
const PACKET_FLOATS = 14;

export class OnlineRace {
  readonly connection: RoomConnection;
  private players = new Map<string, Player>();
  private samples = new Map<string, Sample[]>();
  private listeners = new Set<() => void>();
  private snapshot: OnlineSnapshot;
  private lastSent = 0;
  /** Host clock minus local clock (ms), from pings with the smallest round trip. */
  private clockOffset = 0;
  private bestRtt = Infinity;
  private lastPing = 0;
  private startAtHost = 0;
  private finishTimes = new Map<string, number>();
  /** Timed races: laps at the finish. */
  private finishLaps = new Map<string, number>();
  /** Timed races: everyone's laps plus time, from the host. */
  private results: RE.RaceResult[] = [];
  private firstFinishAt = 0;
  /** The current race is the event's next race (host). */
  private eventRace = false;
  /** The race event (host: the one being run; guest: the host's latest). The snapshot holds a copy. */
  private eventState: RE.RaceEvent | null = null;
  private breakEndsAt = 0;
  /**
   * The current race starts as qualifying does: cars leave a queue one a second
   * (in grid order) and each car's run is timed from its own first crossing.
   * Otherwise a grid start, timed from the start signal.
   */
  rolling = false;
  /** Cars in the current race. */
  gridSize = 0;

  /** Called when the host starts a race: grid slot (-1: watching), local start time (ms since page load), laps (0 when timed), minutes (0 for laps). */
  onRaceStart: (slot: number, startAtLocal: number, laps: number, minutes: number) => void = () => undefined;
  onLobby: () => void = () => undefined;
  /** Host: the event reached a point worth saving (after qualifying, at the end). */
  onEventSave: (event: RE.RaceEvent) => void = () => undefined;

  constructor(
    connection: RoomConnection,
    private self: { id: string; name: string; livery: LiveryId },
    readonly track: RoomTrack
  ) {
    this.connection = connection;
    this.snapshot = {
      code: connection.code,
      role: connection.role,
      connected: connection.role === "host",
      players: [],
      phase: "lobby",
      laps: 5,
      minutes: 0,
      drivers: [],
      raceTitle: "",
      event: null,
      breakEndsAt: 0,
      standings: [],
      message: "",
      links: [],
    };
    if (connection.role === "host") {
      this.players.set(self.id, { ...self, index: connection.assignIndex(self.id) });
      this.publishRoster();
    }
  }

  // --- React side -----------------------------------------------------------------

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  private emit(patch: Partial<OnlineSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, players: [...this.players.values()].sort((a, b) => a.index - b.index) };
    this.listeners.forEach((listener) => listener());
  }

  setLaps(laps: number) {
    if (this.connection.role === "host") this.emit({ laps });
  }

  setLivery(livery: LiveryId) {
    this.self.livery = livery;
    const me = this.players.get(this.self.id);
    if (me) me.livery = livery;
  }

  // --- connection events ---------------------------------------------------------

  handleOpen(peerId: string) {
    if (this.connection.role === "guest") {
      this.emit({ connected: true, message: "" });
      this.connection.sendControl({ t: "hello", name: this.self.name, livery: this.self.livery });
      this.ping();
    }
    void peerId;
  }

  handleClose(peerId: string) {
    if (this.connection.role === "guest") {
      this.emit({ connected: false, message: "The host has left the room." });
      return;
    }
    this.players.delete(peerId);
    this.samples.delete(peerId);
    this.publishRoster();
    const ev = this.eventState;
    if (ev) {
      if (ev.stage === "setup") this.syncEntries();
      else if (!(this.eventRace && (this.snapshot.phase === "countdown" || this.snapshot.phase === "racing"))) RE.removeDriver(ev, peerId);
      this.publishEvent();
    }
    if (this.snapshot.phase === "racing" && (this.finishTimes.size > 0 || this.snapshot.minutes > 0)) {
      const everyone = this.racers().every((pid) => this.finishTimes.has(pid));
      if (everyone) this.publishResults();
    }
  }

  handleError(message: string) {
    this.emit({ message });
  }

  private linkInfo = new Map<string, { name: string; status: LinkStatus }>();

  handleStatus(peerId: string, status: LinkStatus, name?: string) {
    const previous = this.linkInfo.get(peerId);
    const label = name ?? previous?.name ?? (this.connection.role === "guest" ? "Host" : "A driver");
    this.linkInfo.set(peerId, { name: label, status });
    const patch: Partial<OnlineSnapshot> = {
      links: [...this.linkInfo].map(([id, info]) => ({ id, ...info })),
    };
    if (status === "connected" && this.snapshot.message.startsWith("Couldn't")) patch.message = "";
    this.emit(patch);
  }

  handleControl(fromId: string, raw: unknown) {
    if (!raw || typeof raw !== "object") return;
    const message = raw as Record<string, unknown>;
    const host = this.connection.role === "host";
    switch (message.t) {
      case "hello":
        if (!host) return;
        this.players.set(fromId, {
          id: fromId,
          name: String(message.name ?? "Driver").slice(0, 24),
          livery: LIVERY_IDS.includes(message.livery as LiveryId) ? (message.livery as LiveryId) : "blaze",
          index: this.connection.assignIndex(fromId),
        });
        this.publishRoster();
        if (this.eventState) {
          this.syncEntries();
          this.publishEvent();
        }
        // Someone joining mid-race watches from the lobby until the next one.
        break;
      case "roster": {
        if (host) return;
        const list = (message.players as Player[]) ?? [];
        this.players.clear();
        for (const p of list) this.players.set(p.id, p);
        this.connection.setIndices(list.map((p) => ({ id: p.id, index: p.index })));
        this.emit({ laps: Number(message.laps) || this.snapshot.laps });
        break;
      }
      case "ping":
        if (host) this.connection.sendControl({ t: "pong", t0: message.t0, host: performance.now() }, fromId);
        break;
      case "pong": {
        const now = performance.now();
        const t0 = Number(message.t0);
        const rtt = now - t0;
        if (rtt < this.bestRtt * 1.2 || now - this.lastPing > 10000) {
          this.bestRtt = Math.min(this.bestRtt, rtt);
          this.clockOffset = Number(message.host) - (t0 + rtt / 2);
        }
        break;
      }
      case "start":
        if (host) return;
        this.beginRace(
          Number(message.startAt),
          Number(message.laps),
          Array.isArray(message.grid) ? (message.grid as string[]).map(String) : [],
          Number(message.minutes) || 0,
          Array.isArray(message.drivers) ? (message.drivers as string[]).map(String) : [],
          typeof message.title === "string" ? message.title : "",
          message.rolling === true
        );
        break;
      case "finish":
        if (!host) return;
        this.recordFinish(fromId, Number(message.time), message.laps === undefined ? -1 : Number(message.laps));
        break;
      case "results":
        if (host) return;
        for (const [id, time] of Object.entries((message.times as Record<string, number>) ?? {})) {
          this.finishTimes.set(id, time);
        }
        this.results = Array.isArray(message.results)
          ? (message.results as RE.RaceResult[]).map((r) => ({ id: String(r.id), laps: Number(r.laps) || 0, time: Number(r.time) || 0 }))
          : [];
        this.emit({ phase: "results", standings: this.computeStandings("results") });
        break;
      case "event": {
        if (host) return;
        const left = Number(message.breakLeft);
        this.eventState = message.event && typeof message.event === "object" ? (message.event as RE.RaceEvent) : null;
        this.breakEndsAt = left > 0 ? performance.now() + left : 0;
        this.emit({ event: this.eventState, breakEndsAt: this.breakEndsAt });
        break;
      }
      case "lobby":
        if (host) return;
        this.toLobby();
        break;
    }
  }

  handleState(fromId: string, packet: ArrayBuffer) {
    if (packet.byteLength < 4 + PACKET_FLOATS * 4) return;
    const header = new Uint8Array(packet, 0, 4);
    const f = new Float32Array(packet, 4, PACKET_FLOATS);
    const sample: Sample = {
      at: performance.now(),
      x: f[0],
      y: f[1],
      heading: f[2],
      vx: f[3],
      vy: f[4],
      yawRate: f[5],
      steer: f[6],
      wheelSpin: f[7],
      laps: f[8],
      lastCross: f[9],
      finishTime: f[10],
      z: f[11],
      roll: f[12],
      pitch: f[13],
    };
    if (!Object.values(sample).every(Number.isFinite)) return;
    const player = this.players.get(fromId);
    const livery = LIVERY_IDS[header[1]];
    if (player && livery && player.livery !== livery) player.livery = livery;
    const list = this.samples.get(fromId) ?? [];
    list.push(sample);
    while (list.length > 12) list.shift();
    this.samples.set(fromId, list);
  }

  // --- host actions --------------------------------------------------------------

  private publishRoster() {
    const players = [...this.players.values()];
    this.connection.sendControl({ t: "roster", players, laps: this.snapshot.laps });
    this.emit({});
  }

  startRace() {
    if (this.connection.role !== "host") return;
    const grid = [...this.players.values()].sort((a, b) => a.index - b.index).map((p) => p.id);
    const startAt = performance.now() + COUNTDOWN_MS;
    this.eventRace = false;
    this.connection.sendControl({ t: "start", startAt, laps: this.snapshot.laps, grid });
    this.beginRace(startAt, this.snapshot.laps, grid);
  }

  /** Host: runs the event's next race (its drivers race, the rest watch). */
  startEventRace() {
    const ev = this.eventState;
    if (this.connection.role !== "host" || !ev || this.snapshot.phase === "countdown" || this.snapshot.phase === "racing") return;
    const next = RE.nextRace(ev);
    if (!next) return;
    const grid = next.drivers.filter((id) => this.players.has(id));
    if (grid.length === 0) {
      // Nobody in this race is still here: it counts as run.
      RE.record(ev, []);
      this.afterEventRace();
      return;
    }
    const startAt = performance.now() + COUNTDOWN_MS;
    const title = RE.raceTitle(next);
    this.eventRace = true;
    // Seeding and qualifying are run as at a club meeting: one car at a time.
    const rolling = next.kind === "seed" || next.kind === "qual";
    this.connection.sendControl({ t: "start", startAt, laps: 0, grid, drivers: grid, minutes: next.minutes, title, rolling });
    this.beginRace(startAt, 0, grid, next.minutes, grid, title, rolling);
  }

  backToLobby() {
    if (this.connection.role !== "host") return;
    this.connection.sendControl({ t: "lobby" });
    this.toLobby();
  }

  private toLobby() {
    this.finishTimes.clear();
    this.finishLaps.clear();
    this.results = [];
    this.firstFinishAt = 0;
    this.rolling = false;
    this.emit({ phase: "lobby", standings: [], minutes: 0, drivers: [], raceTitle: "" });
    this.onLobby();
  }

  private beginRace(startAtHost: number, laps: number, grid: string[], minutes = 0, drivers: string[] = [], title = "", rolling = false) {
    this.startAtHost = startAtHost;
    this.rolling = rolling && minutes > 0;
    this.gridSize = grid.length;
    this.finishTimes.clear();
    this.finishLaps.clear();
    this.results = [];
    this.firstFinishAt = 0;
    let slot = grid.indexOf(this.self.id);
    if (slot < 0 && drivers.length === 0) slot = 0;
    this.emit({ phase: "countdown", laps: laps > 0 ? laps : this.snapshot.laps, minutes, drivers, raceTitle: title, standings: [] });
    this.onRaceStart(slot, startAtHost - this.clockOffset, laps, minutes);
  }

  /** Is this player in the current race (not watching)? */
  isRacing(id: string) {
    return this.snapshot.drivers.length === 0 || this.snapshot.drivers.includes(id);
  }

  /** Who's racing and still in the room. */
  private racers() {
    return [...this.players.keys()].filter((id) => this.isRacing(id));
  }

  private recordFinish(id: string, time: number, laps = -1) {
    if (!Number.isFinite(time) || this.finishTimes.has(id) || !this.isRacing(id)) return;
    this.finishTimes.set(id, time);
    if (laps >= 0) this.finishLaps.set(id, laps);
    if (!this.firstFinishAt) this.firstFinishAt = performance.now();
    if (this.connection.role === "host") {
      const everyone = this.racers().every((pid) => this.finishTimes.has(pid));
      if (everyone) this.publishResults();
    }
  }

  private publishResults() {
    if (this.snapshot.phase === "results") return;
    const times = Object.fromEntries(this.finishTimes);
    const message: Record<string, unknown> = { t: "results", times };
    if (this.snapshot.minutes > 0) {
      this.results = this.timedResults();
      message.results = this.results;
    }
    if (this.snapshot.raceTitle) message.title = this.snapshot.raceTitle;
    this.connection.sendControl(message);
    this.emit({ phase: "results", standings: this.computeStandings("results") });
    const ev = this.eventState;
    if (this.eventRace && ev) {
      this.eventRace = false;
      RE.record(ev, this.results);
      this.afterEventRace();
    }
  }

  /** Laps plus time for everyone in a timed race: their finish, or the last line crossing their car reported. */
  private timedResults(): RE.RaceResult[] {
    const ids = this.snapshot.drivers.length ? this.snapshot.drivers : [...this.players.keys()];
    const out = ids.map((id) => {
      const time = this.finishTimes.get(id);
      if (time !== undefined) return { id, laps: this.finishLaps.get(id) ?? 0, time };
      const latest = id === this.self.id ? null : this.samples.get(id)?.at(-1);
      let laps = id === this.self.id ? this.selfRace.laps : latest?.laps ?? 0;
      let cross = id === this.self.id ? this.selfRace.lastCross : latest?.lastCross ?? -1;
      if (laps <= 0 || cross < 0) {
        laps = 0;
        cross = 0;
      }
      return { id, laps: Math.trunc(laps), time: Math.round(cross * 1000) / 1000 };
    });
    return out.sort((a, b) => (RE.better(a, b) ? -1 : RE.better(b, a) ? 1 : 0));
  }

  // --- the local car -------------------------------------------------------------

  /** Local time (ms) the race started / starts. */
  get startAtLocal() {
    return this.startAtHost - this.clockOffset;
  }

  markRacing() {
    if (this.snapshot.phase === "countdown") this.emit({ phase: "racing" });
  }

  /** This player crossed the line for the last lap (and, in a timed race, the laps done). */
  finish(time: number, laps = -1) {
    if (this.finishTimes.has(this.self.id)) return;
    if (this.connection.role === "host") this.recordFinish(this.self.id, time, laps);
    else {
      this.finishTimes.set(this.self.id, time);
      if (laps >= 0) {
        this.finishLaps.set(this.self.id, laps);
        this.connection.sendControl({ t: "finish", time, laps });
      } else this.connection.sendControl({ t: "finish", time });
    }
  }

  private ping() {
    this.lastPing = performance.now();
    this.connection.sendControl({ t: "ping", t0: performance.now() });
  }

  /** Every frame: send this car's state (30 a second), keep the clock synced, update standings. */
  update(now: number, pose: CarPose, race: { laps: number; lastCross: number }) {
    if (this.connection.role === "guest" && this.snapshot.connected && now - this.lastPing > 2000) this.ping();
    if (now - this.lastSent >= SEND_INTERVAL_MS) {
      this.lastSent = now;
      const buffer = new ArrayBuffer(4 + PACKET_FLOATS * 4);
      const header = new Uint8Array(buffer, 0, 4);
      header[0] = this.connection.indexFor(this.self.id) ?? 0;
      header[1] = Math.max(0, LIVERY_IDS.indexOf(this.self.livery));
      new Float32Array(buffer, 4, PACKET_FLOATS).set([
        pose.x,
        pose.y,
        pose.heading,
        pose.vx,
        pose.vy,
        pose.yawRate,
        pose.steer,
        pose.wheelSpin,
        race.laps,
        race.lastCross,
        this.finishTimes.get(this.self.id) ?? -1,
        pose.z,
        pose.roll,
        pose.pitch,
      ]);
      this.connection.sendState(buffer);
      this.selfRace = race;
      if (this.snapshot.phase === "racing" || this.snapshot.phase === "countdown") {
        const standings = this.computeStandings();
        const key = JSON.stringify(standings);
        if (key !== this.standingsKey) {
          this.standingsKey = key;
          this.emit({ standings });
        }
      }
    }
    // Host: close the results once everyone's in, or a while after the winner
    // (a timed race: a while after the time is up).
    if (this.connection.role === "host" && this.snapshot.phase === "racing") {
      if (this.snapshot.minutes > 0) {
        const rollAllowance = this.rolling ? Math.max(0, this.gridSize - 1) * RELEASE_MS + ROLL_IN_MS : 0;
        if (now - this.startAtLocal > this.snapshot.minutes * 60000 + TIMED_FINISH_WINDOW_MS + rollAllowance) this.publishResults();
      } else if (this.firstFinishAt && now - this.firstFinishAt > FINISH_WINDOW_MS) this.publishResults();
    }
    // Host: the comfort break runs out.
    const ev = this.eventState;
    if (this.connection.role === "host" && ev?.stage === "break" && this.breakEndsAt && now >= this.breakEndsAt) {
      this.eventStartFinals();
    }
  }

  private selfRace = { laps: 0, lastCross: -1 };
  private standingsKey = "";

  private computeStandings(phase: Phase = this.snapshot.phase): Standing[] {
    if (phase === "results" && this.results.length) {
      return this.results.map((r) => ({
        id: r.id,
        name: this.players.get(r.id)?.name ?? (this.eventState ? RE.entryName(this.eventState, r.id) : "Driver"),
        laps: r.laps,
        finished: true,
        time: r.time,
        self: r.id === this.self.id,
      }));
    }
    const rows: Array<Standing & { lastCross: number }> = [];
    for (const player of this.players.values()) {
      if (!this.isRacing(player.id)) continue;
      const self = player.id === this.self.id;
      const latest = self ? null : this.samples.get(player.id)?.at(-1);
      const laps = self ? this.selfRace.laps : latest?.laps ?? 0;
      const lastCross = self ? this.selfRace.lastCross : latest?.lastCross ?? -1;
      const remoteFinish = latest && latest.finishTime >= 0 ? latest.finishTime : null;
      const time = this.finishTimes.get(player.id) ?? remoteFinish;
      rows.push({ id: player.id, name: player.name, laps, finished: time !== null && time !== undefined, time: time ?? null, self, lastCross });
    }
    if (this.snapshot.minutes > 0) {
      // Timed: laps, then who got there first.
      for (const row of rows) {
        if (row.finished) {
          row.laps = this.finishLaps.get(row.id) ?? row.laps;
          row.lastCross = row.time ?? row.lastCross;
        }
      }
      rows.sort(
        (a, b) => b.laps - a.laps || (a.lastCross < 0 ? Infinity : a.lastCross) - (b.lastCross < 0 ? Infinity : b.lastCross)
      );
    } else rows.sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return (a.time ?? 0) - (b.time ?? 0);
      if (a.laps !== b.laps) return b.laps - a.laps;
      return (a.lastCross < 0 ? Infinity : a.lastCross) - (b.lastCross < 0 ? Infinity : b.lastCross);
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      laps: row.laps,
      finished: row.finished,
      time: row.time,
      self: row.self,
    }));
  }

  // --- race event (host) ----------------------------------------------------------

  /** Starts setting up an event with everyone in the room. */
  createEvent() {
    if (this.connection.role !== "host" || this.eventState) return;
    const ev = RE.newEvent([...this.players.values()].sort((a, b) => a.index - b.index).map((p) => ({ id: p.id, name: p.name })));
    ev.id = newEventId();
    ev.trackName = this.track.name ?? "";
    this.eventState = ev;
    this.publishEvent();
  }

  setEventConfig(config: Partial<RE.EventConfig>) {
    const ev = this.eventState;
    if (this.connection.role !== "host" || !ev || ev.stage !== "setup") return;
    ev.config = RE.cleanConfig({ ...ev.config, ...config });
    this.publishEvent();
  }

  eventAllocateRandom() {
    const ev = this.eventState;
    if (this.connection.role === "host" && ev && RE.canEditHeats(ev)) {
      RE.allocateRandom(ev);
      this.publishEvent();
    }
  }

  eventMove(id: string, heat: number) {
    const ev = this.eventState;
    if (this.connection.role === "host" && ev && RE.moveDriver(ev, id, heat)) this.publishEvent();
  }

  eventStart() {
    const ev = this.eventState;
    if (this.connection.role !== "host" || !ev || ev.stage !== "setup") return;
    RE.startEvent(ev);
    this.publishEvent();
  }

  /** The comfort break is over (or the host starts the finals early). */
  eventStartFinals() {
    const ev = this.eventState;
    if (this.connection.role !== "host" || !ev || ev.stage !== "break") return;
    this.breakEndsAt = 0;
    RE.startFinals(ev);
    this.publishEvent();
  }

  endEvent() {
    if (this.connection.role !== "host" || !this.eventState) return;
    this.eventState = null;
    this.breakEndsAt = 0;
    this.connection.sendControl({ t: "event", event: null });
    this.emit({ event: null, breakEndsAt: 0 });
  }

  private afterEventRace() {
    const ev = this.eventState;
    if (!ev) return;
    if (ev.stage === "break") {
      if (ev.config.breakOn) this.breakEndsAt = performance.now() + ev.config.breakMinutes * 60000;
      this.onEventSave(ev);
    } else if (ev.stage === "done") this.onEventSave(ev);
    this.publishEvent();
  }

  /** In setup the entries follow who's in the room. */
  private syncEntries() {
    const ev = this.eventState;
    if (!ev || ev.stage !== "setup") return;
    for (const e of [...ev.entries]) if (!this.players.has(e.id)) RE.removeDriver(ev, e.id);
    for (const p of [...this.players.values()].sort((a, b) => a.index - b.index)) {
      if (ev.entries.some((e) => e.id === p.id)) continue;
      ev.entries.push({ id: p.id, name: p.name });
      const heat = ev.heats.find((h) => h.length < RE.MAX_HEAT);
      if (heat) heat.push(p.id);
      else ev.heats.push([p.id]);
    }
  }

  private publishEvent() {
    const ev = this.eventState;
    const message: Record<string, unknown> = { t: "event", event: ev };
    if (this.breakEndsAt) message.breakLeft = Math.max(0, this.breakEndsAt - performance.now());
    this.connection.sendControl(message);
    // A copy, so the page sees each change.
    this.emit({ event: ev ? (JSON.parse(JSON.stringify(ev)) as RE.RaceEvent) : null, breakEndsAt: this.breakEndsAt });
  }

  // --- remote cars -----------------------------------------------------------------

  /** Each other player's car, as it should be drawn now. */
  remoteCars(now: number): Array<{ id: string; name: string; livery: LiveryId; pose: CarPose }> {
    const out: Array<{ id: string; name: string; livery: LiveryId; pose: CarPose }> = [];
    const renderAt = now - INTERPOLATION_DELAY_MS;
    const racing = this.snapshot.phase === "countdown" || this.snapshot.phase === "racing";
    for (const [id, list] of this.samples) {
      const player = this.players.get(id);
      if (racing && !this.isRacing(id)) continue; // watching this race
      if (!player || list.length === 0 || now - list[list.length - 1].at > 3000) continue;
      let pose: CarPose;
      const after = list.findIndex((s) => s.at >= renderAt);
      if (after > 0) {
        const a = list[after - 1];
        const b = list[after];
        const t = (renderAt - a.at) / Math.max(1, b.at - a.at);
        let dh = b.heading - a.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        pose = {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          heading: a.heading + dh * t,
          vx: a.vx + (b.vx - a.vx) * t,
          vy: a.vy + (b.vy - a.vy) * t,
          yawRate: b.yawRate,
          steer: a.steer + (b.steer - a.steer) * t,
          wheelSpin: a.wheelSpin + (b.wheelSpin - a.wheelSpin) * t,
          z: a.z + (b.z - a.z) * t,
          roll: a.roll + Math.atan2(Math.sin(b.roll - a.roll), Math.cos(b.roll - a.roll)) * t,
          pitch: a.pitch + (b.pitch - a.pitch) * t,
        };
      } else {
        // Newer than our newest packet: carry on a little along its velocity.
        const last = list[list.length - 1];
        const ahead = Math.min(0.25, Math.max(0, (renderAt - last.at) / 1000));
        pose = { ...last, x: last.x + last.vx * ahead, y: last.y + last.vy * ahead, heading: last.heading + last.yawRate * ahead };
      }
      out.push({ id, name: player.name, livery: player.livery, pose });
    }
    return out;
  }

  async leave() {
    await this.connection.close();
  }
}

/** A Firestore-style document id for a new event. */
function newEventId() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => chars[b % chars.length]).join("");
}
