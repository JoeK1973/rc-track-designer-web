// How a race ends (the Godot game: scripts/race_end.gd). When the winner has
// done the laps the flag's out: everyone else finishes the next time they
// cross the line, however many laps they've done, and the result is laps, then
// time. A race over minutes is the same once the time is up. The race is over
// when the last driver has finished, or has run out of time to.

/** Seconds the others have after the flag (a timed race: after the time is up). */
export const END_WINDOW = 45;

/**
 * Does the lap just done (cross: the race time at its end) end this driver's
 * race? flag: the winner's time, or below 0 while nobody's finished.
 */
export const finishesRace = (laps: number, cross: number, total: number, flag: number) => laps >= total || (flag >= 0 && cross > flag);

/**
 * What to sort cars by, highest first, while some are still racing: laps and
 * the way round this one. A finished car is at the line, the first there ahead.
 */
export const racePlace = (laps: number, cross: number, finished: boolean, progress: number) =>
  finished ? laps + 1e-3 * (1 - cross / 1e6) : progress;

/** The note under the race clock once the flag's out. toCome: cars still racing, left: seconds they have. */
export function endNote(finished: boolean, toCome: number, left: number): string {
  const s = Math.max(0, Math.ceil(left));
  const clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  if (!finished) return `Finish this lap · ${clock}`;
  return toCome > 0 ? `Finished · ${toCome} to come · ${clock}` : "Finished";
}
