// The rules of a race event (heats, qualifying, finals) on a plain object the
// host sends to everyone in the room and saves to Firestore (raceEvents). The
// Godot game has the same rules in scripts/online/race_event.gd: change both
// together. tools/raceEventCases.json (written by the game's
// tools/race_event_test.gd) checks they agree: node tools/raceEventCheck.ts
//
// Stages: setup -> (seeding) -> qualifying -> break -> finals -> done.
// A result is laps completed and the race time (s) of the crossing that
// finished them; a driver who didn't run has no result.

export const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const MAX_HEAT = 6;

export type EventConfig = {
  rounds: number;
  heatMinutes: number;
  ranking: "split" | "rounds";
  countBest: number;
  seeding: boolean;
  seedMinutes: number;
  finalSize: number;
  finalMinutes: number;
  bumpUps: boolean;
  bumpCount: number;
  aLegs: number;
  aCountBest: number;
  breakOn: boolean;
  breakMinutes: number;
  /** From the end of a race to the start of the next. */
  gapSeconds: number;
};

export type RaceResult = { id: string; laps: number; time: number };

export type EventRace = {
  kind: "seed" | "qual" | "final";
  round: number;
  heat: number;
  letter: string;
  leg: number;
  legs?: number;
  minutes: number;
  drivers: string[];
  results: RaceResult[] | null;
};

export type EventStage = "setup" | "seeding" | "qualifying" | "break" | "finals" | "done";

export type RaceEvent = {
  id?: string;
  trackName?: string;
  config: EventConfig;
  entries: Array<{ id: string; name: string }>;
  stage: EventStage;
  heats: string[][];
  races: EventRace[];
  finals: Array<{ letter: string; drivers: string[] }>;
  current: number;
};

export const DEFAULT_CONFIG: EventConfig = {
  rounds: 3,
  heatMinutes: 5,
  ranking: "split",
  countBest: 2,
  seeding: false,
  seedMinutes: 2,
  finalSize: 6,
  finalMinutes: 5,
  bumpUps: false,
  bumpCount: 2,
  aLegs: 1,
  aCountBest: 1,
  breakOn: false,
  breakMinutes: 10,
  gapSeconds: 120,
};

const clampInt = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** Config with every value in range (missing values take the defaults). */
export function cleanConfig(c: Partial<Record<keyof EventConfig, unknown>> = {}): EventConfig {
  const d = DEFAULT_CONFIG;
  const rounds = clampInt(c.rounds ?? d.rounds, 1, 10, d.rounds);
  const finalSize = clampInt(c.finalSize ?? d.finalSize, 2, MAX_HEAT, d.finalSize);
  const aLegs = clampInt(c.aLegs ?? d.aLegs, 1, 5, d.aLegs);
  return {
    rounds,
    heatMinutes: clampInt(c.heatMinutes ?? d.heatMinutes, 1, 30, d.heatMinutes),
    ranking: c.ranking === "rounds" ? "rounds" : "split",
    countBest: clampInt(c.countBest ?? d.countBest, 1, rounds, d.countBest),
    seeding: c.seeding === true,
    seedMinutes: clampInt(c.seedMinutes ?? d.seedMinutes, 1, 10, d.seedMinutes),
    finalSize,
    finalMinutes: clampInt(c.finalMinutes ?? d.finalMinutes, 1, 30, d.finalMinutes),
    bumpUps: c.bumpUps === true,
    bumpCount: clampInt(c.bumpCount ?? d.bumpCount, 1, finalSize - 1, d.bumpCount),
    aLegs,
    aCountBest: clampInt(c.aCountBest ?? d.aCountBest, 1, aLegs, d.aCountBest),
    breakOn: c.breakOn === true,
    breakMinutes: clampInt(c.breakMinutes ?? d.breakMinutes, 1, 60, d.breakMinutes),
    gapSeconds: Math.min(600, Math.max(30, Math.round((Number(c.gapSeconds ?? d.gapSeconds) || d.gapSeconds) / 30) * 30)),
  };
}

export function newEvent(entries: Array<{ id: string; name?: string }>, config: Partial<EventConfig> = {}): RaceEvent {
  const ev: RaceEvent = {
    config: cleanConfig(config),
    entries: entries.map((e) => ({ id: String(e.id), name: String(e.name ?? "Driver") })),
    stage: "setup",
    heats: [],
    races: [],
    finals: [],
    current: 0,
  };
  allocate(ev, ev.entries.map((e) => e.id));
  return ev;
}

export function entryName(ev: RaceEvent, id: string) {
  return ev.entries.find((e) => e.id === id)?.name ?? "Driver";
}

/** Heats for drivers in order fastest first: as even as possible, at most 6 each, the fastest in the last heat. */
export function heatsFromOrder(order: string[]): string[][] {
  const n = order.length;
  if (n === 0) return [];
  const count = Math.ceil(n / MAX_HEAT);
  const heats: string[][] = [];
  let at = 0;
  for (let h = 0; h < count; h++) {
    const size = Math.floor(n / count) + (h < n % count ? 1 : 0);
    heats.push(order.slice(at, at + size));
    at += size;
  }
  return heats.reverse();
}

export function allocate(ev: RaceEvent, order: string[]) {
  ev.heats = heatsFromOrder(order);
}

function shuffle<T>(a: T[], random: () => number) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

export function allocateRandom(ev: RaceEvent, random: () => number = Math.random) {
  const ids = ev.entries.map((e) => e.id);
  shuffle(ids, random);
  allocate(ev, ids);
  rebuildQualifying(ev);
}

export function canEditHeats(ev: RaceEvent) {
  if (ev.stage === "setup") return true;
  return ev.stage === "qualifying" && !ev.races.some((r) => r.kind === "qual" && r.results !== null);
}

/** Moves a driver to another heat; heat === heats.length makes a new heat. False if full. */
export function moveDriver(ev: RaceEvent, id: string, heat: number) {
  if (!canEditHeats(ev) || heat < 0 || heat > ev.heats.length) return false;
  if (heat < ev.heats.length && ev.heats[heat].length >= MAX_HEAT) return false;
  ev.heats = ev.heats.map((h) => h.filter((x) => x !== id));
  if (heat === ev.heats.length) ev.heats.push([]);
  ev.heats[heat].push(id);
  ev.heats = ev.heats.filter((h) => h.length > 0);
  rebuildQualifying(ev);
  return true;
}

function finalStarted(ev: RaceEvent, letter: string) {
  return ev.races.some((r) => r.kind === "final" && r.letter === letter && r.results !== null);
}

/** Drops a driver who left: out of the heats and any race not yet run. */
export function removeDriver(ev: RaceEvent, id: string) {
  ev.entries = ev.entries.filter((e) => e.id !== id);
  ev.heats = ev.heats.map((h) => h.filter((x) => x !== id)).filter((h) => h.length > 0);
  for (let i = ev.current; i < ev.races.length; i++) ev.races[i].drivers = ev.races[i].drivers.filter((x) => x !== id);
  for (const f of ev.finals) {
    if (ev.stage !== "finals" || !finalStarted(ev, f.letter)) f.drivers = f.drivers.filter((x) => x !== id);
  }
}

function makeRace(kind: EventRace["kind"], round: number, heat: number, letter: string, leg: number, minutes: number, drivers: string[]): EventRace {
  return { kind, round, heat, letter, leg, minutes, drivers: [...drivers], results: null };
}

/** Starts the event: the seeding run or the first qualifying round. */
export function startEvent(ev: RaceEvent, random: () => number = Math.random) {
  if (ev.stage !== "setup" || ev.entries.length < 1) return;
  ev.races = [];
  ev.current = 0;
  if (ev.config.seeding) {
    const ids = ev.entries.map((e) => e.id);
    shuffle(ids, random);
    heatsFromOrder(ids).forEach((heat, i) => ev.races.push(makeRace("seed", 1, i + 1, "", 1, ev.config.seedMinutes, heat)));
    ev.stage = "seeding";
  } else {
    ev.stage = "qualifying";
    rebuildQualifying(ev);
  }
}

/** The qualifying races from the heats: every round, heat by heat. */
export function rebuildQualifying(ev: RaceEvent) {
  if (ev.stage !== "qualifying") return;
  ev.races = ev.races.filter((r) => r.kind !== "qual");
  for (let round = 1; round <= ev.config.rounds; round++) {
    ev.heats.forEach((heat, i) => ev.races.push(makeRace("qual", round, i + 1, "", 1, ev.config.heatMinutes, heat)));
  }
}

export function nextRace(ev: RaceEvent): EventRace | null {
  return ev.current < ev.races.length ? ev.races[ev.current] : null;
}

export function raceTitle(race: EventRace) {
  if (race.kind === "seed") return `Seeding · Heat ${race.heat}`;
  if (race.kind === "qual") return `Qualifying round ${race.round} · Heat ${race.heat}`;
  return `${race.letter} Final` + ((race.legs ?? 1) > 1 ? ` · Leg ${race.leg}` : "");
}

/** a before b: more laps, then the earlier time (exact ties: by driver id). */
export function better(a: { id?: string; laps: number; time: number }, b: { id?: string; laps: number; time: number }) {
  if (a.laps !== b.laps) return a.laps > b.laps;
  if (a.time !== b.time) return a.time < b.time;
  return (a.id ?? "") < (b.id ?? "");
}

/** A comparator for Array.sort from a "before" test. */
const order =
  <T,>(before: (a: T, b: T) => boolean) =>
  (a: T, b: T) =>
    before(a, b) ? -1 : before(b, a) ? 1 : 0;

const none = (r: RaceResult | null | undefined) => r ?? { id: "", laps: 0, time: Infinity };

function resultIn(race: EventRace, id: string) {
  return race.results?.find((r) => r.id === id) ?? null;
}

function position(race: EventRace, id: string) {
  if (!race.results) return 0;
  const i = race.results.findIndex((r) => r.id === id);
  return i < 0 ? 0 : i + 1;
}

/** Records the results of the current race and moves the event on. */
export function record(ev: RaceEvent, results: RaceResult[]) {
  const race = nextRace(ev);
  if (!race) return;
  race.results = results
    .filter((r) => race.drivers.includes(String(r.id)))
    .map((r) => ({ id: String(r.id), laps: Math.trunc(Number(r.laps)), time: Number(r.time) }))
    .sort(order(better));
  ev.current += 1;
  if (ev.current < ev.races.length) return;
  if (ev.stage === "seeding") {
    ev.heats = heatsFromOrder(seedingOrder(ev));
    ev.stage = "qualifying";
    rebuildQualifying(ev);
  } else if (ev.stage === "qualifying") {
    ev.finals = finalSplit(
      qualifyingTable(ev).map((r) => r.id),
      ev.config
    );
    ev.stage = "break";
  } else if (ev.stage === "finals") {
    nextFinal(ev, race);
  }
}

export function seedingOrder(ev: RaceEvent) {
  const rows = ev.entries.map((e) => {
    let best: RaceResult | null = null;
    for (const race of ev.races) if (race.kind === "seed") best = resultIn(race, e.id) ?? best;
    return { ...none(best), id: e.id };
  });
  return rows.sort(order(better)).map((r) => r.id);
}

export type QualifyingRow = {
  id: string;
  name: string;
  results: Array<RaceResult | null>;
  positions: number[];
  best: RaceResult | null;
  points: number;
  counted: number[];
};

/** The qualifying table, best first. */
export function qualifyingTable(ev: RaceEvent): QualifyingRow[] {
  const cfg = ev.config;
  const n = ev.entries.length;
  const rows: QualifyingRow[] = ev.entries.map((e) => ({
    id: e.id,
    name: e.name,
    results: Array(cfg.rounds).fill(null),
    positions: Array(cfg.rounds).fill(0),
    best: null,
    points: 0,
    counted: [],
  }));
  for (let round = 1; round <= cfg.rounds; round++) {
    const all: RaceResult[] = [];
    for (const race of ev.races) if (race.kind === "qual" && race.round === round && race.results) all.push(...race.results);
    all.sort(order(better));
    all.forEach((r, i) => {
      const row = rows.find((x) => x.id === r.id);
      if (row) {
        row.results[round - 1] = r;
        row.positions[round - 1] = i + 1;
      }
    });
  }
  for (const row of rows) {
    for (const r of row.results) if (r && (!row.best || better(r, row.best))) row.best = r;
    const pts = row.positions.map((p) => (p > 0 ? p : n + 1));
    const idx = [...Array(cfg.rounds).keys()].sort((a, b) => pts[a] - pts[b] || a - b);
    row.counted = idx.slice(0, cfg.countBest);
    row.points = row.counted.reduce((sum, i) => sum + pts[i], 0);
  }
  if (cfg.ranking === "rounds") {
    rows.sort(
      order((a, b) => {
        if (a.points !== b.points) return a.points < b.points;
        const x = none(a.best);
        const y = none(b.best);
        if (better(x, y) !== better(y, x)) return better(x, y);
        return a.id < b.id;
      })
    );
  } else {
    rows.sort(order(compareSplit));
  }
  return rows;
}

/** Split: best result, then the next best, and so on. */
function compareSplit(a: QualifyingRow, b: QualifyingRow) {
  const ra = a.results.filter((r): r is RaceResult => r !== null).sort(order(better));
  const rb = b.results.filter((r): r is RaceResult => r !== null).sort(order(better));
  for (let i = 0; i < Math.max(ra.length, rb.length); i++) {
    const x = none(ra[i]);
    const y = none(rb[i]);
    if (better(x, y)) return true;
    if (better(y, x)) return false;
  }
  return a.id < b.id;
}

/** Finals from the qualifying order, A first. With bump-ups every final but the lowest keeps places for drivers bumped up. */
export function finalSplit(order_: string[], cfg: EventConfig) {
  const n = order_.length;
  const size = cfg.finalSize;
  const direct = size - (cfg.bumpUps ? cfg.bumpCount : 0);
  let count = n <= size ? 1 : 1 + Math.ceil((n - size) / direct);
  count = Math.min(count, LETTERS.length);
  const finals: RaceEvent["finals"] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const take = i < count - 1 ? direct : n - at;
    finals.push({ letter: LETTERS[i], drivers: order_.slice(at, at + take) });
    at += take;
  }
  return finals;
}

/** The comfort break is over: the lowest final goes first. */
export function startFinals(ev: RaceEvent) {
  if (ev.stage !== "break" || ev.finals.length === 0) return;
  ev.stage = "finals";
  addFinal(ev, ev.finals.length - 1, 1);
}

function addFinal(ev: RaceEvent, index: number, leg: number) {
  const f = ev.finals[index];
  const race = makeRace("final", 0, 0, f.letter, leg, ev.config.finalMinutes, f.drivers);
  race.legs = index === 0 ? ev.config.aLegs : 1;
  ev.races.push(race);
}

function nextFinal(ev: RaceEvent, done: EventRace) {
  const index = LETTERS.indexOf(done.letter);
  if (index === 0) {
    if (done.leg < ev.config.aLegs) addFinal(ev, 0, done.leg + 1);
    else ev.stage = "done";
    return;
  }
  if (ev.config.bumpUps) {
    for (const r of (done.results ?? []).slice(0, ev.config.bumpCount)) ev.finals[index - 1].drivers.push(r.id);
  }
  addFinal(ev, index - 1, 1);
}

export type FinalRow = {
  id: string;
  name: string;
  results: Array<RaceResult | null>;
  positions: number[];
  points: number;
  counted: number[];
  best: RaceResult | null;
  bestPosition: number;
};

/** A final's table, best first. Several legs: position points, the best aCountBest count, ties by the best single leg. */
export function finalTable(ev: RaceEvent, letter: string): FinalRow[] {
  const legs = ev.races.filter((r) => r.kind === "final" && r.letter === letter);
  const drivers = ev.finals.find((f) => f.letter === letter)?.drivers ?? [];
  const n = drivers.length;
  const count = letter === "A" ? ev.config.aCountBest : 1;
  const rows: FinalRow[] = drivers.map((id) => {
    const results = legs.map((race) => resultIn(race, id));
    const positions = legs.map((race) => position(race, id));
    let best: RaceResult | null = null;
    for (const r of results) if (r && (!best || better(r, best))) best = r;
    const run = [...legs.keys()].filter((i) => legs[i].results !== null);
    const pts: Record<number, number> = {};
    for (const i of run) pts[i] = positions[i] > 0 ? positions[i] : n + 1;
    run.sort((a, b) => pts[a] - pts[b] || a - b);
    const counted = run.slice(0, count);
    const placed = positions.filter((p) => p > 0);
    return {
      id,
      name: entryName(ev, id),
      results,
      positions,
      points: counted.reduce((sum, i) => sum + pts[i], 0),
      counted,
      best,
      bestPosition: placed.length ? Math.min(...placed) : n + 1,
    };
  });
  return rows.sort(
    order((a, b) => {
      if (a.points !== b.points) return a.points < b.points;
      if (a.bestPosition !== b.bestPosition) return a.bestPosition < b.bestPosition;
      const x = none(a.best);
      const y = none(b.best);
      if (better(x, y) !== better(y, x)) return better(x, y);
      return a.id < b.id;
    })
  );
}

/** Everyone's overall position: the A final, then the B final (less anyone bumped up), and so on. */
export function overall(ev: RaceEvent) {
  const out: Array<{ id: string; name: string; position: number; letter: string }> = [];
  const placed = new Set<string>();
  for (const f of ev.finals) {
    for (const row of finalTable(ev, f.letter)) {
      if (placed.has(row.id)) continue;
      placed.add(row.id);
      out.push({ id: row.id, name: row.name, position: out.length + 1, letter: f.letter });
    }
  }
  return out;
}

/** "18/5:03.45" */
export function shortResult(r: RaceResult | null | undefined) {
  if (!r) return "—";
  const m = Math.floor(r.time / 60);
  return `${r.laps}/${m}:${(r.time - m * 60).toFixed(2).padStart(5, "0")}`;
}

/** "18 laps in 5:03.45" */
export function formatResult(r: RaceResult | null | undefined) {
  if (!r) return "—";
  const m = Math.floor(r.time / 60);
  return `${r.laps} lap${r.laps === 1 ? "" : "s"} in ${m}:${(r.time - m * 60).toFixed(2).padStart(5, "0")}`;
}

/** A stored event (raceEvents: heats as [{drivers}]) back in this shape. */
export function eventFromDoc(doc: Record<string, unknown>): RaceEvent & Record<string, unknown> {
  const heats = Array.isArray(doc.heats) ? doc.heats : [];
  return {
    ...doc,
    config: cleanConfig((doc.config as Partial<EventConfig>) ?? {}),
    entries: Array.isArray(doc.entries) ? (doc.entries as RaceEvent["entries"]) : [],
    stage: (doc.stage as EventStage) ?? "setup",
    heats: heats.map((h) => (Array.isArray((h as { drivers?: string[] })?.drivers) ? (h as { drivers: string[] }).drivers : [])),
    races: Array.isArray(doc.races) ? (doc.races as EventRace[]) : [],
    finals: Array.isArray(doc.finals) ? (doc.finals as RaceEvent["finals"]) : [],
    current: Number(doc.current) || 0,
  };
}

/** The event as raceEvents stores it (Firestore can't hold arrays of arrays). */
export function eventToDoc(ev: RaceEvent) {
  return {
    stage: ev.stage,
    config: ev.config,
    entries: ev.entries,
    races: ev.races,
    finals: ev.finals,
    current: ev.current,
    trackName: ev.trackName ?? "",
    heats: ev.heats.map((drivers) => ({ drivers })),
    drivers: ev.entries.map((e) => e.id),
  };
}
