// What the race information board, the TV and the announcer have to say about
// a race event: race numbers, start orders, predicted results. The Godot game
// has the same in scripts/online/race_board.gd: change both together
// (its tools/race_board_test.gd writes the cases tools/raceBoardCheck.mjs checks).

import * as RE from "@/lib/online/raceEvent";

export type BoardCar = { id: string; car: number; name: string; laps: number; cross: number; best: number };
export type BoardRow = { car: number; name: string; predicted: string; place: string; average: string; best: string };
/** What both boards show. timer: seconds, or null. */
export type BoardState = {
  timer: number | null;
  number: number;
  round: number;
  laps: number;
  title: string;
  caption: string;
  rows: BoardRow[];
};

/**
 * The number a race is known by: the heat, or for finals the order they run
 * in (with five finals the E final is 1 and the A final 5).
 */
export function raceNumber(ev: RE.RaceEvent, race: RE.EventRace) {
  if (race.kind !== "final") return race.heat;
  const order = [...new Set(RE.finalPlan(ev).map(([i]) => i))]; // (an A final's legs share a number)
  return order.findIndex((i) => ev.finals[i].cls === race.cls && ev.finals[i].letter === race.letter) + 1;
}

/** The round; for finals, the leg. */
export const roundNumber = (race: RE.EventRace) => (race.kind === "final" ? race.leg : race.round);

/** What the announcer calls a race. */
export function spokenName(race: RE.EventRace) {
  const tag = race.tag ? `, ${race.tag}` : "";
  if (race.kind === "seed") return `Seeding Heat ${race.heat}${tag}`;
  if (race.kind === "qual") return `Heat ${race.heat}${tag}`;
  return `${race.tag ? `${race.tag} ` : ""}${race.letter} Final${(race.legs ?? 1) > 1 ? `, leg ${race.leg}` : ""}`;
}

/** A driver's car number in a race: their place in its list. */
export const carNumber = (race: RE.EventRace, id: string) => race.drivers.indexOf(id) + 1;

/**
 * Who starts in what order. Round 1 (and seeding): car 1, 2, 3 and so on.
 * Later rounds: the fastest so far first. Finals: their grid, as listed.
 */
export function startOrder(ev: RE.RaceEvent, race: RE.EventRace): string[] {
  if (race.kind !== "qual" || race.round <= 1) return [...race.drivers];
  return RE.qualifyingTable(ev, race.cls)
    .map((r) => r.id)
    .filter((id) => race.drivers.includes(id));
}

/**
 * The result a car is heading for, or null before its first lap. cross: its
 * race time when it finished its last lap; total: the race's length in seconds.
 */
export function predict(laps: number, cross: number, total: number): { laps: number; time: number } | null {
  if (laps <= 0 || cross <= 0) return null;
  if (cross >= total) return { laps, time: cross };
  const average = cross / laps;
  const more = Math.ceil((total - cross) / average - 1e-9);
  return { laps: laps + more, time: cross + more * average };
}

type Results = Record<string, { laps: number; time: number }>;

/**
 * Where these results for race number index would put a driver: overall so far
 * in qualifying ("split"), this round ("round by round"), or in the seeding
 * run. 0: nowhere, as in finals.
 */
export function place(ev: RE.RaceEvent, index: number, results: Results, id: string): number {
  const race = ev.races[index];
  if (race.kind === "final" || !results[id]) return 0;
  const split = race.kind === "qual" && ev.config.ranking !== "rounds";
  const best = new Map<string, RE.RaceResult>();
  for (const [driver, r] of Object.entries(results)) best.set(driver, { id: driver, laps: r.laps, time: r.time });
  ev.races.forEach((r, i) => {
    if (i === index || r.kind !== race.kind || r.cls !== race.cls || !r.results || (!split && r.round !== race.round)) return;
    for (const x of r.results) {
      const now = best.get(x.id);
      if (x.laps > 0 && (!now || RE.better(x, now))) best.set(x.id, x);
    }
  });
  const rows = [...best.values()].sort((a, b) => (RE.better(a, b) ? -1 : 1));
  return rows.findIndex((r) => r.id === id) + 1;
}

/**
 * The TV's rows for cars in race order (cross and best in seconds, or below 0
 * when there isn't one). total: the race's seconds, 0 if it's run over laps;
 * ev and index: its place in a race event, or null.
 */
export function boardRows(cars: BoardCar[], total: number, ev: RE.RaceEvent | null = null, index = -1): BoardRow[] {
  const results: Results = {};
  for (const c of cars) {
    const p = total > 0 ? predict(c.laps, c.cross, total) : null;
    if (p) results[c.id] = p;
  }
  return cars.map((c) => {
    const p = results[c.id];
    const at = ev && index >= 0 ? place(ev, index, results, c.id) : 0;
    return {
      car: c.car,
      name: c.name,
      predicted: p ? `${p.laps} / ${p.time.toFixed(2)}` : "",
      place: at > 0 ? `P${at}` : "",
      average: c.laps > 0 && c.cross > 0 ? (c.cross / c.laps).toFixed(2) : "",
      best: c.best > 0 ? c.best.toFixed(2) : "",
    };
  });
}

/** The rows before a race: its cars in start order. */
export const lineUp = (ev: RE.RaceEvent, race: RE.EventRace): BoardRow[] =>
  startOrder(ev, race).map((id) => ({
    car: carNumber(race, id),
    name: RE.entryName(ev, id),
    predicted: "",
    place: "",
    average: "",
    best: "",
  }));
