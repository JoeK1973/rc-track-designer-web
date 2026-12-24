// Which rooms are on an outdoor track. Those tracks come with the RC Track
// Designer game, not the website, so only the game can join them.
//
// The room's track says so itself: an outdoor one has
//   outdoor: { track, version, layout? }
// (see the game's scripts/online/outdoor_rooms.gd) and its `pieces` is null,
// which versions from before outdoor rooms can't read. An indoor track has no
// `outdoor`, as always.

export const GAME_URL = "https://github.com/JoeK1973/rc-track-designer-game/releases/latest";

/** The outdoor track a room is on, to tell people; null for an indoor one. */
export function outdoorName(track: unknown): string | null {
  const t = track as { name?: unknown; outdoor?: unknown } | null | undefined;
  if (!t || typeof t !== "object" || !t.outdoor || typeof t.outdoor !== "object") return null;
  const name = typeof t.name === "string" ? t.name.trim().slice(0, 90) : "";
  return name || "an unnamed track";
}

export function needsTheGame(name: string, code: string) {
  return `This room is on ${name}, an outdoor track. Outdoor tracks need the RC Track Designer game: open it, choose Multiplayer and type in the room code ${code}.`;
}
