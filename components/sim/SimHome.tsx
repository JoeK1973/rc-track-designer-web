"use client";

// The sim on its own (/sim, the header's Sim link): a main menu like the Godot
// game's (Single player, Multiplayer, Results, Options, Track designer), a
// track picker (sample, your tracks, public and official club tracks), open or
// timed practice or a race against the computer, replays of them, and hosting or joining a room. Driving uses the same
// TrackDriveSim as the designer's Drive Track button.

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { collection, getDocs, query, where } from "firebase/firestore";
import { auth } from "@/lib/firebase";
import { db } from "@/lib/firestore";
import { normaliseRoomCode } from "@/lib/online/room";
import { normaliseMargins, type HallMargins } from "@/lib/hallMargins";
import { normaliseBoards, type HallBoards } from "@/lib/hallBoards";
import { normaliseRostrumHeight } from "@/lib/rostrumStand";
import { normalisePitTables, type PitTable } from "@/lib/pitTables";
import { normaliseViewPoints, type ViewPoint } from "@/lib/viewPoints";
import LapTimes from "@/components/drive/LapTimes";
import Leaderboard from "@/components/drive/Leaderboard";
import { speak, watchVoices, type VoiceChoice } from "@/components/drive/raceVoice";
import { cleanGrid, cleanStartLine, type DriveDirectionArrow, type DriveGridPosition, type DrivePiece, type DriveStartLine, type RostrumSide } from "@/components/drive/trackGeometry";
import type { SpeedClass } from "@/components/drive/carPhysics";
import {
  CAMERA_CHOICES,
  LINE_STYLES,
  LIVERY_CHOICES,
  KEY_ACTIONS,
  LIVERY_KEY,
  PICTURE_CHOICES,
  SKILL_CHOICES,
  VR_AA_CHOICES,
  VR_SCALES,
  bindKey,
  fixedKey,
  keyLabel,
  loadKeys,
  loadSimPrefs,
  picture,
  saveSimPrefs,
  volume as volumeOf,
  vrAa,
  vrScale,
  type DriveMode,
  type KeyAction,
  type RaceSetup,
} from "@/components/drive/simPrefs";
import { loadCurrentSetup, saveCurrentSetup, type CarSetup } from "@/components/drive/carSetup";
import { loadBindings, saveBindings, type BindingMap } from "@/components/drive/controllerConfig";
import SetupSheet from "@/components/drive/SetupSheet";
import type { Replay } from "@/components/drive/replay";
import Replays from "./Replays";
import ControllerSetup from "@/components/drive/ControllerSetup";
import sample from "@/components/drive/sampleTrack.json";
import styles from "./SimHome.module.css";

const TrackDriveSim = dynamic(() => import("@/components/drive/TrackDriveSim"), {
  ssr: false,
  loading: () => <div className={styles.screen}>Loading the sim…</div>,
});

type SimTrack = {
  id: string;
  name: string;
  owner: string;
  official: string;
  pieces: DrivePiece[];
  trackLength: number;
  trackWidth: number;
  rostrum: RostrumSide;
  rostrumHeight: number;
  hallMargins: HallMargins | null;
  hallBoards: HallBoards | null;
  pitTables: PitTable[];
  viewPoints: ViewPoint[];
  directionArrow: DriveDirectionArrow | null;
  startLine: DriveStartLine | null;
  gridPositions: DriveGridPosition[];
  updated: number;
};

type Page = "home" | "single" | "multi" | "replays" | "options";
type Source = "sample" | "mine" | "public" | "official";
/** Hosting from Multiplayer: a plain room, or a room that opens straight into race meeting setup. */
type HostMode = false | "room" | "meeting";
type Drive = { track: SimTrack; timedMinutes?: number; computerRace?: RaceSetup; speedClass: SpeedClass; host?: HostMode; replay?: { replay: Replay; kept: boolean }; key: number };

const SPEED_CHOICES: Array<[SpeedClass, string]> = [
  ["beginner", "Beginner (2300kV)"],
  ["club", "Club (3450kV)"],
  ["modified", "Modified (5000kV)"],
  ["frontie", "Frontie (17.5T)"],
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

function toTrack(id: string, d: Record<string, unknown>): SimTrack {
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

const SAMPLE = toTrack("sample", sample as unknown as Record<string, unknown>);

export default function SimHome() {
  const router = useRouter();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [page, setPage] = useState<Page>("home");
  const [drive, setDrive] = useState<Drive | null>(null);
  const [hostMode, setHostMode] = useState<HostMode>(false);

  useEffect(() => onAuthStateChanged(auth, (next) => setUser(next)), []);

  if (drive) {
    return (
      <TrackDriveSim
        key={drive.key}
        pieces={drive.track.pieces}
        trackLength={drive.track.trackLength}
        trackWidth={drive.track.trackWidth}
        rostrum={drive.track.rostrum}
        rostrumHeight={drive.track.rostrumHeight}
        hallMargins={drive.track.hallMargins}
        hallBoards={drive.track.hallBoards}
        pitTables={drive.track.pitTables}
        viewPoints={drive.track.viewPoints}
        directionArrow={drive.track.directionArrow}
        startLine={drive.track.startLine}
        gridPositions={drive.track.gridPositions}
        trackName={drive.track.name}
        timedMinutes={drive.timedMinutes}
        computerRace={drive.computerRace}
        recordTrackId={drive.host || drive.track.id === SAMPLE.id ? undefined : drive.track.id}
        initialSpeedClass={drive.speedClass}
        replay={drive.replay}
        hostOnOpen={drive.host === "meeting" ? "meeting" : !!drive.host}
        closeLabel={drive.replay ? "Replays" : "Main menu"}
        onClose={() => setDrive(null)}
        onMainMenu={
          drive.replay
            ? () => {
                setDrive(null);
                setPage("home");
              }
            : undefined
        }
      />
    );
  }

  const start = (d: Omit<Drive, "key">) => setDrive({ ...d, key: Date.now() });

  return (
    <main className={styles.screen}>
      <div className={styles.panel}>
        {page === "home" && (
          <div className={styles.home}>
            <h1 className={styles.title}>RC Track Sim</h1>
            <p className={styles.subtitle}>1/10 electric touring car racing</p>
            <button type="button" className={styles.big} onClick={() => (setHostMode(false), setPage("single"))}>
              Single player
            </button>
            <button type="button" className={styles.big} onClick={() => setPage("multi")}>
              Multiplayer
            </button>
            <button type="button" className={styles.big} onClick={() => setPage("replays")}>
              Replays
            </button>
            <Link href="/results" className={styles.big}>
              Results
            </Link>
            <button type="button" className={styles.big} onClick={() => setPage("options")}>
              Options
            </button>
            <Link href="/designer" className={styles.big}>
              Track designer
            </Link>
            <p className={styles.account}>
              {user === undefined ? (
                "Checking you're signed in…"
              ) : user ? (
                <>Signed in as {user.displayName || user.email?.split("@")[0] || "a racer"}</>
              ) : (
                <>
                  Signed out: you can drive the sample track. <Link href="/login?next=/sim">Sign in</Link> for your tracks, public
                  tracks and multiplayer.
                </>
              )}
            </p>
          </div>
        )}
        {page === "single" && (
          <TrackPicker
            user={user ?? null}
            hostMode={hostMode}
            onBack={() => setPage(hostMode ? "multi" : "home")}
            onDrive={start}
          />
        )}
        {page === "multi" && (
          <Multiplayer
            user={user ?? null}
            onBack={() => setPage("home")}
            onHost={(mode) => (setHostMode(mode), setPage("single"))}
            onJoin={(code) => router.push(`/race?room=${code}`)}
          />
        )}
        {page === "replays" && (
          <Replays
            onBack={() => setPage("home")}
            onWatch={(replay, kept) =>
              start({ track: toTrack("", replay.track as unknown as Record<string, unknown>), speedClass: replay.speedClass as SpeedClass, replay: { replay, kept } })
            }
          />
        )}
        {page === "options" && <Options onBack={() => setPage("home")} />}
      </div>
    </main>
  );
}

function TrackPicker({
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
        <h2>{hostMode === "meeting" ? "Race meeting: pick the track" : hostMode ? "Host a room: pick the track" : "Single player"}</h2>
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
        <span className={styles.label}>Car class</span>
        {SPEED_CHOICES.map(([key, label]) => (
          <button key={key} type="button" className={`${styles.button} ${speedClass === key ? styles.on : ""}`} onClick={() => setSpeedClass(key)}>
            {label}
          </button>
        ))}
      </div>
      <div className={styles.row}>
        <button
          type="button"
          className={`${styles.button} ${styles.primary}`}
          disabled={!picked || (mode !== "open" && !hostMode && noLine)}
          onClick={go}
        >
          {hostMode === "meeting" ? "Open the meeting" : hostMode ? "Host room" : mode === "race" ? "Race" : "Drive"}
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

function Multiplayer({
  user,
  onBack,
  onHost,
  onJoin,
}: {
  user: User | null;
  onBack: () => void;
  onHost: (mode: "room" | "meeting") => void;
  onJoin: (code: string) => void;
}) {
  const [code, setCode] = useState("");
  const valid = normaliseRoomCode(code);
  return (
    <>
      <div className={styles.top}>
        <h2>Multiplayer</h2>
        <button type="button" className={styles.button} onClick={onBack}>
          Back
        </button>
      </div>
      <p className={styles.hint}>
        Race friends in a private room, on the website or in the RC Track Sim game (desktop and VR). The host picks the track;
        everyone else joins with the room code or invite link. In a room the host can also run a race event: heats, qualifying
        and finals.
      </p>
      {!user ? (
        <p className={styles.hint}>
          <Link href="/login?next=/sim" style={{ color: "#ff8a78" }}>
            Sign in
          </Link>{" "}
          to host or join a room. Each driver needs their own account.
        </p>
      ) : (
        <>
          <div className={styles.row}>
            <button type="button" className={`${styles.button} ${styles.primary}`} onClick={() => onHost("room")}>
              Host a room…
            </button>
            <button type="button" className={`${styles.button} ${styles.primary}`} onClick={() => onHost("meeting")}>
              Host a race meeting…
            </button>
          </div>
          <p className={styles.hint}>
            A race meeting runs heats, qualifying and A to Z finals. Pick the track and the room opens at once with its code to
            send your drivers; set up the meeting while they join.
          </p>
          <div className={styles.row}>
            <input
              className={styles.code}
              placeholder="Code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && valid) onJoin(valid);
              }}
            />
            <button type="button" className={styles.button} disabled={!valid} onClick={() => valid && onJoin(valid)}>
              Join
            </button>
          </div>
        </>
      )}
      <div className={styles.row}>
        <Link href="/results" className={styles.button}>
          Results…
        </Link>
      </div>
    </>
  );
}

function Options({ onBack }: { onBack: () => void }) {
  const [prefs, setPrefs] = useState(() => loadSimPrefs());
  const [livery, setLivery] = useState(() => (typeof window === "undefined" ? "blaze" : window.localStorage.getItem(LIVERY_KEY) ?? "blaze"));
  const [setup, setSetup] = useState<CarSetup | null>(null);
  const [bindings, setBindings] = useState<BindingMap | null>(null);
  const [waiting, setWaiting] = useState<{ action: KeyAction; slot: number } | null>(null);
  const [keyNote, setKeyNote] = useState("");
  const update = (patch: Parameters<typeof saveSimPrefs>[0]) => {
    saveSimPrefs(patch);
    setPrefs(loadSimPrefs());
  };
  const keys = loadKeys(prefs);
  const volume = volumeOf(prefs);
  const [voices, setVoices] = useState<VoiceChoice[]>([]);
  useEffect(() => watchVoices(setVoices), []);
  // Choosing a key: the next one pressed. Esc cancels; Backspace or Delete
  // leaves it without one.
  useEffect(() => {
    if (!waiting) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const key = event.key.toLowerCase();
      if (key === "escape") {
        setWaiting(null);
        setKeyNote("");
        return;
      }
      if (fixedKey(key)) {
        if (/^f\d/.test(key)) setKeyNote(`${keyLabel(key)} is the browser's: pick another key.`);
        return;
      }
      const clear = key === "backspace" || key === "delete";
      const { keys: next, from } = bindKey(loadKeys(), waiting.action, waiting.slot, clear ? "" : key);
      saveSimPrefs({ keys: next });
      setPrefs(loadSimPrefs());
      setWaiting(null);
      setKeyNote(from ? `${keyLabel(key)} moved here from ${from}.` : "");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [waiting]);
  return (
    <>
      <div className={styles.top}>
        <h2>Options</h2>
        <button type="button" className={styles.button} onClick={onBack}>
          Back
        </button>
      </div>
      <p className={styles.section}>Car and view</p>
      <div className={styles.row}>
        <span className={styles.label}>Camera</span>
        {CAMERA_CHOICES.map(([key, label]) => (
          <button key={key} type="button" className={`${styles.button} ${(prefs.camera ?? "rostrum") === key ? styles.on : ""}`} onClick={() => update({ camera: key })}>
            {label}
          </button>
        ))}
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Livery</span>
        {LIVERY_CHOICES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`${styles.button} ${livery === key ? styles.on : ""}`}
            onClick={() => {
              window.localStorage.setItem(LIVERY_KEY, key);
              setLivery(key);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p className={styles.section}>Picture</p>
      <div className={styles.row}>
        <span className={styles.label}>Quality</span>
        {PICTURE_CHOICES.map(([key, label]) => (
          <button key={key} type="button" className={`${styles.button} ${picture(prefs) === key ? styles.on : ""}`} onClick={() => update({ picture: key })}>
            {label}
          </button>
        ))}
      </div>
      <p className={styles.hint}>On the page: Sharp has the smoothest edges and works the graphics card hardest; Fast is for slower computers.</p>
      <div className={styles.row}>
        <span className={styles.label}>VR anti-aliasing</span>
        {VR_AA_CHOICES.map(([samples, label]) => (
          <button key={samples} type="button" className={`${styles.button} ${vrAa(prefs) === samples ? styles.on : ""}`} onClick={() => update({ vrAa: samples })}>
            {label}
          </button>
        ))}
      </div>
      <div className={styles.row}>
        <span className={styles.label}>VR resolution</span>
        {VR_SCALES.map((scale) => (
          <button key={scale} type="button" className={`${styles.button} ${vrScale(prefs) === scale ? styles.on : ""}`} onClick={() => update({ vrScale: scale })}>
            {Math.round(scale * 100)}%
          </button>
        ))}
      </div>
      <p className={styles.hint}>
        Both make edges steadier and smoother in a headset. Try 8× first; raise the resolution if distant cars still shimmer, and lower them if the picture judders. They&apos;re in the VR menu
        too.
      </p>
      <p className={styles.section}>Sound</p>
      <div className={styles.row}>
        <label className={styles.label} htmlFor="sim-volume">
          Volume
        </label>
        <input
          id="sim-volume"
          className={styles.slider}
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(volume * 100)}
          onChange={(event) => update({ volume: Number(event.target.value) / 100 })}
        />
        <span className={styles.label}>{Math.round(volume * 100)}%</span>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Car sound</span>
        <button type="button" className={`${styles.button} ${prefs.sound !== false ? styles.on : ""}`} onClick={() => update({ sound: true })}>
          On
        </button>
        <button type="button" className={`${styles.button} ${prefs.sound === false ? styles.on : ""}`} onClick={() => update({ sound: false })}>
          Off
        </button>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Race announcer</span>
        <select
          className={styles.button}
          aria-label="Race announcer's voice"
          value={prefs.voice === "off" || voices.some((v) => v.id === prefs.voice) ? prefs.voice : (voices[0]?.id ?? "off")}
          onChange={(event) => {
            update({ voice: event.target.value });
            speak("2 minutes to the start of Heat 1", event.target.value, true, volume);
          }}
        >
          {voices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
          <option value="off">Off</option>
        </select>
      </div>
      <p className={styles.hint}>
        {voices.length ? "Calls the heats and finals, in one of the voices your browser has." : "Your browser has no English voices, so the announcer can't speak."}
      </p>
      {(
        [
          ["Say lap times", "sayLaps"],
          ["Say fastest laps", "sayBest"],
        ] as const
      ).map(([label, key]) => (
        <div className={styles.row} key={key}>
          <span className={styles.label}>{label}</span>
          <button
            type="button"
            className={`${styles.button} ${prefs[key] === true ? styles.on : ""}`}
            onClick={() => {
              update({ [key]: true });
              speak(key === "sayBest" ? "Fastest lap, 10.28" : "10.28", prefs.voice === "off" ? "" : (prefs.voice ?? ""), true, volume);
            }}
          >
            On
          </button>
          <button type="button" className={`${styles.button} ${prefs[key] !== true ? styles.on : ""}`} onClick={() => update({ [key]: false })}>
            Off
          </button>
        </div>
      ))}
      <p className={styles.hint}>In practice, as you cross the line: every lap time, when you beat your best of the session, or both.</p>
      <p className={styles.section}>Racing line</p>
      <div className={styles.row}>
        <span className={styles.label}>Show</span>
        <button type="button" className={`${styles.button} ${prefs.lineOn === true ? styles.on : ""}`} onClick={() => update({ lineOn: true })}>
          On
        </button>
        <button type="button" className={`${styles.button} ${prefs.lineOn !== true ? styles.on : ""}`} onClick={() => update({ lineOn: false })}>
          Off
        </button>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Colour</span>
        {LINE_STYLES.map(([key, label]) => (
          <button key={key} type="button" className={`${styles.button} ${(prefs.lineStyle ?? "multi") === key ? styles.on : ""}`} onClick={() => update({ lineStyle: key })}>
            {label}
          </button>
        ))}
      </div>
      <p className={styles.hint}>
        The computer drivers&apos; line round the track. Brake / coast / power colours it red where to brake, blue where to coast and green where to power. Its key while driving is under Keys.
      </p>
      <p className={styles.section}>Keys</p>
      <div className={styles.keys}>
        {KEY_ACTIONS.map(([action, label]) => (
          <div key={action} className={styles.keyRow}>
            <span>{label}</span>
            {keys[action].map((key, slot) => {
              const choosing = waiting?.action === action && waiting.slot === slot;
              return (
                <button
                  key={slot}
                  type="button"
                  className={`${styles.button} ${choosing ? styles.on : ""}`}
                  aria-label={`${label}, ${slot ? "second key" : "key"}: ${key ? keyLabel(key) : "none"}`}
                  onClick={() => {
                    setKeyNote("");
                    setWaiting(choosing ? null : { action, slot });
                  }}
                >
                  {choosing ? "Press…" : key ? keyLabel(key) : "—"}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <p className={styles.hint} role="status">
        {keyNote || "Click a key, then press the one you want. Esc cancels, Backspace leaves it without one. While driving, Esc always opens the pause menu."}
      </p>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            setWaiting(null);
            setKeyNote("");
            update({ keys: undefined, lineKey: undefined });
          }}
        >
          ↺ Default keys
        </button>
      </div>
      <p className={styles.section}>Car setup and controllers</p>
      <div className={styles.row}>
        <button type="button" className={styles.button} onClick={() => setSetup(loadCurrentSetup())}>
          🔧 Setup sheet…
        </button>
        <button type="button" className={styles.button} onClick={() => setBindings(loadBindings())}>
          🎮 Controllers…
        </button>
      </div>
      <p className={styles.hint}>
        Gamepads work without setup (Start pauses); RC transmitter dongles, wheels and joysticks need a one-off setup in Controllers.
      </p>
      {setup && (
        <SetupSheet
          setup={setup}
          onChange={(next) => {
            setSetup(next);
            saveCurrentSetup(next);
          }}
          onClose={() => setSetup(null)}
        />
      )}
      {bindings && (
        <ControllerSetup
          bindings={bindings}
          onChange={(next) => {
            setBindings(next);
            saveBindings(next);
          }}
          onClose={() => setBindings(null)}
        />
      )}
    </>
  );
}
