// Which hall an indoor track stands in (scripts/hall_kind.gd in the Godot game
// is the same thing). Saved with a track as `hall: "fod"`; without one it's the
// standard club hall, as it always was. Only what's seen and the walls' doors
// differ: the hall's size is still the track's and its gaps (hallMargins).

import { MAX_GAP, noMargins, OPPOSITE, RIGHT_OF, ROSTRUM_ROOM, type HallMargins, type HallSide } from "./hallMargins";

export const HALL_KINDS = ["", "fod"] as const;
export type HallKind = (typeof HALL_KINDS)[number];
export const HALL_LABELS: Record<HallKind, string> = { "": "Frome RCCC", fod: "Forest of Dean" };

/** The Forest of Dean hall between the gaps' ends (m): stage to far wall, and across. Measured from photos, with the club's 22 m track for the scale. */
const FOD_ROOM = { long: 29.2, across: 25.6 };
/** How the club sets its track out there: this far from the stage's wall, and this far off the middle to the drivers' right. */
const FOD_STAGE_GAP = 3.4;
const FOD_RIGHT = 0.35;
export const FOD_ROSTRUM = 0.8;

export const normaliseHall = (value: unknown): HallKind => (value === "fod" ? "fod" : "");

/**
 * The gaps that make the hall round this track the real Forest of Dean one's
 * size, with the track where the club puts it and the pits at the far end.
 */
export function fodMargins(rostrum: HallSide, trackLength: number, trackWidth: number): HallMargins {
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
