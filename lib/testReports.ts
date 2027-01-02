/**
 * Test mode's reports, sent from the game (Tester.sent in its scripts/tester.gd) and kept by the Worker in its
 * tools/replay_server. The Admin page compares them here before anything goes on the GitHub board, which everyone can see.
 */
const SERVER = process.env.NEXT_PUBLIC_REPORTS_URL || "https://rc-shared-replays.rc-shared-replays.workers.dev";

/** A slider that was moved. span: from one end of it to the other. */
export type Moved = { key: string; label: string; value: number; standard: number; span: number; unit: string };

export type TestReport = {
  id: string;
  who: string;
  owner: string;
  created: number;
  class: string;
  label: string;
  name: string;
  notes: string;
  version: string;
  /** Which physics it was driven on: only reports with the same one are compared. */
  drives: string;
  title: string;
  best: number | null;
  laps: number;
  moved: Moved[];
  setup: Record<string, string | number | boolean>;
};

export type Verdict = "agree" | "split" | "one";

/** What the drivers of one class did with one slider. */
export type Row = {
  key: string;
  label: string;
  unit: string;
  standard: number;
  verdict: Verdict;
  up: number;
  down: number;
  /** The lowest, middle and highest that it was set to. */
  least: number;
  middle: number;
  most: number;
  by: { owner: string; value: number }[];
};

/** One class on one version of the physics: each driver's latest report of it. */
export type Group = { class: string; drives: string; label: string; versions: string[]; reports: TestReport[]; rows: Row[] };

function middleOf(sorted: number[]): number {
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

const newerPhysics = (a: string, b: string) => b.localeCompare(a, "en", { numeric: true });
const ORDER: Verdict[] = ["agree", "split", "one"];

/**
 * Two drivers or more who moved a slider the same way, and nobody the other way, agree. Each driver counts once, with their
 * latest, however many they've sent.
 */
export function compare(reports: TestReport[]): Group[] {
  const groups = new Map<string, TestReport[]>();
  const counted = new Set<string>();
  for (const r of [...reports].sort((a, b) => b.created - a.created)) {
    const group = `${r.class} ${r.drives}`;
    if (counted.has(`${group} ${r.who}`)) continue;
    counted.add(`${group} ${r.who}`);
    groups.set(group, [...(groups.get(group) ?? []), r]);
  }
  return [...groups.values()]
    .map((some) => ({
      class: some[0].class, drives: some[0].drives, label: some[0].label || some[0].class, reports: some,
      versions: [...new Set(some.map((r) => r.version))].sort(newerPhysics), rows: rowsOf(some),
    }))
    .sort((a, b) => newerPhysics(a.drives, b.drives) || b.reports.length - a.reports.length || a.label.localeCompare(b.label));
}

function rowsOf(reports: TestReport[]): Row[] {
  const moves = new Map<string, { move: Moved; owner: string }[]>();
  for (const r of reports) {
    for (const move of r.moved) {
      if (move.value !== move.standard) moves.set(move.key, [...(moves.get(move.key) ?? []), { move, owner: r.owner }]);
    }
  }
  return [...moves.entries()]
    .map(([key, all]): Row & { size: number } => {
      const up = all.filter(({ move }) => move.value > move.standard).length;
      const values = all.map(({ move }) => move.value).sort((a, b) => a - b);
      const { label, unit, standard, span } = all[0].move;
      return {
        key, label, unit, standard, up, down: all.length - up,
        verdict: all.length === 1 ? "one" : up === 0 || up === all.length ? "agree" : "split",
        least: values[0], middle: middleOf(values), most: values[values.length - 1],
        by: all.map(({ move, owner }) => ({ owner, value: move.value })),
        size: span > 0 ? Math.abs(middleOf(values) - standard) / span : 0,
      };
    })
    // (agreed first, by the most drivers, then the biggest change)
    .sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || b.by.length - a.by.length || b.size - a.size)
    .map(({ size: _size, ...row }) => row);
}

export function amount(value: number, unit: string): string {
  const text = String(Math.round(value * 1000) / 1000);
  return unit === "" ? text : unit === "%" || unit === "°" ? text + unit : `${text} ${unit}`;
}

/** What they agree on, ready for a GitHub issue. Issues are public, so nobody's named and nobody's notes are quoted. */
export function forGitHub(group: Group): string {
  const agreed = group.rows.filter((r) => r.verdict === "agree");
  const split = group.rows.filter((r) => r.verdict === "split");
  const line = (r: Row) => `- **${r.label}**: ${r.by.length} of ${group.reports.length} ${r.up ? "raised" : "lowered"} it, to ` +
    `${r.least === r.most ? amount(r.middle, r.unit) : `between ${amount(r.least, r.unit)} and ${amount(r.most, r.unit)}, middle ${amount(r.middle, r.unit)}`}` +
    ` (standard ${amount(r.standard, r.unit)})`;
  return [
    `${group.label}: what the test drivers agree on`, "",
    `From ${group.reports.length} drivers' Test mode reports (version ${group.versions.join(", ")}).`, "",
    ...(agreed.length ? agreed.map(line) : ["- Nothing yet"]),
    ...(split.length ? ["", `They don't agree on: ${split.map((r) => r.label.toLowerCase()).join(", ")}.`] : []),
  ].join("\n");
}

// --- The server (token: an administrator's Firebase ID token) ---------------

async function ask(path: string, token: string, method = "GET") {
  let r: Response;
  try {
    r = await fetch(SERVER + path, { method, headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new Error("Couldn't reach the test reports. Check your internet connection and try again.");
  }
  const said = await r.json().catch(() => null);
  if (!r.ok) throw new Error(said?.error || "Something went wrong. Please try again in a few minutes.");
  return said;
}

export async function listReports(token: string): Promise<TestReport[]> {
  const all: TestReport[] = [];
  let after = "";
  do {
    const some = await ask(`/reports?after=${after}`, token);
    all.push(...some.reports);
    after = some.next;
  } while (after);
  return all;
}

export const deleteReport = (token: string, id: string) => ask(`/reports/${id}`, token, "DELETE");
