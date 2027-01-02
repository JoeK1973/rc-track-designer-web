// An online race in a room: who's in it, everyone's car (smoothed
// from their state packets), the shared race clock, and the lobby -> countdown
// -> race -> results flow. The connection itself is lib/online/room.ts.
//
// Races are a number of laps, or timed ("minutes": when the time is up each
// driver finishes the lap they're on; the result is laps plus time). A race
// can be for some of the room only ("drivers"); the others watch. On top of
// that the host can run a race event (heats, qualifying, finals: see
// lib/online/raceEvent.ts), sent to everyone as { t: "event" }. The Godot game
// speaks the same messages (scripts/online/online_race.gd).
//
// A race waits for its drivers: each says when they're ready ({ t: "ready" }),
// everyone sees who is (in the roster), and the host can leave out whoever
// isn't, or take them out of the room ({ t: "removed" }; `why` when there's a reason). Drivers on versions
// from before that (no "ready" in their hello) aren't waited for.
//
// Outside a race event the host can also run a timed practice ({ t:
// "practice" }: everyone goes to the start, a clock runs, and each driver's
// laps ({ t: "lap" }) make a list of best ones). Older versions don't know the
// message and just carry on driving.
//
// Race meetings have classes ({ t: "enter" }: a guest goes in for one, or comes
// out) and computer drivers. The host drives those (roomDrivers.ts): for their
// race they're in the roster like everyone else (ai: true), and their packets
// come from the host. A version from before that (no "meeting" in its hello)
// isn't entered and isn't sent the event: it watches.
//
// Anyone can come in at any time. During a race they're sent its { t: "start" }
// again (late: true) and watch it; during a meeting the host can put them in any
// heat or final still to come (raceEvent.ts, place).

import { END_WINDOW } from "@/lib/raceEnd";
import { needsTheGame, outdoorName } from "@/lib/online/outdoorRoom";
import { RoomConnection, type LinkStatus, type RoomTrack } from "@/lib/online/room";
import { roomName, tidyPassword, type Listing } from "@/lib/online/roomList";
import * as RE from "@/lib/online/raceEvent";
import * as RB from "@/lib/online/raceBoard";
import type { Announcement } from "@/lib/online/announcer";
import { CarStream } from "./carStream";
import { LIVERIES, liveriesFor, type LiveryId } from "./carModel";
import { SPEED_CLASSES, carOf, type CarId, type SpeedClass } from "./carPhysics";

/** The packet's car byte: older versions know only the frontie, and draw the rest as touring cars. */
const CAR_IDS: CarId[] = ["tc", "fwd", "mtc", "f1", "classic"];

export type Player = {
  id: string;
  name: string;
  livery: LiveryId;
  /** Which car they drive (its own shell and wheels). */
  car?: CarId;
  index: number;
  /** Ready for the next race (not a boolean: their version can't say). */
  ready?: boolean | null;
  /** Left out of the next race (not an event's) for not being ready. */
  out?: boolean;
  /** How many of the host's track changes they've followed (not a number: their version can't). */
  at?: number | null;
  /** One of a race meeting's computer drivers. */
  ai?: boolean;
};
export type Phase = "lobby" | "countdown" | "racing" | "results";
export type Standing = {
  id: string;
  name: string;
  laps: number;
  finished: boolean;
  /** Race time of the finish (s), when finished. */
  time: number | null;
  self: boolean;
  /** Race time when it finished its last lap, and its best lap (s; below 0: none). */
  cross: number;
  best: number;
};

/** A timed practice: the one being run, or the last one until something else starts. rows: fastest first. */
export type Practice = {
  minutes: number;
  /** Local time (performance.now()) it ends. */
  endsAt: number;
  over: boolean;
  rows: Array<{ id: string; name: string; laps: number; best: number }>;
};

/** What the grid can be in the order of (the game's host_panel.gd has the same). */
export const GRIDS = {
  room: "Room order",
  practice: "Practice times",
  result: "Last result",
  reversed: "Last result, reversed",
  random: "Random",
} as const;
export type GridOrder = keyof typeof GRIDS;
export const LAP_OPTIONS = [3, 5, 10, 15, 20, 30, 50, 100];
export const MINUTE_OPTIONS = [2, 3, 5, 8, 10, 15, 20, 30, 45, 60];
export const PRACTICE_OPTIONS = [3, 5, 10, 15, 20, 30];

export type OnlineSnapshot = {
  code: string;
  /** "Joe's room" */
  name: string;
  /** Host: what guests need to come in ("": nothing). */
  password: string;
  role: "host" | "guest";
  connected: boolean;
  players: Player[];
  phase: Phase;
  laps: number;
  /** The next race's length, not an event's (0: it's over laps). */
  raceMinutes: number;
  /** Host: the next grid's order, and how long the next timed practice is. */
  gridBy: GridOrder;
  practiceMinutes: number;
  practice: Practice | null;
  /** The race's length when timed (0: a number of laps). */
  minutes: number;
  /** Who's racing (empty: everyone). */
  drivers: string[];
  raceTitle: string;
  /** The race event, or null. */
  event: RE.RaceEvent | null;
  /** Local time (performance.now()) the event's comfort break ends (0: none). */
  breakEndsAt: number;
  /** Local time the event's next race is due to start (0: not set), or with the countdown on hold the ms left on it (else -1). */
  nextAt: number;
  nextHeld: number;
  standings: Standing[];
  message: string;
  /** Connection progress per link (guest: the host; host: each guest). */
  links: Array<{ id: string; name: string; status: LinkStatus }>;
  /** The next race is wanted, but is waiting for drivers who aren't ready. */
  waiting: boolean;
  /** How many times the host has changed the track, and whether a change is being saved. */
  trackNo: number;
  changingTrack: boolean;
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

const LIVERY_IDS = Object.keys(LIVERIES) as LiveryId[];
const SEND_INTERVAL_MS = 1000 / 30;
const COUNTDOWN_MS = 4000;
/**
 * Host: the session browser hears of changes at most this often, and that
 * we're still here at least this often (a write to the database each time).
 */
const NEWS_MS = 5000;
const STILL_HERE_MS = 60000;
/** An event's races: this long before the start the cars are put in their places and held there. */
const LOCK_MS = 30000;
/** Finals: the beeps stop this long before the countdown ends, then the start comes after a random pause. */
export const FINAL_BEEPS_END_MS = 3000;
/**
 * The gap to the next race (or the comfort break) starts this long after the
 * announcer has finished with the last one: who's finished, "race over" and
 * the finishing order. The host's own announcer says when that is; with it off,
 * it's about this long.
 */
const AFTER_TALK_MS = 5000;
const RACE_OVER_MS = 5500;
const RACE_OVER_CAR_MS = 550;
const MOST_TALK_MS = 45000;
export const FINAL_PAUSE_MS = [3000, 5000];
/** Rolling starts: the gap between cars leaving the queue, and time allowed for the last one to reach the line. */
const RELEASE_MS = 1000;
const ROLL_IN_MS = 15000;
const PACKET_FLOATS = 14;
/** After those, when it was sent: tenths of a ms by the sender's clock (older versions neither send nor read it). */
const PACKET_SENT = 4 + PACKET_FLOATS * 4;
/** What race meetings have in them, as of this version: 2, classes and computer drivers. */
const MEETING = 2;
/**
 * Which version of the cars this is, in the hello and the roster: add one, here and in the game's online_race.gd, whenever
 * any class drives differently, one only the game has too. Everyone in a room has to have the same. (Not given: before 2, the new motors, 31 Dec 2026. 3: the 1:12 cars, which only the game has, later that day. 4: the touring cars' measured downforce, and less pull in bends, 1 Jan 2027. 5: the 1:12 cars, and the MTC's and Frontie's power out of a bend, 2 Jan 2027. 6: the touring cars' too, later that day. 6: the touring cars' too, later that day.)
 */
export const DRIVES = 6;
const NOT_SAME_CARS = "This room has a different version of the cars, which drive differently. Everyone needs the latest version: update the game, or reload the website's page.";
/** The classes added since then: a meeting has them only while everyone in the room does. */
const NEW_CLASSES: SpeedClass[] = ["pro"];

export class OnlineRace {
  readonly connection: RoomConnection;
  private players = new Map<string, Player>();
  private samples = new Map<string, CarStream>();
  private listeners = new Set<() => void>();
  private snapshot: OnlineSnapshot;
  private lastSent = 0;
  private frame = NaN;
  /** Host: the race being run, for anyone who comes in during it. */
  private startMessage: Record<string, unknown> = {};
  /** Guest: that, until we know the host's clock. */
  private lateStart: Record<string, unknown> | null = null;
  /** Host: what the session browser was last told. */
  private said = "";
  private saidAt = -Infinity;
  /** Host clock minus local clock (ms), from pings with the smallest round trip. */
  private clockOffset = 0;
  private bestRtt = Infinity;
  private lastPing = 0;
  private startAtHost = 0;
  private finishTimes = new Map<string, number>();
  /** Laps at the finish. */
  private finishLaps = new Map<string, number>();
  /** Everyone's laps plus time, from the host. */
  private results: RE.RaceResult[] = [];
  /** A race over laps: whose time ran out. */
  private unfinished: string[] = [];
  /** A race over laps: its winner's time (below 0: nobody's finished). */
  flagAt = -1;
  /** The current race is the event's next race (host). */
  private eventRace = false;
  /** The race event (host: the one being run; guest: the host's latest). The snapshot holds a copy. */
  private eventState: RE.RaceEvent | null = null;
  private breakEndsAt = 0;
  private nextAt = 0;
  private nextHeld = -1;
  /** The next race is held up by drivers who aren't ready (guests: the host says so). */
  private waiting = false;
  private removed = "";
  /** Host: the last practice's drivers (fastest first), the last race's (in finishing order), and the grid of the race being run. */
  private practiceOrder: string[] = [];
  private resultOrder: string[] = [];
  private lastGrid: string[] = [];
  /** The track change we've got to (guest), and the one being fetched. */
  private trackNo = 0;
  private fetching = 0;
  /** The room's track as it was read, to tell whether it's really another one. */
  loadedTrack = "";
  /** The event race being run, or the last one run: its index in the event's races (-1: not one of an event's). */
  raceIndex = -1;
  /** Local time the current race's countdown reaches 0. */
  countTo = 0;
  /** Each car's best lap this race. */
  private lapLog = new Map<string, { laps: number; cross: number; best: number }>();
  /**
   * The current race starts as qualifying does: cars leave a queue one a second
   * (in grid order) and each car's run is timed from its own first crossing.
   * Otherwise a grid start, timed from the start signal.
   */
  rolling = false;
  /** Cars in the current race. */
  gridSize = 0;
  /**
   * The class being driven (a new meeting is for that one), and in a meeting's
   * set-up, the one of ours we'd like to try.
   */
  speedClass: SpeedClass = "club";
  private trying = "";
  /** Host: the computer drivers' cars as they are now (roomDrivers.ts). */
  readonly live = new Map<string, CarPose>();
  /** Host: who has classes and computer drivers in their version's meetings. */
  private meetingOf = new Map<string, { version: number; classes: unknown[] }>();

  /** Called when the host starts a race: grid slot (-1: watching), local start time (ms since page load), laps (0 when timed), minutes (0 for laps). */
  get selfId() {
    return this.self.id;
  }

  onRaceStart: (slot: number, startAtLocal: number, laps: number, minutes: number) => void = () => undefined;
  onLobby: () => void = () => undefined;
  /** A timed practice is starting: our place among the cars at the start. */
  onPractice: (slot: number, count: number) => void = () => undefined;
  /** The room has moved to another track: rebuild the world on it. */
  onTrack: (track: RoomTrack) => void = () => undefined;
  /** Host: the event reached a point worth saving (after qualifying, at the end). */
  onEventSave: (event: RE.RaceEvent) => void = () => undefined;
  /** Host: someone's come in while a meeting's being run: they aren't in it yet. */
  onLateDriver: (name: string) => void = () => undefined;

  constructor(
    connection: RoomConnection,
    private self: { id: string; name: string; livery: LiveryId },
    public track: RoomTrack
  ) {
    this.connection = connection;
    this.snapshot = {
      code: connection.code,
      name: roomName(connection.role === "host" ? self.name : connection.hostName ?? "Host"),
      password: connection.password ?? "",
      role: connection.role,
      connected: connection.role === "host",
      players: [],
      phase: "lobby",
      laps: 5,
      raceMinutes: 0,
      gridBy: "room",
      practiceMinutes: 5,
      practice: null,
      minutes: 0,
      drivers: [],
      raceTitle: "",
      event: null,
      breakEndsAt: 0,
      nextAt: 0,
      nextHeld: -1,
      standings: [],
      message: "",
      links: [],
      waiting: false,
      trackNo: 0,
      changingTrack: false,
    };
    if (connection.role === "host") {
      this.players.set(self.id, { ...self, index: connection.assignIndex(self.id), ready: false, at: 0 });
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

  // --- the session browser ------------------------------------------------------

  /** Host: what it says about the room (roomList.ts). */
  listing(): Listing {
    const { phase } = this.snapshot;
    const ev = this.eventState;
    const state = ev ? ev.stage : phase === "countdown" ? "racing" : phase === "lobby" && this.practiceOn ? "practice" : phase;
    return {
      hostName: this.self.name,
      trackName: (this.track.name ?? "").slice(0, 60),
      outdoor: false,
      players: this.sortedPlayers().length,
      state,
      classes: ev ? ev.config.classes : [this.speedClass],
    };
  }

  /** Host, every frame: tells it when that changes, and that we're still here. */
  private tellBrowser(now: number) {
    if (now - this.saidAt < NEWS_MS) return;
    const what = this.listing();
    const words = JSON.stringify([what, this.connection.password]);
    if (words === this.said && now - this.saidAt < STILL_HERE_MS) return;
    this.said = words;
    this.saidAt = now;
    void this.connection.announce(what);
  }

  /** Host: what new guests need to come in ("": nothing). Those here already stay. */
  setPassword(to: string) {
    if (this.connection.role !== "host") return;
    this.connection.password = tidyPassword(to);
    this.emit({ password: this.connection.password });
  }

  // --- the race's length and grid -------------------------------------------------

  setLaps(laps: number) {
    if (this.connection.role !== "host") return;
    this.emit({ laps });
    this.publishRoster();
  }

  /** The next race's length (0: it's over laps). */
  setRaceMinutes(raceMinutes: number) {
    if (this.connection.role !== "host") return;
    this.emit({ raceMinutes });
    this.publishRoster();
  }

  setGrid(gridBy: GridOrder) {
    if (this.connection.role === "host") this.emit({ gridBy });
  }

  setPracticeMinutes(practiceMinutes: number) {
    if (this.connection.role === "host") this.emit({ practiceMinutes });
  }

  /** Driving the front-wheel drive car (sent with each packet, so others see its shell). */
  car: CarId = "tc";

  setLivery(livery: LiveryId) {
    this.self.livery = livery;
    const me = this.players.get(this.self.id);
    if (me) me.livery = livery;
  }

  // --- connection events ---------------------------------------------------------

  handleOpen(peerId: string) {
    if (this.connection.role === "guest") {
      this.emit({ connected: true, message: "" });
      this.connection.sendControl({ t: "hello", name: this.self.name, livery: this.self.livery, ready: false, tracks: true, late: true, meeting: MEETING, classes: NEW_CLASSES, drives: DRIVES, web: true });
      this.ping();
    }
    void peerId;
  }

  handleClose(peerId: string) {
    if (this.connection.role === "guest") {
      this.emit({ connected: false, message: this.removed || "The host has left the room." });
      return;
    }
    this.players.delete(peerId);
    this.samples.delete(peerId);
    this.meetingOf.delete(peerId);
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
    this.checkReady();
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
        if (message.drives !== DRIVES) {
          this.emit({ message: `${String(message.name ?? "A driver").slice(0, 24)} couldn't join: their cars aren't the same version as yours. Everyone needs the latest.` });
          this.connection.sendControl({ t: "removed", why: NOT_SAME_CARS }, fromId);
          setTimeout(() => this.connection.drop(fromId), 300); // (time for that to arrive)
          return;
        }
        this.meetingOf.set(fromId, { version: typeof message.meeting === "number" ? message.meeting : 0, classes: Array.isArray(message.classes) ? message.classes : [] });
        this.players.set(fromId, {
          id: fromId,
          name: String(message.name ?? "Driver").slice(0, 24),
          livery: LIVERY_IDS.includes(message.livery as LiveryId) ? (message.livery as LiveryId) : "blaze",
          index: this.connection.assignIndex(fromId),
          ready: typeof message.ready === "boolean" ? false : null,
          at: message.tracks === true ? (this.snapshot.trackNo > 0 ? -1 : 0) : null,
        });
        this.publishRoster();
        // (they may have read the room just before it changed)
        if (this.snapshot.trackNo > 0) this.connection.sendControl({ t: "track", n: this.snapshot.trackNo }, fromId);
        if (this.eventState) {
          this.syncEntries();
          this.publishEvent();
          if (!this.knowsMeetings(fromId)) this.emit({ message: `${this.players.get(fromId)!.name} can only watch: they need the latest version for race meetings.` });
          else if (this.eventState.stage !== "setup" && this.eventState.stage !== "done" && !RE.entryOf(this.eventState, fromId)) this.onLateDriver(this.players.get(fromId)!.name);
        }
        if (this.snapshot.practice) this.publishPractice(fromId);
        // Someone joining mid-race watches it.
        if (this.busy && message.late === true) {
          this.connection.sendControl({ ...this.startMessage, late: true }, fromId);
          if (this.flagAt >= 0) this.connection.sendControl({ t: "flag", time: this.flagAt }, fromId);
        }
        break;
      case "roster": {
        if (host) return;
        if (message.drives !== DRIVES) {
          // (the host's an older version, which lets anyone in, or a newer one)
          this.removed = NOT_SAME_CARS;
          this.connection.drop(fromId);
          return;
        }
        const list = (message.players as Player[]) ?? [];
        this.players.clear();
        for (const p of list) this.players.set(p.id, p);
        this.connection.setIndices(list.map((p) => ({ id: p.id, index: p.index })));
        this.emit({ laps: Number(message.laps) || this.snapshot.laps, raceMinutes: Number(message.minutes) || 0, waiting: message.waiting === true, trackNo: Number(message.trackNo) || 0 });
        break;
      }
      case "track":
        if (!host && Number.isFinite(Number(message.n))) void this.followTrack(Number(message.n));
        break;
      case "on_track": {
        const player = this.players.get(fromId);
        if (!host || !player || !Number.isFinite(Number(message.n))) break;
        player.at = Number(message.n);
        this.publishRoster();
        break;
      }
      case "ready":
        if (host) this.markReady(fromId, message.on === true);
        break;
      case "enter":
        if (host && this.eventState && RE.enter(this.eventState, fromId, String(message.cls ?? ""), message.on === true)) this.publishEvent();
        break;
      case "practice":
        if (!host) this.practiceNews(message);
        break;
      case "lap":
        if (host && this.players.has(fromId)) this.recordPractice(fromId, Number(message.time));
        break;
      case "removed":
        if (!host) this.removed = typeof message.why === "string" && message.why ? message.why.slice(0, 300) : "The host took you out of the room.";
        break;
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
        if (this.lateStart) this.handleControl(fromId, this.lateStart);
        break;
      }
      case "start":
        if (host) return;
        if (message.late === true && this.bestRtt === Infinity) {
          this.lateStart = message; // (its times are by the host's clock)
          return;
        }
        this.lateStart = null;
        this.beginRace(
          Number(message.startAt),
          Number(message.laps),
          Array.isArray(message.grid) ? (message.grid as string[]).map(String) : [],
          Number(message.minutes) || 0,
          Array.isArray(message.drivers) ? (message.drivers as string[]).map(String) : [],
          typeof message.title === "string" ? message.title : "",
          message.rolling === true,
          Number(message.countTo) || 0
        );
        break;
      case "finish":
        // (one from before a restart doesn't count)
        if (!host || (!this.eventRace && performance.now() < this.startAtHost)) return;
        this.recordFinish(fromId, Number(message.time), message.laps === undefined ? -1 : Number(message.laps));
        break;
      case "results":
        if (host) return;
        this.lateStart = null;
        for (const [id, time] of Object.entries((message.times as Record<string, number>) ?? {})) {
          this.finishTimes.set(id, time);
        }
        this.results = Array.isArray(message.results)
          ? (message.results as RE.RaceResult[]).map((r) => ({ id: String(r.id), laps: Number(r.laps) || 0, time: Number(r.time) || 0 }))
          : [];
        this.unfinished = Array.isArray(message.unfinished) ? (message.unfinished as unknown[]).map(String) : [];
        this.emit({ phase: "results", standings: this.computeStandings("results") });
        break;
      case "flag":
        if (!host && this.busy && this.snapshot.minutes === 0 && Number.isFinite(Number(message.time))) this.flagAt = Number(message.time);
        break;
      case "event": {
        if (host) return;
        const left = Number(message.breakLeft);
        this.eventState = message.event && typeof message.event === "object" ? RE.upgradeEvent(message.event as RE.RaceEvent) : null;
        this.breakEndsAt = left > 0 ? performance.now() + left : 0;
        const gap = typeof message.nextLeft === "number" ? message.nextLeft : null;
        this.nextAt = gap !== null && message.nextHeld !== true ? performance.now() + gap : 0;
        this.nextHeld = gap !== null && message.nextHeld === true ? gap : -1;
        if (this.eventState) this.emit({ practice: null });
        this.emit({ event: this.eventState, breakEndsAt: this.breakEndsAt, nextAt: this.nextAt, nextHeld: this.nextHeld });
        break;
      }
      case "lobby":
        if (host) return;
        this.lateStart = null;
        this.toLobby();
        break;
    }
  }

  handleState(fromId: string, packet: ArrayBuffer) {
    if (packet.byteLength < 4 + PACKET_FLOATS * 4) return;
    const header = new Uint8Array(packet, 0, 4);
    const f = new Float32Array(packet, 4, PACKET_FLOATS);
    const sample = {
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
    if (player) player.car = CAR_IDS[header[2]] ?? "tc";
    let stream = this.samples.get(fromId);
    if (!stream) this.samples.set(fromId, (stream = new CarStream()));
    const sent = packet.byteLength >= PACKET_SENT + 4 ? new DataView(packet).getUint32(PACKET_SENT, true) / 10 : -1;
    stream.add(sample, sent, performance.now());
  }

  /** Every frame, first: the frame's own time, so that cars move on by as much as it does. */
  tick(frame: number) {
    this.frame = frame;
  }

  private clock() {
    const now = performance.now();
    return Math.abs(now - this.frame) < 500 ? this.frame : now;
  }

  // --- host actions --------------------------------------------------------------

  private publishRoster() {
    const players = [...this.players.values()];
    this.connection.sendControl({ t: "roster", players, laps: this.snapshot.laps, minutes: this.snapshot.raceMinutes, waiting: this.waiting, trackNo: this.snapshot.trackNo, drives: DRIVES });
    this.emit({ waiting: this.waiting });
  }

  // --- another track -----------------------------------------------------------------

  /** Is this player still loading the track the room has moved to? */
  isLoading(p: Player) {
    return typeof p.at === "number" && p.at !== this.snapshot.trackNo;
  }

  /** Why the host can't change the track just now ("" when they can). */
  cantChangeTrack(): string {
    if (this.connection.role !== "host" || this.eventState) return "The track can't be changed during a race meeting.";
    if (this.busy) return "Stop the race first.";
    if (this.snapshot.changingTrack) return "Changing the track…";
    const old = this.sortedPlayers().filter((p) => typeof p.at !== "number").map((p) => p.name);
    return old.length > 0 ? `${old.join(" and ")} would be left behind on this track: an older version of the game can't follow.` : "";
  }

  /** Host: moves everyone to another track. Returns "" or what went wrong. */
  async changeTrack(to: RoomTrack): Promise<string> {
    const why = this.cantChangeTrack();
    if (why) return why;
    this.waiting = false;
    this.emit({ changingTrack: true });
    this.publishRoster();
    try {
      await this.connection.changeTrack(to);
    } catch {
      this.emit({ changingTrack: false });
      return "Couldn't change the track: check your connection and try again.";
    }
    this.emit({ changingTrack: false });
    if (this.snapshot.phase === "results") this.backToLobby();
    this.track = to;
    this.trackNo = this.snapshot.trackNo + 1;
    this.practiceOrder = [];
    this.samples.clear();
    for (const p of this.players.values()) {
      if (p.ready) p.ready = false;
      p.out = false;
    }
    this.players.get(this.self.id)!.at = this.trackNo;
    this.emit({ practice: null, trackNo: this.trackNo });
    this.connection.sendControl({ t: "track", n: this.trackNo });
    this.publishRoster();
    this.onTrack(to);
    return "";
  }

  /** Guest: the room's track has changed: fetches it, and says when we're on it. */
  private async followTrack(n: number) {
    if (n <= this.trackNo || n === this.fetching) return;
    this.fetching = n;
    this.samples.clear();
    this.emit({ practice: null, waiting: false, message: "The host has changed the track: loading it…" });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const room = await this.connection.reload().catch(() => null);
      if (this.fetching !== n || !this.snapshot.connected) return; // (changed again meanwhile, or we've left)
      const outdoors = outdoorName(room?.track);
      if (outdoors) {
        // (a host doesn't move there with us in the room: this is for joining as it moves)
        this.fetching = 0;
        this.emit({ message: needsTheGame(outdoors) });
        return;
      }
      if (room) {
        this.fetching = 0;
        this.trackNo = n;
        this.emit({ message: "" });
        // (someone who joined just after a change has it already)
        const read = JSON.stringify(room.track);
        const had = read === this.loadedTrack;
        this.loadedTrack = read;
        this.track = room.track;
        if (!had) this.onTrack(room.track);
        this.connection.sendControl({ t: "on_track", n });
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    this.fetching = 0;
    this.emit({ message: "Couldn't load the new track. Leave the room and join it again." });
  }

  startRace() {
    if (this.connection.role !== "host") return;
    this.runRace(this.gridOrder(this.sortedPlayers().filter((p) => !p.out).map((p) => p.id)));
  }

  /** The people in the room, in car order (not the computer's drivers). */
  sortedPlayers() {
    return [...this.players.values()].filter((p) => !p.ai).sort((a, b) => a.index - b.index);
  }

  private runRace(grid: string[]) {
    if (grid.length === 0) return;
    const drivers = grid; // (everyone in it by name: someone may come in while it's on)
    const startAt = performance.now() + COUNTDOWN_MS;
    const minutes = this.snapshot.raceMinutes;
    const laps = minutes > 0 ? 0 : this.snapshot.laps;
    // (its title, or older versions would call a timed race "5 laps")
    const title = minutes > 0 ? "Race" : "";
    this.eventRace = false;
    this.lastGrid = grid;
    this.startMessage = { t: "start", startAt, laps, grid, drivers, minutes, title };
    this.connection.sendControl(this.startMessage);
    this.beginRace(startAt, laps, grid, minutes, drivers, title);
  }

  /** These drivers in the order the host wants the grid in. Anyone who wasn't in that practice or race starts at the back. */
  private gridOrder(ids: string[]) {
    let order: string[] = [];
    if (this.snapshot.gridBy === "practice") order = this.practiceOrder;
    else if (this.snapshot.gridBy === "result") order = this.resultOrder;
    else if (this.snapshot.gridBy === "reversed") order = [...this.resultOrder].reverse();
    else if (this.snapshot.gridBy === "random") {
      order = [...ids];
      for (let i = order.length - 1; i > 0; i--) {
        const k = Math.floor(Math.random() * (i + 1));
        [order[i], order[k]] = [order[k], order[i]];
      }
    }
    return [...order.filter((id) => ids.includes(id)), ...ids.filter((id) => !order.includes(id))];
  }

  /** Host: the race again from the start, with the same grid. */
  restartRace() {
    if (this.connection.role === "host" && !this.eventState && this.busy) this.runRace(this.lastGrid.filter((id) => this.players.has(id)));
  }

  /** Host: the race is over now; the result is the order they're in. */
  finishNow() {
    if (this.connection.role === "host" && !this.eventState && this.snapshot.phase === "racing") this.publishResults();
  }

  /** Host: another race like the last one, once everyone's ready. */
  raceAgain() {
    if (this.connection.role !== "host" || this.eventState || this.snapshot.phase !== "results") return;
    this.backToLobby();
    this.askToStart();
  }

  // --- timed practice ----------------------------------------------------------------

  /** Is a timed practice being run? */
  get practiceOn() {
    return !!this.snapshot.practice && !this.snapshot.practice.over;
  }

  /** Seconds left of it. */
  practiceLeft() {
    const p = this.snapshot.practice;
    return p && !p.over ? Math.max(0, (p.endsAt - performance.now()) / 1000) : 0;
  }

  /** Host: everyone to the start, and the clock runs from now. */
  startPractice() {
    if (this.connection.role !== "host" || this.eventState || this.busy || this.snapshot.changingTrack) return;
    if (this.snapshot.phase !== "lobby") this.backToLobby();
    this.waiting = false;
    for (const p of this.players.values()) {
      if (p.ready) p.ready = false;
      p.out = false;
    }
    this.practiceOrder = [];
    const minutes = this.snapshot.practiceMinutes;
    this.emit({ practice: { minutes, endsAt: performance.now() + minutes * 60000, over: false, rows: [] } });
    this.publishPractice(undefined, true);
    this.publishRoster();
    this.practiceStarts();
  }

  /** Host: that's enough practice (the times stand). */
  endPractice() {
    const p = this.snapshot.practice;
    if (this.connection.role !== "host" || !p || p.over) return;
    this.emit({ practice: { ...p, endsAt: performance.now(), over: true } });
    this.publishPractice();
  }

  private practiceStarts() {
    this.onPractice(this.sortedPlayers().findIndex((p) => p.id === this.self.id), this.players.size);
  }

  private publishPractice(to?: string, starting = false) {
    const p = this.snapshot.practice;
    if (!p) return;
    this.connection.sendControl({ t: "practice", minutes: p.minutes, left: Math.max(0, p.endsAt - performance.now()), rows: p.rows, new: starting }, to);
  }

  private practiceNews(message: Record<string, unknown>) {
    const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const minutes = Math.trunc(number(message.minutes));
    if (minutes <= 0) return;
    const before = this.snapshot.practice;
    const now = performance.now();
    // (messages take a moment: the end never moves later, or it could end twice)
    const endsAt = Math.min(now + number(message.left), before && message.new !== true ? before.endsAt : Infinity);
    const rows = (Array.isArray(message.rows) ? (message.rows as Array<Record<string, unknown>>) : [])
      .filter((r) => r && typeof r === "object")
      .map((r) => ({ id: String(r.id), name: String(r.name ?? "Driver"), laps: Math.trunc(number(r.laps)), best: number(r.best) }));
    this.emit({ practice: { minutes, endsAt, over: now >= endsAt, rows } });
    if (message.new === true) this.practiceStarts();
  }

  /** We've done a lap (seconds). One begun before the time was up counts. */
  practiceLap(time: number) {
    const p = this.snapshot.practice;
    if (!p || this.snapshot.phase !== "lobby") return;
    if (this.connection.role === "host") this.recordPractice(this.self.id, time);
    else if (performance.now() - time * 1000 < p.endsAt) this.connection.sendControl({ t: "lap", time });
  }

  private recordPractice(id: string, time: number) {
    const p = this.snapshot.practice;
    // (a second's grace: a guest's lap takes a moment to arrive)
    if (!p || !Number.isFinite(time) || time <= 0 || performance.now() - time * 1000 > p.endsAt + (id === this.self.id ? 0 : 1000)) return;
    const had = p.rows.find((r) => r.id === id);
    const row = had
      ? { ...had, laps: had.laps + 1, best: Math.min(had.best, time) }
      : { id, name: this.players.get(id)?.name ?? "Driver", laps: 1, best: time };
    const rows = [...p.rows.filter((r) => r.id !== id), row].sort((a, b) => a.best - b.best);
    this.practiceOrder = rows.map((r) => r.id);
    this.emit({ practice: { ...p, rows } });
    this.publishPractice();
  }

  // --- who's ready -----------------------------------------------------------------

  /** The drivers in the next race, as far as it's known who they are (empty: no race to get ready for). */
  dueDrivers(): string[] {
    if (this.busy) return [];
    if (this.eventState) return (this.nextDue()?.drivers ?? []).filter((id) => this.players.has(id) && !this.players.get(id)!.ai);
    return [...this.players.values()].sort((a, b) => a.index - b.index).filter((p) => !p.out).map((p) => p.id);
  }

  /** Those of them who haven't said they're ready. */
  notReady(): Player[] {
    return this.dueDrivers()
      .map((id) => this.players.get(id)!)
      .filter((p) => p.ready === false);
  }

  /** "Sam and Alex aren't ready" while the race waits for them ("" when it isn't). */
  waitText(): string {
    const missing = this.waiting || this.snapshot.waiting ? this.notReady() : [];
    if (missing.length === 0) return "";
    if (missing.length > 2) return `${missing.length} drivers aren't ready`;
    return `${missing.map((p) => p.name).join(" and ")} ${missing.length === 1 ? "isn't" : "aren't"} ready`;
  }

  /** Is this player asked whether they're ready? (Left out of a race, they can say so to get back in.) */
  asksReady(): boolean {
    const me = this.players.get(this.self.id);
    if (this.busy || !me || typeof me.ready !== "boolean" || this.isLoading(me)) return false;
    return this.eventState ? this.dueDrivers().includes(this.self.id) : this.players.size > 1;
  }

  get selfReady() {
    return this.players.get(this.self.id)?.ready === true;
  }

  setReady(on: boolean) {
    if (!this.asksReady()) return;
    if (this.connection.role === "host") this.markReady(this.self.id, on);
    else {
      const me = this.players.get(this.self.id)!;
      me.ready = on;
      this.connection.sendControl({ t: "ready", on });
      this.emit({});
    }
  }

  private markReady(id: string, on: boolean) {
    const player = this.players.get(id);
    if (!player || this.busy) return;
    player.ready = on && !this.isLoading(player);
    if (on) player.out = false;
    this.publishRoster();
    this.checkReady();
  }

  /** Host: starts the race, once everyone in it is ready. */
  askToStart() {
    if (this.connection.role !== "host" || this.busy || this.eventState || this.snapshot.changingTrack) return;
    this.waiting = true;
    const me = this.players.get(this.self.id);
    if (me && !me.out) me.ready = true;
    this.publishRoster();
    this.checkReady();
  }

  /** Host: no longer wants the race it was waiting to start. */
  stopWaiting() {
    if (this.connection.role !== "host" || !this.waiting || this.eventState) return;
    this.waiting = false;
    this.publishRoster();
  }

  /** Host: a race that was waiting starts when there's nobody left to wait for. */
  private checkReady() {
    if (this.connection.role !== "host" || !this.waiting || this.busy || this.notReady().length > 0) return;
    this.waiting = false;
    if (this.eventState) {
      this.nextAt = performance.now() + LOCK_MS;
      this.nextHeld = -1;
      this.startEventRace();
    } else this.startRace();
    this.publishRoster();
  }

  /** Host: the next race goes on without this driver (they stay in the room, and the event). */
  leaveOut(id: string) {
    if (this.connection.role !== "host" || this.busy) return;
    const ev = this.eventState;
    const next = this.nextDue();
    if (ev && next) {
      next.drivers = next.drivers.filter((d) => d !== id);
      this.publishEvent();
    } else if (!ev) {
      const player = this.players.get(id);
      if (player) {
        player.out = true;
        player.ready = player.ready === null ? null : false;
      }
      this.publishRoster();
    }
    this.checkReady();
  }

  leaveOutNotReady() {
    for (const p of this.notReady()) this.leaveOut(p.id);
  }

  /** Host: takes a driver out of the room. */
  removePlayer(id: string) {
    if (this.connection.role !== "host" || id === this.self.id) return;
    this.connection.sendControl({ t: "removed" }, id);
    setTimeout(() => this.connection.drop(id), 300); // (time for that to arrive)
  }

  /**
   * Host: gets the event's next race ready (its drivers race, the rest watch):
   * cars to their places now, the start when the countdown ends.
   */
  startEventRace() {
    const ev = this.eventState;
    if (this.connection.role !== "host" || !ev || this.snapshot.phase === "countdown" || this.snapshot.phase === "racing") return;
    const next = RE.nextRace(ev);
    if (!next) return;
    const grid = RB.startOrder(ev, next).filter((id) => this.players.has(id) || RE.isComputer(ev, id));
    if (grid.every((id) => RE.isComputer(ev, id))) {
      // Nobody in this race is still here: it counts as run.
      RE.record(ev, RE.paperResults(ev, next).filter((r) => grid.includes(r.id)));
      this.afterEventRace();
      return;
    }
    this.seatComputers(grid.filter((id) => RE.isComputer(ev, id)), carOf(next.cls as SpeedClass));
    const countTo = Math.max(this.nextAt, performance.now() + LOCK_MS);
    const [least, most] = FINAL_PAUSE_MS;
    const startAt = next.kind === "final" ? countTo - FINAL_BEEPS_END_MS + least + Math.random() * (most - least) : countTo;
    const title = RE.raceTitle(next);
    this.eventRace = true;
    // Seeding and qualifying are run as at a club meeting: one car at a time.
    const rolling = next.kind === "seed" || next.kind === "qual";
    this.startMessage = { t: "start", startAt, laps: 0, grid, drivers: grid, minutes: next.minutes, title, rolling, countTo };
    this.connection.sendControl(this.startMessage);
    this.beginRace(startAt, 0, grid, next.minutes, grid, title, rolling, countTo);
  }

  /** Host: these computer drivers are the ones in the room now. */
  private seatComputers(ids: string[], car: CarId = "tc") {
    const before = this.players.size;
    for (const p of [...this.players.values()]) {
      if (!p.ai) continue;
      this.players.delete(p.id);
      this.samples.delete(p.id);
      this.connection.freeIndex(p.id);
    }
    this.live.clear();
    // (the plain blue one last: that's what most people have)
    const paints: LiveryId[] = [...liveriesFor(car).filter((l) => l !== "blaze"), "blaze"];
    for (const id of ids) {
      this.players.set(id, {
        id,
        name: RE.entryName(this.eventState!, id),
        livery: paints[(Number(id.slice(2)) - 1) % paints.length],
        car,
        index: this.connection.assignIndex(id),
        ready: null,
        out: false,
        at: this.snapshot.trackNo,
        ai: true,
      });
    }
    if (before !== this.players.size || ids.length > 0) this.publishRoster();
  }

  /** Host: the current race's computer drivers, in grid order. */
  computers(): Array<{ id: string; slot: number; level: RE.Level; name: string }> {
    const ev = this.eventState;
    if (this.connection.role !== "host" || !ev || !this.busy) return [];
    return this.snapshot.drivers.flatMap((id, slot) => {
      const who = RE.entryOf(ev, id);
      return who?.ai && this.players.has(id) ? [{ id, slot, level: who.ai, name: who.name }] : [];
    });
  }

  /** Host: where a computer driver's car is, and its race: to everyone, and to ourselves as if it were another player's. */
  sendComputer(id: string, pose: CarPose, race: { laps: number; lastCross: number }) {
    const p = this.players.get(id);
    if (!p) return;
    const packet = this.packet(id, pose, race, p.livery, p.car ?? "tc");
    this.connection.sendState(packet);
    this.handleState(id, packet);
  }

  /** Host: a computer driver has finished. */
  computerFinish(id: string, time: number, laps: number) {
    if (this.connection.role === "host" && this.busy && this.players.has(id)) this.recordFinish(id, time, laps);
  }

  backToLobby() {
    if (this.connection.role !== "host") return;
    this.waiting = false;
    this.connection.sendControl({ t: "lobby" });
    const stopped = this.eventRace && this.busy;
    this.toLobby();
    if (stopped) {
      this.eventRace = false;
      this.scheduleNext(); // the race is run again
      this.publishEvent();
    }
  }

  private toLobby() {
    this.finishTimes.clear();
    this.finishLaps.clear();
    this.results = [];
    this.flagAt = -1;
    this.rolling = false;
    this.emit({ phase: "lobby", standings: [], minutes: 0, drivers: [], raceTitle: "" });
    this.onLobby();
  }

  private beginRace(startAtHost: number, laps: number, grid: string[], minutes = 0, drivers: string[] = [], title = "", rolling = false, countTo = 0) {
    this.waiting = false;
    for (const p of this.players.values()) {
      // Everyone says again for the next one.
      if (p.ready) p.ready = false;
      p.out = false;
    }
    this.startAtHost = startAtHost;
    this.countTo = (countTo || startAtHost) - this.clockOffset;
    this.nextAt = 0;
    this.nextHeld = -1;
    const ev = this.eventState;
    const next = ev ? RE.nextRace(ev) : null;
    this.raceIndex = ev && next && title && RE.raceTitle(next) === title ? ev.current : -1;
    this.lapLog.clear();
    this.standingsKey = "";
    this.selfRace = { laps: 0, lastCross: -1 };
    this.rolling = rolling && minutes > 0;
    this.gridSize = grid.length;
    this.finishTimes.clear();
    this.finishLaps.clear();
    this.results = [];
    this.unfinished = [];
    this.flagAt = -1;
    let slot = grid.indexOf(this.self.id);
    if (slot < 0 && drivers.length === 0) slot = 0;
    this.emit({ phase: "countdown", laps: laps > 0 ? laps : this.snapshot.laps, minutes, drivers, raceTitle: title, standings: [], nextAt: 0, nextHeld: -1, waiting: false, practice: null });
    this.onRaceStart(slot, startAtHost - this.clockOffset, laps, minutes);
  }

  /** Is this player in the current race (not watching)? */
  isRacing(id: string) {
    return this.snapshot.drivers.length === 0 || this.snapshot.drivers.includes(id);
  }

  /** Who's racing and still in the room. */
  private racers() {
    return [...this.players.values()].filter((p) => (p.ai ? this.snapshot.drivers.includes(p.id) : this.isRacing(p.id))).map((p) => p.id);
  }

  private recordFinish(id: string, time: number, laps = -1) {
    if (!Number.isFinite(time) || this.finishTimes.has(id) || !this.isRacing(id)) return;
    this.finishTimes.set(id, time);
    const { minutes } = this.snapshot;
    this.finishLaps.set(id, laps >= 0 || minutes > 0 ? laps : this.snapshot.laps);
    if (this.connection.role === "host") {
      if (minutes === 0 && this.flagAt < 0) {
        this.flagAt = time;
        this.connection.sendControl({ t: "flag", time });
      }
      const everyone = this.racers().every((pid) => this.finishTimes.has(pid));
      if (everyone) this.publishResults();
    }
  }

  private publishResults() {
    if (this.snapshot.phase === "results") return;
    const times = Object.fromEntries(this.finishTimes);
    const message: Record<string, unknown> = { t: "results", times };
    this.results = this.lapsAndTimes();
    message.results = this.results;
    if (this.snapshot.minutes === 0) {
      this.unfinished = this.results.map((r) => r.id).filter((id) => !this.finishTimes.has(id));
      message.unfinished = this.unfinished;
    }
    if (this.snapshot.raceTitle) message.title = this.snapshot.raceTitle;
    this.connection.sendControl(message);
    this.emit({ phase: "results", standings: this.computeStandings("results") });
    const ev = this.eventState;
    if (!ev) this.resultOrder = this.snapshot.standings.map((r) => r.id);
    if (this.eventRace && ev) {
      this.eventRace = false;
      RE.record(ev, this.results);
      this.afterEventRace(this.results.filter((r) => r.laps > 0).length);
    }
  }

  /** Laps plus time for everyone in the race: their finish, or the last line crossing their car reported. */
  private lapsAndTimes(): RE.RaceResult[] {
    const ids = this.snapshot.drivers.length ? this.snapshot.drivers : [...this.players.keys()];
    const out = ids.map((id) => {
      const time = this.finishTimes.get(id);
      if (time !== undefined) return { id, laps: this.finishLaps.get(id) ?? 0, time };
      const latest = id === this.self.id ? null : this.samples.get(id)?.latest();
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

  /** This player crossed the line for the last lap (the race time, and the laps done). */
  finish(time: number, laps: number) {
    if (this.finishTimes.has(this.self.id)) return;
    if (this.connection.role === "host") this.recordFinish(this.self.id, time, laps);
    else {
      this.finishTimes.set(this.self.id, time);
      this.finishLaps.set(this.self.id, laps);
      this.connection.sendControl({ t: "finish", time, laps });
    }
  }

  /** Seconds the drivers still racing have, once the flag's out (or, in a timed race, the time is up); below 0 until then. */
  endLeft(): number {
    if (this.snapshot.phase !== "racing") return -1;
    const since = (performance.now() - this.startAtLocal) / 1000;
    const rollAllowance = this.rolling ? Math.max(0, this.gridSize - 1) * RELEASE_MS + ROLL_IN_MS : 0;
    const from = this.snapshot.minutes === 0 ? this.flagAt : this.snapshot.minutes * 60 + rollAllowance / 1000;
    return from >= 0 && since >= from ? Math.max(0, from + END_WINDOW - since) : -1;
  }

  stillRacing() {
    return this.snapshot.standings.filter((r) => !r.finished).length;
  }

  /**
   * Host: cars across the line since the flag have finished. (Their own word
   * for it comes too, unless their version doesn't know about the flag.)
   */
  private watchTheLine() {
    for (const id of this.racers()) {
      const now = this.samples.get(id)?.latest();
      if (this.snapshot.phase !== "racing" || this.finishTimes.has(id) || !now) continue;
      // (packets have the time to about 0.0001 s)
      if (now.laps > 0 && now.lastCross > this.flagAt + 0.001)
        this.recordFinish(id, Math.round(now.lastCross * 1000) / 1000, Math.min(Math.trunc(now.laps), this.snapshot.laps));
    }
  }

  private ping() {
    this.lastPing = performance.now();
    this.connection.sendControl({ t: "ping", t0: performance.now() });
  }

  private packet(id: string, pose: CarPose, race: { laps: number; lastCross: number }, livery: LiveryId, car: CarId) {
    const buffer = new ArrayBuffer(PACKET_SENT + 4);
    const header = new Uint8Array(buffer, 0, 4);
    header[0] = this.connection.indexFor(id) ?? 0;
    header[1] = Math.max(0, LIVERY_IDS.indexOf(livery));
    header[2] = Math.max(0, CAR_IDS.indexOf(car));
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
      this.finishTimes.get(id) ?? -1,
      pose.z,
      pose.roll,
      pose.pitch,
    ]);
    new DataView(buffer).setUint32(PACKET_SENT, Math.floor(this.clock() * 10) >>> 0, true);
    return buffer;
  }

  /** Every frame: send this car's state (30 a second), keep the clock synced, update standings. */
  update(now: number, pose: CarPose, race: { laps: number; lastCross: number }) {
    const running = this.snapshot.practice;
    if (running && !running.over && now >= running.endsAt) this.emit({ practice: { ...running, over: true } });
    if (this.connection.role === "host") this.tellBrowser(now);
    else if (this.snapshot.connected && now - this.lastPing > 2000) this.ping();
    // (the slowing-down laps don't count)
    const home = this.finishLaps.get(this.self.id);
    if (home !== undefined) race = { laps: home, lastCross: this.finishTimes.get(this.self.id)! };
    if (now - this.lastSent >= SEND_INTERVAL_MS) {
      // (from when it was due, or they'd be 3 frames apart as often as 2)
      this.lastSent = Math.max(this.lastSent + SEND_INTERVAL_MS, now - SEND_INTERVAL_MS);
      this.connection.sendState(this.packet(this.self.id, pose, race, this.self.livery, this.car));
      this.selfRace = race;
      this.logLaps();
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
      if (this.snapshot.minutes === 0 && this.flagAt >= 0) this.watchTheLine();
      if (this.endLeft() === 0) this.publishResults();
    }
    // Host: the comfort break runs out (the first final starts as it ends),
    // and the next race gets ready 30 seconds before its start.
    const ev = this.eventState;
    if (this.connection.role === "host" && ev) {
      if (ev.stage === "break" && this.breakEndsAt) {
        const left = (this.breakEndsAt - now) / 1000;
        if (left <= ev.config.gapSeconds) this.eventStartFinals(Math.max(LOCK_MS / 1000, left));
      }
      if (this.nextAt && now >= this.nextAt - LOCK_MS && !this.busy) this.readyOrHold();
    }
  }

  /** A race is being counted down or run. */
  private get busy() {
    return this.snapshot.phase === "countdown" || this.snapshot.phase === "racing";
  }

  /** Each car's best lap, from when its state says it last crossed the line. */
  private logLaps() {
    if (this.snapshot.phase !== "racing") return;
    for (const id of this.racers()) {
      const now = id === this.self.id ? this.selfRace : this.samples.get(id)?.latest();
      if (!now) continue;
      const log = this.lapLog.get(id) ?? { laps: 0, cross: 0, best: -1 };
      if (now.laps > log.laps && now.lastCross > log.cross) {
        const lap = (now.lastCross - log.cross) / (now.laps - log.laps);
        log.best = log.best < 0 ? lap : Math.min(log.best, lap);
        log.laps = now.laps;
        log.cross = now.lastCross;
      }
      this.lapLog.set(id, log);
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
        finished: !this.unfinished.includes(r.id),
        time: r.time,
        self: r.id === this.self.id,
        cross: r.laps > 0 ? r.time : -1,
        best: this.lapLog.get(r.id)?.best ?? -1,
      }));
    }
    const rows: Array<Standing & { lastCross: number }> = [];
    for (const player of this.players.values()) {
      if (!this.isRacing(player.id)) continue;
      const self = player.id === this.self.id;
      const latest = self ? null : this.samples.get(player.id)?.latest();
      const laps = self ? this.selfRace.laps : latest?.laps ?? 0;
      const lastCross = self ? this.selfRace.lastCross : latest?.lastCross ?? -1;
      const remoteFinish = latest && latest.finishTime >= 0 ? latest.finishTime : null;
      const time = this.finishTimes.get(player.id) ?? remoteFinish;
      rows.push({ id: player.id, name: player.name, laps, finished: time !== null && time !== undefined, time: time ?? null, self, lastCross, cross: lastCross, best: this.lapLog.get(player.id)?.best ?? -1 });
    }
    // Laps, then who got there first.
    for (const row of rows) {
      if (row.finished) {
        row.laps = this.finishLaps.get(row.id) ?? (this.snapshot.minutes > 0 ? row.laps : Math.min(row.laps, this.snapshot.laps));
        row.lastCross = row.time ?? row.lastCross;
        row.cross = row.lastCross;
      }
    }
    rows.sort(
      (a, b) => b.laps - a.laps || (a.lastCross < 0 ? Infinity : a.lastCross) - (b.lastCross < 0 ? Infinity : b.lastCross)
    );
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      laps: row.laps,
      finished: row.finished,
      time: row.time,
      self: row.self,
      cross: row.cross,
      best: row.best,
    }));
  }

  // --- what the boards and the announcer show and say ------------------------------

  /** Seconds to the event's next race, or null. (Never more than the gap, which waits for the announcer: see AFTER_TALK_MS.) */
  nextLeft(): number | null {
    const left = this.nextMs();
    return left === null ? null : Math.min(left / 1000, this.mostGap());
  }

  private nextMs(): number | null {
    if (this.nextHeld >= 0) return this.nextHeld;
    return this.nextAt ? Math.max(0, this.nextAt - performance.now()) : null;
  }

  private mostGap() {
    return this.eventState?.config.gapSeconds ?? Infinity;
  }

  /** The event race that's next, between races (null: none). */
  nextDue(): RE.EventRace | null {
    const ev = this.eventState;
    if (!ev || this.busy || !["seeding", "qualifying", "finals"].includes(ev.stage)) return null;
    return RE.nextRace(ev);
  }

  /** Between an event's races the track is for the drivers in the next one. */
  canDrive(id: string = this.self.id): boolean {
    if (this.busy) return this.isRacing(id);
    const next = this.nextDue();
    return !next || this.eventState?.config.gapSeconds === undefined || next.drivers.includes(id);
  }

  private get shownRace(): RE.EventRace | null {
    return (this.raceIndex >= 0 && this.eventState?.races[this.raceIndex]) || null;
  }

  /** A car's number in the current (or last) race. */
  carNumber(id: string) {
    const race = this.shownRace;
    if (race) return RB.carNumber(race, id);
    const ids = this.snapshot.drivers.length ? this.snapshot.drivers : this.snapshot.players.map((p) => p.id);
    return ids.indexOf(id) + 1;
  }

  private boardRows() {
    const cars = this.snapshot.standings.map((r) => ({ id: r.id, car: this.carNumber(r.id), name: r.name, laps: r.laps, cross: r.cross, best: r.best }));
    // Once it's over: what they did, not what they were heading for.
    const total = this.snapshot.phase === "results" ? Math.min(0.001, this.snapshot.minutes) : this.snapshot.minutes * 60;
    return RB.boardRows(cars, total, this.shownRace ? this.eventState : null, this.raceIndex);
  }

  /** What the race information board and the TV show. */
  boardState(): RB.BoardState {
    const now = performance.now();
    const { phase, raceTitle, laps, standings } = this.snapshot;
    const ev = this.eventState;
    const out: RB.BoardState = { timer: null, number: 0, round: 0, laps: 0, title: this.track.name ?? "", caption: "", rows: [] };
    const mostLaps = Math.max(0, ...standings.map((r) => r.laps));
    const what = this.snapshot.minutes > 0 && !ev ? `${this.snapshot.minutes} minute race` : raceTitle || `${laps} laps`;
    let shown: RE.EventRace | null; // the event race the clock and number are for
    if (this.busy) {
      const start = this.startAtLocal;
      out.timer = now >= start ? (now - start) / 1000 : Math.ceil(Math.max(0, this.countTo - now) / 1000);
      shown = this.shownRace;
      out.caption = what;
      if (phase === "countdown" && shown && ev) out.rows = RB.lineUp(ev, shown);
      else {
        out.rows = this.boardRows();
        out.laps = mostLaps;
      }
    } else {
      shown = this.nextDue();
      const left = this.nextLeft();
      out.timer = left === null ? null : Math.ceil(left);
      const waiting = out.timer === null || out.timer > 60 || this.nextHeld >= 0 || (this.nextMs() ?? 0) > this.mostGap() * 1000;
      if (phase === "results" && (!shown || waiting)) {
        out.rows = this.boardRows();
        out.laps = mostLaps;
        out.caption = `Result: ${what}`;
      } else if (shown && ev) {
        out.rows = RB.lineUp(ev, shown);
        out.caption = `Next: ${RE.raceTitle(shown)}`;
      } else if (this.snapshot.practice) {
        const p = this.snapshot.practice;
        out.timer = p.over ? null : Math.ceil(this.practiceLeft());
        out.caption = p.over ? "Practice is over" : `Practice · ${p.minutes} min`;
        out.rows = RB.boardRows(p.rows.map((r) => ({ id: r.id, car: this.carNumber(r.id), name: r.name, laps: r.laps, cross: -1, best: r.best })), 0);
        out.laps = Math.max(0, ...p.rows.map((r) => r.laps));
      }
      const wait = this.waitText();
      if (wait) out.caption = wait;
      if (ev?.stage === "break") {
        out.timer = this.breakEndsAt ? Math.ceil(Math.max(0, this.breakEndsAt - now) / 1000) : null;
        out.title = "Comfort break";
      }
    }
    if (shown && ev) {
      out.number = RB.raceNumber(ev, shown);
      out.round = RB.roundNumber(shown);
    }
    return out;
  }

  /** What the announcer needs to know, or null outside an event's races. */
  announcement(): Announcement | null {
    const ev = this.eventState;
    if (!ev || ev.config.gapSeconds === undefined || (this.busy && this.raceIndex < 0)) return null;
    const now = performance.now();
    const { phase, standings, drivers } = this.snapshot;
    const index = this.busy ? this.raceIndex : ev.current;
    const race = ev.races[index];
    const number = (id: string) => this.carNumber(id);
    const out: Announcement = {
      id: `${ev.id ?? ""}:${index}`,
      name: race ? RB.spokenName(race) : "",
      kind: race?.kind === "final" ? "final" : "heat",
      gap: ev.config.gapSeconds,
      left: null,
      since: null,
      minutes: race?.minutes ?? 0,
      order: [],
      standings: [],
      finished: [],
      over: null,
    };
    if (this.busy) {
      if (phase === "countdown") out.left = (this.countTo - now) / 1000;
      out.since = (now - this.startAtLocal) / 1000;
      out.order = drivers.map(number);
    } else if (this.nextAt && this.nextDue()) out.left = (this.nextAt - now) / 1000;
    if (this.raceIndex >= 0 && (phase === "racing" || phase === "results")) {
      const results = phase === "results";
      out.standings = standings.map((r) => number(r.id));
      out.finished = standings.filter((r) => (results ? this.finishTimes.has(r.id) : r.finished)).map((r) => number(r.id));
      if (results) out.over = { id: `${ev.id ?? ""}:${this.raceIndex}`, order: standings.filter((r) => r.laps > 0).map((r) => number(r.id)) };
    }
    return out;
  }

  // --- race event (host) ----------------------------------------------------------

  /** Starts setting up an event with everyone in the room. */
  createEvent() {
    if (this.connection.role !== "host" || this.eventState || this.snapshot.changingTrack) return;
    this.endPractice();
    this.emit({ practice: null });
    this.trying = "";
    const ev = RE.newEvent(
      this.sortedPlayers().filter((p) => this.knowsMeetings(p.id)).map((p) => ({ id: p.id, name: p.name })),
      { classes: [this.classChoices().includes(this.speedClass) ? this.speedClass : "club"] }
    );
    ev.id = newEventId();
    ev.trackName = this.track.name ?? "";
    this.eventState = ev;
    this.publishEvent();
  }

  setEventConfig(config: Partial<RE.EventConfig>) {
    const ev = this.eventState;
    if (this.connection.role !== "host" || !ev || ev.stage !== "setup") return;
    const next = { ...ev.config, ...config };
    next.classes = next.classes.filter((c) => this.classChoices().includes(c));
    RE.setConfig(ev, next);
    this.publishEvent();
  }

  /** The classes a meeting here can have (rooms on the website are indoors: no 1:5 cars). */
  classChoices(): string[] {
    const everyone = (c: string) =>
      !(NEW_CLASSES as string[]).includes(c) ||
      this.connection.role !== "host" ||
      !!this.eventState?.config.classes.includes(c) ||
      [...this.meetingOf.values()].every((can) => can.classes.includes(c));
    return Object.keys(RE.CLASS_NAMES).filter((c) => c in SPEED_CLASSES && everyone(c));
  }

  /** Has this player's version got classes and computer drivers in its meetings? */
  knowsMeetings(id: string) {
    if (id === this.self.id) return true;
    const can = this.meetingOf.get(id);
    const racing = this.eventState?.config.classes ?? [];
    return !!can && can.version >= MEETING && NEW_CLASSES.every((c) => !racing.includes(c) || can.classes.includes(c));
  }

  /** We go in for a class, or come out of it (while it's being set up). */
  eventEnter(cls: string, on: boolean) {
    const ev = this.eventState;
    if (!ev || ev.stage !== "setup") return;
    if (on) this.trying = cls;
    if (this.connection.role !== "host") this.connection.sendControl({ t: "enter", cls, on });
    else if (RE.enter(ev, this.self.id, cls, on)) this.publishEvent();
  }

  /** Host: puts another driver in for a class, or takes them out of it. */
  eventEnterFor(id: string, cls: string, on: boolean) {
    const ev = this.eventState;
    if (this.connection.role === "host" && ev && RE.enter(ev, id, cls, on)) this.publishEvent();
  }

  /** Set-up: the class of ours to drive meanwhile. */
  tryClass(cls: string) {
    this.trying = cls;
    this.emit({});
  }

  /** Host: how good a computer driver is, between its races. */
  eventLevel(id: string, level: RE.Level) {
    const ev = this.eventState;
    if (this.connection.role === "host" && ev && this.canSetLevel(id) && RE.setLevel(ev, id, level)) this.publishEvent();
  }

  eventAllLevels(level: RE.Level) {
    const ev = this.eventState;
    if (this.connection.role !== "host" || !ev || this.busy) return;
    RE.setAllLevels(ev, level);
    this.publishEvent();
  }

  canSetLevel(id: string) {
    return !(this.busy && this.eventRace && this.snapshot.drivers.includes(id));
  }

  /** The class everyone's car is for the meeting's race now, or ours is for our next one ("": whatever it is already). */
  meetingClass(): string {
    const ev = this.eventState;
    if (!ev) return "";
    if (this.busy) return ev.races[this.raceIndex]?.cls ?? "";
    if (ev.stage === "setup") {
      const mine = RE.entryOf(ev, this.self.id)?.classes ?? [];
      return mine.includes(this.trying) ? this.trying : mine[0] ?? "";
    }
    const next = this.nextDue();
    return next?.drivers.includes(this.self.id) ? next.cls : "";
  }

  /** The host's rules for a class's cars, while the meeting's on. */
  limits(cls: string): RE.Limits {
    const ev = this.eventState;
    return ev && ev.stage !== "done" ? RE.limitsFor(ev, cls) : {};
  }

  eventAllocateRandom() {
    const ev = this.eventState;
    if (this.connection.role === "host" && ev && RE.canEditHeats(ev)) {
      RE.allocateRandom(ev);
      this.publishEvent();
    }
  }

  eventMove(id: string, heat: number, from = -1) {
    const ev = this.eventState;
    if (this.connection.role === "host" && ev && RE.moveDriver(ev, id, heat, from)) this.publishEvent();
  }

  /** Host: where a driver can be put in a meeting that's being run (raceEvent.ts). */
  eventPlaces(id: string): RE.Place[] {
    const ev = this.eventState;
    return this.connection.role === "host" && ev && this.players.has(id) && this.knowsMeetings(id) ? RE.places(ev, id, this.busy && this.eventRace) : [];
  }

  /** Host: puts a driver there. */
  eventPlace(id: string, to: RE.Place) {
    const ev = this.eventState;
    const player = this.players.get(id);
    if (this.connection.role !== "host" || !ev || !player) return;
    if (RE.place(ev, id, player.name, to, this.busy && this.eventRace)) this.publishEvent();
    else this.emit({ message: "That's just started, or it's full." });
  }

  eventStart() {
    const ev = this.eventState;
    if (this.connection.role !== "host" || !ev || ev.stage !== "setup") return;
    RE.startEvent(ev);
    if ((ev.stage as RE.EventStage) === "setup") return; // (nobody's in it)
    this.scheduleNext();
    this.publishEvent();
  }

  /** Host: when the last race ended, while its announcements go on (0: they're done), and whether any were heard. */
  private overAt = 0;
  private talked = false;

  /** Host, every frame: whether its announcer's talking. After a race, what's next waits until it has finished, and AFTER_TALK_MS more. */
  announcing(on: boolean) {
    const ev = this.eventState;
    if (!this.overAt || !ev) return;
    const now = performance.now();
    if (on) this.talked = true;
    else if (now - this.overAt < 1500) return; // (it takes a moment to start)
    const done = !on || now - this.overAt > MOST_TALK_MS;
    if (done) {
      this.overAt = 0;
      if (!this.talked) return; // (it's off)
    }
    const next = now + AFTER_TALK_MS + ev.config.gapSeconds * 1000;
    const ends = now + AFTER_TALK_MS + ev.config.breakMinutes * 60000;
    const late = Math.max(this.nextAt ? next - this.nextAt : 0, this.breakEndsAt ? ends - this.breakEndsAt : 0);
    if (!done && late < 1000) return; // (told to everyone a second at a time)
    if (this.nextAt) this.nextAt = next;
    if (this.breakEndsAt) this.breakEndsAt = ends;
    this.publishEvent();
  }

  /** The countdown to the event's next race starts (seconds 0: the usual gap), after a pause of afterMs. */
  private scheduleNext(seconds = 0, afterMs = 0) {
    const ev = this.eventState;
    this.nextHeld = -1;
    this.overAt = 0;
    this.nextAt =
      ev && ["seeding", "qualifying", "finals"].includes(ev.stage) && RE.nextRace(ev)
        ? performance.now() + (seconds || ev.config.gapSeconds) * 1000 + afterMs
        : 0;
  }

  /** Host: stops the countdown to the next race, or carries on with it. */
  eventHold(on: boolean) {
    if (this.connection.role !== "host" || !this.eventState || this.busy || this.waiting) return;
    this.overAt = 0;
    if (on && this.nextAt) {
      this.nextHeld = Math.max(LOCK_MS, this.nextAt - performance.now());
      this.nextAt = 0;
    } else if (!on && this.nextHeld >= 0) {
      this.nextAt = performance.now() + this.nextHeld;
      this.nextHeld = -1;
    }
    this.publishEvent();
  }

  /** Host: no more waiting: cars to their places, and the start in 30 seconds. */
  eventSkip() {
    if (this.connection.role !== "host" || !this.eventState || this.busy) return;
    const me = this.players.get(this.self.id);
    if (me && this.dueDrivers().includes(me.id)) me.ready = true;
    this.overAt = 0;
    this.nextAt = performance.now() + LOCK_MS;
    this.nextHeld = -1;
    this.readyOrHold();
  }

  /** Host: gets the event's next race going, or holds its countdown for drivers who aren't ready. */
  private readyOrHold() {
    if (this.notReady().length > 0) {
      this.waiting = true;
      this.nextHeld = LOCK_MS;
      this.nextAt = 0;
      this.publishEvent();
    } else {
      this.waiting = false;
      this.startEventRace();
    }
    this.publishRoster();
  }

  /** The comfort break is over (or the host starts the finals early). seconds: until the first of them (0: the usual gap). */
  eventStartFinals(seconds = 0) {
    const ev = this.eventState;
    if (this.connection.role !== "host" || !ev || ev.stage !== "break") return;
    this.breakEndsAt = 0;
    RE.startFinals(ev);
    this.paperRaces();
    if ((ev.stage as RE.EventStage) === "done") this.onEventSave(ev);
    this.scheduleNext(seconds);
    this.publishEvent();
  }

  endEvent() {
    if (this.connection.role !== "host" || !this.eventState) return;
    this.eventState = null;
    this.breakEndsAt = 0;
    this.overAt = 0;
    this.nextAt = 0;
    this.nextHeld = -1;
    this.raceIndex = -1;
    this.eventRace = false;
    this.waiting = false;
    this.trying = "";
    this.seatComputers([]);
    this.connection.sendControl({ t: "event", event: null });
    this.emit({ event: null, breakEndsAt: 0, nextAt: 0, nextHeld: -1 });
    this.publishRoster();
  }

  /** cars: how many the announcer will call (below 0: the race wasn't run). */
  private afterEventRace(cars = -1) {
    const ev = this.eventState;
    if (!ev) return;
    this.paperRaces();
    const talk = cars >= 0 ? RACE_OVER_MS + RACE_OVER_CAR_MS * cars + AFTER_TALK_MS : 0;
    if (ev.stage === "break") {
      if (ev.config.breakOn) this.breakEndsAt = performance.now() + ev.config.breakMinutes * 60000 + talk;
      this.onEventSave(ev);
    } else if (ev.stage === "done") this.onEventSave(ev);
    this.scheduleNext(0, talk);
    if (cars >= 0) {
      this.overAt = performance.now();
      this.talked = false;
    }
    this.publishEvent();
  }

  /** Races with only computer drivers in them aren't run. */
  private paperRaces() {
    const ev = this.eventState;
    while (ev && ["seeding", "qualifying", "finals"].includes(ev.stage)) {
      const next = RE.nextRace(ev);
      if (!next || !RE.onlyComputers(ev, next)) return;
      RE.record(ev, RE.paperResults(ev, next));
    }
  }

  /** In setup the entries follow who's in the room. */
  private syncEntries() {
    const ev = this.eventState;
    if (!ev || ev.stage !== "setup") return;
    for (const id of RE.people(ev)) if (!this.players.has(id)) RE.removeDriver(ev, id);
    for (const p of this.sortedPlayers()) if (this.knowsMeetings(p.id)) RE.addPerson(ev, p.id, p.name);
  }

  private publishEvent() {
    const ev = this.eventState;
    const message: Record<string, unknown> = { t: "event", event: ev };
    if (this.breakEndsAt) message.breakLeft = Math.max(0, this.breakEndsAt - performance.now());
    const gap = this.nextMs();
    if (gap !== null) {
      message.nextLeft = gap;
      message.nextHeld = this.nextHeld >= 0;
    }
    for (const p of this.sortedPlayers()) if (p.id !== this.self.id && this.knowsMeetings(p.id)) this.connection.sendControl(message, p.id);
    // A copy, so the page sees each change.
    this.emit({
      event: ev ? (JSON.parse(JSON.stringify(ev)) as RE.RaceEvent) : null,
      breakEndsAt: this.breakEndsAt,
      nextAt: this.nextAt,
      nextHeld: this.nextHeld,
    });
  }

  // --- remote cars -----------------------------------------------------------------

  /** Each other player's car, as it should be drawn now. */
  remoteCars(): Array<{ id: string; name: string; livery: LiveryId; car: CarId; pose: CarPose }> {
    const out: Array<{ id: string; name: string; livery: LiveryId; car: CarId; pose: CarPose }> = [];
    const now = this.clock();
    for (const [id, stream] of this.samples) {
      const player = this.players.get(id);
      if (this.busy && !this.isRacing(id)) continue; // watching this race
      if (!this.canDrive(id)) continue; // not their practice
      if (!player || now - stream.heard > 3000) continue;
      const pose = this.live.get(id) ?? stream.pose(now); // (one we're driving: just where it is)
      if (pose) out.push({ id, name: player.name, livery: player.livery, car: player.car ?? "tc", pose });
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
