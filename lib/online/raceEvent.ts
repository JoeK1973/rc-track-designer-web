// The rules of a race event (heats, qualifying, finals) on a plain object the
// host sends to everyone in the room and saves to Firestore (raceEvents). The
// Godot game has the same rules in scripts/online/race_event.gd: change both
// together. tools/raceEventCases.json (written by the game's
// tools/race_event_test.gd) checks they agree: node tools/raceEventCheck.ts
//
// Stages: setup -> (seeding) -> qualifying -> break -> finals -> done.
// A result is laps completed and the race time (s) of the crossing that
// finished them; a driver who didn't run has no result.
//
// A meeting has one or more car classes (config.classes), each with its own
// heats, table and finals; a driver can be in several. Every round runs all the
// classes' heats; the finals go lowest letter first, the A finals last. tag: the
// class's name, only when there's more than one.
//
// With config.fill, computer drivers (entries with an "ai" level, each in one
// class) fill every heat up to config.heatSize while the meeting is set up. They
// then race it like anyone else; the host drives them. A race that only has
// computer drivers isn't run (see paperResults).
//
// config.limits: the host's rules for a class's cars: {minFdr} or {tyres}.
//
// Events from before classes (saved ones, or an older host's) are brought up to
// date by upgradeEvent(): their one class is "".

export const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const MAX_HEAT = 8;
export const CLASS_NAMES: Record<string, string> = {
  beginner: "Beginner",
  club: "Novice",
  pro: "Club Racer",
  modified: "Modified",
  frontie: "Frontie",
  mtc: "MTC",
  f1: "F1 Modern",
  classic: "Formula Classic",
  tc5: "1:5 Touring",
};
/** The classes whose gearing (FDR) can be limited, and between what. */
export const GEARED = ["beginner", "club", "pro", "modified", "frontie", "mtc"];
export const FDR_LEAST = 3.5;
export const FDR_MOST = 9.0;
/** The ones that can be held to one kind of tyre. */
export const TYRED = ["classic"];
export const LEVELS = ["easy", "medium", "hard"] as const;
export type Level = (typeof LEVELS)[number];
// prettier-ignore
const COMPUTER_NAMES = ["Max", "Lena", "Ravi", "Sofia", "Tom", "Ella", "Kenji", "Nina", "Oscar", "Maya", "Hugo", "Ines",
  "Leo", "Zara", "Finn", "Clara", "Marco", "Aisha", "Noah", "Freya", "Diego", "Petra", "Sean", "Yuki",
  "Bruno", "Alma", "Karl", "Tess", "Omar", "Greta", "Luca", "Edie"];

/** The host's rules for a class's cars. */
export type Limits = { minFdr?: number; tyres?: "foam" | "rubber" };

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
  /** The most in a heat. */
  heatSize: number;
  /** Computer drivers in the empty places, and how good a new one is. */
  fill: boolean;
  fillLevel: Level;
  classes: string[];
  limits: Record<string, Limits>;
};

export type Entry = { id: string; name: string; classes: string[]; ai?: Level };
export type Heat = { cls: string; drivers: string[] };

export type RaceResult = { id: string; laps: number; time: number };

export type EventRace = {
  kind: "seed" | "qual" | "final";
  cls: string;
  tag: string;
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
  entries: Entry[];
  stage: EventStage;
  heats: Heat[];
  races: EventRace[];
  finals: Array<{ cls: string; letter: string; drivers: string[] }>;
  current: number;
};

export const DEFAULT_CONFIG: EventConfig = {
  rounds: 3,
  heatMinutes: 5,
  ranking: "split",
  countBest: 2,
  seeding: false,
  seedMinutes: 2,
  finalSize: 8,
  finalMinutes: 5,
  bumpUps: false,
  bumpCount: 2,
  aLegs: 1,
  aCountBest: 1,
  breakOn: false,
  breakMinutes: 10,
  gapSeconds: 120,
  heatSize: 8,
  fill: false,
  fillLevel: "medium",
  classes: ["club"],
  limits: {},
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
  // (in the order the game lists them, whichever way they were ticked)
  const wanted: unknown[] = Array.isArray(c.classes) ? c.classes : [];
  let classes = wanted.length === 1 && wanted[0] === "" ? [""] : Object.keys(CLASS_NAMES).filter((k) => wanted.includes(k));
  if (classes.length === 0) classes = [...d.classes];
  const limits: Record<string, Limits> = {};
  for (const cls of classes) {
    const given = (c.limits as Record<string, Limits> | undefined)?.[cls];
    if (!given || typeof given !== "object") continue;
    if (GEARED.includes(cls) && typeof given.minFdr === "number" && given.minFdr > FDR_LEAST) limits[cls] = { minFdr: Math.round(Math.min(given.minFdr, FDR_MOST) * 10) / 10 };
    else if (TYRED.includes(cls) && (given.tyres === "foam" || given.tyres === "rubber")) limits[cls] = { tyres: given.tyres };
  }
  return {
    rounds,
    heatMinutes: clampInt(c.heatMinutes ?? d.heatMinutes, 1, 30, d.heatMinutes),
    ranking: c.ranking === "rounds" ? "rounds" : "split",
    countBest: clampInt(c.countBest ?? d.countBest, 1, rounds, d.countBest),
    seeding: c.seeding === true,
    seedMinutes: clampInt(c.seedMinutes ?? d.seedMinutes, 1, 10, d.seedMinutes),
    finalSize,
    finalMinutes: clampInt(c.finalMinutes ?? d.finalMinutes, 1, 60, d.finalMinutes),
    bumpUps: c.bumpUps === true,
    bumpCount: clampInt(c.bumpCount ?? d.bumpCount, 1, finalSize - 1, d.bumpCount),
    aLegs,
    aCountBest: clampInt(c.aCountBest ?? d.aCountBest, 1, aLegs, d.aCountBest),
    breakOn: c.breakOn === true,
    breakMinutes: clampInt(c.breakMinutes ?? d.breakMinutes, 1, 60, d.breakMinutes),
    gapSeconds: Math.min(600, Math.max(30, Math.round((Number(c.gapSeconds ?? d.gapSeconds) || d.gapSeconds) / 30) * 30)),
    heatSize: clampInt(c.heatSize ?? d.heatSize, 2, MAX_HEAT, d.heatSize),
    fill: c.fill === true,
    fillLevel: LEVELS.includes(c.fillLevel as Level) ? (c.fillLevel as Level) : "medium",
    classes,
    limits,
  };
}

/** entries without classes go into the first one. */
export function newEvent(entries: Array<{ id: string; name?: string; classes?: string[] }>, config: Partial<EventConfig> = {}): RaceEvent {
  const cfg = cleanConfig(config);
  const ev: RaceEvent = {
    config: cfg,
    entries: entries.map((e) => ({
      id: String(e.id),
      name: String(e.name ?? "Driver"),
      classes: Array.isArray(e.classes) ? cfg.classes.filter((c) => e.classes!.includes(c)) : [cfg.classes[0]],
    })),
    stage: "setup",
    heats: [],
    races: [],
    finals: [],
    current: 0,
  };
  allocate(ev, people(ev));
  return ev;
}

/** An event as it's kept or sent now, from one of any age. */
export function upgradeEvent(ev: RaceEvent): RaceEvent {
  if (!Array.isArray(ev.config.classes)) {
    ev.config = { ...ev.config, classes: [""], limits: {}, heatSize: 6, fill: false, fillLevel: "medium" };
    for (const e of ev.entries) e.classes = [""];
  }
  ev.heats = (ev.heats as unknown[]).map((h) =>
    Array.isArray(h) ? { cls: "", drivers: h as string[] } : { cls: String((h as Heat)?.cls ?? ""), drivers: (h as Heat)?.drivers ?? [] }
  );
  for (const r of [...ev.races, ...ev.finals]) r.cls ??= "";
  for (const r of ev.races) r.tag ??= "";
  return ev;
}

/** The host's rules for a class's cars ({} when there aren't any). */
export const limitsFor = (ev: RaceEvent, cls: string): Limits => ev.config.limits?.[cls] ?? {};

/** They're said the same way everywhere: "FDR 4.5 or higher". */
export function limitsText(limits: Limits): string {
  if (limits.minFdr !== undefined) return `FDR ${limits.minFdr.toFixed(1)} or higher`;
  return limits.tyres ? `${limits.tyres} tyres only` : "";
}

export const classNameOf = (cls: string) => CLASS_NAMES[cls] ?? "";
export const entryOf = (ev: RaceEvent, id: string) => ev.entries.find((e) => e.id === id) ?? null;
export const isComputer = (ev: RaceEvent, id: string) => entryOf(ev, id)?.ai !== undefined;

/** The ids of the people entered (not the computer's drivers). */
export const people = (ev: RaceEvent) => ev.entries.filter((e) => !e.ai).map((e) => e.id);

/** Everyone in a class. */
const inClass = (ev: RaceEvent, cls: string) => ev.entries.filter((e) => e.classes.includes(cls));

export function entryName(ev: RaceEvent, id: string) {
  return entryOf(ev, id)?.name ?? "Driver";
}

/** Heats for drivers in order fastest first: as even as possible, at most `size` each, the fastest in the last heat. */
export function heatsFromOrder(order: string[], size = MAX_HEAT): string[][] {
  const n = order.length;
  if (n === 0) return [];
  const count = Math.ceil(n / size);
  const heats: string[][] = [];
  let at = 0;
  for (let h = 0; h < count; h++) {
    const take = Math.floor(n / count) + (h < n % count ? 1 : 0);
    heats.push(order.slice(at, at + take));
    at += take;
  }
  return heats.reverse();
}

/** Sets the qualifying heats from an order: each class takes its own drivers from it. */
export function allocate(ev: RaceEvent, order: string[]) {
  ev.heats = [];
  for (const cls of ev.config.classes) {
    const ids = inClass(ev, cls).map((e) => e.id);
    addHeats(ev, cls, order.filter((id) => ids.includes(id)));
  }
  fillHeats(ev);
}

function addHeats(ev: RaceEvent, cls: string, order: string[]) {
  for (const drivers of heatsFromOrder(order, ev.config.heatSize)) ev.heats.push({ cls, drivers });
}

function shuffle<T>(a: T[], random: () => number) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

export function allocateRandom(ev: RaceEvent, random: () => number = Math.random) {
  const ids = ev.stage === "setup" ? people(ev) : ev.entries.map((e) => e.id);
  shuffle(ids, random);
  allocate(ev, ids);
  rebuildQualifying(ev);
}

/**
 * While setting up: computer drivers in the empty places of every heat with
 * somebody in it (or none, if they're not wanted). One that's there already
 * stays, or moves to another heat of its class, so its level is kept.
 */
function fillHeats(ev: RaceEvent) {
  if (ev.stage !== "setup") return;
  const { heatSize: size, fill } = ev.config;
  const placed = new Set<string>();
  for (const h of ev.heats) {
    const them = h.drivers.filter((id) => !isComputer(ev, id));
    const bots = h.drivers.filter((id) => isComputer(ev, id));
    const room = fill && them.length > 0 ? Math.max(0, size - them.length) : 0;
    h.drivers = [...them, ...bots.slice(0, room)];
    for (const id of h.drivers) placed.add(id);
  }
  ev.heats = ev.heats.filter((h) => h.drivers.length > 0);
  const spare = ev.entries.filter((e) => e.ai && !placed.has(e.id));
  ev.entries = ev.entries.filter((e) => !e.ai || placed.has(e.id));
  if (!fill) return;
  for (const h of ev.heats) {
    while (h.drivers.length < size) {
      const own = spare.findIndex((e) => e.classes.length === 1 && e.classes[0] === h.cls);
      const bot = own >= 0 ? spare.splice(own, 1)[0] : newComputer(ev, h.cls, spare);
      ev.entries.push(bot);
      h.drivers.push(bot.id);
    }
  }
}

function newComputer(ev: RaceEvent, cls: string, spare: Entry[]): Entry {
  let n = 1;
  while ([...ev.entries, ...spare].some((e) => e.id === `ai${n}`)) n += 1;
  const again = Math.floor((n - 1) / COMPUTER_NAMES.length);
  return { id: `ai${n}`, name: `${COMPUTER_NAMES[(n - 1) % COMPUTER_NAMES.length]}${again > 0 ? ` ${again + 1}` : ""} (AI)`, classes: [cls], ai: ev.config.fillLevel };
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** New settings, while setting up. The heats stay as they are unless the classes or the size of a heat change. */
export function setConfig(ev: RaceEvent, config: Partial<EventConfig>) {
  if (ev.stage !== "setup") return;
  const was = ev.config;
  ev.config = cleanConfig(config);
  if (ev.config.fillLevel !== was.fillLevel) setAllLevels(ev, ev.config.fillLevel);
  if (sameList(ev.config.classes, was.classes) && ev.config.heatSize === was.heatSize) {
    fillHeats(ev);
    return;
  }
  for (const e of ev.entries) {
    if (e.ai) continue;
    const had = e.classes.length > 0;
    e.classes = ev.config.classes.filter((c) => e.classes.includes(c));
    if (had && e.classes.length === 0) e.classes = [ev.config.classes[0]];
  }
  allocate(ev, people(ev));
}

/** Someone new in the room while it's being set up: into the first class. */
export function addPerson(ev: RaceEvent, id: string, name: string) {
  if (ev.stage !== "setup" || entryOf(ev, id)) return;
  ev.entries.push({ id, name, classes: [] });
  enter(ev, id, ev.config.classes[0], true);
}

/** A driver goes in for a class, or comes out of it (while setting up). */
export function enter(ev: RaceEvent, id: string, cls: string, on: boolean): boolean {
  const who = entryOf(ev, id);
  if (ev.stage !== "setup" || !who || who.ai || !ev.config.classes.includes(cls) || who.classes.includes(cls) === on) return false;
  who.classes = ev.config.classes.filter((c) => (c === cls ? on : who.classes.includes(c)));
  const own = ev.heats.filter((h) => h.cls === cls);
  if (!on) {
    for (const h of own) h.drivers = h.drivers.filter((d) => d !== id);
    fillHeats(ev);
    return true;
  }
  let best: Heat | null = null;
  let fewest = ev.config.heatSize;
  for (const h of own) {
    const n = h.drivers.filter((d) => !isComputer(ev, d)).length;
    if (n < fewest) {
      fewest = n;
      best = h;
    }
  }
  if (best) best.drivers.splice(fewest, 0, id); // (after the people, before the computer's)
  else {
    // All full: one more heat, evened out.
    const order: string[] = [];
    for (const h of [...own].reverse()) order.push(...h.drivers.filter((d) => !isComputer(ev, d)));
    order.push(id);
    const all = ev.heats;
    ev.heats = [];
    for (const c of ev.config.classes) {
      if (c === cls) addHeats(ev, cls, order);
      else ev.heats.push(...all.filter((h) => h.cls === c));
    }
  }
  fillHeats(ev);
  return true;
}

/** How good a computer driver is (any time but while it's racing: the host sees to that). */
export function setLevel(ev: RaceEvent, id: string, level: Level): boolean {
  const who = entryOf(ev, id);
  if (!who?.ai || !LEVELS.includes(level)) return false;
  who.ai = level;
  return true;
}

/** The level of all of them, and of any that come later. */
export function setAllLevels(ev: RaceEvent, level: Level) {
  if (!LEVELS.includes(level)) return;
  ev.config.fillLevel = level;
  for (const e of ev.entries) if (e.ai) e.ai = level;
}

export function canEditHeats(ev: RaceEvent) {
  if (ev.stage === "setup") return true;
  return ev.stage === "qualifying" && !ev.races.some((r) => r.kind === "qual" && r.results !== null);
}

/**
 * Moves a driver to another heat of the same class; heat === heats.length makes
 * a new heat. from: the heat they're in (below 0: the first they're found in).
 * False if it can't be done. A computer driver gives up its place to someone.
 */
export function moveDriver(ev: RaceEvent, id: string, heat: number, from = -1) {
  if (from < 0) from = ev.heats.findIndex((h) => h.drivers.includes(id));
  if (!canEditHeats(ev) || heat < 0 || heat > ev.heats.length || from < 0 || from >= ev.heats.length || from === heat) return false;
  const old = ev.heats[from];
  if (!old.drivers.includes(id) || isComputer(ev, id)) return false;
  if (heat < ev.heats.length) {
    const to = ev.heats[heat];
    if (to.cls !== old.cls) return false;
    if (to.drivers.length >= ev.config.heatSize) {
      const bot = to.drivers.filter((d) => isComputer(ev, d)).at(-1);
      if (bot === undefined) return false;
      to.drivers = to.drivers.filter((d) => d !== bot);
      old.drivers.push(bot);
    }
    to.drivers.push(id);
  } else {
    let after = from;
    while (after + 1 < ev.heats.length && ev.heats[after + 1].cls === old.cls) after += 1;
    ev.heats.splice(after + 1, 0, { cls: old.cls, drivers: [id] });
  }
  old.drivers = old.drivers.filter((d) => d !== id);
  ev.heats = ev.heats.filter((h) => h.drivers.length > 0);
  fillHeats(ev);
  rebuildQualifying(ev);
  return true;
}

const finalStarted = (ev: RaceEvent, f: RaceEvent["finals"][number]) =>
  ev.races.some((r) => r.kind === "final" && r.cls === f.cls && r.letter === f.letter && r.results !== null);

/** Drops a driver who left: out of the heats and any race not yet run. */
export function removeDriver(ev: RaceEvent, id: string) {
  ev.entries = ev.entries.filter((e) => e.id !== id);
  ev.heats = ev.heats.map((h) => ({ ...h, drivers: h.drivers.filter((x) => x !== id) }));
  if (ev.stage !== "qualifying") ev.heats = ev.heats.filter((h) => h.drivers.length > 0); // (its races know the heats by number)
  fillHeats(ev);
  for (let i = ev.current; i < ev.races.length; i++) ev.races[i].drivers = ev.races[i].drivers.filter((x) => x !== id);
  for (const f of ev.finals) {
    if (ev.stage !== "finals" || !finalStarted(ev, f)) f.drivers = f.drivers.filter((x) => x !== id);
  }
}

// --- coming in late ------------------------------------------------------------

/** Somewhere the host can put a driver. n: the heat; full: no room, not even in a computer driver's place. */
export type Place = {
  kind: "seed" | "seeded" | "heat" | "new" | "final";
  cls: string;
  n: number;
  letter: string;
  title: string;
  count: number;
  in: boolean;
  full: boolean;
};

/**
 * Where the host can put a driver once the meeting's started, whether they're
 * new, back again, or in another heat: every heat and final still to come.
 * running: the next race is being run now, so it's too late for that one.
 */
export function places(ev: RaceEvent, id: string, running = false): Place[] {
  const out: Place[] = [];
  const first = ev.current + (running ? 1 : 0);
  const who = entryOf(ev, id);
  const ahead = ev.races.slice(first);
  for (const cls of ev.config.classes) {
    const tag = ev.config.classes.length > 1 ? ` · ${classNameOf(cls)}` : "";
    const place = (kind: Place["kind"], n: number, letter: string, title: string, drivers: string[], most = MAX_HEAT) =>
      out.push({ kind, cls, n, letter, title, count: drivers.length, in: drivers.includes(id), full: drivers.length >= most && !drivers.some((d) => isComputer(ev, d)) });
    if (ev.stage === "seeding") {
      const seeds = ahead.filter((r) => r.cls === cls);
      for (const r of seeds) place("seed", r.heat, "", `Seeding heat ${r.heat}${tag}`, r.drivers);
      if (seeds.length === 0) {
        place("seeded", 0, "", `Qualifying, after the seeding${tag}`, []);
        out[out.length - 1].in = !!who?.classes.includes(cls);
      }
    } else if (ev.stage === "qualifying") {
      ev.heats.forEach((h, i) => {
        const next = ahead.find((r) => r.kind === "qual" && r.heat === i + 1);
        if (h.cls === cls && next) place("heat", i + 1, "", `Heat ${i + 1}${tag}${next.round > 1 ? ` (from round ${next.round})` : ""}`, next.drivers);
      });
      const round = roundToAdd(ev, first);
      if (round > 0) place("new", ev.heats.length + 1, "", `A new heat${tag}${round > 1 ? ` (from round ${round})` : ""}`, []);
    } else if (ev.stage === "break" || ev.stage === "finals") {
      for (const f of ev.finals) {
        const leg = legsBegun(ev, f, first) + 1;
        if (f.cls !== cls || leg > (f.letter === "A" ? ev.config.aLegs : 1)) continue;
        // (those bumped up from the final below need room too)
        const below = ev.finals.some((b) => b.cls === cls && LETTERS.indexOf(b.letter) === LETTERS.indexOf(f.letter) + 1 && !finalStarted(ev, b));
        place("final", 0, f.letter, `${f.letter} Final${tag}${leg > 1 ? ` (from leg ${leg})` : ""}`, f.drivers, MAX_HEAT - (ev.config.bumpUps && below ? ev.config.bumpCount : 0));
      }
    }
  }
  return out;
}

/** The first round a heat could still be added to the end of (0: none). */
function roundToAdd(ev: RaceEvent, first: number) {
  for (let round = 1; round <= ev.config.rounds; round++) if (endOfRound(ev, round) >= first) return round;
  return 0;
}

/** Where in the races a round's next heat would go. */
const endOfRound = (ev: RaceEvent, round: number) => ev.races.reduce((at, r, i) => (r.kind === "qual" && r.round === round ? i + 1 : at), 0);

const legsBegun = (ev: RaceEvent, f: { cls: string; letter: string }, first: number) =>
  ev.races.slice(0, first).filter((r) => r.kind === "final" && r.cls === f.cls && r.letter === f.letter).length;

/**
 * Puts a driver in one of those places, and out of any other heat, or final not
 * begun, of that class. When it's as full as the meeting's heats are, a computer
 * driver makes way; without one there, the host can go over that, up to
 * MAX_HEAT. False if it can't be done.
 */
export function place(ev: RaceEvent, id: string, name: string, to: Pick<Place, "kind" | "cls" | "n" | "letter">, running = false): boolean {
  const there = places(ev, id, running).find((p) => p.kind === to.kind && p.cls === to.cls && p.n === to.n && p.letter === to.letter);
  if (!there || there.full || there.in || isComputer(ev, id)) return false;
  const first = ev.current + (running ? 1 : 0);
  const { cls } = to;
  let who = entryOf(ev, id);
  if (!who) {
    who = { id, name, classes: [] };
    ev.entries.push(who);
  }
  const had = who.classes;
  who.classes = ev.config.classes.filter((c) => c === cls || had.includes(c));
  const without = (list: { drivers: string[] }) => (list.drivers = list.drivers.filter((x) => x !== id));
  const ahead = ev.races.slice(first);
  if (to.kind === "seed" || to.kind === "heat" || to.kind === "new") {
    ev.heats.filter((h) => h.cls === cls).forEach(without);
    ahead.filter((r) => r.cls === cls).forEach(without);
  }
  if (to.kind === "seed") squeezeIn(ev, ahead.filter((r) => r.cls === cls && r.heat === to.n), id, ev.config.heatSize, running);
  else if (to.kind === "heat") squeezeIn(ev, [ev.heats[to.n - 1], ...ahead.filter((r) => r.kind === "qual" && r.heat === to.n)], id, ev.config.heatSize, running);
  else if (to.kind === "new") {
    ev.heats.push({ cls, drivers: [id] });
    for (let round = 1; round <= ev.config.rounds; round++) {
      const at = endOfRound(ev, round);
      if (at >= first) ev.races.splice(at, 0, makeRace(ev, "qual", cls, round, ev.heats.length, "", 1, ev.config.heatMinutes, [id]));
    }
  } else if (to.kind === "final") {
    let lists: Array<{ drivers: string[] }> = [];
    for (const f of ev.finals) {
      if (f.cls !== cls) continue;
      // (the next race has a list of its own)
      const both = [f, ...ahead.filter((r) => r.kind === "final" && r.cls === cls && r.letter === f.letter)];
      if (f.letter === to.letter) lists = both;
      else if (legsBegun(ev, f, first) === 0) both.forEach(without);
    }
    squeezeIn(ev, lists, id, ev.config.finalSize, running);
  }
  return true;
}

/** A driver into a heat's (or final's) lists, in a computer driver's place if it's full. */
function squeezeIn(ev: RaceEvent, lists: Array<{ drivers: string[] }>, id: string, size: number, running: boolean) {
  const bots = lists[0].drivers.filter((d) => isComputer(ev, d));
  const bot = bots.length > 0 && lists[0].drivers.length >= size ? bots[bots.length - 1] : "";
  for (const x of lists) x.drivers = [...x.drivers.filter((d) => d !== bot), id];
  // (with nothing to its name it's out of the meeting)
  if (bot && !ev.races.some((r) => r.drivers.includes(bot) && (r.results !== null || (running && r === nextRace(ev))))) ev.entries = ev.entries.filter((e) => e.id !== bot);
}

function makeRace(ev: RaceEvent, kind: EventRace["kind"], cls: string, round: number, heat: number, letter: string, leg: number, minutes: number, drivers: string[]): EventRace {
  return { kind, cls, tag: ev.config.classes.length > 1 ? classNameOf(cls) : "", round, heat, letter, leg, minutes, drivers: [...drivers], results: null };
}

/** Starts the event: the seeding run or the first qualifying round. */
export function startEvent(ev: RaceEvent, random: () => number = Math.random) {
  if (ev.stage !== "setup" || ev.heats.length === 0) return;
  ev.races = [];
  ev.current = 0;
  if (ev.config.seeding) {
    let h = 1;
    for (const cls of ev.config.classes) {
      // Dealt out, people first, so there's somebody in every heat.
      const them = inClass(ev, cls).filter((e) => !e.ai).map((e) => e.id);
      const bots = inClass(ev, cls).filter((e) => e.ai).map((e) => e.id);
      shuffle(them, random);
      shuffle(bots, random);
      const all = [...them, ...bots];
      const heats: string[][] = Array.from({ length: Math.ceil(all.length / ev.config.heatSize) }, () => []);
      all.forEach((id, i) => heats[i % heats.length].push(id));
      for (const heat of heats) ev.races.push(makeRace(ev, "seed", cls, 1, h++, "", 1, ev.config.seedMinutes, heat));
    }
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
    ev.heats.forEach((heat, i) => ev.races.push(makeRace(ev, "qual", heat.cls, round, i + 1, "", 1, ev.config.heatMinutes, heat.drivers)));
  }
}

export function nextRace(ev: RaceEvent): EventRace | null {
  return ev.current < ev.races.length ? ev.races[ev.current] : null;
}

export function raceTitle(race: EventRace) {
  const tag = race.tag ? ` · ${race.tag}` : "";
  if (race.kind === "seed") return `Seeding · Heat ${race.heat}${tag}`;
  if (race.kind === "qual") return `Qualifying round ${race.round} · Heat ${race.heat}${tag}`;
  return `${race.tag ? `${race.tag} ` : ""}${race.letter} Final` + ((race.legs ?? 1) > 1 ? ` · Leg ${race.leg}` : "");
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
    ev.heats = [];
    for (const cls of ev.config.classes) addHeats(ev, cls, seedingOrder(ev, cls));
    ev.stage = "qualifying";
    rebuildQualifying(ev);
  } else if (ev.stage === "qualifying") {
    ev.finals = [];
    for (const cls of ev.config.classes) {
      const ids = qualifyingTable(ev, cls).map((r) => r.id);
      if (ids.length > 0) ev.finals.push(...finalSplit(ids, ev.config).map((f) => ({ cls, ...f })));
    }
    ev.stage = "break";
  } else if (ev.stage === "finals") {
    nextFinal(ev, race);
  }
}

export function seedingOrder(ev: RaceEvent, cls = ev.config.classes[0]) {
  const rows = inClass(ev, cls).map((e) => {
    let best: RaceResult | null = null;
    for (const race of ev.races) if (race.kind === "seed" && race.cls === cls) best = resultIn(race, e.id) ?? best;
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

/** A class's qualifying table, best first. */
export function qualifyingTable(ev: RaceEvent, cls = ev.config.classes[0]): QualifyingRow[] {
  const cfg = ev.config;
  const entered = inClass(ev, cls);
  const n = entered.length;
  const rows: QualifyingRow[] = entered.map((e) => ({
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
    for (const race of ev.races) if (race.kind === "qual" && race.cls === cls && race.round === round && race.results) all.push(...race.results);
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
  const finals: Array<{ letter: string; drivers: string[] }> = [];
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
  addFinal(ev);
}

/**
 * The order the finals run in: [its place in ev.finals, leg]. Lowest letter
 * first, the classes in turn; then the A finals, a leg of each at a time.
 */
export function finalPlan(ev: RaceEvent): Array<[number, number]> {
  const plan: Array<[number, number]> = [];
  for (let letter = LETTERS.length - 1; letter > 0; letter--) {
    ev.finals.forEach((f, i) => {
      if (f.letter === LETTERS[letter]) plan.push([i, 1]);
    });
  }
  for (let leg = 1; leg <= ev.config.aLegs; leg++) {
    ev.finals.forEach((f, i) => {
      if (f.letter === "A") plan.push([i, leg]);
    });
  }
  return plan;
}

/** The next final of the plan, or the end of the event. */
function addFinal(ev: RaceEvent) {
  const turn = finalPlan(ev)[ev.races.filter((r) => r.kind === "final").length];
  if (!turn) {
    ev.stage = "done";
    return;
  }
  const f = ev.finals[turn[0]];
  const race = makeRace(ev, "final", f.cls, 0, 0, f.letter, turn[1], ev.config.finalMinutes, f.drivers);
  race.legs = f.letter === "A" ? ev.config.aLegs : 1;
  ev.races.push(race);
}

function nextFinal(ev: RaceEvent, done: EventRace) {
  const index = LETTERS.indexOf(done.letter);
  if (index > 0 && ev.config.bumpUps) {
    const up = ev.finals.find((f) => f.cls === done.cls && f.letter === LETTERS[index - 1]);
    for (const r of (done.results ?? []).slice(0, ev.config.bumpCount)) up?.drivers.push(r.id);
  }
  addFinal(ev);
}

/** Is it a race with nobody but computer drivers in it? */
export const onlyComputers = (ev: RaceEvent, race: EventRace) => race.drivers.length > 0 && race.drivers.every((id) => isComputer(ev, id));

/** Results for a race with nobody but computer drivers in it, which isn't run: each does as well as in its best run so far. */
export function paperResults(ev: RaceEvent, race: EventRace): RaceResult[] {
  return race.drivers.map((id) => {
    let best = Infinity; // s a lap
    for (const r of ev.races) {
      const x = r.cls === race.cls ? resultIn(r, id) : null;
      if (x && x.laps > 0) best = Math.min(best, x.time / x.laps);
    }
    if (best === Infinity) return { id, laps: 0, time: 0 };
    const laps = Math.ceil((race.minutes * 60) / best - 1e-9);
    return { id, laps, time: Math.round(laps * best * 1000) / 1000 };
  });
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
export function finalTable(ev: RaceEvent, letter: string, cls = ev.config.classes[0]): FinalRow[] {
  const legs = ev.races.filter((r) => r.kind === "final" && r.cls === cls && r.letter === letter);
  const drivers = ev.finals.find((f) => f.cls === cls && f.letter === letter)?.drivers ?? [];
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

/** A class's overall positions: the A final, then the B final (less anyone bumped up), and so on. */
export function overall(ev: RaceEvent, cls = ev.config.classes[0]) {
  const out: Array<{ id: string; name: string; position: number; letter: string }> = [];
  const placed = new Set<string>();
  for (const f of ev.finals) {
    if (f.cls !== cls) continue;
    for (const row of finalTable(ev, f.letter, cls)) {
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

/** A stored event (raceEvents) back in this shape. */
export function eventFromDoc(doc: Record<string, unknown>): RaceEvent & Record<string, unknown> {
  const list = <T,>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
  const ev = {
    ...doc,
    config: ((doc.config && typeof doc.config === "object" ? doc.config : {}) as EventConfig),
    entries: list<Entry>(doc.entries),
    stage: (doc.stage as EventStage) ?? "setup",
    heats: list<Heat>(doc.heats),
    races: list<EventRace>(doc.races),
    finals: list<RaceEvent["finals"][number]>(doc.finals),
    current: Number(doc.current) || 0,
  };
  upgradeEvent(ev);
  ev.config = cleanConfig(ev.config);
  return ev;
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
    heats: ev.heats,
    drivers: people(ev),
  };
}
