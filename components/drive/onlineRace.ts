// An online race in a private room: who's in it, everyone's car (smoothed
// from their state packets), the shared race clock, and the lobby -> countdown
// -> race -> results flow. The connection itself is lib/online/room.ts.

import { RoomConnection, type LinkStatus, type RoomTrack } from "@/lib/online/room";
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
};

type Sample = CarPose & { at: number; laps: number; lastCross: number; finishTime: number };

const LIVERY_IDS = Object.keys(LIVERIES) as LiveryId[];
const SEND_INTERVAL_MS = 1000 / 30;
/** Remote cars are drawn this far in the past, so there is always a packet either side to blend between. */
const INTERPOLATION_DELAY_MS = 100;
const COUNTDOWN_MS = 4000;
/** After the first car finishes, the others have this long. */
const FINISH_WINDOW_MS = 45000;
const PACKET_FLOATS = 11;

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
  private firstFinishAt = 0;

  /** Called when the host starts a race: grid slot, local start time (ms since page load), laps. */
  onRaceStart: (slot: number, startAtLocal: number, laps: number) => void = () => undefined;
  onLobby: () => void = () => undefined;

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
    if (this.snapshot.phase === "racing" && this.finishTimes.size > 0) {
      const everyone = [...this.players.keys()].every((pid) => this.finishTimes.has(pid));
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
        this.beginRace(Number(message.startAt), Number(message.laps), (message.grid as string[]) ?? []);
        break;
      case "finish":
        if (!host) return;
        this.recordFinish(fromId, Number(message.time));
        break;
      case "results":
        if (host) return;
        for (const [id, time] of Object.entries((message.times as Record<string, number>) ?? {})) {
          this.finishTimes.set(id, time);
        }
        this.emit({ phase: "results", standings: this.computeStandings() });
        break;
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
    this.connection.sendControl({ t: "start", startAt, laps: this.snapshot.laps, grid });
    this.beginRace(startAt, this.snapshot.laps, grid);
  }

  backToLobby() {
    if (this.connection.role !== "host") return;
    this.connection.sendControl({ t: "lobby" });
    this.toLobby();
  }

  private toLobby() {
    this.finishTimes.clear();
    this.firstFinishAt = 0;
    this.emit({ phase: "lobby", standings: [] });
    this.onLobby();
  }

  private beginRace(startAtHost: number, laps: number, grid: string[]) {
    this.startAtHost = startAtHost;
    this.finishTimes.clear();
    this.firstFinishAt = 0;
    const slot = Math.max(0, grid.indexOf(this.self.id));
    this.emit({ phase: "countdown", laps, standings: [] });
    this.onRaceStart(slot, startAtHost - this.clockOffset, laps);
  }

  private recordFinish(id: string, time: number) {
    if (!Number.isFinite(time) || this.finishTimes.has(id)) return;
    this.finishTimes.set(id, time);
    if (!this.firstFinishAt) this.firstFinishAt = performance.now();
    if (this.connection.role === "host") {
      const everyone = [...this.players.keys()].every((pid) => this.finishTimes.has(pid));
      if (everyone) this.publishResults();
    }
  }

  private publishResults() {
    const times = Object.fromEntries(this.finishTimes);
    this.connection.sendControl({ t: "results", times });
    this.emit({ phase: "results", standings: this.computeStandings() });
  }

  // --- the local car -------------------------------------------------------------

  /** Local time (ms) the race started / starts. */
  get startAtLocal() {
    return this.startAtHost - this.clockOffset;
  }

  markRacing() {
    if (this.snapshot.phase === "countdown") this.emit({ phase: "racing" });
  }

  /** This player crossed the line for the last lap. */
  finish(time: number) {
    if (this.finishTimes.has(this.self.id)) return;
    if (this.connection.role === "host") this.recordFinish(this.self.id, time);
    else {
      this.finishTimes.set(this.self.id, time);
      this.connection.sendControl({ t: "finish", time });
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
    // Host: close the results once everyone's in, or a while after the winner.
    if (
      this.connection.role === "host" &&
      this.snapshot.phase === "racing" &&
      this.firstFinishAt &&
      now - this.firstFinishAt > FINISH_WINDOW_MS
    ) {
      this.publishResults();
    }
  }

  private selfRace = { laps: 0, lastCross: -1 };
  private standingsKey = "";

  private computeStandings(): Standing[] {
    const rows: Array<Standing & { lastCross: number }> = [];
    for (const player of this.players.values()) {
      const self = player.id === this.self.id;
      const latest = self ? null : this.samples.get(player.id)?.at(-1);
      const laps = self ? this.selfRace.laps : latest?.laps ?? 0;
      const lastCross = self ? this.selfRace.lastCross : latest?.lastCross ?? -1;
      const remoteFinish = latest && latest.finishTime >= 0 ? latest.finishTime : null;
      const time = this.finishTimes.get(player.id) ?? remoteFinish;
      rows.push({ id: player.id, name: player.name, laps, finished: time !== null && time !== undefined, time: time ?? null, self, lastCross });
    }
    rows.sort((a, b) => {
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

  // --- remote cars -----------------------------------------------------------------

  /** Each other player's car, as it should be drawn now. */
  remoteCars(now: number): Array<{ id: string; name: string; livery: LiveryId; pose: CarPose }> {
    const out: Array<{ id: string; name: string; livery: LiveryId; pose: CarPose }> = [];
    const renderAt = now - INTERPOLATION_DELAY_MS;
    for (const [id, list] of this.samples) {
      const player = this.players.get(id);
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
