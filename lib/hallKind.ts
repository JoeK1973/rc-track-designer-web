// Which hall an indoor track stands in (scripts/hall_kind.gd in the Godot game
// is the same thing). Saved with a track as `hall: "fod"`, "holbeach", "rugracers", "ews", "kettering", "umcc", "crewe", "stoke" or "staustell"; without one it's the
// standard club hall, as it always was. Only what's seen and the walls' doors
// differ: the hall's size is still the track's and its gaps (hallMargins).

import { MAX_GAP, noMargins, OPPOSITE, RIGHT_OF, ROSTRUM_ROOM, TABLE_ROOM, type HallMargins, type HallSide, WALL_DEPTH } from "./hallMargins";

export const HALL_KINDS = ["", "fod", "holbeach", "rugracers", "ews", "kettering", "umcc", "crewe", "stoke", "staustell"] as const;
export type HallKind = (typeof HALL_KINDS)[number];
export const HALL_LABELS: Record<HallKind, string> = { "": "Frome RCCC", fod: "Forest of Dean", holbeach: "Holbeach", rugracers: "Rug Racers", ews: "Essex Winter Series", kettering: "Kettering", umcc: "UMCC Belfast", crewe: "Crewe", stoke: "Stoke", staustell: "St Austell" };

/** The Forest of Dean hall between the gaps' ends (m): stage to far wall, and across. Measured from photos, with the club's 22 m track for the scale. */
const FOD_ROOM = { long: 29.2, across: 25.6 };
/** How the club sets its track out there: this far from the stage's wall, and this far off the middle to the drivers' right. */
const FOD_STAGE_GAP = 3.4;
const FOD_RIGHT = 0.35;
/** The Holbeach hall, the same way, measured from photos. The club's track is 24.5 x 12 m. */
const HOLBEACH_ROOM = { long: 14.3, across: 25.77 };
/** Its track is hard up to the rostrum, and to the plain end on the drivers' left. */
const HOLBEACH_LEFT = 0.1;
/**
 * The Rug Racers' hall, the same way. The track (about 28 x 18 m) is hard up to the far wall and
 * the end on the drivers' right, with the pits under the balcony and at the other end.
 */
const RUG_ROOM = { long: 25.44, across: 32.01 };
const RUG_FAR = 0.4;
const RUG_RIGHT = 0.25;
/** The longest its rostrum is. */
const RUG_SPAN = 8;
/**
 * The Essex Winter Series' hall, the same way: gym wall to far wall, and across, worked out from
 * photos and the club's 34 x 24 m carpet (it may be a metre or two deeper). The drivers stand on
 * a balcony over the gym wall, so there's no rostrum on the floor.
 */
const EWS_ROOM = { long: 47.14, across: 35.89 };
const EWS_BEHIND = 3.14;
const EWS_RIGHT = 0.375; // (off the middle, towards the drivers' right)
export const EWS_DECK = 3.08;
const EWS_SPAN = 10;
/**
 * The Kettering club's hall, the same way: the plain wall behind the drivers to the windows, and
 * across to the front of the store on their right. The track (20 x 12 m) is hard up to the store.
 */
const KETTERING_ROOM = { long: 14.45, across: 20.88 };
const KETTERING_BEHIND = 2;
const KETTERING_RIGHT = 0;
/**
 * The Ulster Model Car Club's hall in Belfast, the same way: the wall behind the drivers to the
 * windows, and across, measured from photos. The track (about 27 x 14.3 m) all but fills it. The
 * stage is to the drivers' right of the middle: this share of the way from that end.
 */
const UMCC_ROOM = { long: 16.33, across: 27.58 };
const UMCC_FAR = 0.2;
const UMCC_LEFT = 0.1; // (off the middle, towards the drivers' right)
const UMCC_STAGE = 0.444;
/**
 * The sports hall at Crewe, the same way: the drivers' wall to the far one, and across, measured
 * from Jon's photos against the 30 x 14 m track. The pits are behind the drivers, whose rostrum
 * stands well back from the track.
 */
const CREWE_ROOM = { long: 24.15, across: 33.75 };
const CREWE_FAR = 2;
const CREWE_LEFT = 2.65;
const CREWE_OUT = 2.55;
const CREWE_SPAN = 8.5;
const CREWE_SHIFT = 1.7;
/**
 * The Stoke club's hall, the same way: the drivers' wall to the far one, and across, from the
 * club's own sizes (40 x 18 m) and photos. The track (25 x 16 m) all but fills it from front to
 * back, with the pits at the end on the drivers' left.
 */
const STOKE_ROOM = { long: 17.87, across: 39.7 };
const STOKE_FAR = 0.1;
const STOKE_RIGHT = 3.4;
const STOKE_SPAN = 6;
const STOKE_SHIFT = -0.4; // (towards the drivers' right)
/**
 * The St Austell club's hall, the same way, from its own sizes (16.6 m square) and photos. The
 * track (16 x 12 m) fills it from side to side, with the pits facing the drivers.
 */
const ST_AUSTELL_ROOM = { long: 16.3, across: 16.3 };
const ST_AUSTELL_BEHIND = 2.25;
const ST_AUSTELL_SPAN = 4.1;
const ST_AUSTELL_SHIFT = -0.45; // (towards the drivers' right)
/** How high each club's rostrum is (Essex's: what older versions, which draw the club hall instead, have; the standard hall's is the track's own choice). */
export const HALL_ROSTRUM: Record<Exclude<HallKind, "">, number> = { fod: 0.8, holbeach: 0.8, rugracers: 1.5, ews: 2, kettering: 0.3, umcc: 1, crewe: 1, stoke: 1, staustell: 0.75 };

/** How high the drivers stand: the track's own rostrum, but on the balcony at the Essex Winter Series. */
export const deckHeight = (kind: HallKind, rostrumHeight: number) => (kind === "ews" ? EWS_DECK : rostrumHeight);

/** How far out from the track's edge the middle of the rostrum is, from what it would be: on the balcony at the Essex Winter Series, and further back at Crewe if there's room. gap: behind the drivers. */
export const rostrumOut = (kind: HallKind, usual: number, gap: number) => (kind === "ews" ? gap + WALL_DEPTH + 0.6 : kind === "crewe" ? Math.max(usual, Math.min(CREWE_OUT, gap - 0.685)) : usual);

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

/** The same for the Rug Racers' hall, with pit tables where the club has its pits. */
function rugMargins(rostrum: HallSide, trackLength: number, trackWidth: number): HallMargins {
  const level = rostrum === "top" || rostrum === "bottom";
  const long = RUG_ROOM.long - (level ? trackWidth : trackLength);
  const across = RUG_ROOM.across - (level ? trackLength : trackWidth);
  const tidy = (gap: number) => Math.round(Math.min(MAX_GAP, Math.max(0, gap)) * 100) / 100;
  const behind = Math.min(MAX_GAP, Math.max(ROSTRUM_ROOM, long - RUG_FAR));
  const pits = Math.min(MAX_GAP, Math.max(0, across - RUG_RIGHT));
  const right = RIGHT_OF[rostrum];
  return {
    ...noMargins(),
    [rostrum]: { gap: tidy(behind), pitTables: behind >= ROSTRUM_ROOM + TABLE_ROOM },
    [OPPOSITE[rostrum]]: { gap: tidy(long - behind), pitTables: false },
    [OPPOSITE[right]]: { gap: tidy(pits), pitTables: pits >= TABLE_ROOM },
    [right]: { gap: tidy(across - pits), pitTables: false },
  };
}

/** The same for the Essex Winter Series' hall, with its pits beyond the far side. */
function ewsMargins(rostrum: HallSide, trackLength: number, trackWidth: number): HallMargins {
  const level = rostrum === "top" || rostrum === "bottom";
  const long = EWS_ROOM.long - (level ? trackWidth : trackLength);
  const across = EWS_ROOM.across - (level ? trackLength : trackWidth);
  const clamp = (gap: number) => Math.min(MAX_GAP, Math.max(0, gap));
  const tidy = (gap: number) => Math.round(clamp(gap) * 100) / 100;
  const off = clamp(Math.min(across / 2 + EWS_RIGHT, across));
  const right = RIGHT_OF[rostrum];
  return {
    ...noMargins(),
    [rostrum]: { gap: EWS_BEHIND, pitTables: false },
    [OPPOSITE[rostrum]]: { gap: tidy(long - EWS_BEHIND), pitTables: false },
    [OPPOSITE[right]]: { gap: tidy(off), pitTables: false },
    [right]: { gap: tidy(across - off), pitTables: false },
  };
}

/** The same for the Kettering club's hall. There's no room for pits round a full size track. */
function ketteringMargins(rostrum: HallSide, trackLength: number, trackWidth: number): HallMargins {
  const level = rostrum === "top" || rostrum === "bottom";
  const long = KETTERING_ROOM.long - (level ? trackWidth : trackLength);
  const across = KETTERING_ROOM.across - (level ? trackLength : trackWidth);
  const clamp = (gap: number) => Math.min(MAX_GAP, Math.max(0, gap));
  const tidy = (gap: number) => Math.round(clamp(gap) * 100) / 100;
  const off = clamp(across - KETTERING_RIGHT);
  const right = RIGHT_OF[rostrum];
  return {
    ...noMargins(),
    [rostrum]: { gap: KETTERING_BEHIND, pitTables: false },
    [OPPOSITE[rostrum]]: { gap: tidy(long - KETTERING_BEHIND), pitTables: false },
    [OPPOSITE[right]]: { gap: tidy(off), pitTables: false },
    [right]: { gap: tidy(across - off), pitTables: false },
  };
}

/** The same for the Ulster Model Car Club's hall. There's no room for pits round a full size track. */
function umccMargins(rostrum: HallSide, trackLength: number, trackWidth: number): HallMargins {
  const level = rostrum === "top" || rostrum === "bottom";
  const long = UMCC_ROOM.long - (level ? trackWidth : trackLength);
  const across = UMCC_ROOM.across - (level ? trackLength : trackWidth);
  const clamp = (gap: number) => Math.min(MAX_GAP, Math.max(0, gap));
  const tidy = (gap: number) => Math.round(clamp(gap) * 100) / 100;
  const behind = Math.min(MAX_GAP, Math.max(ROSTRUM_ROOM, long - UMCC_FAR));
  const off = clamp(Math.min(across / 2 + UMCC_LEFT, across));
  const right = RIGHT_OF[rostrum];
  return {
    ...noMargins(),
    [rostrum]: { gap: tidy(behind), pitTables: false },
    [OPPOSITE[rostrum]]: { gap: tidy(long - behind), pitTables: false },
    [OPPOSITE[right]]: { gap: tidy(off), pitTables: false },
    [right]: { gap: tidy(across - off), pitTables: false },
  };
}

/** The same for the hall at Crewe, with its pits behind the drivers. */
function creweMargins(rostrum: HallSide, trackLength: number, trackWidth: number): HallMargins {
  const level = rostrum === "top" || rostrum === "bottom";
  const long = CREWE_ROOM.long - (level ? trackWidth : trackLength);
  const across = CREWE_ROOM.across - (level ? trackLength : trackWidth);
  const clamp = (gap: number) => Math.min(MAX_GAP, Math.max(0, gap));
  const tidy = (gap: number) => Math.round(clamp(gap) * 100) / 100;
  const behind = Math.min(MAX_GAP, Math.max(ROSTRUM_ROOM, long - CREWE_FAR));
  const off = clamp(Math.min(CREWE_LEFT, across));
  const right = RIGHT_OF[rostrum];
  return {
    ...noMargins(),
    [rostrum]: { gap: tidy(behind), pitTables: behind >= ROSTRUM_ROOM + TABLE_ROOM },
    [OPPOSITE[rostrum]]: { gap: tidy(long - behind), pitTables: false },
    [OPPOSITE[right]]: { gap: tidy(off), pitTables: false },
    [right]: { gap: tidy(across - off), pitTables: false },
  };
}

/** The same for the Stoke club's hall, with its pits at the end on the drivers' left. */
function stokeMargins(rostrum: HallSide, trackLength: number, trackWidth: number): HallMargins {
  const level = rostrum === "top" || rostrum === "bottom";
  const long = STOKE_ROOM.long - (level ? trackWidth : trackLength);
  const across = STOKE_ROOM.across - (level ? trackLength : trackWidth);
  const clamp = (gap: number) => Math.min(MAX_GAP, Math.max(0, gap));
  const tidy = (gap: number) => Math.round(clamp(gap) * 100) / 100;
  const behind = Math.min(MAX_GAP, Math.max(ROSTRUM_ROOM, long - STOKE_FAR));
  const pits = clamp(across - Math.min(STOKE_RIGHT, Math.max(0, across / 2)));
  const right = RIGHT_OF[rostrum];
  return {
    ...noMargins(),
    [rostrum]: { gap: tidy(behind), pitTables: false },
    [OPPOSITE[rostrum]]: { gap: tidy(long - behind), pitTables: false },
    [OPPOSITE[right]]: { gap: tidy(pits), pitTables: pits >= TABLE_ROOM },
    [right]: { gap: tidy(across - pits), pitTables: false },
  };
}

/** The same for the St Austell club's hall. */
function stAustellMargins(rostrum: HallSide, trackLength: number, trackWidth: number): HallMargins {
  const level = rostrum === "top" || rostrum === "bottom";
  const long = ST_AUSTELL_ROOM.long - (level ? trackWidth : trackLength);
  const across = ST_AUSTELL_ROOM.across - (level ? trackLength : trackWidth);
  const clamp = (gap: number) => Math.min(MAX_GAP, Math.max(0, gap));
  const tidy = (gap: number) => Math.round(clamp(gap) * 100) / 100;
  const behind = Math.min(MAX_GAP, Math.max(ROSTRUM_ROOM, Math.min(ST_AUSTELL_BEHIND, long)));
  const pits = clamp(long - behind);
  const right = RIGHT_OF[rostrum];
  return {
    ...noMargins(),
    [rostrum]: { gap: tidy(behind), pitTables: false },
    [OPPOSITE[rostrum]]: { gap: tidy(pits), pitTables: pits >= TABLE_ROOM },
    [OPPOSITE[right]]: { gap: tidy(across / 2), pitTables: false },
    [right]: { gap: tidy(across / 2), pitTables: false },
  };
}

const MARGINS = { fod: fodMargins, holbeach: holbeachMargins, rugracers: rugMargins, ews: ewsMargins, kettering: ketteringMargins, umcc: umccMargins, crewe: creweMargins, stoke: stokeMargins, staustell: stAustellMargins };
/** The gaps for whichever real hall this is. */
export const marginsFor = (kind: Exclude<HallKind, "">, rostrum: HallSide, trackLength: number, trackWidth: number) =>
  MARGINS[kind](rostrum, trackLength, trackWidth);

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
  if (kind === "rugracers") {
    // Longer than the others', where the track is.
    span = Math.max(0.9, Math.min(RUG_SPAN, (left + right) * 0.5, left + right - 2 * steps));
    return { shift: Math.max(0, span / 2 + steps - right) - Math.max(0, span / 2 + steps - left), span };
  }
  if (kind === "ews") return { shift: 0, span: Math.max(0.9, Math.min(EWS_SPAN, (left + right) * 0.5)) };
  if (kind === "crewe") {
    // Longer, and towards the balcony; as much of each as there's room for.
    span = Math.max(0.9, Math.min(CREWE_SPAN, (left + right) * 0.5, left + right - 2 * steps));
    const [least, most] = [span / 2 + steps - right, left - span / 2 - steps];
    return { shift: Math.min(most, Math.max(least, CREWE_SHIFT * Math.min(1, (left + right) / CREWE_ROOM.across))), span };
  }
  if (kind === "stoke") {
    // Beside the green net.
    span = Math.max(0.9, Math.min(STOKE_SPAN, (left + right) * 0.5, left + right - 2 * steps));
    return { shift: Math.min(left - span / 2 - steps, Math.max(span / 2 + steps - right, STOKE_SHIFT)), span };
  }
  if (kind === "staustell") {
    // In front of the screen.
    span = Math.max(0.9, Math.min(ST_AUSTELL_SPAN, (left + right) * 0.5, left + right - 2 * steps));
    return { shift: Math.min(left - span / 2 - steps, Math.max(span / 2 + steps - right, ST_AUSTELL_SHIFT)), span };
  }
  if (kind === "umcc") {
    const least = span / 2 + steps - right;
    const most = left - span / 2 - steps;
    if (least <= most) shift = Math.min(most, Math.max(least, UMCC_STAGE * (left + right + 2 * WALL_DEPTH) - right - WALL_DEPTH));
    return { shift, span };
  }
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
