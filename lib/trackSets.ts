// The track sets the designer offers: your own, then the ones other people
// have made public (official club sets first). The game's
// scripts/designer/track_sets.gd does the same: keep them the same.

type AnySet = {
  id: string;
  name: string;
  ownerId: string;
  ownerName?: string;
  ownerUsername?: string;
  officialClubTrackSet?: boolean;
  pieces: Array<{ type: string; length?: number; quantity?: number }>;
};

/** Somebody else's, which they've shared. */
export const isShared = (set: { ownerId: string }, uid: string) => set.ownerId !== uid;

const whose = (set: { ownerName?: string; ownerUsername?: string }) => {
  for (const name of [set.ownerUsername, set.ownerName]) {
    if (typeof name === "string" && name.trim()) return name.trim().slice(0, 40);
  }
  return "another player";
};

/** Other people's are named with whose they are. */
export const setLabel = (set: { name: string; ownerId: string; ownerName?: string; ownerUsername?: string }, uid: string) =>
  isShared(set, uid) ? `${set.name} · ${whose(set)}` : set.name;

const isNumber = (value: unknown) => value === undefined || value === null || (typeof value === "number" && Number.isFinite(value));

/** Only what the designer can use: anyone can write a public one. */
const clean = <T extends AnySet>(set: T): T => ({
  ...set,
  name: String(set.name ?? "Track set"),
  pieces: (Array.isArray(set.pieces) ? set.pieces : []).filter(
    (piece) => piece && typeof piece.type === "string" && isNumber(piece.length) && isNumber(piece.quantity)
  ),
});

/** own: yours. shared: every public one (yours can be among them). */
export function offeredSets<T extends AnySet>(own: T[], shared: T[], uid: string): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  const official = (set: T) => Number(set.officialClubTrackSet === true);
  return [
    ...own.map(clean).sort(byName),
    ...shared
      .filter((set) => isShared(set, uid))
      .map(clean)
      .filter((set) => set.pieces.length > 0)
      .sort((a, b) => official(b) - official(a) || byName(a, b)),
  ];
}
