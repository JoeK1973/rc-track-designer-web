// How the lamps light each hall, matched to photos of the real one. Lamps shine
// down, not every way: the walls are brightest where a lamp's light falls on them,
// and the roof and whatever hangs high up get only what comes back off the floor.
// The Rug Racers' and Belfast's are in rugHall.ts and umccHall.ts.
// The game's are in club_hall.gd, fod_hall.gd and the rest: `cut` and `gloom` are the
// same there; the strengths differ, as this sim's walls are also lit by its own lights.

import type { Pair, Triple } from "./clubHall";
import { LAMP_ON_WALL } from "./rugHall";

export type HallLight = {
  /** Cosines, from straight down, between which a lamp's light fades out. */
  cut: Pair;
  /** What's on the walls high up gets this much of the light, from here to there up. */
  gloom?: Triple;
  /** The walls' light: the same everywhere, and from the lamps. */
  walls: Pair;
  /** The roof's share of the light. */
  roof: number;
};

export const HALL_LIGHT: Record<"club" | "fod" | "holbeach" | "ews" | "kettering" | "crewe" | "stoke" | "staustell", HallLight> = {
  club: { cut: [-0.05, 0.9], walls: [0.15, 2.4], roof: 1 },
  fod: { cut: [0, 1], gloom: [0.75, 2.2, 4], walls: [0.38, 1.3], roof: 0.48 },
  holbeach: { cut: [0.05, 1], gloom: [0.8, 3.5, 6], walls: [0.57, 0.93], roof: 0.6 },
  ews: { cut: [0.1, 1.05], gloom: [0.62, 2, 5], walls: [0.53, 1.25], roof: 0.5 },
  crewe: { cut: [-0.1, 1], gloom: [0.85, 3, 6], walls: [0.42, 1.02], roof: 0.75 },
  stoke: { cut: [-0.1, 1], gloom: [0.9, 4, 8], walls: [0.42, 0.97], roof: 0.7 },
  staustell: { cut: [-0.3, 0.9], gloom: [0.95, 3, 6], walls: [0.5, 0.76], roof: 1 },
  kettering: { cut: [-0.1, 1], gloom: [0.9, 3.5, 6], walls: [0.56, 0.67], roof: 0.72 },
};

/** The club hall's: a lintel's own measurements start at its edge (see clubHall.ts). */
export const LAMP_ON_BLOCKS = LAMP_ON_WALL.replaceAll("vWallId", "lampWall")
  .replace("p.x / wallLong", "(p.x + lintel * (vWallId - 5.0)) / wallLong")
  .replace("\n", "\n  float lampWall = lintel > 0.5 ? floor(vLight.y + 0.5) : vWallId;\n");

/** A wall's GLSL with the lamps' light on it. */
export const lampLit = (wall: string, { walls: [bounced, lamps] }: HallLight, onWall = LAMP_ON_WALL) =>
  wall.replace(/return colour;(?![\s\S]*return colour;)/, `${onWall}  colour *= ${bounced.toFixed(3)} + ${lamps.toFixed(3)} * lampLight;\n  return colour;`);
