"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import styles from "./TrackDriveSim.module.css";
import {
  buildTrack,
  type DriveDirectionArrow,
  type DrivePiece,
  type RostrumSide,
  cleanGrid,
  cleanStartLine,
  type DriveGridPosition,
  type DriveStartLine,
} from "./trackGeometry";
import { buildEnvironment, ROSTRUM_HEIGHT, ROSTRUM_RAIL_HEIGHT } from "./hallScene";

/** Driver eye height above the rostrum deck: at least 40 cm over the rail. */
const EYE_MIN = Math.max(1.5, ROSTRUM_RAIL_HEIGHT + 0.4);
/** How far ahead of the middle of the rostrum a driver's eyes are in VR: 5 cm behind the front rail. */
const VR_EYE_AHEAD = 0.56;
const EYE_MAX = 2.0;
import { buildCarModel, LIVERIES, type LiveryId } from "./carModel";
import { buildDistanceField, marshalPose } from "./laneLine";
import { LINE_STYLES, buildRacingLine, makeRacingLineMesh, type LineStyle } from "./racingLine";
import { createTimingBoard } from "./timingBoard";
import { bakeGroundOcclusion, setGroundUv1 } from "./groundBake";
import {
  CAR,
  SPEED_CLASSES,
  collideCars,
  createCarState,
  setOrientation,
  stepCar,
  updateTipped,
  viewPose,
  type CarInput,
  type CarState,
  type SpeedClass,
} from "./carPhysics";
import ControllerSetup from "./ControllerSetup";
import SetupSheet from "./SetupSheet";
import { deriveSetup, loadCurrentSetup, saveCurrentSetup, type CarSetup } from "./carSetup";
import { loadBindings, readBoundInput, saveBindings, type BindingMap } from "./controllerConfig";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { ensureUserProfile } from "@/lib/userProfile";
import { normaliseRoomCode, RoomConnection, type ConnectionEvents, type RoomTrack } from "@/lib/online/room";
import { OnlineRace, type OnlineSnapshot } from "./onlineRace";
import { gridPoses, queuePoses, RELEASE_MS, type Pose } from "./startSpots";
import { saveEvent } from "@/lib/online/raceEventStore";
import { formatResult } from "@/lib/online/raceEvent";
import { LIVERY_KEY, keyLabel, loadSimPrefs, saveSimPrefs } from "./simPrefs";
import OnlinePanel, { OnlineStandings } from "./OnlinePanel";

import { RIGHT_OF, WALL_DEPTH, type HallMargins } from "@/lib/hallMargins";

export type TrackDriveSimProps = {
  pieces: DrivePiece[];
  trackLength: number;
  trackWidth: number;
  rostrum: RostrumSide;
  /** The gaps between the track and the walls (null: the standard hall). */
  hallMargins?: HallMargins | null;
  directionArrow: DriveDirectionArrow | null;
  /** The start / timing line drawn in the designer (null: from the arrow, if any). */
  startLine?: DriveStartLine | null;
  /** The finals grid placed in the designer, pole first. */
  gridPositions?: DriveGridPosition[];
  trackName?: string;
  onClose: () => void;
  /** Join this private room as soon as the driver is signed in (the /race invite page). */
  joinRoom?: string;
  /** Host a room on this track as soon as the driver is signed in (the sim's Multiplayer page). */
  /** Host a room as soon as it opens; "meeting" also opens race meeting setup. */
  hostOnOpen?: boolean | "meeting";
  /** Timed practice: a countdown, then this many minutes; when the time is up the next crossing ends it. */
  timedMinutes?: number;
  /** The speed class to start with. */
  initialSpeedClass?: SpeedClass;
  /** Label of the close button (default "Back to designer"). */
  closeLabel?: string;
};


/** The name other drivers see. */
async function driverName(user: User) {
  try {
    const profile = await ensureUserProfile(user);
    return (profile.username || profile.displayName || user.email?.split("@")[0] || "Driver").slice(0, 24);
  } catch {
    return (user.displayName || "Driver").slice(0, 24);
  }
}

/** Events for a connection whose race object is created once it exists. */
function deferredEvents() {
  let race: OnlineRace | null = null;
  // Statuses can arrive before the race object exists: replay them.
  const early: Array<Parameters<NonNullable<ConnectionEvents["onStatus"]>>> = [];
  const events: ConnectionEvents = {
    onOpen: (id) => race?.handleOpen(id),
    onClose: (id) => race?.handleClose(id),
    onControl: (id, message) => race?.handleControl(id, message),
    onState: (id, packet) => race?.handleState(id, packet),
    onError: (message) => race?.handleError(message),
    onStatus: (...args) => (race ? race.handleStatus(...args) : early.push(args)),
  };
  return {
    events,
    attach: (next: OnlineRace) => {
      race = next;
      for (const args of early.splice(0)) next.handleStatus(...args);
    },
  };
}

/** A small floating name label for another driver's car. */
function makeNameTag(name: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(10, 14, 18, 0.72)";
  ctx.beginPath();
  ctx.roundRect(4, 8, 248, 48, 24);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 30px Arial, Helvetica, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name, 128, 33, 230);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.36, 0.09, 1);
  sprite.position.set(0, 0.3, 0);
  return {
    sprite,
    dispose: () => {
      texture.dispose();
      material.dispose();
    },
  };
}

type CameraMode = "rostrum" | "chase" | "onboard" | "top";

const CAMERA_LABELS: Record<CameraMode, string> = {
  rostrum: "Rostrum",
  chase: "Chase",
  onboard: "Onboard",
  top: "Top-down",
};

const DESKTOP_CAMERAS: CameraMode[] = ["rostrum", "chase", "onboard", "top"];
const VR_CAMERAS: CameraMode[] = ["rostrum", "chase", "onboard"];


const PHYSICS_DT = 1 / 500;

type Hud = {
  speedKmh: number;
  currentLap: number | null;
  lastLap: number | null;
  bestLap: number | null;
  laps: number;
  lapValid: boolean;
};

/**
 * three.js draws through WebXR projection layers whenever the browser exposes
 * them, even if the session didn't enable the "layers" feature. Some
 * browser/runtime combinations (e.g. Chrome with Virtual Desktop) then never
 * deliver a frame, freezing the page. Unless layers are enabled, hide the API
 * while three sets up the session so it uses a classic XRWebGLLayer, like the
 * official WebXR samples.
 */
async function setSessionWithBaseLayer(renderer: THREE.WebGLRenderer, session: XRSession) {
  const binding = (globalThis as { XRWebGLBinding?: { prototype: object } }).XRWebGLBinding;
  const layersEnabled = (session as XRSession & { enabledFeatures?: string[] }).enabledFeatures?.includes("layers");
  const proto = binding?.prototype as Record<string, unknown> | undefined;
  const descriptor =
    !layersEnabled && proto ? Object.getOwnPropertyDescriptor(proto, "createProjectionLayer") : undefined;
  if (proto && descriptor?.configurable) delete proto.createProjectionLayer;
  try {
    await renderer.xr.setSession(session);
  } finally {
    if (proto && descriptor?.configurable) Object.defineProperty(proto, "createProjectionLayer", descriptor);
  }
}

function formatTime(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return "--.---";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return minutes > 0 ? `${minutes}:${rest.toFixed(3).padStart(6, "0")}` : rest.toFixed(3);
}

function smoothFactor(rate: number, dt: number) {
  return 1 - Math.exp(-rate * dt);
}

function shortestAngle(from: number, to: number) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/* ------------------------------------------------------------------ */
/* Audio                                                               */
/* ------------------------------------------------------------------ */

type CarAudio = {
  update: (speed: number, maxSpeed: number, throttle: number, slip: number, impact: number) => void;
  setEnabled: (enabled: boolean) => void;
  dispose: () => void;
};

function createCarAudio(): CarAudio | null {
  const AudioCtor =
    typeof window !== "undefined"
      ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtor) return null;

  const ctx = new AudioCtor();
  const master = ctx.createGain();
  master.gain.value = 0.18;
  master.connect(ctx.destination);

  // Electric motor whine.
  const motor = ctx.createOscillator();
  motor.type = "sawtooth";
  const motor2 = ctx.createOscillator();
  motor2.type = "square";
  const motorFilter = ctx.createBiquadFilter();
  motorFilter.type = "lowpass";
  motorFilter.frequency.value = 1800;
  const motorGain = ctx.createGain();
  motorGain.gain.value = 0;
  motor.connect(motorFilter);
  motor2.connect(motorFilter);
  motorFilter.connect(motorGain);
  motorGain.connect(master);

  // Tyre scrub / impact noise.
  const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  noise.loop = true;
  const squealFilter = ctx.createBiquadFilter();
  squealFilter.type = "bandpass";
  squealFilter.frequency.value = 2600;
  squealFilter.Q.value = 3;
  const squealGain = ctx.createGain();
  squealGain.gain.value = 0;
  noise.connect(squealFilter);
  squealFilter.connect(squealGain);
  squealGain.connect(master);

  const thudFilter = ctx.createBiquadFilter();
  thudFilter.type = "lowpass";
  thudFilter.frequency.value = 500;
  const thudGain = ctx.createGain();
  thudGain.gain.value = 0;
  noise.connect(thudFilter);
  thudFilter.connect(thudGain);
  thudGain.connect(master);

  motor.start();
  motor2.start();
  noise.start();
  void ctx.resume().catch(() => undefined);

  let lastThud = 0;

  return {
    update(speed, maxSpeed, throttle, slip, impact) {
      const t = ctx.currentTime;
      const ratio = Math.min(1.2, Math.abs(speed) / maxSpeed);
      const freq = 90 + ratio * 1100;
      motor.frequency.setTargetAtTime(freq, t, 0.03);
      motor2.frequency.setTargetAtTime(freq * 2.01, t, 0.03);
      motorGain.gain.setTargetAtTime(0.05 + ratio * 0.25 + throttle * 0.12, t, 0.05);
      squealGain.gain.setTargetAtTime(Math.min(0.35, Math.max(0, slip - 0.35) * 0.25), t, 0.05);
      if (impact > 0.4 && t - lastThud > 0.12) {
        lastThud = t;
        thudGain.gain.cancelScheduledValues(t);
        thudGain.gain.setValueAtTime(Math.min(1.2, impact * 0.35), t);
        thudGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      }
    },
    setEnabled(enabled) {
      if (enabled) void ctx.resume().catch(() => undefined);
      master.gain.setTargetAtTime(enabled ? 0.18 : 0, ctx.currentTime, 0.05);
    },
    dispose() {
      try {
        motor.stop();
        motor2.stop();
        noise.stop();
      } catch {
        /* already stopped */
      }
      void ctx.close().catch(() => undefined);
    },
  };
}

/* ------------------------------------------------------------------ */
/* VR in-headset HUD                                                   */
/* ------------------------------------------------------------------ */

function createVrHud() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 200;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false });
  const geometry = new THREE.PlaneGeometry(0.5, 0.195);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 10;

  const draw = (lines: string[]) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "rgba(15,21,27,0.78)";
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, 24);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 54px Arial";
    ctx.fillText(lines[0] ?? "", 26, 66);
    ctx.font = "bold 30px Arial";
    ctx.fillStyle = "#d5dde3";
    lines.slice(1).forEach((line, i) => ctx.fillText(line, 26, 112 + i * 38, canvas.width - 52));
    texture.needsUpdate = true;
  };

  return {
    mesh,
    draw,
    dispose: () => {
      texture.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}

type MenuRow = { label: string; value?: string };

/** The in-VR menu: a panel that floats in front of the player. */
function createVrMenu() {
  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = 900;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, toneMapped: false });
  const geometry = new THREE.PlaneGeometry(0.48, 0.6);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 20;
  mesh.visible = false;

  const draw = (rows: MenuRow[], selected: number) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "rgba(15,21,27,0.94)";
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, 32);
    ctx.fill();
    ctx.fillStyle = "#ff8a78";
    ctx.font = "bold 40px Arial";
    ctx.fillText("MENU", 40, 70);
    ctx.fillStyle = "#8f9ca8";
    ctx.font = "24px Arial";
    ctx.fillText("↑↓ choose · ←→ change · Enter select · Esc close", 40, 108);
    const rowH = Math.min(66, (canvas.height - 150) / rows.length);
    rows.forEach((row, i) => {
      const y = 140 + i * rowH;
      if (i === selected) {
        ctx.fillStyle = "#e54b38";
        ctx.beginPath();
        ctx.roundRect(24, y, canvas.width - 48, rowH - 8, 14);
        ctx.fill();
      }
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 32px Arial";
      ctx.textBaseline = "middle";
      ctx.fillText(row.label, 44, y + (rowH - 8) / 2);
      if (row.value) {
        ctx.textAlign = "right";
        ctx.fillStyle = i === selected ? "#ffffff" : "#d5dde3";
        ctx.fillText(`◀ ${row.value} ▶`, canvas.width - 44, y + (rowH - 8) / 2);
        ctx.textAlign = "left";
      }
      ctx.textBaseline = "alphabetic";
    });
    texture.needsUpdate = true;
  };

  return {
    mesh,
    draw,
    dispose: () => {
      texture.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function TrackDriveSim({
  pieces,
  trackLength,
  trackWidth,
  rostrum,
  hallMargins = null,
  directionArrow,
  startLine = null,
  gridPositions = [],
  trackName,
  onClose,
  joinRoom,
  hostOnOpen,
  timedMinutes,
  initialSpeedClass,
  closeLabel = "Back to designer",
}: TrackDriveSimProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const audioRef = useRef<CarAudio | null>(null);
  const resetRef = useRef<() => void>(() => undefined);
  const onCloseRef = useRef(onClose);

  const [cameraMode, setCameraMode] = useState<CameraMode>(() => {
    const saved = loadSimPrefs().camera as CameraMode | undefined;
    return saved && saved in CAMERA_LABELS && saved !== "top" ? saved : "rostrum";
  });
  const [speedClass, setSpeedClass] = useState<SpeedClass>(initialSpeedClass ?? "club");
  const [soundOn, setSoundOn] = useState(() => loadSimPrefs().sound !== false);
  // Timed practice: what the HUD shows, and the result when it's over.
  const [practiceText, setPracticeText] = useState("");
  const [practiceResult, setPracticeResult] = useState<{ laps: number; total: number; best: number | null; lapTimes: number[] } | null>(null);
  const practiceRestartRef = useRef<() => void>(() => undefined);
  const [livery, setLivery] = useState<LiveryId>(() => {
    if (typeof window === "undefined") return "blaze";
    const saved = window.localStorage.getItem(LIVERY_KEY) as LiveryId | null;
    return saved && saved in LIVERIES ? saved : "blaze";
  });
  const liveryRef = useRef<(id: LiveryId) => void>(() => undefined);
  const [vrSupported, setVrSupported] = useState(false);
  const [inVr, setInVr] = useState(false);
  const [vrError, setVrError] = useState("");
  const [toast, setToast] = useState("");
  const [controllersOpen, setControllersOpen] = useState(false);
  const [bindings, setBindings] = useState<BindingMap>({});
  const [unconfiguredPad, setUnconfiguredPad] = useState("");
  const bindingsRef = useRef<BindingMap>({});
  const [setupOpen, setSetupOpen] = useState(false);
  // Online rooms.
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [onlineOpen, setOnlineOpen] = useState(!!joinRoom);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState("");
  const [online, setOnline] = useState<OnlineRace | null>(null);
  const [onlineSnap, setOnlineSnap] = useState<OnlineSnapshot | null>(null);
  const [countdown, setCountdown] = useState("");
  const onlineRef = useRef<OnlineRace | null>(null);
  onlineRef.current = online;
  const raceHooksRef = useRef({
    start: (slot: number, startAtLocal: number, laps: number, minutes: number) => void [slot, startAtLocal, laps, minutes],
    lobby: () => undefined as void,
  });
  const autoJoinedRef = useRef(false);
  /** Frames rendered while in VR, so we can tell if the headset is receiving the sim. */
  const xrFramesRef = useRef(0);
  const vrDiagnosticsRef = useRef({ contextLost: false });
  const [carSetup, setCarSetup] = useState<CarSetup>(() => loadCurrentSetup());
  const derivedRef = useRef(deriveSetup(carSetup));
  // While a panel is open, keys and controllers don't drive the car.
  const controllersOpenRef = useRef(false);
  controllersOpenRef.current = controllersOpen || setupOpen || onlineOpen || !!practiceResult;
  const [hud, setHud] = useState<Hud>({
    speedKmh: 0,
    currentLap: null,
    lastLap: null,
    bestLap: null,
    laps: 0,
    lapValid: true,
  });

  const settingsRef = useRef({ cameraMode, speedClass, soundOn, inVr, livery });
  settingsRef.current = { cameraMode, speedClass, soundOn, inVr, livery };
  onCloseRef.current = onClose;

  const hasLapTiming = directionArrow !== null || cleanStartLine(startLine) !== null;

  useEffect(() => {
    audioRef.current?.setEnabled(soundOn);
  }, [soundOn]);

  useEffect(() => {
    saveSimPrefs({ camera: cameraMode, sound: soundOn });
  }, [cameraMode, soundOn]);

  useEffect(() => {
    liveryRef.current(livery);
    try {
      window.localStorage.setItem(LIVERY_KEY, livery);
    } catch {
      /* storage unavailable */
    }
  }, [livery]);

  useEffect(() => {
    let cancelled = false;
    const xr = typeof navigator !== "undefined" ? navigator.xr : undefined;
    if (!xr) return;
    // The headset may connect (Virtual Desktop / SteamVR started) after the
    // page opened, so check again when devices change and every few seconds.
    const check = () => {
      xr.isSessionSupported("immersive-vr")
        .then((supported) => {
          if (!cancelled) setVrSupported(supported);
        })
        .catch(() => undefined);
    };
    check();
    xr.addEventListener("devicechange", check);
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, 5000);
    return () => {
      cancelled = true;
      xr.removeEventListener("devicechange", check);
      window.removeEventListener("focus", check);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const saved = loadBindings();
    bindingsRef.current = saved;
    setBindings(saved);
  }, []);

  // --- online rooms ---------------------------------------------------------
  useEffect(
    () =>
      onAuthStateChanged(auth, (next) => {
        setUser(next);
        setAuthReady(true);
      }),
    []
  );

  useEffect(() => {
    if (!online) {
      setOnlineSnap(null);
      return;
    }
    setOnlineSnap(online.getSnapshot());
    const unsubscribe = online.subscribe(() => setOnlineSnap(online.getSnapshot()));
    return () => {
      unsubscribe();
    };
  }, [online]);

  useEffect(() => {
    online?.setLivery(livery);
  }, [online, livery]);

  // Show the results when a race ends.
  const phase = onlineSnap?.phase;
  useEffect(() => {
    if (phase === "results") setOnlineOpen(true);
  }, [phase]);

  // Leave the room when the sim closes.
  useEffect(
    () => () => {
      void onlineRef.current?.leave();
    },
    []
  );

  const roomTrack = (): RoomTrack => ({
    name: trackName?.trim() || "RC track",
    trackLength,
    trackWidth,
    rostrum,
    hallMargins,
    directionArrow: directionArrow
      ? { x: directionArrow.x, y: directionArrow.y, rotation: directionArrow.rotation }
      : null,
    startLine: cleanStartLine(startLine),
    gridPositions: cleanGrid(gridPositions),
    pieces: pieces.map((piece) => ({
      type: piece.type,
      length: piece.length,
      x: piece.x,
      y: piece.y,
      rotation: piece.rotation,
    })),
  });

  const startOnline = (race: OnlineRace) => {
    race.onRaceStart = (slot, startAtLocal, laps, minutes) => raceHooksRef.current.start(slot, startAtLocal, laps, minutes);
    race.onLobby = () => raceHooksRef.current.lobby();
    race.onEventSave = (ev) => {
      const me = race.getSnapshot().players.find((p) => p.index === 0);
      if (!user) return;
      saveEvent(ev, { uid: user.uid, name: me?.name ?? "Host" }, race.connection.code)
        .then(() => setToast(ev.stage === "done" ? "Results saved" : "Qualifying results saved"))
        .catch((error) => setToast(`Couldn't save the results: ${error instanceof Error ? error.message : String(error)}`));
    };
    setOnline(race);
  };

  const hostRoom = async (meeting = false) => {
    if (!user || onlineBusy) return;
    setOnlineBusy(true);
    setOnlineError("");
    try {
      const name = await driverName(user);
      const track = roomTrack();
      const deferred = deferredEvents();
      const connection = await RoomConnection.host(user.uid, name, track, deferred.events);
      const race = new OnlineRace(connection, { id: user.uid, name, livery }, track);
      deferred.attach(race);
      startOnline(race);
      if (meeting) race.createEvent();
    } catch (error) {
      setOnlineError(`Couldn't create the room: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setOnlineBusy(false);
    }
  };

  const joinRoomByCode = async (raw: string) => {
    const code = normaliseRoomCode(raw);
    if (!code) {
      setOnlineError("Room codes are 6 letters and numbers.");
      return;
    }
    // A room races on its host's track: that's loaded by the invite page.
    if (code !== joinRoom) {
      window.location.assign(`/race?room=${code}`);
      return;
    }
    if (!user || onlineBusy) return;
    setOnlineBusy(true);
    setOnlineError("");
    try {
      const name = await driverName(user);
      const deferred = deferredEvents();
      const connection = await RoomConnection.join(code, user.uid, name, deferred.events);
      const race = new OnlineRace(connection, { id: user.uid, name, livery }, roomTrack());
      deferred.attach(race);
      startOnline(race);
    } catch (error) {
      setOnlineError(error instanceof Error ? error.message : String(error));
    } finally {
      setOnlineBusy(false);
    }
  };

  const leaveRoom = () => {
    const race = onlineRef.current;
    setOnline(null);
    setCountdown("");
    raceHooksRef.current.lobby();
    void race?.leave();
  };

  // The sim's Multiplayer page hosts straight away.
  const autoHostedRef = useRef(false);
  useEffect(() => {
    if (hostOnOpen && user && !online && !autoHostedRef.current) {
      autoHostedRef.current = true;
      setOnlineOpen(true);
      void hostRoom(hostOnOpen === "meeting");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostOnOpen, user, online]);

  // The invite page joins straight away.
  useEffect(() => {
    if (joinRoom && user && !online && !autoJoinedRef.current) {
      autoJoinedRef.current = true;
      void joinRoomByCode(joinRoom);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinRoom, user, online]);

  const updateSetup = (next: CarSetup) => {
    setCarSetup(next);
    derivedRef.current = deriveSetup(next);
    saveCurrentSetup(next);
  };

  const updateBindings = (next: BindingMap) => {
    bindingsRef.current = next;
    setBindings(next);
    saveBindings(next);
  };

  // Build the world once when the simulator opens.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const track = buildTrack(pieces, trackLength, trackWidth, directionArrow, hallMargins, rostrum, startLine, gridPositions);

    // Create the WebGL context VR-ready from the start (like the WebXR samples)
    // rather than converting it when entering VR, which can reset the context.
    const canvas = document.createElement("canvas");
    const xrCapable = typeof navigator !== "undefined" && !!navigator.xr;
    const context = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      depth: true,
      stencil: false,
      powerPreference: "high-performance",
      xrCompatible: xrCapable,
    } as WebGLContextAttributes);
    const renderer = context
      ? new THREE.WebGLRenderer({ canvas, context, antialias: true })
      : new THREE.WebGLRenderer({ antialias: true });
    renderer.domElement.addEventListener("webglcontextlost", () => {
      vrDiagnosticsRef.current.contextLost = true;
    });
    rendererRef.current = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(viewport.clientWidth, viewport.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local-floor");
    viewport.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xc9ccd0);

    const camera = new THREE.PerspectiveCamera(55, viewport.clientWidth / viewport.clientHeight, 0.02, 300);
    const rig = new THREE.Group();
    rig.add(camera);
    scene.add(rig);

    // Lighting: soft hall fill, plus an overhead key light for shadows. Most
    // of the look comes from the hall itself, captured as an environment map.
    scene.add(new THREE.HemisphereLight(0xf4f1ea, 0xb0a89c, 1.7));
    const overhead = new THREE.DirectionalLight(0xfff6ea, 1.1);
    const span = Math.max(trackLength, trackWidth);
    overhead.position.set(trackLength / 2 + span * 0.12, 12, trackWidth / 2 + span * 0.18);
    overhead.target.position.set(trackLength / 2, 0, trackWidth / 2);
    overhead.castShadow = true;
    // Standalone headsets and phones get a lighter shadow map.
    const lowPower = /OculusBrowser|Quest|Pico|Android|iPhone|iPad/i.test(navigator.userAgent);
    overhead.shadow.mapSize.set(lowPower ? 2048 : 4096, lowPower ? 2048 : 4096);
    const shadowExtent = span / 2 + 1.5;
    overhead.shadow.camera.left = -shadowExtent;
    overhead.shadow.camera.right = shadowExtent;
    overhead.shadow.camera.top = shadowExtent;
    overhead.shadow.camera.bottom = -shadowExtent;
    overhead.shadow.camera.near = 1;
    overhead.shadow.camera.far = 30;
    overhead.shadow.bias = -0.0003;
    overhead.shadow.normalBias = 0.004;
    overhead.shadow.radius = 4;
    scene.add(overhead, overhead.target);

    let groundOcclusion: THREE.Texture | null = null;
    const environment = buildEnvironment(
      scene,
      renderer,
      track,
      trackLength,
      trackWidth,
      rostrum,
      trackName?.trim() ? trackName.trim().toUpperCase() : "RC TRACK SIM",
      hallMargins
    );

    // LED timing board just off the right-hand edge of the track, as seen
    // from the rostrum, angled to face the drivers.
    // Where the gap there is too small for it to stand in, or has pit tables,
    // it hangs on the wall above the cars instead.
    const boardGap = environment.margins[RIGHT_OF[rostrum]];
    const boardOnWall = boardGap.gap < 2.6 || boardGap.pitTables;
    const board = createTimingBoard(trackName?.trim() || "RC Track Sim", !boardOnWall);
    {
      const r = environment.rostrum;
      const fwd = { x: Math.cos(r.facing), y: Math.sin(r.facing) };
      const right = { x: -fwd.y, y: fwd.x };
      const halfRight = (Math.abs(right.x) * trackLength + Math.abs(right.y) * trackWidth) / 2;
      const halfFwd = (Math.abs(fwd.x) * trackLength + Math.abs(fwd.y) * trackWidth) / 2;
      // On the wall, one edge touches it and the other swings out towards them.
      const boardScale = boardOnWall ? Math.min(1, Math.max(0.4, halfRight / 3)) : 1;
      const out = boardOnWall ? boardGap.gap + WALL_DEPTH - 1.05 * boardScale : 1.2;
      const bx = trackLength / 2 + right.x * (halfRight + out) - fwd.x * halfFwd * 0.4;
      const bz = trackWidth / 2 + right.y * (halfRight + out) - fwd.y * halfFwd * 0.4;
      board.group.position.set(bx, boardOnWall ? 2.24 - 1.24 * boardScale : 0, bz);
      board.group.scale.setScalar(boardScale);
      board.group.rotation.y = boardOnWall
        ? Math.atan2(-right.x, -right.y) + THREE.MathUtils.degToRad(48)
        : Math.atan2(r.x - bx, r.y - bz);
      scene.add(board.group);
    }

    // Soft contact shadows on the floor and carpet from everything standing
    // on them, baked on the GPU now and again once the detailed props load.
    const bakeGround = () => {
      try {
        const b = environment.bounds;
        const groundBounds = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
        const occlusion = bakeGroundOcclusion(renderer, boardOnWall ? [environment.hall] : [environment.hall, board.group], groundBounds);
        const previous = groundOcclusion;
        groundOcclusion = occlusion;
        for (const mesh of environment.ground) {
          if (!mesh.geometry.getAttribute("uv1")) setGroundUv1(mesh, groundBounds);
          const material = mesh.material as THREE.MeshStandardMaterial;
          material.aoMap = occlusion;
          material.aoMapIntensity = 1;
          material.needsUpdate = true;
        }
        (previous?.userData as { target?: THREE.WebGLRenderTarget } | undefined)?.target?.dispose();
      } catch (error) {
        console.warn("Ground lighting bake failed", error);
      }
    };
    bakeGround();
    let simClosed = false;
    void environment.propsReady.then((loaded) => {
      if (loaded && !simClosed) bakeGround();
    });

    // Reflections and ambient light from the hall itself.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const hallBounds = environment.bounds;
    const envTarget = pmrem.fromScene(scene, 0.02, 0.05, 200, {
      size: 256,
      position: new THREE.Vector3(
        (hallBounds.minX + hallBounds.maxX) / 2,
        1.2,
        (hallBounds.minZ + hallBounds.maxZ) / 2
      ),
    });
    pmrem.dispose();
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 1.3;

    const carModel = buildCarModel(renderer, settingsRef.current.livery);
    liveryRef.current = carModel.setLivery;
    scene.add(carModel.root);

    const vrHud = createVrHud();
    vrHud.mesh.position.set(0, 0.95, -0.75);
    vrHud.mesh.rotation.x = -0.45;
    vrHud.mesh.visible = false;
    rig.add(vrHud.mesh);


    // The menu is placed in front of the player when it opens and then stays
    // put (it lives in the rig, the player's room, not on their head).
    const vrMenu = createVrMenu();
    rig.add(vrMenu.mesh);

    // Distance to the nearest barrier everywhere, for the marshal.
    const barrierField = buildDistanceField(track, trackLength, trackWidth);

    // The racing line on the carpet (L, or the key chosen in Options): built
    // once per track, drawn for the car's top speed and the chosen colours.
    const racingLine = buildRacingLine(barrierField, track.startLine);
    const linePrefs = loadSimPrefs();
    const lineState = {
      mesh: null as THREE.Mesh | null,
      builtFor: "",
      on: linePrefs.lineOn === true,
      key: (linePrefs.lineKey ?? "l").toLowerCase(),
      style: (LINE_STYLES.some(([k]) => k === linePrefs.lineStyle) ? linePrefs.lineStyle : "multi") as LineStyle,
    };
    const lineKey = () => lineState.key;
    const toggleRacingLine = () => {
      const on = !lineState.on;
      lineState.on = on;
      saveSimPrefs({ lineOn: on });
      if (!on) showToast("Racing line off");
      else if (!track.startLine) showToast("No racing line: this track has no start line");
      else if (!racingLine) showToast("No racing line: couldn't find the way round");
      else showToast("Racing line on");
    };
    const updateRacingLine = () => {
      if (!lineState.on || !racingLine) {
        if (lineState.mesh) lineState.mesh.visible = false;
        return;
      }
      const cls = SPEED_CLASSES[settingsRef.current.speedClass];
      const top = cls.maxSpeed * derivedRef.current.maxSpeedFactor;
      const drive = cls.drive * derivedRef.current.driveFactor;
      const style = lineState.style;
      const key = `${top} ${drive} ${style}`;
      if (key !== lineState.builtFor) {
        if (lineState.mesh) {
          scene.remove(lineState.mesh);
          lineState.mesh.geometry.dispose();
          (lineState.mesh.material as THREE.Material).dispose();
        }
        lineState.mesh = makeRacingLineMesh(racingLine, top, drive, style);
        scene.add(lineState.mesh);
        lineState.builtFor = key;
      }
      lineState.mesh!.visible = true;
    };

    const audio = createCarAudio();
    audioRef.current = audio;
    audio?.setEnabled(settingsRef.current.soundOn);

    // Simulation state.
    let car: CarState = createCarState(track.start.x, track.start.y, track.start.heading);
    let simTime = 0;
    let accumulator = 0;
    let lapStart: number | null = null;
    let lapValid = true;
    let lastLap: number | null = null;
    let bestLap: number | null = null;
    let laps = 0;
    // Online race: grid start, countdown, laps to go.
    // Timed races (minutes > 0): when the time is up, the next crossing finishes.
    // Watching: someone else's race (an event heat you're not in).
    // rolling: a qualifying-style start (see startSpots.ts): we leave the queue
    // at releaseAt and our clock runs from ownStart, our first crossing.
    // ahead: a finals grid past the line, so the clock runs from the start
    // signal and the first crossing completes lap 1.
    const race = {
      active: false, startAt: 0, laps: 0, minutes: 0, lastCross: -1, finished: false, go: false, watching: false, timeUp: false,
      rolling: false, releaseAt: 0, ownStart: -1, ahead: false,
    };
    // Seconds on this car's race clock: from the start signal or, in a rolling start, from its own first crossing.
    const raceClock = () => (performance.now() - (race.rolling ? race.ownStart : race.startAt)) / 1000;
    // Timed practice (single player): countdown, then the time; the crossing after the time is up ends it.
    const practice = { active: false, startAt: 0, minutes: timedMinutes ?? 0, go: false, timeUp: false, finished: false, lapTimes: [] as number[] };
    let toastTimer: ReturnType<typeof setTimeout> | null = null;

    const showToast = (message: string) => {
      setToast(message);
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => setToast(""), 1600);
    };

    const resetCar = () => {
      car = createCarState(track.start.x, track.start.y, track.start.heading);
      lapStart = null;
      lapValid = true;
      cameraState.initialised = false;
    };
    resetRef.current = () => {
      // In a race, a reset puts the car back where it is (a marshal), not on the grid.
      if (race.active && race.watching) return;
      if (race.active) {
        if (performance.now() >= race.releaseAt) marshal();
        return;
      }
      resetCar();
      showToast("Reset");
    };

    // Recent positions, so the marshal knows which way the car was going.
    const trail: Array<{ t: number; x: number; y: number }> = [];
    const marshal = () => {
      if (race.active && performance.now() < race.releaseAt) return;
      const past = trail.find((p) => simTime - p.t <= 1.5);
      const travel = past ? { x: car.x - past.x, y: car.y - past.y } : null;
      const pose = marshalPose(barrierField, car, travel);
      car = createCarState(pose.x, pose.y, pose.heading);
      trail.length = 0;
      // Being put back on the track doesn't count as crossing the line.
      if (track.startLine) previousSide = lineSide(car.x, car.y);
      cameraState.initialised = false;
      showToast("Marshal");
    };

    const cycleCamera = () => {
      const list = settingsRef.current.inVr ? VR_CAMERAS : DESKTOP_CAMERAS;
      const index = list.indexOf(settingsRef.current.cameraMode);
      const next = list[(index + 1) % list.length];
      settingsRef.current.cameraMode = next;
      setCameraMode(next);
      cameraState.initialised = false;
    };

    // Input -------------------------------------------------------------
    const keys = new Set<string>();
    const gameKeys = new Set([
      "arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d", " ", "r", "c", "escape",
    ]);

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      // Keep the designer's own shortcuts from firing while driving.
      event.stopPropagation();
      if (controllersOpenRef.current) {
        if (key === "escape") {
          setControllersOpen(false);
          setSetupOpen(false);
        }
        return;
      }
      if (menu.open) {
        event.preventDefault();
        if (!event.repeat || key.startsWith("arrow")) menuKey(key);
        return;
      }
      if (key === lineKey() && !gameKeys.has(key)) {
        event.preventDefault();
        if (!event.repeat) toggleRacingLine();
        return;
      }
      if (!gameKeys.has(key)) return;
      event.preventDefault();
      if (event.repeat) return;
      keys.add(key);
      if (key === "r") resetRef.current();
      if (key === "c") cycleCamera();
      if (key === " ") marshal();
      if (key === "escape") {
        if (renderer.xr.isPresenting) openMenu();
        else onCloseRef.current();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      event.stopPropagation();
      keys.delete(event.key.toLowerCase());
    };
    const onBlur = () => keys.clear();
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);

    let keyboardSteer = 0;
    const previousButtons = new Map<string, boolean>();
    const edge = (id: string, pressed: boolean) => {
      const was = previousButtons.get(id) ?? false;
      previousButtons.set(id, pressed);
      return pressed && !was;
    };
    const deadzone = (value: number, dz = 0.08) =>
      Math.abs(value) < dz ? 0 : Math.sign(value) * ((Math.abs(value) - dz) / (1 - dz));

    // A gamepad or VR controller only counts once it has been seen at rest,
    // so a stuck trigger or drifting stick can't drive the car by itself.
    const armed = new Set<string>();
    const arm = (key: string, atRest: boolean) => {
      if (atRest) armed.add(key);
      return armed.has(key);
    };

    // VR menu ---------------------------------------------------------
    const menu = { open: false, index: 0 };
    const exitVrSession = () => {
      void renderer.xr.getSession()?.end().catch(() => undefined);
    };
    function cycle<T>(list: T[], current: T, dir: number) {
      return list[(list.indexOf(current) + dir + list.length) % list.length];
    }
    type MenuItem = { label: string; value?: () => string; change?: (dir: number) => void; run?: () => void };
    const menuItems: MenuItem[] = [
      { label: "Resume", run: () => closeMenu() },
      {
        label: "Camera",
        value: () => CAMERA_LABELS[settingsRef.current.cameraMode],
        change: (dir) => {
          const next = cycle(VR_CAMERAS, settingsRef.current.cameraMode, dir);
          settingsRef.current.cameraMode = next;
          setCameraMode(next);
          cameraState.initialised = false;
        },
      },
      {
        label: "Car speed",
        value: () => SPEED_CLASSES[settingsRef.current.speedClass].label,
        change: (dir) => {
          const next = cycle(Object.keys(SPEED_CLASSES) as SpeedClass[], settingsRef.current.speedClass, dir);
          settingsRef.current.speedClass = next;
          setSpeedClass(next);
        },
      },
      {
        label: "Livery",
        value: () => LIVERIES[settingsRef.current.livery].label,
        change: (dir) => {
          const next = cycle(Object.keys(LIVERIES) as LiveryId[], settingsRef.current.livery, dir);
          settingsRef.current.livery = next;
          setLivery(next);
        },
      },
      {
        label: "Sound",
        value: () => (settingsRef.current.soundOn ? "On" : "Off"),
        change: () => {
          settingsRef.current.soundOn = !settingsRef.current.soundOn;
          setSoundOn(settingsRef.current.soundOn);
        },
      },
      {
        label: "Racing line",
        value: () => (lineState.on ? "On" : "Off"),
        change: () => toggleRacingLine(),
      },
      {
        label: "Marshal car  (Space)",
        run: () => {
          marshal();
          closeMenu();
        },
      },
      {
        label: "Reset to start  (R)",
        run: () => {
          resetRef.current();
          closeMenu();
        },
      },
      {
        label: "Setup sheet  (leaves VR)",
        run: () => {
          closeMenu();
          exitVrSession();
          setSetupOpen(true);
        },
      },
      {
        label: "Controllers  (leaves VR)",
        run: () => {
          closeMenu();
          exitVrSession();
          setControllersOpen(true);
        },
      },
      {
        label: "Exit VR",
        run: () => {
          closeMenu();
          exitVrSession();
        },
      },
      {
        label: "Back to designer",
        run: () => {
          closeMenu();
          exitVrSession();
          onCloseRef.current();
        },
      },
    ];
    const drawMenu = () =>
      vrMenu.draw(
        menuItems.map((item) => ({ label: item.label, value: item.value?.() })),
        menu.index
      );
    function openMenu() {
      menu.open = true;
      menu.index = 0;
      keys.clear();
      // 0.9 m in front of where the player is looking (level), facing them.
      const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      look.y = 0;
      if (look.lengthSq() < 1e-6) look.set(0, 0, -1);
      look.normalize();
      vrMenu.mesh.position.copy(camera.position).addScaledVector(look, 0.9);
      vrMenu.mesh.position.y = camera.position.y - 0.08;
      vrMenu.mesh.rotation.set(0, Math.atan2(-look.x, -look.z), 0);
      drawMenu();
    }
    function closeMenu() {
      menu.open = false;
    }
    const menuMove = (dir: number) => {
      menu.index = (menu.index + dir + menuItems.length) % menuItems.length;
      drawMenu();
    };
    const menuChange = (dir: number) => {
      const item = menuItems[menu.index];
      if (item.change) item.change(dir);
      drawMenu();
    };
    const menuSelect = () => {
      const item = menuItems[menu.index];
      if (item.run) item.run();
      else if (item.change) item.change(1);
      if (menu.open) drawMenu();
    };
    function menuKey(key: string) {
      if (key === "escape") closeMenu();
      else if (key === "arrowup" || key === "w") menuMove(-1);
      else if (key === "arrowdown" || key === "s") menuMove(1);
      else if (key === "arrowleft" || key === "a") menuChange(-1);
      else if (key === "arrowright" || key === "d") menuChange(1);
      else if (key === "enter" || key === " ") menuSelect();
    }
    // VR controllers in the menu: stick to move/change, trigger or A/X to
    // select, B to close.
    const readMenuControllers = (session: XRSession) => {
      for (const source of session.inputSources) {
        const pad = source.gamepad;
        if (!pad || source.hand) continue;
        const id = `menu-${source.handedness}`;
        const y = pad.axes[3] ?? 0;
        const x = pad.axes[2] ?? 0;
        if (edge(`${id}-up`, y < -0.6)) menuMove(-1);
        if (edge(`${id}-down`, y > 0.6)) menuMove(1);
        if (edge(`${id}-left`, x < -0.6)) menuChange(-1);
        if (edge(`${id}-right`, x > 0.6)) menuChange(1);
        if (edge(`${id}-select`, !!pad.buttons[0]?.pressed || !!pad.buttons[4]?.pressed)) menuSelect();
        if (edge(`${id}-back`, source.handedness === "right" && !!pad.buttons[5]?.pressed)) closeMenu();
      }
    };

    const readInput = (dt: number): CarInput => {
      const xrSession = renderer.xr.getSession();
      if (menu.open) {
        if (xrSession) readMenuControllers(xrSession);
        if (!renderer.xr.isPresenting) closeMenu();
        // The car coasts while the menu is open.
        return { throttle: 0, brake: 0, steer: 0 };
      }
      // Keyboard (steering ramps in like a servo rather than snapping).
      const left = keys.has("arrowleft") || keys.has("a");
      const right = keys.has("arrowright") || keys.has("d");
      const target = (right ? 1 : 0) - (left ? 1 : 0);
      const rate = target === 0 ? 7 : 4;
      keyboardSteer += Math.max(-rate * dt, Math.min(rate * dt, target - keyboardSteer));
      let throttle = 0;
      let brake = 0;
      let steer = keyboardSteer;
      const addThrottle = (value: number) => {
        throttle = Math.max(throttle, value);
      };
      const addBrake = (value: number) => {
        brake = Math.max(brake, value);
      };
      addThrottle(keys.has("arrowup") || keys.has("w") ? 1 : 0);
      addBrake(keys.has("arrowdown") || keys.has("s") ? 1 : 0);

      const mergeSteer = (value: number) => {
        if (Math.abs(value) > Math.abs(steer)) steer = value;
      };

      // USB controllers: transmitter dongles, wheels, pedals, gamepads.
      // These also work while in VR (e.g. a transmitter on a PC streaming
      // to a headset). Ignored while the setup panel is open.
      let usbControllerActive = false;
      if (!controllersOpenRef.current && typeof navigator.getGamepads === "function") {
        for (const pad of navigator.getGamepads()) {
          if (!pad || !pad.connected) continue;
          const binding = bindingsRef.current[pad.id];
          if (binding) {
            usbControllerActive = true;
            const bound = readBoundInput(pad, binding);
            mergeSteer(bound.steer);
            addThrottle(bound.throttle);
            addBrake(bound.brake);
            if (edge(`pad${pad.index}-reset`, bound.reset)) resetRef.current();
            if (edge(`pad${pad.index}-camera`, bound.camera)) cycleCamera();
            continue;
          }
          // Unmapped devices only work if they use the standard gamepad layout.
          if (pad.mapping !== "standard") continue;
          const rt = pad.buttons[7]?.value ?? 0;
          const lt = pad.buttons[6]?.value ?? 0;
          const rightY = deadzone(pad.axes[3] ?? 0);
          const leftX = deadzone(pad.axes[0] ?? 0);
          if (!arm(`pad:${pad.id}`, rt < 0.05 && lt < 0.05 && rightY === 0 && leftX === 0)) continue;
          mergeSteer(leftX);
          addThrottle(Math.max(rt, Math.max(0, -rightY)));
          addBrake(Math.max(lt, Math.max(0, rightY)));
          if (edge(`pad${pad.index}-reset`, !!pad.buttons[1]?.pressed)) resetRef.current();
          if (edge(`pad${pad.index}-camera`, !!pad.buttons[3]?.pressed)) cycleCamera();
        }
      }

      // VR controllers (xr-standard mapping).
      const session = renderer.xr.getSession();
      if (session) {
        for (const source of session.inputSources) {
          const pad = source.gamepad;
          // Tracked hands report pinches as "trigger" presses: holding a
          // transmitter would then drive the car. Only real controllers count.
          if (!pad || source.hand || source.profiles.some((profile) => profile.includes("hand"))) continue;
          const hand = source.handedness;
          if (edge(`${hand}-a`, !!pad.buttons[4]?.pressed)) resetRef.current();
          // Left Y opens the menu; right B changes camera.
          if (edge(`${hand}-b`, !!pad.buttons[5]?.pressed)) {
            if (hand === "left") openMenu();
            else cycleCamera();
          }
          // With a USB controller in use (e.g. a transmitter), the VR
          // controllers are only buttons.
          if (usbControllerActive) continue;
          const trigger = pad.buttons[0]?.value ?? 0;
          const stickX = deadzone(pad.axes[2] ?? 0, 0.12);
          const stickY = deadzone(pad.axes[3] ?? 0, 0.12);
          if (!arm(`xr:${hand}`, trigger < 0.05 && stickX === 0 && stickY === 0)) continue;
          mergeSteer(stickX);
          if (hand === "left") {
            addBrake(trigger);
          } else {
            addThrottle(trigger);
            // Right stick forward/back also works as throttle/brake.
            addThrottle(Math.max(0, -stickY));
            addBrake(Math.max(0, stickY));
          }
        }
      }

      return { throttle, brake, steer };
    };

    // Cameras -----------------------------------------------------------
    const rostrumPlacementData = environment.rostrum;
    const rostrumEye = new THREE.Vector3(
      // Leaning over the rail, so the rail doesn't fill the desktop view.
      rostrumPlacementData.x + Math.cos(rostrumPlacementData.facing) * 0.45,
      ROSTRUM_HEIGHT + 1.7,
      rostrumPlacementData.y + Math.sin(rostrumPlacementData.facing) * 0.45
    );
    const cameraState = {
      initialised: false,
      position: new THREE.Vector3(),
      look: new THREE.Vector3(),
      rigYaw: 0,
    };
    const tmpLook = new THREE.Vector3();
    const tmpPos = new THREE.Vector3();

    // Where the car is drawn: between the last two physics steps, matching
    // the moment the frame is shown (avoids up-to-one-step jitter).
    const view = { x: 0, y: 0, heading: 0 };
    const previous = { x: 0, y: 0, heading: 0 };
    // The car model's pose before the last physics step, for drawing between steps.
    let previousView = viewPose(createCarState(0, 0, 0));
    const viewQuat = new THREE.Quaternion();
    const previousQuat = new THREE.Quaternion();

    // Where in the room the player's head is when standing at the rostrum's
    // rail: found when VR starts, the headset goes back on or the view is
    // recentred, so the rail is the same distance away for everyone.
    const vrHome = { x: 0, z: 0, due: 0 };
    const findVrHome = (delay: number) => {
      vrHome.due = performance.now() + delay;
    };
    const watchVrHome = () => {
      const session = renderer.xr.getSession();
      let hidden = false;
      vrHome.x = 0;
      vrHome.z = 0;
      findVrHome(1000);
      session?.addEventListener("visibilitychange", () => {
        if (session.visibilityState === "hidden") hidden = true;
        else if (session.visibilityState === "visible" && hidden) {
          hidden = false;
          findVrHome(1000);
        }
      });
      renderer.xr.getReferenceSpace()?.addEventListener("reset", () => findVrHome(100));
    };
    const vrOffset = new THREE.Vector3();

    const updateCamera = (dt: number) => {
      const mode = settingsRef.current.cameraMode;
      const fx = Math.cos(view.heading);
      const fz = Math.sin(view.heading);
      const carPos = new THREE.Vector3(view.x, 0, view.y);

      if (renderer.xr.isPresenting) {
        vrHud.mesh.visible = true;
        // The headset drives the camera; we move the rig (the player's feet).
        if (mode === "chase" || mode === "onboard") {
          const scale = mode === "chase" ? 0.12 : 0.065;
          const back = mode === "chase" ? 0.55 : -0.22;
          const targetYaw = -view.heading - Math.PI / 2;
          if (!cameraState.initialised) {
            cameraState.rigYaw = targetYaw;
            cameraState.initialised = true;
          }
          const yawRate = mode === "chase" ? 4 : 30;
          cameraState.rigYaw += shortestAngle(cameraState.rigYaw, targetYaw) * smoothFactor(yawRate, dt);
          rig.scale.setScalar(scale);
          rig.position.set(view.x - fx * back, 0, view.y - fz * back);
          rig.rotation.set(0, cameraState.rigYaw, 0);
          vrHud.mesh.position.set(0, 0.95, -0.75);
          vrHud.mesh.rotation.x = -0.45;
        } else {
          rig.scale.setScalar(1);
          // Keep the driver's eyes 1.5–2 m above the deck (and well above the
          // rail) whatever their real height, or if they're sitting down.
          const realEye = camera.position.y;
          const eyeLift = realEye > 0.2 ? THREE.MathUtils.clamp(realEye, EYE_MIN, EYE_MAX) - realEye : 0;
          if (vrHome.due && performance.now() > vrHome.due && realEye > 0.2) {
            vrHome.x = camera.position.x;
            vrHome.z = camera.position.z;
            vrHome.due = 0;
          }
          // Stand at the front of the deck, just behind the rail, like a driver.
          const turn = -rostrumPlacementData.facing - Math.PI / 2;
          vrOffset.set(vrHome.x, 0, vrHome.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
          rig.position.set(
            rostrumPlacementData.x + Math.cos(rostrumPlacementData.facing) * VR_EYE_AHEAD - vrOffset.x,
            ROSTRUM_HEIGHT + eyeLift,
            rostrumPlacementData.y + Math.sin(rostrumPlacementData.facing) * VR_EYE_AHEAD - vrOffset.z
          );
          rig.rotation.set(0, turn, 0);
          // On the rostrum the timing board does the job of the readout.
          vrHud.mesh.visible = false;
        }
        return;
      }

      vrHud.mesh.visible = false;
      rig.position.set(0, 0, 0);
      rig.rotation.set(0, 0, 0);
      rig.scale.setScalar(1);
      camera.up.set(0, 1, 0);

      if (mode === "rostrum") {
        tmpLook.copy(carPos);
        if (!cameraState.initialised) {
          cameraState.look.copy(tmpLook);
          cameraState.initialised = true;
        }
        cameraState.look.lerp(tmpLook, smoothFactor(9, dt));
        camera.position.copy(rostrumEye);
        camera.lookAt(cameraState.look);
        // Gentle zoom, like a driver's eyes following the car.
        const distance = camera.position.distanceTo(cameraState.look);
        camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(2.6 / distance)), 28, 62);
      } else if (mode === "chase") {
        tmpPos.set(view.x - fx * 0.85, 0.42, view.y - fz * 0.85);
        tmpLook.set(view.x + fx * 0.6, 0.05, view.y + fz * 0.6);
        if (!cameraState.initialised) {
          cameraState.position.copy(tmpPos);
          cameraState.look.copy(tmpLook);
          cameraState.initialised = true;
        }
        cameraState.position.lerp(tmpPos, smoothFactor(6, dt));
        cameraState.look.lerp(tmpLook, smoothFactor(12, dt));
        camera.position.copy(cameraState.position);
        camera.lookAt(cameraState.look);
        camera.fov = 65;
      } else if (mode === "onboard") {
        camera.position.set(view.x + fx * 0.22, 0.075, view.y + fz * 0.22);
        camera.lookAt(view.x + fx * 2, 0.04, view.y + fz * 2);
        camera.fov = 80;
      } else {
        const aspect = camera.aspect;
        const fov = 50;
        const halfV = THREE.MathUtils.degToRad(fov / 2);
        const needed = Math.max((trackWidth + 1.5) / 2, (trackLength + 1.5) / 2 / aspect);
        camera.position.set(trackLength / 2, needed / Math.tan(halfV), trackWidth / 2 + 0.001);
        camera.up.set(0, 0, -1);
        camera.lookAt(trackLength / 2, 0, trackWidth / 2);
        camera.fov = fov;
      }
      camera.updateProjectionMatrix();
    };

    // Laps --------------------------------------------------------------
    const lineSide = (x: number, y: number) => {
      const line = track.startLine!;
      return (x - line.centre.x) * line.dir.x + (y - line.centre.y) * line.dir.y;
    };
    const withinLine = (x: number, y: number) => {
      const line = track.startLine!;
      const lx = line.b.x - line.a.x;
      const ly = line.b.y - line.a.y;
      const lenSq = lx * lx + ly * ly;
      if (lenSq < 1e-6) return false;
      const t = ((x - line.a.x) * lx + (y - line.a.y) * ly) / lenSq;
      return t >= -0.05 && t <= 1.05;
    };
    let previousSide = track.startLine ? lineSide(car.x, car.y) : 0;

    const updateLaps = () => {
      if (!track.startLine) return;
      const side = lineSide(car.x, car.y);
      if (withinLine(car.x, car.y)) {
        if (previousSide < 0 && side >= 0) {
          if (lapStart === null) {
            lapStart = simTime;
            lapValid = true;
            // A rolling start: this car's run starts now.
            if (race.active && race.rolling && !race.watching && race.ownStart < 0) race.ownStart = performance.now();
          } else if (simTime - lapStart > 2) {
            const time = simTime - lapStart;
            if (lapValid) {
              laps += 1;
              lastLap = time;
              const isBest = bestLap === null || time < bestLap;
              if (isBest) bestLap = time;
              if (practice.active && practice.go && !practice.finished && !race.active) {
                practice.lapTimes.push(time);
                const elapsed = (performance.now() - practice.startAt) / 1000;
                if (elapsed >= practice.minutes * 60) {
                  practice.finished = true;
                  setPracticeResult({ laps, total: elapsed, best: bestLap, lapTimes: [...practice.lapTimes] });
                  setPracticeText("");
                  showToast(`Finished! ${laps} lap${laps === 1 ? "" : "s"} in ${formatTime(elapsed)}`);
                } else {
                  showToast(isBest ? `Lap ${laps} · best ${formatTime(time)}` : `Lap ${laps} · ${formatTime(time)}`);
                }
              } else if (race.active && !race.finished && race.minutes > 0) {
                race.lastCross = raceClock();
                if (race.lastCross >= race.minutes * 60) {
                  race.finished = true;
                  onlineRef.current?.finish(race.lastCross, laps);
                  showToast(`Finished! ${laps} lap${laps === 1 ? "" : "s"} in ${formatTime(race.lastCross)}`);
                } else {
                  showToast(`Lap ${laps} · ${formatTime(time)}`);
                }
              } else if (race.active && !race.finished) {
                race.lastCross = raceClock();
                if (laps >= race.laps) {
                  race.finished = true;
                  onlineRef.current?.finish(race.lastCross);
                  showToast(`Finished! ${formatTime(race.lastCross)}`);
                } else {
                  showToast(`${race.laps - laps === 1 ? "Last lap" : `${race.laps - laps} to go`} · ${formatTime(time)}`);
                }
              } else {
                showToast(isBest ? `Best lap ${formatTime(time)}` : `Lap ${formatTime(time)}`);
              }
            } else {
              showToast("Lap not counted");
            }
            lapStart = simTime;
            lapValid = true;
          }
        } else if (previousSide >= 0 && side < 0 && lapStart !== null) {
          lapValid = false;
        }
      }
      previousSide = side;
    };

    // Online race --------------------------------------------------------
    // Other drivers' cars: drawn where their packets say, and solid to ours
    // (remoteStates: their poses and velocities, for collideCars; their own
    // game moves them, so only our car takes its share of a knock).
    type RemoteCar = { model: ReturnType<typeof buildCarModel>; livery: LiveryId; tag: ReturnType<typeof makeNameTag>; lastSeen: number };
    const remotes = new Map<string, RemoteCar>();
    const remoteStates: CarState[] = [];
    const disposeRemote = (id: string) => {
      const remote = remotes.get(id);
      if (!remote) return;
      scene.remove(remote.model.root);
      remote.model.dispose();
      remote.tag.dispose();
      remotes.delete(id);
    };
    const poseWheels = (model: ReturnType<typeof buildCarModel>, steer: number, wheelSpin: number) => {
      // Positive Ackermann: the inside wheel turns more than the outside one
      // (25° and 18° at full lock). frontPivots[0] is the right wheel, [1] the
      // left; turning right (steer > 0) makes the right wheel the inside one.
      const lockRatio = Math.min(1, Math.abs(steer) / CAR.maxSteer);
      const inner = Math.sign(steer) * lockRatio * CAR.maxSteerInner;
      const outer = Math.sign(steer) * lockRatio * CAR.maxSteerOuter;
      model.frontPivots[0].rotation.y = -(steer > 0 ? inner : outer);
      model.frontPivots[1].rotation.y = -(steer > 0 ? outer : inner);
      for (const spinner of model.spinners) spinner.rotation.z = -wheelSpin;
    };
    const updateRemotes = (wallNow: number) => {
      remoteStates.length = 0;
      const online = onlineRef.current;
      if (!online) {
        for (const id of [...remotes.keys()]) disposeRemote(id);
        return;
      }
      for (const other of online.remoteCars(wallNow)) {
        let remote = remotes.get(other.id);
        if (!remote) {
          const model = buildCarModel(renderer, other.livery);
          const tag = makeNameTag(other.name);
          model.root.add(tag.sprite);
          scene.add(model.root);
          remote = { model, livery: other.livery, tag, lastSeen: wallNow };
          remotes.set(other.id, remote);
        }
        if (remote.livery !== other.livery) {
          remote.model.setLivery(other.livery);
          remote.livery = other.livery;
        }
        remote.lastSeen = wallNow;
        const p = other.pose;
        remote.model.root.visible = true;
        const otherCar = createCarState(p.x, p.y, p.heading);
        setOrientation(otherCar, p.heading, p.roll, p.pitch);
        otherCar.z = p.z;
        const shown = viewPose(otherCar);
        remote.model.root.position.set(shown.x, shown.y, shown.z);
        remote.model.root.quaternion.set(...shown.quat);
        poseWheels(remote.model, p.steer, p.wheelSpin);
        otherCar.vx = p.vx;
        otherCar.vy = p.vy;
        otherCar.yawRate = p.yawRate;
        remoteStates.push(otherCar);
      }
      for (const [id, remote] of remotes) {
        if (remote.lastSeen !== wallNow) remote.model.root.visible = false;
        if (wallNow - remote.lastSeen > 10000) disposeRemote(id);
      }
    };

    // Grid slots behind the start line: two staggered columns.
    const gridPose = (slot: number) => {
      const heading = track.start.heading;
      const dir = { x: Math.cos(heading), y: Math.sin(heading) };
      const normal = { x: -dir.y, y: dir.x };
      const at = (back: number, lateral: number) => ({
        x: track.start.x - dir.x * back + normal.x * lateral,
        y: track.start.y - dir.y * back + normal.y * lateral,
        heading,
      });
      const side = slot % 2 === 0 ? -1 : 1;
      const staggered = Math.floor(slot / 2) * 0.6 + (slot % 2) * 0.3;
      for (const lateral of [0.2, 0.12]) {
        const pose = at(staggered, side * lateral);
        if (barrierField.at(pose.x, pose.y) > 0.13) return pose;
      }
      // A narrow lane: single file.
      const pose = at(slot * 0.55, 0);
      if (barrierField.at(pose.x, pose.y) > 0.11) return pose;
      return marshalPose(barrierField, pose, dir);
    };

    // Start spots for count cars: the qualifying queue (rolling), or a finals
    // grid past the line, or (a short straight) the old grid behind it.
    const startSpots = (count: number, rolling: boolean): { poses: Pose[]; ahead: (slot: number) => boolean } => {
      const line = track.startLine;
      if (line && rolling) return { poses: queuePoses(barrierField, line, count), ahead: () => false };
      const grid = line ? gridPoses(barrierField, line, count, track.grid) : [];
      if (grid.length > 0) return { poses: grid, ahead: (slot) => track.grid.length === 0 || isPastLine(grid[slot]) };
      return { poses: Array.from({ length: count }, (_, i) => gridPose(i)), ahead: () => false };
    };

    // Whether a grid place is past the start line (its first crossing then
    // completes lap 1) or still has to reach it: near the line by which side
    // it's on, further off by which half of the lap it's in.
    const isPastLine = (pose: Pose) => {
      const side = lineSide(pose.x, pose.y);
      if ((withinLine(pose.x, pose.y) && Math.abs(side) < 2) || !racingLine) return side >= 0;
      let nearest = 0;
      let best = Infinity;
      racingLine.points.forEach((p, i) => {
        const d = Math.hypot(p.x - pose.x, p.y - pose.y);
        if (d < best) {
          best = d;
          nearest = i;
        }
      });
      return nearest < racingLine.points.length / 2;
    };

    raceHooksRef.current = {
      start: (slot, startAtLocal, raceLaps, raceMinutes) => {
        const room = onlineRef.current;
        const rolling = !!room?.rolling && !!track.startLine;
        practice.active = false;
        setPracticeText("");
        race.minutes = raceMinutes;
        race.timeUp = false;
        race.watching = slot < 0;
        if (race.watching) {
          // Not in this race: watch it (the camera follows the leader).
          race.active = true;
          race.startAt = startAtLocal;
          race.laps = raceLaps;
          race.lastCross = -1;
          race.finished = true;
          race.go = false;
          race.rolling = rolling;
          race.releaseAt = startAtLocal;
          race.ownStart = -1;
          race.ahead = false;
          cameraState.initialised = false;
          setOnlineOpen(false);
          closeMenu();
          return;
        }
        const spots = startSpots(Math.max(room?.gridSize ?? 0, slot + 1), rolling);
        const pose = spots.poses[slot];
        car = createCarState(pose.x, pose.y, pose.heading);
        trail.length = 0;
        laps = 0;
        lapStart = null;
        lapValid = true;
        lastLap = null;
        if (track.startLine) previousSide = lineSide(car.x, car.y);
        race.active = true;
        race.startAt = startAtLocal;
        race.laps = raceLaps;
        race.lastCross = -1;
        race.finished = false;
        race.go = false;
        race.rolling = rolling;
        race.releaseAt = startAtLocal + (rolling ? slot * RELEASE_MS : 0);
        race.ownStart = -1;
        race.ahead = spots.ahead(slot);
        cameraState.initialised = false;
        keys.clear();
        setOnlineOpen(false);
        closeMenu();
      },
      lobby: () => {
        race.active = false;
        race.watching = false;
        setCountdown("");
      },
    };

    // Timed practice: on the grid, a 4-second countdown, then the clock runs.
    const startPractice = () => {
      if (!practice.minutes || !track.startLine) return;
      const pose = gridPose(0);
      car = createCarState(pose.x, pose.y, pose.heading);
      trail.length = 0;
      laps = 0;
      lapStart = null;
      lapValid = true;
      lastLap = null;
      bestLap = null;
      previousSide = lineSide(car.x, car.y);
      Object.assign(practice, { active: true, startAt: performance.now() + 4000, go: false, timeUp: false, finished: false, lapTimes: [] });
      cameraState.initialised = false;
      keys.clear();
      setPracticeResult(null);
    };
    practiceRestartRef.current = startPractice;
    startPractice();

    // Development-only hook for inspecting the scene from the browser console.
    const debug = { freeCamera: false };
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __rcSim?: unknown }).__rcSim = { debug, camera, scene, renderer, THREE, carModel, getCar: () => car, derived: derivedRef, openMenu, vrMenu, marshal, board, attachOnline: startOnline };
    }

    // Main loop ---------------------------------------------------------
    let lastTime: number | null = null;
    let hudTimer = 0;
    let vrHudTimer = 0;
    let lastThrottle = 0;
    let wasPresenting = false;
    const tmpWheelYaw = { value: 0 };

    let reportedError = false;
    const frame = (time: number) => {
      const now = time / 1000;
      const dt = lastTime === null ? 1 / 60 : Math.min(0.05, Math.max(0, now - lastTime));
      lastTime = now;

      if (renderer.xr.isPresenting !== wasPresenting) {
        wasPresenting = renderer.xr.isPresenting;
        if (wasPresenting) watchVrHome();
        cameraState.initialised = false;
        // VR renders everything twice at a high frame rate: use a lighter shadow map.
        const size = wasPresenting || lowPower ? 2048 : 4096;
        if (overhead.shadow.mapSize.x !== size) {
          overhead.shadow.mapSize.set(size, size);
          overhead.shadow.map?.dispose();
          overhead.shadow.map = null;
        }
      }
      if (renderer.xr.isPresenting) xrFramesRef.current += 1;

      const wallNow = performance.now();
      const online = onlineRef.current;
      if (race.active) {
        const phase = online?.getSnapshot().phase;
        if (phase !== "countdown" && phase !== "racing") race.active = false;
      }
      // Held on the grid until the lights go out (a race, or timed practice).
      const holding =
        (race.active && (wallNow < race.startAt || (race.rolling && !race.watching && wallNow < race.releaseAt))) ||
        (practice.active && !race.active && wallNow < practice.startAt);
      if (practice.active && !practice.go && wallNow >= practice.startAt) practice.go = true;
      if (practice.active && practice.go && !practice.timeUp && wallNow - practice.startAt >= practice.minutes * 60000) {
        practice.timeUp = true;
        showToast("Time's up: finish this lap");
      }
      if (race.active && wallNow >= race.startAt && !race.go) {
        race.go = true;
        online?.markRacing();
        // From a grid past the line the clock runs from the start signal.
        if (race.ahead && !race.watching) lapStart = simTime;
      }
      const runFrom = race.rolling ? race.ownStart : race.startAt;
      if (race.active && race.minutes > 0 && !race.timeUp && runFrom >= 0 && wallNow - runFrom >= race.minutes * 60000) {
        race.timeUp = true;
        if (!race.watching) showToast("Time's up: finish this lap");
      }
      const watching = race.active && race.watching;
      if (watching && online) {
        // Our (hidden, parked) car sits on the leader, so the cameras follow them.
        const cars = online.remoteCars(wallNow);
        const order = online.getSnapshot().standings.map((row) => row.id);
        const lead = order.map((id) => cars.find((c) => c.id === id)).find(Boolean) ?? cars[0];
        if (lead) {
          car = createCarState(lead.pose.x, lead.pose.y, lead.pose.heading);
          previous.x = car.x;
          previous.y = car.y;
          previous.heading = car.heading;
        }
        accumulator = 0;
      }
      carModel.root.visible = !watching;
      updateRemotes(wallNow);
      const colliders = track.circles;

      const rawInput = readInput(dt);
      const input = holding ? { throttle: 0, brake: 1, steer: rawInput.steer } : rawInput;
      lastThrottle = input.throttle;
      const speedClassNow = settingsRef.current.speedClass;

      car.impact = 0;
      if (!watching) accumulator += dt;
      while (accumulator >= PHYSICS_DT) {
        previous.x = car.x;
        previous.y = car.y;
        previous.heading = car.heading;
        previousView = viewPose(car);
        stepCar(car, input, speedClassNow, PHYSICS_DT, track.segments, colliders, derivedRef.current, track.bumps);
        if (updateTipped(car, PHYSICS_DT)) showToast("Marshal");
        for (const other of remoteStates) collideCars(car, other, false);
        simTime += PHYSICS_DT;
        updateLaps();
        accumulator -= PHYSICS_DT;
      }
      const lastTrail = trail[trail.length - 1];
      if (!lastTrail || simTime - lastTrail.t >= 0.05) trail.push({ t: simTime, x: car.x, y: car.y });
      while (trail.length > 0 && simTime - trail[0].t > 2) trail.shift();

      online?.update(
        wallNow,
        {
          x: car.x,
          y: car.y,
          heading: car.heading,
          vx: car.vx,
          vy: car.vy,
          yawRate: car.yawRate,
          steer: car.steer,
          wheelSpin: car.wheelSpin,
          z: car.z,
          roll: car.roll,
          pitch: car.pitch,
        },
        { laps: race.active ? laps : 0, lastCross: race.active ? race.lastCross : -1 }
      );

      // Car visuals.
      const alpha = accumulator / PHYSICS_DT;
      const jumped = Math.hypot(car.x - previous.x, car.y - previous.y) > 0.1; // reset/marshal
      view.x = jumped ? car.x : previous.x + (car.x - previous.x) * alpha;
      view.y = jumped ? car.y : previous.y + (car.y - previous.y) * alpha;
      view.heading = jumped ? car.heading : previous.heading + (car.heading - previous.heading) * alpha;
      // The body as the physics has it: pitch, roll, airborne, upside down.
      // Snap after a reset or marshal (or before the first step).
      const shown = viewPose(car);
      viewQuat.set(...shown.quat);
      previousQuat.set(...previousView.quat);
      const snap =
        jumped ||
        Math.hypot(shown.x - previousView.x, shown.y - previousView.y, shown.z - previousView.z) > 0.1 ||
        previousQuat.dot(viewQuat) ** 2 < 0.5;
      if (snap) {
        carModel.root.position.set(shown.x, shown.y, shown.z);
        carModel.root.quaternion.copy(viewQuat);
      } else {
        carModel.root.position.set(
          previousView.x + (shown.x - previousView.x) * alpha,
          previousView.y + (shown.y - previousView.y) * alpha,
          previousView.z + (shown.z - previousView.z) * alpha
        );
        carModel.root.quaternion.copy(previousQuat.slerp(viewQuat, alpha));
      }
      tmpWheelYaw.value = car.steer;
      poseWheels(carModel, car.steer, car.wheelSpin);
      carModel.setTravel(car.travel);

      if (!debug.freeCamera) updateCamera(dt);

      audio?.update(car.forwardSpeed, SPEED_CLASSES[speedClassNow].maxSpeed, lastThrottle, car.slip, car.impact);

      hudTimer += dt;
      if (hudTimer > 0.1) {
        hudTimer = 0;
        const unknownPad =
          typeof navigator.getGamepads === "function"
            ? Array.from(navigator.getGamepads()).find(
                (pad) => pad && pad.connected && pad.mapping !== "standard" && !bindingsRef.current[pad.id]
              )
            : undefined;
        setUnconfiguredPad(unknownPad ? unknownPad.id : "");
        if (race.active) {
          const remaining = race.startAt - wallNow;
          const toRelease = race.releaseAt - wallNow;
          setCountdown(
            remaining > 0
              ? String(Math.ceil(remaining / 1000))
              : race.rolling && !race.watching && toRelease > 0
                ? "Wait to be called"
                : toRelease > -1200
                  ? "GO!"
                  : ""
          );
        } else if (practice.active && !practice.finished) {
          const remaining = practice.startAt - wallNow;
          setCountdown(remaining > 0 ? String(Math.ceil(remaining / 1000)) : remaining > -1200 ? "GO!" : "");
          const left = Math.ceil(practice.minutes * 60 - Math.max(0, wallNow - practice.startAt) / 1000);
          setPracticeText(
            left > 0
              ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left · ${laps} lap${laps === 1 ? "" : "s"}`
              : `Finish this lap · ${laps} lap${laps === 1 ? "" : "s"}`
          );
        } else {
          setCountdown("");
        }
        board.update({
          laps,
          lastLap,
          bestLap,
          currentLap: lapStart === null ? null : simTime - lapStart,
          speedKmh: Math.abs(car.forwardSpeed) * 3.6,
        });
        setHud({
          speedKmh: Math.abs(car.forwardSpeed) * 3.6,
          currentLap: lapStart === null ? null : simTime - lapStart,
          lastLap,
          bestLap,
          laps,
          lapValid,
        });
      }

      if (renderer.xr.isPresenting) {
        vrHudTimer += dt;
        if (vrHudTimer > 0.25) {
          vrHudTimer = 0;
          vrHud.draw([
            `${(Math.abs(car.forwardSpeed) * 3.6).toFixed(0)} km/h`,
            track.startLine
              ? `Lap ${formatTime(lapStart === null ? null : simTime - lapStart)}${lapValid ? "" : " (invalid)"}`
              : "No start line – draw one in the designer",
            practice.active && !practice.finished && !race.active
              ? `Timed practice  ${(() => {
                  const left = practice.minutes * 60 - Math.max(0, wallNow - practice.startAt) / 1000;
                  return left > 0 ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")} left` : "finish this lap";
                })()}   ${laps} laps`
              : race.active && online
              ? (() => {
                  if (race.watching) return `Watching ${online.getSnapshot().raceTitle || "the race"}`;
                  if (wallNow < race.startAt) return `Race starts in ${Math.ceil((race.startAt - wallNow) / 1000)}`;
                  const standings = online.getSnapshot().standings;
                  const position = standings.findIndex((row) => row.self) + 1;
                  if (race.rolling && race.ownStart < 0) return wallNow < race.releaseAt ? "Wait to be called" : "Go! Your run starts at the line";
                  if (race.minutes > 0 && !race.finished) {
                    const left = race.minutes * 60 - raceClock();
                    return `P${position} of ${standings.length}   ${laps} laps   ${left > 0 ? `${Math.floor(left / 60)}:${String(Math.ceil(left) % 60).padStart(2, "0")} left` : "finish this lap"}`;
                  }
                  return race.finished
                    ? `Finished P${position} of ${standings.length}`
                    : `P${position} of ${standings.length}   Lap ${Math.min(laps + 1, race.laps)}/${race.laps}`;
                })()
              : track.startLine
                ? `Last ${formatTime(lastLap)}   Best ${formatTime(bestLap)}`
                : "A: reset  B: camera",
          ]);
        }
      }

      vrMenu.mesh.visible = menu.open && renderer.xr.isPresenting;
      updateRacingLine();
      // Seen from the top, the roof would be in the way.
      environment.roof.visible = settingsRef.current.inVr || settingsRef.current.cameraMode !== "top";
      renderer.render(scene, camera);
    };
    // An error must never stop the render loop: in VR that would freeze the
    // headset and the page. Report it once and keep going.
    renderer.setAnimationLoop((time: number) => {
      try {
        frame(time);
      } catch (error) {
        if (!reportedError) {
          reportedError = true;
          console.error("Simulator frame error", error);
          setVrError(`Something went wrong drawing the sim: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    });

    // Resize ------------------------------------------------------------
    const resizeObserver = new ResizeObserver(() => {
      if (renderer.xr.isPresenting) return;
      const width = viewport.clientWidth;
      const height = viewport.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    });
    resizeObserver.observe(viewport);

    return () => {
      renderer.setAnimationLoop(null);
      const session = renderer.xr.getSession();
      if (session) void session.end().catch(() => undefined);
      resizeObserver.disconnect();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      if (toastTimer) clearTimeout(toastTimer);
      audio?.dispose();
      audioRef.current = null;
      environment.dispose();
      envTarget.dispose();
      carModel.dispose();
      for (const id of [...remotes.keys()]) disposeRemote(id);
      raceHooksRef.current = { start: () => undefined, lobby: () => undefined };
      liveryRef.current = () => undefined;
      vrHud.dispose();
      vrMenu.dispose();
      if (lineState.mesh) {
        lineState.mesh.geometry.dispose();
        (lineState.mesh.material as THREE.Material).dispose();
      }
      simClosed = true;
      board.dispose();
      (groundOcclusion?.userData as { target?: THREE.WebGLRenderTarget } | undefined)?.target?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      rendererRef.current = null;
      document.body.style.overflow = previousOverflow;
    };
    // The simulator is built once per opening; props are a snapshot of the layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function enterVr() {
    const renderer = rendererRef.current;
    const xr = navigator.xr;
    if (!renderer || !xr) return;
    setVrError("");
    try {
      const session = await xr.requestSession("immersive-vr", {
        // Only what the sim uses: extra features can stop some runtimes presenting.
        optionalFeatures: ["local-floor"],
      });
      session.addEventListener("end", () => {
        setInVr(false);
        settingsRef.current.inVr = false;
      });
      await setSessionWithBaseLayer(renderer, session);
      settingsRef.current.inVr = true;
      setInVr(true);
      // If the headset never asks for a frame (within 15 s, as runtimes can be slow
      // to start), the browser is talking to the
      // wrong VR runtime. Give up rather than leave the page frozen.
      const framesAtStart = xrFramesRef.current;
      window.setTimeout(() => {
        if (renderer.xr.getSession() === session && xrFramesRef.current === framesAtStart) {
          void session.end().catch(() => undefined);
          setVrError(
            `The headset didn't start showing the sim. Try reloading the page with the headset connected. (Details for support: visibility ${session.visibilityState}, layers ${
              "createProjectionLayer" in ((globalThis as { XRWebGLBinding?: { prototype: object } }).XRWebGLBinding?.prototype ?? {}) ? "yes" : "no"
            }, context lost ${vrDiagnosticsRef.current.contextLost ? "yes" : "no"}, features ${
              (session as XRSession & { enabledFeatures?: string[] }).enabledFeatures?.join("/") || "none"
            })`
          );
        }
      }, 15000);
      if (settingsRef.current.cameraMode === "top") {
        settingsRef.current.cameraMode = "rostrum";
        setCameraMode("rostrum");
      }
    } catch (error) {
      setVrError(error instanceof Error ? error.message : "Could not start VR.");
    }
  }

  function exitVr() {
    void rendererRef.current?.xr.getSession()?.end().catch(() => undefined);
  }

  const cameraList = inVr ? VR_CAMERAS : DESKTOP_CAMERAS;

  return (
    <div className={styles.overlay} role="dialog" aria-label="Drive track simulator">
      <div ref={viewportRef} className={styles.viewport} />

      <div className={styles.topBar}>
        <div className={styles.panel}>
          <p className={styles.trackName}>{trackName?.trim() || "Untitled track"}</p>
          <div className={styles.speed}>
            {hud.speedKmh.toFixed(0)}
            <small>km/h</small>
          </div>
          {hasLapTiming ? (
            <div className={styles.laps}>
              <span>Lap</span>
              <strong className={hud.lapValid ? undefined : styles.invalid}>
                {formatTime(hud.currentLap)}
                {hud.lapValid ? "" : " ✕"}
              </strong>
              <span>Last</span>
              <strong>{formatTime(hud.lastLap)}</strong>
              <span>Best</span>
              <strong>{formatTime(hud.bestLap)}</strong>
              <span>Laps</span>
              <strong>{hud.laps}</strong>
            </div>
          ) : (
            <p className={styles.note}>
              Draw a start line (or add a race-direction arrow) in the designer to get lap timing.
            </p>
          )}
        </div>

        <div className={styles.controls}>
          <select
            className={styles.select}
            value={cameraMode}
            onChange={(event) => {
              const mode = event.target.value as CameraMode;
              settingsRef.current.cameraMode = mode;
              setCameraMode(mode);
            }}
            aria-label="Camera"
          >
            {cameraList.map((mode) => (
              <option key={mode} value={mode}>
                📷 {CAMERA_LABELS[mode]}
              </option>
            ))}
          </select>
          <select
            className={styles.select}
            value={speedClass}
            onChange={(event) => setSpeedClass(event.target.value as SpeedClass)}
            aria-label="Car speed class"
          >
            {(Object.keys(SPEED_CLASSES) as SpeedClass[]).map((key) => (
              <option key={key} value={key}>
                🏎 {SPEED_CLASSES[key].label}
              </option>
            ))}
          </select>
          <select
            className={styles.select}
            value={livery}
            onChange={(event) => setLivery(event.target.value as LiveryId)}
            aria-label="Car livery"
          >
            {(Object.keys(LIVERIES) as LiveryId[]).map((key) => (
              <option key={key} value={key}>
                🎨 {LIVERIES[key].label}
              </option>
            ))}
          </select>
          <button type="button" className={styles.button} onClick={() => setSoundOn((on) => !on)}>
            {soundOn ? "🔊 Sound" : "🔇 Muted"}
          </button>
          <button type="button" className={styles.button} onClick={() => resetRef.current()}>
            ↺ Reset
          </button>
          <button type="button" className={styles.button} onClick={() => setSetupOpen(true)}>
            🔧 Setup
          </button>
          <button
            type="button"
            className={`${styles.button} ${online ? styles.vrButton : ""}`}
            onClick={() => setOnlineOpen(true)}
          >
            🌐 {onlineSnap ? `Room ${onlineSnap.code}` : "Online"}
          </button>
          <button type="button" className={styles.button} onClick={() => setControllersOpen(true)}>
            🎮 Controllers
          </button>
          {vrSupported && (
            <button
              type="button"
              className={`${styles.button} ${styles.vrButton}`}
              onClick={() => void enterVr()}
              disabled={inVr}
            >
              🥽 Enter VR
            </button>
          )}
          <button type="button" className={styles.button} onClick={onClose}>
            ✕ {closeLabel}
          </button>
          {vrError && <p className={styles.note}>{vrError}</p>}
          {unconfiguredPad && !controllersOpen && (
            <p className={`${styles.panel} ${styles.padNotice}`}>
              USB controller detected. Click 🎮 Controllers to set it up.
            </p>
          )}
        </div>
      </div>

      {toast && <div className={styles.toast}>{toast}</div>}

      {practiceText && !onlineSnap && (
        <>
          {countdown && <div className={styles.countdown}>{countdown}</div>}
          <div className={`${styles.panel} ${styles.standings}`}>
            <strong>Timed practice · {timedMinutes} min</strong>
            <p className={styles.note}>{practiceText}</p>
          </div>
        </>
      )}

      {practiceResult && (
        <div className={styles.modalBackdrop}>
          <div className={styles.modal} role="dialog" aria-label="Timed practice result">
            <div className={styles.modalHeader}>
              <h2>⏱ Timed practice</h2>
            </div>
            <p className={styles.eventNext}>{formatResult({ id: "", laps: practiceResult.laps, time: practiceResult.total })}</p>
            <p className={styles.modalText}>
              {trackName?.trim() || "Untitled track"} · {timedMinutes} min · best lap {formatTime(practiceResult.best)}
            </p>
            {practiceResult.lapTimes.length > 0 && (
              <ol className={styles.resultsList}>
                {practiceResult.lapTimes.map((t, i) => (
                  <li key={i} className={t === practiceResult.best ? styles.selfRow : undefined}>
                    <span>Lap {i + 1}</span>
                    <span>{formatTime(t)}</span>
                  </li>
                ))}
              </ol>
            )}
            <div className={styles.onlineActions}>
              <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={() => practiceRestartRef.current()}>
                Drive again
              </button>
              <button type="button" className={styles.button} onClick={() => setPracticeResult(null)}>
                Keep driving
              </button>
              <button type="button" className={styles.button} onClick={onClose}>
                {closeLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {onlineSnap && <OnlineStandings snapshot={onlineSnap} countdown={countdown} />}

      {onlineOpen && (
        <OnlinePanel
          snapshot={onlineSnap}
          race={online}
          selfId={user?.uid ?? ""}
          signedIn={!!user}
          authReady={authReady}
          busy={onlineBusy}
          error={onlineError}
          onHost={() => void hostRoom()}
          onJoin={(code) => void joinRoomByCode(code)}
          onLeave={leaveRoom}
          onStart={() => online?.startRace()}
          onLaps={(n) => online?.setLaps(n)}
          onLobby={() => online?.backToLobby()}
          onClose={() => setOnlineOpen(false)}
        />
      )}

      {inVr && (
        <div className={styles.modalBackdrop}>
          <div className={`${styles.modal} ${styles.vrStatus}`}>
            <h2>🥽 You&apos;re in VR</h2>
            <p className={styles.modalText}>
              Put your headset on: the sim is showing there. This screen stays still while you&apos;re in VR.
            </p>
            <p className={styles.modalHint}>
              Headset view black or stuck loading? Exit VR, make sure Virtual Desktop&apos;s VDXR or SteamVR is your
              OpenXR runtime, reload the page with the headset connected, and try again.
            </p>
            <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={exitVr}>
              Exit VR
            </button>
          </div>
        </div>
      )}

      {setupOpen && (
        <SetupSheet setup={carSetup} onChange={updateSetup} onClose={() => setSetupOpen(false)} />
      )}

      {controllersOpen && (
        <ControllerSetup bindings={bindings} onChange={updateBindings} onClose={() => setControllersOpen(false)} />
      )}

      {!setupOpen && !controllersOpen && !onlineOpen && (
      <div className={`${styles.panel} ${styles.help}`}>
        <div>
          <kbd>W</kbd>/<kbd>↑</kbd> throttle · <kbd>S</kbd>/<kbd>↓</kbd> brake · <kbd>A</kbd>
          <kbd>D</kbd>/<kbd>←</kbd><kbd>→</kbd> steer
        </div>
        <div>
          <kbd>Space</kbd> marshal · <kbd>C</kbd> camera · <kbd>R</kbd> reset · <kbd>{keyLabel(loadSimPrefs().lineKey ?? "l")}</kbd> racing line · <kbd>Esc</kbd> {closeLabel.toLowerCase()} · Gamepads: RT/LT + left stick · 🎮 Controllers to set up a transmitter or wheel
        </div>
        {vrSupported && <div>VR: right trigger throttle · left trigger brake · thumbstick steer · A reset · B camera · Y or Esc menu</div>}
      </div>
      )}
    </div>
  );
}
