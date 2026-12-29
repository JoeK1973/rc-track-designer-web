// Which hall an indoor track stands in (scripts/hall_kind.gd in the Godot game
// is the same thing). Saved with a track as `hall: "fod"` or "holbeach"; without one it's the
// standard club hall, as it always was. Only what's seen and the walls' doors
// differ: the hall's size is still the track's and its gaps (hallMargins).

import { MAX_GAP, noMargins, OPPOSITE, RIGHT_OF, ROSTRUM_ROOM, type HallMargins, type HallSide, WALL_DEPTH } from "./hallMargins";

export const HALL_KINDS = ["", "fod", "holbeach"] as const;
export type HallKind = (typeof HALL_KINDS)[number];
export const HALL_LABELS: Record<HallKind, string> = { "": "Frome RCCC", fod: "Forest of Dean", holbeach: "Holbeach" };

/** The Forest of Dean hall between the gaps' ends (m): stage to far wall, and across. Measured from photos, with the club's 22 m track for the scale. */
const FOD_ROOM = { long: 29.2, across: 25.6 };
/** How the club sets its track out there: this far from the stage's wall, and this far off the middle to the drivers' right. */
const FOD_STAGE_GAP = 3.4;
const FOD_RIGHT = 0.35;
/** The Holbeach hall, the same way, measured from photos. The club's track is 24.5 x 12 m. */
const HOLBEACH_ROOM = { long: 14.3, across: 25.77 };
/** Its track is hard up to the rostrum, and to the plain end on the drivers' left. */
const HOLBEACH_LEFT = 0.1;
/** How high each club's rostrum is (the standard hall's is the track's own choice). */
export const HALL_ROSTRUM: Record<Exclude<HallKind, "">, number> = { fod: 0.8, holbeach: 0.8 };

export const normaliseHall = (value: unknown): HallKind => (HALL_KINDS.find((kind) => kind === value) ?? "");

/**
 * The gaps that make the hall round this track the real Forest of Dean one's
 * size, with the track where the club puts it and the pits at the far end.
 */
function fodMargins(rostrum: HallSide, trackLength: number, trackWidth: number): HallMargins {
  const level = rostrum === "top" || rostrum === "bottom";
  const long = FOD_ROOM.long - (level ? trackWidth : trackLength);
  const across = FOD_ROOM.across - (level ? trackLength : trackWidth);
  const tidy = (gap: number) => Math.round(Math.min(MAX_GAP, Math.max(0, gap)) * 100) / 100;
  const stage = Math.max(ROSTRUM_ROOM, Math.min(FOD_STAGE_GAP, long * 0.6));
  const off = Math.max(0, Math.min(across / 2 + FOD_RIGHT, across));
  const right = RIGHT_OF[rostrum];
  return {
    ...noMargins(),
    [rostrum]: { gap: tidy(stage), pitTables: false },
    [OPPOSITE[rostrum]]: { gap: tidy(long - stage), pitTables: true },
    [OPPOSITE[right]]: { gap: tidy(off), pitTables: false },
    [right]: { gap: tidy(across - off), pitTables: false },
  };
}

/** The same for the Holbeach hall. There's no room for pits round a full size track there. */
function holbeachMargins(rostrum: HallSide, trackLength: number, trackWidth: number): HallMargins {
  const level = rostrum === "top" || rostrum === "bottom";
  const long = HOLBEACH_ROOM.long - (level ? trackWidth : trackLength);
  const across = HOLBEACH_ROOM.across - (level ? trackLength : trackWidth);
  const clamp = (gap: number) => Math.min(MAX_GAP, Math.max(0, gap));
  const tidy = (gap: number) => Math.round(clamp(gap) * 100) / 100;
  const left = clamp(Math.min(HOLBEACH_LEFT, across));
  const right = RIGHT_OF[rostrum];
  return {
    ...noMargins(),
    [rostrum]: { gap: ROSTRUM_ROOM, pitTables: false },
    [OPPOSITE[rostrum]]: { gap: tidy(long - ROSTRUM_ROOM), pitTables: false },
    [OPPOSITE[right]]: { gap: tidy(left), pitTables: false },
    [right]: { gap: tidy(across - left), pitTables: false },
  };
}

/** The gaps for whichever real hall this is. */
export const marginsFor = (kind: Exclude<HallKind, "">, rostrum: HallSide, trackLength: number, trackWidth: number) =>
  (kind === "holbeach" ? holbeachMargins : fodMargins)(rostrum, trackLength, trackWidth);

/**
 * Holbeach's heaters behind the drivers: how far along that wall their middles
 * are from the drivers' right, as shares of it, and how wide one is (m).
 */
export const HOLBEACH_HEATERS = [0.0997, 0.3313, 0.5842, 0.809];
export const HEATER_WIDE = 1.66;

/**
 * Where a club stands its rostrum along the wall: how far to the drivers' left
 * of the track's middle, and how long it is, from what it would be. Holbeach's
 * goes between two of the heaters. right, left: from the track's middle to the
 * gaps' ends; steps: the room its steps need.
 */
export function rostrumSpot(kind: HallKind, shift: number, span: number, right: number, left: number, steps: number) {
  if (kind !== "holbeach") return { shift, span };
  const whole = left + right + 2 * WALL_DEPTH;
  const from = HOLBEACH_HEATERS[1] * whole;
  const to = HOLBEACH_HEATERS[2] * whole;
  span = Math.min(span, Math.max(2.5, to - from - HEATER_WIDE - 0.2));
  const lowest = span / 2 + steps - right;
  const highest = left - span / 2 - steps;
  if (lowest <= highest) shift = Math.min(highest, Math.max(lowest, (from + to) / 2 - right - WALL_DEPTH));
  return { shift, span };
}
