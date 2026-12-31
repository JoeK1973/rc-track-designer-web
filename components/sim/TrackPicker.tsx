"use client";

// The track list: the sample, your tracks, public and official club tracks,
// with what to do on one. The sim's main menu (SimHome.tsx) uses it, and so
// does a room's host to move everyone to another track (TrackDriveSim.tsx).

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firestore";
import { normaliseHall, type HallKind } from "@/lib/hallKind";
import { normaliseMargins, type HallMargins } from "@/lib/hallMargins";
import { normaliseBoards, type HallBoards } from "@/lib/hallBoards";
import { normaliseRostrumHeight } from "@/lib/rostrumStand";
import { normalisePitTables, type PitTable } from "@/lib/pitTables";
import { normaliseViewPoints, type ViewPoint } from "@/lib/viewPoints";
import LapTimes from "@/components/drive/LapTimes";
import Leaderboard from "@/components/drive/Leaderboard";
import { cleanGrid, cleanStartLine, type DriveDirectionArrow, type DriveGridPosition, type DrivePiece, type DriveStartLine, type RostrumSide } from "@/components/drive/trackGeometry";
import type { SpeedClass } from "@/components/drive/carPhysics";
import { CAR_TYPES, SKILL_CHOICES, loadSimPrefs, saveSimPrefs, typeOf, type DriveMode, type RaceSetup } from "@/components/drive/simPrefs";
import type { Replay } from "@/components/drive/replay";
import sample from "@/components/drive/sampleTrack.json";
import styles from "./SimHome.module.css";
import { piecesForRoom } from "@/lib/arcPiece";
import { laidForRoom } from "@/lib/flexPiece";
import type { RoomTrack } from "@/lib/online/room";

export type SimTrack = {
  id: string;
  name: string;
  owner: string;
  official: string;
  pieces: DrivePiece[];
  trackLength: number;
  trackWidth: number;
  rostrum: RostrumSide;
  rostrumHeight: number;
  hall: HallKind;
  hallTurned: boolean;
  hallMargins: HallMargins | null;
  hallBoards: HallBoards | null;
  pitTables: PitTable[];
  viewPoints: ViewPoint[];
  directionArrow: DriveDirectionArrow | null;
  startLine: DriveStartLine | null;
  gridPositions: DriveGridPosition[];
  updated: number;
};

type Source = "sample" | "mine" | "public" | "official";
/** Hosting from Multiplayer: a plain room, or a room that opens straight into race meeting setup. "change": another track for the room we're in. */
export type HostMode = false | "room" | "meeting" | "change";
export type Drive = { track: SimTrack; timedMinutes?: number; computerRace?: RaceSetup; speedClass: SpeedClass; host?: HostMode; replay?: { replay: Replay; kept: boolean }; key: number };

const SPEED_CHOICES: Array<[SpeedClass, string]> = [
  ["beginner", "Beginner (25.5T)"],
  ["club", "Novice (21.5T)"],
  ["pro", "Club Racer (17.5T)"],
  ["modified", "Modified (Open)"],
  ["frontie", "Frontie (17.5T)"],
  ["mtc", "MTC (21.5T/17.5T)"],
  ["f1", "F1 Modern (21.5T)"],
  ["classic", "Formula Classic (21T brushed)"],
];
const MOST_MINUTES = 60; // of timed practice
const MODES: Array<[DriveMode, string]> = [
  ["open", "Open practice"],
  ["timed", "Timed practice"],
  ["race", "Race the computer"],
];
const RACE_LAPS = [3, 5, 8, 10, 15, 20];
const OPPONENTS = [1, 2, 3, 4, 5];

/** A whole number of minutes in range, or null if it isn't a number. */
function wholeMinutes(value: unknown): number | null {
  const n = typeof value === "string" && !value.trim() ? NaN : Math.round(Number(value ?? NaN));
  return Number.isFinite(n) ? Math.min(MOST_MINUTES, Math.max(1, n)) : null;
}

/** How long timed practice lasts: typed in, or a minute at a time with the arrows (or the up and down keys). */
function MinutesField({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) {
  // What's being typed, which may not be a number yet.
  const [typing, setTyping] = useState<string | null>(null);
  const step = (by: number) => {
    setTyping(null);
    onChange(wholeMinutes(minutes + by)!);
  };
  return (
    <span className={styles.minutes}>
      <input
        type="text"
        inputMode="numeric"
        maxLength={3}
        role="spinbutton"
        aria-label="Minutes of timed practice"
        aria-valuemin={1}
        aria-valuemax={MOST_MINUTES}
        aria-valuenow={minutes}
        value={typing ?? minutes}
        onFocus={(event) => event.target.select()}
        onClick={(event) => event.currentTarget.select()}
        onChange={(event) => {
          const text = event.target.value.replace(/\D/g, "");
          setTyping(text);
          const value = wholeMinutes(text);
          if (value !== null) onChange(value);
        }}
        onBlur={() => setTyping(null)}
        onKeyDown={(event) => {
          if (event.key === "Enter") setTyping(null);
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          step(event.key === "ArrowUp" ? 1 : -1);
        }}
      />
      min
      <span className={styles.arrows}>
        <button type="button" tabIndex={-1} aria-label="One minute more" disabled={minutes >= MOST_MINUTES} onClick={() => step(1)}>
          ▲
        </button>
        <button type="button" tabIndex={-1} aria-label="One minute less" disabled={minutes <= 1} onClick={() => step(-1)}>
          ▼
        </button>
      </span>
    </span>
  );
}

export function toTrack(id: string, d: Record<string, unknown>): SimTrack {
  const arrow = d.directionArrow as DriveDirectionArrow | null | undefined;
  const updated = d.updatedAt as { toMillis?: () => number } | undefined;
  return {
    id,
    name: String(d.name ?? "").trim() || "Untitled track",
    owner: String(d.ownerUsername ?? d.ownerName ?? ""),
    official: d.officialClubTrack === true ? String(d.officialClubName ?? "Official") : "",
    pieces: (Array.isArray(d.placedPieces) ? d.placedPieces : Array.isArray(d.pieces) ? d.pieces : []) as DrivePiece[],
    trackLength: Number(d.trackLength) || 12,
    trackWidth: Number(d.trackWidth) || 8,
    rostrum: (["top", "bottom", "left", "right"].includes(String(d.rostrum)) ? d.rostrum : "bottom") as RostrumSide,
    rostrumHeight: normaliseRostrumHeight(d.rostrumHeight),
    hall: normaliseHall(d.hall),
    hallTurned: d.hallTurned === true,
    hallMargins: normaliseMargins(d.hallMargins),
    hallBoards: normaliseBoards(d.hallBoards),
    pitTables: normalisePitTables(d.pitTables),
    viewPoints: normaliseViewPoints(d.viewPoints),
    directionArrow: arrow && Number.isFinite(arrow.x) && Number.isFinite(arrow.y) ? arrow : null,
    startLine: cleanStartLine(d.startLine),
    gridPositions: cleanGrid(d.gridPositions),
    updated: updated?.toMillis?.() ?? 0,
  };
}

export const SAMPLE = toTrack("sample", sample as unknown as Record<string, unknown>);

/** A track as an online room carries it. */
export function toRoomTrack(t: SimTrack): RoomTrack {
  const { name, trackLength, trackWidth, rostrum, rostrumHeight, hall, hallTurned, hallMargins, hallBoards, pitTables, viewPoints, startLine, gridPositions } = t;
  const arrow = t.directionArrow;
  return {
    name,
    trackLength,
    trackWidth,
    rostrum,
    rostrumHeight,
    ...(hall ? { hall } : {}),
    ...(hallTurned ? { hallTurned } : {}),
    hallMargins,
    hallBoards,
    pitTables,
    viewPoints,
    directionArrow: arrow ? { x: arrow.x, y: arrow.y, rotation: arrow.rotation } : null,
    startLine: cleanStartLine(startLine),
    gridPositions: cleanGrid(gridPositions),
    pieces: piecesForRoom(t.pieces, trackLength, trackWidth),
    ...(laidForRoom(t.pieces).length > 0 ? { laid: laidForRoom(t.pieces) } : {}),
  };
}

export default function TrackPicker({
  user,
  hostMode,
  onBack,
  onDrive,
}: {
  user: User | null;
  hostMode: HostMode;
  onBack: () => void;
  onDrive: (d: Omit<Drive, "key">) => void;
}) {
  const prefs = useMemo(() => loadSimPrefs(), []);
  const [lapTimes, setLapTimes] = useState(false);
  const [leaderboard, setLeaderboard] = useState(false);
  const [ghost, setGhost] = useState(prefs.ghost !== false);
  const [source, setSource] = useState<Source>(user ? "mine" : "sample");
  const [lists, setLists] = useState<{ mine: SimTrack[] | null; public: SimTrack[] | null }>({ mine: null, public: null });
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<SimTrack | null>(user ? null : SAMPLE);
  const [mode, setMode] = useState<DriveMode>(() => MODES.find(([k]) => k === prefs.mode)?.[0] ?? (prefs.timed === true ? "timed" : "open"));
  const [race, setRace] = useState<RaceSetup>(() => ({
    laps: RACE_LAPS.find((n) => n === prefs.race?.laps) ?? 5,
    opponents: OPPONENTS.find((n) => n === prefs.race?.opponents) ?? 3,
    skill: SKILL_CHOICES.find(([k]) => k === prefs.race?.skill)?.[0] ?? "medium",
  }));
  const [minutes, setMinutes] = useState(() => wholeMinutes(prefs.timedMinutes) ?? 5);
  const [speedClass, setSpeedClass] = useState<SpeedClass>(() =>
    SPEED_CHOICES.some(([k]) => k === prefs.speedClass) ? (prefs.speedClass as SpeedClass) : "club"
  );
  // A type of car: the class of it that was picked last, or the usual one.
  const [lastClass, setLastClass] = useState<Record<string, SpeedClass>>(() => ({ [typeOf(speedClass).name]: speedClass }));
  const pickClass = (cls: SpeedClass) => {
    setLastClass({ ...lastClass, [typeOf(cls).name]: cls });
    setSpeedClass(cls);
  };
  const pickType = ({ name, classes }: (typeof CAR_TYPES)[number]) => pickClass(lastClass[name] ?? (classes.includes("club") ? "club" : classes[0]));

  const wanted = source === "mine" ? "mine" : source === "sample" ? null : "public";
  useEffect(() => {
    if (!user || !wanted || lists[wanted] !== null) return;
    const q =
      wanted === "mine"
        ? query(collection(db, "trackDesigns"), where("ownerId", "==", user.uid))
        : query(collection(db, "trackDesigns"), where("visibility", "==", "public"));
    getDocs(q)
      .then((snap) => {
        const tracks = snap.docs.map((d) => toTrack(d.id, d.data())).sort((a, b) => b.updated - a.updated);
        setLists((prev) => ({ ...prev, [wanted]: tracks }));
      })
      .catch((e) => setError(`Couldn't load tracks: ${e instanceof Error ? e.message : String(e)}`));
  }, [user, wanted, lists]);

  const all: SimTrack[] | null =
    source === "sample"
      ? [SAMPLE]
      : source === "mine"
        ? lists.mine
        : source === "official"
          ? lists.public && lists.public.filter((t) => t.official)
          : lists.public;
  const shown = (all ?? []).filter((t) => t.name.toLowerCase().includes(search.trim().toLowerCase()));

  // Timed practice and races need a start line.
  const noLine = !!picked && !picked.directionArrow && !picked.startLine;
  const go = () => {
    if (!picked) return;
    saveSimPrefs({ speedClass, ...(hostMode ? {} : { mode, timedMinutes: minutes, race, ghost }) });
    onDrive({
      track: picked,
      speedClass,
      timedMinutes: !hostMode && mode === "timed" ? minutes : undefined,
      computerRace: !hostMode && mode === "race" ? race : undefined,
      host: hostMode,
    });
  };

  const sources: Array<[Source, string]> = [
    ["sample", "Sample"],
    ["mine", "My tracks"],
    ["public", "Public tracks"],
    ["official", "Official club tracks"],
  ];

  return (
    <>
      <div className={styles.top}>
        <h2>{hostMode === "meeting" ? "Race meeting: pick the track" : hostMode === "change" ? "Move the room: pick the track" : hostMode ? "Host a room: pick the track" : "Single player"}</h2>
        <button type="button" className={styles.button} onClick={onBack}>
          Back
        </button>
      </div>
      <div className={styles.row}>
        {sources.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`${styles.button} ${source === key ? styles.on : ""}`}
            disabled={key !== "sample" && !user}
            onClick={() => (setSource(key), setPicked(null))}
          >
            {label}
          </button>
        ))}
      </div>
      {!user && <p className={styles.hint}><Link href="/login?next=/sim" style={{ color: "#ff8a78" }}>Sign in</Link> to drive your own and public tracks.</p>}
      {source !== "sample" && (
        <div className={styles.row}>
          <input className={styles.search} placeholder="Search tracks" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      )}
      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.list}>
        {all === null ? (
          <p className={styles.hint}>Loading tracks…</p>
        ) : shown.length === 0 ? (
          <p className={styles.hint}>{source === "mine" ? "No tracks yet: make one in the Track designer." : "No tracks found."}</p>
        ) : (
          shown.map((t) => (
            <button key={t.id} type="button" className={styles.track} aria-pressed={picked?.id === t.id} onClick={() => setPicked(t)}>
              <span>
                {t.name}
                {t.official && <small> · ⭐ {t.official}</small>}
              </span>
              <small>
                {t.trackLength}×{t.trackWidth} m{t.owner && source !== "mine" ? ` · ${t.owner}` : ""}
                {!t.directionArrow && !t.startLine ? " · no lap timing" : ""}
              </small>
            </button>
          ))
        )}
      </div>
      {!hostMode && (
        <div className={styles.row}>
          <span className={styles.label}>Mode</span>
          {MODES.map(([key, label]) => (
            <button key={key} type="button" className={`${styles.button} ${mode === key ? styles.on : ""}`} onClick={() => setMode(key)}>
              {label}
            </button>
          ))}
          {mode === "timed" && <MinutesField minutes={minutes} onChange={setMinutes} />}
        </div>
      )}
      {mode !== "race" && !hostMode && (
        <div className={styles.row} title="Drive against a see-through replay of your best lap on this track">
          <span className={styles.label}>Ghost car</span>
          <button type="button" className={`${styles.button} ${ghost ? styles.on : ""}`} aria-pressed={ghost} onClick={() => setGhost(true)}>
            On
          </button>
          <button type="button" className={`${styles.button} ${!ghost ? styles.on : ""}`} aria-pressed={!ghost} onClick={() => setGhost(false)}>
            Off
          </button>
        </div>
      )}
      {mode === "race" && !hostMode && (
        <>
          <div className={styles.row}>
            <span className={styles.label}>Laps</span>
            {RACE_LAPS.map((laps) => (
              <button key={laps} type="button" className={`${styles.button} ${race.laps === laps ? styles.on : ""}`} onClick={() => setRace({ ...race, laps })}>
                {laps}
              </button>
            ))}
          </div>
          <div className={styles.row}>
            <span className={styles.label}>Opponents</span>
            {OPPONENTS.map((opponents) => (
              <button
                key={opponents}
                type="button"
                className={`${styles.button} ${race.opponents === opponents ? styles.on : ""}`}
                onClick={() => setRace({ ...race, opponents })}
              >
                {opponents}
              </button>
            ))}
          </div>
          <div className={styles.row}>
            <span className={styles.label}>Difficulty</span>
            {SKILL_CHOICES.map(([skill, label]) => (
              <button key={skill} type="button" className={`${styles.button} ${race.skill === skill ? styles.on : ""}`} onClick={() => setRace({ ...race, skill })}>
                {label}
              </button>
            ))}
          </div>
          <p className={styles.hint}>
            You start at the back of the grid. The first to finish the laps wins.
            {noLine ? " This track has no start line, so you can't race on it." : ""}
          </p>
        </>
      )}
      {mode === "timed" && !hostMode && (
        <p className={styles.hint}>
          Timed practice: a countdown, then the clock runs. When the time is up, finish the lap you&apos;re on: your result is
          laps plus time (e.g. 18 laps in 5:03.45).
          {noLine ? " This track has no start line to time." : ""}
        </p>
      )}
      <div className={styles.row}>
        <span className={styles.label}>Car</span>
        {CAR_TYPES.map((type) => (
          <button key={type.name} type="button" className={`${styles.button} ${typeOf(speedClass) === type ? styles.on : ""}`} onClick={() => pickType(type)}>
            {type.name}
          </button>
        ))}
      </div>
      {typeOf(speedClass).classes.length > 1 && (
        <div className={styles.row}>
          <span className={styles.label}>Class</span>
          <select className={styles.select} value={speedClass} onChange={(event) => pickClass(event.target.value as SpeedClass)} aria-label="Car class">
            {SPEED_CHOICES.filter(([key]) => typeOf(speedClass).classes.includes(key)).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className={styles.row}>
        <button
          type="button"
          className={`${styles.button} ${styles.primary}`}
          disabled={!picked || (mode !== "open" && !hostMode && noLine)}
          onClick={go}
        >
          {hostMode === "meeting" ? "Open the meeting" : hostMode === "change" ? "Move the room here" : hostMode ? "Host room" : mode === "race" ? "Race" : "Drive"}
        </button>
        <button type="button" className={styles.button} onClick={() => setLapTimes(true)}>
          ⏱ Lap times…
        </button>
        {user && (
          <button type="button" className={styles.button} disabled={!picked || picked.id === SAMPLE.id} onClick={() => setLeaderboard(true)}>
            🏆 Leaderboard…
          </button>
        )}
      </div>
      {leaderboard && user && picked && (
        <Leaderboard track={picked} uid={user.uid} classes={SPEED_CHOICES} speedClass={speedClass} onClose={() => setLeaderboard(false)} />
      )}
      {lapTimes && <LapTimes onClose={() => setLapTimes(false)} />}
    </>
  );
}
