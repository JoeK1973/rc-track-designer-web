"use client";

// The sim on its own (/sim, the header's Sim link): a main menu like the Godot
// game's (Single player, Multiplayer, Results, Options, Track designer), a
// track picker (sample, your tracks, public and official club tracks), open or
// timed practice, and hosting or joining a room. Driving uses the same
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
import { cleanGrid, cleanStartLine, type DriveDirectionArrow, type DriveGridPosition, type DrivePiece, type DriveStartLine, type RostrumSide } from "@/components/drive/trackGeometry";
import type { SpeedClass } from "@/components/drive/carPhysics";
import {
  CAMERA_CHOICES,
  LINE_STYLES,
  LIVERY_CHOICES,
  LIVERY_KEY,
  RESERVED_KEYS,
  keyLabel,
  loadSimPrefs,
  saveSimPrefs,
} from "@/components/drive/simPrefs";
import { loadCurrentSetup, saveCurrentSetup, type CarSetup } from "@/components/drive/carSetup";
import { loadBindings, saveBindings, type BindingMap } from "@/components/drive/controllerConfig";
import SetupSheet from "@/components/drive/SetupSheet";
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
  hallMargins: HallMargins | null;
  directionArrow: DriveDirectionArrow | null;
  startLine: DriveStartLine | null;
  gridPositions: DriveGridPosition[];
  updated: number;
};

type Page = "home" | "single" | "multi" | "options";
type Source = "sample" | "mine" | "public" | "official";
/** Hosting from Multiplayer: a plain room, or a room that opens straight into race meeting setup. */
type HostMode = false | "room" | "meeting";
type Drive = { track: SimTrack; timedMinutes?: number; speedClass: SpeedClass; host?: HostMode; key: number };

const SPEED_CHOICES: Array<[SpeedClass, string]> = [
  ["beginner", "Beginner (2300kV)"],
  ["club", "Club (3450kV)"],
  ["modified", "Modified (5000kV)"],
];
const MINUTE_CHOICES = [2, 3, 5, 8, 10];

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
    hallMargins: normaliseMargins(d.hallMargins),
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
        hallMargins={drive.track.hallMargins}
        directionArrow={drive.track.directionArrow}
        startLine={drive.track.startLine}
        gridPositions={drive.track.gridPositions}
        trackName={drive.track.name}
        timedMinutes={drive.timedMinutes}
        initialSpeedClass={drive.speedClass}
        hostOnOpen={drive.host === "meeting" ? "meeting" : !!drive.host}
        closeLabel="Main menu"
        onClose={() => setDrive(null)}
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
  const [source, setSource] = useState<Source>(user ? "mine" : "sample");
  const [lists, setLists] = useState<{ mine: SimTrack[] | null; public: SimTrack[] | null }>({ mine: null, public: null });
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<SimTrack | null>(user ? null : SAMPLE);
  const [timed, setTimed] = useState(() => prefs.timed === true);
  const [minutes, setMinutes] = useState(() => (MINUTE_CHOICES.includes(Number(prefs.timedMinutes)) ? Number(prefs.timedMinutes) : 5));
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

  const go = () => {
    if (!picked) return;
    saveSimPrefs({ speedClass, timedMinutes: minutes, ...(hostMode ? {} : { timed }) });
    onDrive({ track: picked, speedClass, timedMinutes: !hostMode && timed ? minutes : undefined, host: hostMode });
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
          <button type="button" className={`${styles.button} ${!timed ? styles.on : ""}`} onClick={() => setTimed(false)}>
            Open practice
          </button>
          <button type="button" className={`${styles.button} ${timed ? styles.on : ""}`} onClick={() => setTimed(true)}>
            Timed practice
          </button>
          {timed &&
            MINUTE_CHOICES.map((m) => (
              <button key={m} type="button" className={`${styles.button} ${minutes === m ? styles.on : ""}`} onClick={() => setMinutes(m)}>
                {m} min
              </button>
            ))}
        </div>
      )}
      {timed && !hostMode && (
        <p className={styles.hint}>
          Timed practice: a countdown, then the clock runs. When the time is up, finish the lap you&apos;re on: your result is
          laps plus time (e.g. 18 laps in 5:03.45).
          {picked && !picked.directionArrow && !picked.startLine ? " This track has no start line to time." : ""}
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
          disabled={!picked || (timed && !hostMode && !picked.directionArrow && !picked.startLine)}
          onClick={go}
        >
          {hostMode === "meeting" ? "Open the meeting" : hostMode ? "Host room" : "Drive"}
        </button>
      </div>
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
  const [waitingForKey, setWaitingForKey] = useState(false);
  const [keyNote, setKeyNote] = useState("");
  const update = (patch: Parameters<typeof saveSimPrefs>[0]) => {
    saveSimPrefs(patch);
    setPrefs(loadSimPrefs());
  };
  const lineKey = (prefs.lineKey ?? "l").toLowerCase();
  // Choosing the racing line key: the next key pressed, unless the sim
  // already uses it. Esc cancels.
  useEffect(() => {
    if (!waitingForKey) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const key = event.key.toLowerCase();
      if (key === "escape") {
        setWaitingForKey(false);
        setKeyNote("");
        return;
      }
      if (["shift", "control", "alt", "meta", "capslock"].includes(key)) return;
      if (RESERVED_KEYS.includes(key)) {
        setKeyNote(`${keyLabel(key)} is already used in the sim: pick another key.`);
        return;
      }
      saveSimPrefs({ lineKey: key });
      setPrefs(loadSimPrefs());
      setWaitingForKey(false);
      setKeyNote("");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [waitingForKey]);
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
      <p className={styles.section}>Sound</p>
      <div className={styles.row}>
        <span className={styles.label}>Car sound</span>
        <button type="button" className={`${styles.button} ${prefs.sound !== false ? styles.on : ""}`} onClick={() => update({ sound: true })}>
          On
        </button>
        <button type="button" className={`${styles.button} ${prefs.sound === false ? styles.on : ""}`} onClick={() => update({ sound: false })}>
          Off
        </button>
      </div>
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
        <span className={styles.label}>Toggle key</span>
        <button
          type="button"
          className={`${styles.button} ${waitingForKey ? styles.on : ""}`}
          onClick={() => {
            setKeyNote("");
            setWaitingForKey(!waitingForKey);
          }}
        >
          {waitingForKey ? "Press a key… (Esc cancels)" : keyLabel(lineKey)}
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
        {keyNote ||
          `The computer drivers' line round the track. Brake / coast / power colours it red where to brake, blue where to coast and green where to power. Press ${keyLabel(lineKey)} while driving to show or hide it.`}
      </p>
      <p className={styles.section}>Car setup and controls</p>
      <div className={styles.row}>
        <button type="button" className={styles.button} onClick={() => setSetup(loadCurrentSetup())}>
          🔧 Setup sheet…
        </button>
        <button type="button" className={styles.button} onClick={() => setBindings(loadBindings())}>
          🎮 Controllers…
        </button>
      </div>
      <p className={styles.hint}>
        Keyboard: W/↑ throttle, S/↓ brake, A D/← → steer, R reset, C camera, Space marshal, {keyLabel(lineKey)} racing line, Esc back to this menu. Gamepads work
        without setup; RC transmitter dongles, wheels and joysticks need a one-off setup in Controllers.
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
