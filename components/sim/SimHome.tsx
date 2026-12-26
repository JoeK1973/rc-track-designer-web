"use client";

// The sim on its own (/sim, the header's Sim link): a main menu like the Godot
// game's (Single player, Multiplayer, Results, Options, Track designer), a
// track picker (sample, your tracks, public and official club tracks), open or
// timed practice or a race against the computer, replays of them, and hosting or joining a room. Driving uses the same
// TrackDriveSim as the designer's Drive Track button.

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { where } from "firebase/firestore";
import { auth } from "@/lib/firebase";
import { normaliseRoomCode } from "@/lib/online/room";
import { speak, watchVoices, type VoiceChoice } from "@/components/drive/raceVoice";
import type { SpeedClass } from "@/components/drive/carPhysics";
import { CAMERA_CHOICES, LINE_STYLES, LIVERY_CHOICES, FRONTIE_LIVERY_CHOICES, F1_LIVERY_CHOICES, CLASSIC_LIVERY_CHOICES, TC5_LIVERY_CHOICES, MTC_LIVERY_CHOICES, KEY_ACTIONS, LIVERY_KEY, PICTURE_CHOICES, VR_AA_CHOICES, VR_SCALES, bindKey, fixedKey, inHeadsetBrowser, keyLabel, loadKeys, loadSimPrefs, picture, saveSimPrefs, volume as volumeOf, vrAa, vrScale, type KeyAction } from "@/components/drive/simPrefs";
import { SETUP_CLASSES, loadCurrentSetups, saveCurrentSetup, type CarSetups } from "@/components/drive/carSetup";
import { loadBindings, saveBindings, type BindingMap } from "@/components/drive/controllerConfig";
import SetupSheet from "@/components/drive/SetupSheet";
import Replays from "./Replays";
import ControllerSetup from "@/components/drive/ControllerSetup";
import sample from "@/components/drive/sampleTrack.json";
import styles from "./SimHome.module.css";
import TrackPicker, { SAMPLE, toTrack, type Drive, type HostMode } from "./TrackPicker";

const TrackDriveSim = dynamic(() => import("@/components/drive/TrackDriveSim"), {
  ssr: false,
  loading: () => <div className={styles.screen}>Loading the sim…</div>,
});

type Page = "home" | "single" | "multi" | "replays" | "options";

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
            <h1 className={styles.title}>RC Track Designer</h1>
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
        Race friends in a private room, on the website or in the RC Track Designer game (desktop and VR). The host picks the track;
        everyone else joins with the room code or invite link. (Rooms on outdoor tracks are only for the game.) In a room the host can also run a race event: heats, qualifying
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
  const [setups, setSetups] = useState<CarSetups | null>(null);
  // The setup sheet is for the class last picked to drive.
  const setupClass = prefs.speedClass && prefs.speedClass in SETUP_CLASSES ? (prefs.speedClass as SpeedClass) : "club";
  // So are the liveries: the MTC has more.
  const liveries = setupClass === "mtc" ? [...LIVERY_CHOICES, ...MTC_LIVERY_CHOICES] : setupClass === "frontie" ? [...LIVERY_CHOICES, ...FRONTIE_LIVERY_CHOICES] : setupClass === "f1" ? [...LIVERY_CHOICES, ...F1_LIVERY_CHOICES] : setupClass === "classic" ? [...LIVERY_CHOICES, ...CLASSIC_LIVERY_CHOICES] : setupClass === "tc5" ? [...LIVERY_CHOICES, ...TC5_LIVERY_CHOICES] : LIVERY_CHOICES;
  const liveryShown = liveries.some(([key]) => key === livery) ? livery : "blaze";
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
        {liveries.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`${styles.button} ${liveryShown === key ? styles.on : ""}`}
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
      {!inHeadsetBrowser() && (
        <div className={styles.row}>
          <span className={styles.label}>VR anti-aliasing</span>
          {VR_AA_CHOICES.map(([samples, label]) => (
            <button key={samples} type="button" className={`${styles.button} ${vrAa(prefs) === samples ? styles.on : ""}`} onClick={() => update({ vrAa: samples })}>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className={styles.row}>
        <span className={styles.label}>VR resolution</span>
        {VR_SCALES.map((scale) => (
          <button key={scale} type="button" className={`${styles.button} ${vrScale(prefs) === scale ? styles.on : ""}`} onClick={() => update({ vrScale: scale })}>
            {Math.round(scale * 100)}%
          </button>
        ))}
      </div>
      <p className={styles.hint}>
        {inHeadsetBrowser()
          ? "Raise it if distant cars shimmer, and lower it if the cars don't move smoothly. It's in the VR menu too."
          : "Both make edges steadier and smoother in a headset. Try 8× first; raise the resolution if distant cars still shimmer, and lower them if the picture judders. They're in the VR menu too."}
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
        <button type="button" className={styles.button} onClick={() => setSetups(loadCurrentSetups())}>
          🔧 Setup sheet ({SETUP_CLASSES[setupClass]})…
        </button>
        <button type="button" className={styles.button} onClick={() => setBindings(loadBindings())}>
          🎮 Controllers…
        </button>
      </div>
      <p className={styles.hint}>
        Gamepads work without setup (Start pauses); RC transmitter dongles, wheels and joysticks need a one-off setup in Controllers.
        Each class has its own car setup: the sheet is for the one you last drove.
      </p>
      {setups && (
        <SetupSheet
          setup={setups[setupClass]}
          speedClass={setupClass}
          onChange={(next) => {
            setSetups({ ...setups, [setupClass]: next });
            saveCurrentSetup(next);
          }}
          onClose={() => setSetups(null)}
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
