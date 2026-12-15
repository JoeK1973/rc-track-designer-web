// Every lap driven since the page was opened, a session at a time (a
// practice, a race, a stint in a room), for the Lap times window, and saving
// them as spreadsheet files (CSV). Kept in the browser only. The Godot game's
// scripts/lap_log.gd writes the same files.

export type LoggedLap = { time: number; counted: boolean };
/** A driver in a race's finishing order (time and best: 0 for none). */
export type LoggedResult = { name: string; laps: number; time: number; best: number; you: boolean };
export type LapSession = {
  what: string;
  track: string;
  speedClass: string;
  /** "2026-12-15 14:32" */
  when: string;
  laps: LoggedLap[];
  /** A race's finishing order, or empty. */
  result: LoggedResult[];
};

const two = (n: number) => String(n).padStart(2, "0");

class LapLog {
  /** Oldest first. A session is here once it has a lap. */
  sessions: LapSession[] = [];
  private next: LapSession | null = null;

  /** The laps from now on are a new session's. */
  begin(what: string, track: string) {
    const d = new Date();
    this.next = {
      what,
      track: track.trim() || "Untitled track",
      speedClass: "",
      when: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`,
      laps: [],
      result: [],
    };
  }

  add(time: number, counted: boolean, speedClass: string) {
    if (!this.next) return;
    if (!this.next.laps.length) {
      this.next.speedClass = speedClass;
      this.sessions.push(this.next);
    }
    this.next.laps.push({ time, counted });
  }

  /** The race just driven is over: its finishing order. */
  finish(result: LoggedResult[]) {
    if (this.next) this.next.result = result;
  }
}

export const lapLog = new LapLog();

/** A session's counted laps (best and average null without any). */
export function lapSummary(session: LapSession) {
  const times = session.laps.filter((lap) => lap.counted).map((lap) => lap.time);
  const total = times.reduce((a, b) => a + b, 0);
  return { laps: times.length, best: times.length ? Math.min(...times) : null, average: times.length ? total / times.length : null };
}

function field(text: string) {
  // (a leading =, +, - or @ would be taken for a formula)
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function lapCsv(sessions: LapSession[]) {
  const out: string[] = [];
  for (const s of sessions) {
    if (out.length) out.push("");
    const sum = lapSummary(s);
    out.push(
      `Session,${field(s.what)}`,
      `Track,${field(s.track)}`,
      `Car class,${field(s.speedClass)}`,
      `Date,${s.when}`,
      `Laps,${sum.laps}`,
      `Best lap,${sum.best?.toFixed(3) ?? ""}`,
      `Average lap,${sum.average?.toFixed(3) ?? ""}`,
      "",
      "Lap,Time (s),Counted",
      ...s.laps.map((lap, i) => `${i + 1},${lap.time.toFixed(3)},${lap.counted ? "yes" : "no (cut)"}`)
    );
    if (s.result.length) {
      out.push(
        "",
        "Position,Driver,Laps,Time (s),Best lap (s)",
        ...s.result.map((r, i) => `${i + 1},${field(r.name)},${r.laps},${r.time > 0 ? r.time.toFixed(3) : ""},${r.best > 0 ? r.best.toFixed(3) : ""}`)
      );
    }
  }
  return `${out.join("\r\n")}\r\n`;
}

/** A file name for these sessions, without characters Windows won't have. */
export function lapFileName(sessions: LapSession[]) {
  const s = sessions[sessions.length - 1];
  const text = `${s.when.replace(":", "")} ${sessions.length === 1 ? `${s.track} ${s.what}` : "all sessions"}`;
  return text.replace(/[\\/:*?"<>|·]/g, "").replace(/ {2,}/g, " ").trim().slice(0, 110);
}

/** Saves them as a file from the browser. */
export function saveLaps(sessions: LapSession[]) {
  if (!sessions.length) return;
  // (the mark has Excel read names with accents)
  const url = URL.createObjectURL(new Blob(["\ufeff", lapCsv(sessions)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${lapFileName(sessions)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** How a lap time is said: "10.28", "1 minute 5.05". */
export function spokenLap(time: number) {
  const rounded = Math.round(time * 100) / 100;
  const minutes = Math.floor(rounded / 60);
  return `${minutes > 0 ? `${minutes} minute${minutes === 1 ? "" : "s"} ` : ""}${(rounded - minutes * 60).toFixed(2)}`;
}
