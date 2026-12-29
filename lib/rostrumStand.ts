// How high the indoor rostrum's deck is, and its staging at that height
// (scripts/rostrum_stand.gd in the Godot game is the same thing). Saved with
// a track as
//   rostrumHeight: 1.4
// in metres. Tracks that don't say have the standard one. Only what's seen
// and where the drivers' eyes are: the staging and its steps take up the same
// floor at any height, so the barriers and everything round it stay put.

export const ROSTRUM_STANDARD = 1.0;
export const ROSTRUM_LOWEST = 0.2;
export const ROSTRUM_HIGHEST = 2.0;
export const ROSTRUM_STEP = 0.1;
/** A step is about this high, and no deeper than this. */
export const ROSTRUM_RISE = 0.2;
const DEEPEST = 0.3;

/** A saved height tidied up. */
export function normaliseRostrumHeight(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return ROSTRUM_STANDARD;
  return Math.round(Math.min(ROSTRUM_HIGHEST, Math.max(ROSTRUM_LOWEST, value)) * 100) / 100;
}

/** The heights to choose from, with the track's own if it's in between. */
export function rostrumHeights(own: number): number[] {
  const count = Math.round((ROSTRUM_HIGHEST - ROSTRUM_LOWEST) / ROSTRUM_STEP);
  const all = Array.from({ length: count + 1 }, (_, i) => normaliseRostrumHeight(ROSTRUM_LOWEST + i * ROSTRUM_STEP));
  return all.includes(own) ? all : [...all, own].sort((a, b) => a - b);
}

/**
 * Where a point of the model (made for a 1 m deck) goes: the deck, rails and
 * top braces move with the deck, the feet stay, and the legs between stretch.
 */
export function rostrumHeightAt(y: number, height: number): number {
  return y > 0.5 ? y + height - ROSTRUM_STANDARD : y * Math.min(1, Math.max(0.1, (height - 0.2) / 0.4));
}

/**
 * The treads of the steps up to it, lowest first; out: how far its middle is
 * from the deck's end. run: the floor the steps have.
 */
export function rostrumTreads(height: number, run: number): Array<{ top: number; out: number; deep: number }> {
  const count = Math.min(10, Math.max(1, Math.round(height / ROSTRUM_RISE)));
  const deep = Math.min(run / count, DEEPEST);
  return Array.from({ length: count }, (_, i) => ({ top: (height * (i + 1)) / count, out: deep * (count - i - 0.5), deep }));
}
