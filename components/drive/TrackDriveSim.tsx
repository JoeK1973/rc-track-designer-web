"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import styles from "./TrackDriveSim.module.css";
import {
  STEPS_RUN,
  STAND_END,
  STAND_STEP,
  standPlace,
  buildTrack,
  type DriveDirectionArrow,
  type DrivePiece,
  type RostrumSide,
  cleanGrid,
  cleanStartLine,
  type DriveGridPosition,
  type DriveStartLine,
} from "./trackGeometry";
import { buildEnvironment, ROSTRUM_RAIL_HEIGHT } from "./hallScene";
import { ROSTRUM_STANDARD } from "@/lib/rostrumStand";

/** Driver eye height above the rostrum deck: at least 40 cm over the rail. */
const EYE_MIN = Math.max(1.5, ROSTRUM_RAIL_HEIGHT + 0.4);
/** How far ahead of the middle of the rostrum a driver's eyes are in VR: 5 cm behind the front rail. */
const VR_EYE_AHEAD = 0.56;
const EYE_MAX = 2.0;
import { buildCarModel, LIVERIES, liveriesFor, liveryFor, type LiveryId } from "./carModel";
import { buildDistanceField, marshalPose, marshalToLine } from "./laneLine";
import { LapGates } from "./lapGates";
import { LINE_STYLES, buildRacingLine, makeRacingLineMesh, type LineStyle } from "./racingLine";
import { Ghost, layoutKey } from "./ghost";
import { createInfoBoard } from "./infoBoard";
import { createLetters } from "./letters";
import { createRaceTv } from "./raceTv";
import { createTimingBoard } from "./timingBoard";
import { createRaceVoice } from "./raceVoice";
import { bakeGroundOcclusion, setGroundUv1 } from "./groundBake";
import {
  CAR,
  SPEED_CLASSES,
  aheadOf,
  carOf,
  collideCars,
  createCarState,
  feelOf,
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
import { SETUP_CLASSES, deriveSetup, expo, heldTo, loadCurrentSetups, partOf, saveCurrentSetup, type CarSetup, type CarSetups } from "./carSetup";
import { loadBindings, readBoundInput, saveBindings, type BindingMap } from "./controllerConfig";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { ensureUserProfile } from "@/lib/userProfile";
import { piecesForRoom, piecesFromRoom } from "@/lib/arcPiece";
import { isFlexType, isTape, laidForRoom } from "@/lib/flexPiece";
import { normaliseRostrumHeight } from "@/lib/rostrumStand";
import { deckHeight, normaliseHall, type HallKind } from "@/lib/hallKind";
import { normaliseMargins } from "@/lib/hallMargins";
import { normaliseBoards } from "@/lib/hallBoards";
import { normalisePitTables } from "@/lib/pitTables";
import { normaliseViewPoints } from "@/lib/viewPoints";
import { normaliseRoomCode, PasswordNeeded, RoomConnection, type ConnectionEvents, type RoomTrack } from "@/lib/online/room";
import { FINAL_BEEPS_END_MS, FINAL_PAUSE_MS, OnlineRace, type OnlineSnapshot } from "./onlineRace";
import { RoomDrivers } from "./roomDrivers";
import { createOpponents, MOST_OPPONENTS, nearestOnLine, type AiDriver } from "./aiDriver";
import { gridPoses, queuePoses, RELEASE_MS, type Pose } from "./startSpots";
import { saveEvent } from "@/lib/online/raceEventStore";
import { formatResult, limitsFor, raceTitle, type Limits } from "@/lib/online/raceEvent";
import {
  LIVERY_KEY,
  CAR_TYPES,
  SKILL_CHOICES,
  VR_AA_CHOICES,
  VR_SCALES,
  keyLabel,
  loadKeys,
  loadSimPrefs,
  picture as pictureOf,
  saveSimPrefs,
  volume as volumeOf,
  vrAa,
  EDGE_CHOICES,
  inHeadsetBrowser,
  vrEdges,
  vrScale,
  type KeyAction,
  type RaceSetup,
} from "./simPrefs";
import { zoomFov, zoomKey, zoomLimit, zoomMiddle, zoomTimes, zoomWheel } from "./viewZoom";
import { createVrAntialias } from "./vrAntialias";
import { addFarShapes, chooseShapes, joinStill, pictureKeeper, plainHall, screenClock, steadyFrameRate } from "./headset";
import PauseMenu from "./PauseMenu";
import OnlinePanel from "./OnlinePanel";
import TrackPicker, { toRoomTrack } from "@/components/sim/TrackPicker";
import RaceHud, { type HudState } from "./RaceHud";
import {
  REPLAY_LEAD,
  REPLAY_LONGEST,
  replayPlaces,
  replayPose,
  ReplayRecorder,
  replaySpeed,
  type Replay,
  type ReplayCar,
} from "./replay";
import { keepReplay, saveReplay } from "./replayStore";
import ReplayBar, { REPLAY_SPEEDS, type ReplayView } from "./ReplayBar";

import type { HallMargins } from "@/lib/hallMargins";
import { BOARD_CENTRE, BOARD_KEYS, cornerBounds, cornerSpot, placeBoards, type HallBoards } from "@/lib/hallBoards";
import type { PitTable } from "@/lib/pitTables";
import { fitViewPoint, POINT_EYE, pointLabels, type ViewPoint } from "@/lib/viewPoints";
import { lapLog, spokenLap } from "@/lib/lapLog";
import { RecordKeeper } from "@/lib/lapRecords";
import LapTimes from "./LapTimes";
import { Announcer, type Announcement } from "@/lib/online/announcer";
import { END_WINDOW, endNote, finishesRace, racePlace } from "@/lib/raceEnd";
import { boardRows, type BoardState } from "@/lib/online/raceBoard";

export type TrackDriveSimProps = {
  pieces: DrivePiece[];
  trackLength: number;
  trackWidth: number;
  rostrum: RostrumSide;
  /** How high its deck is (m). */
  rostrumHeight?: number;
  /** Which hall it's in (hallKind.ts). */
  hall?: HallKind;
  /** The gaps between the track and the walls (null: the standard hall). */
  /** The drivers stand across the hall from where the club has them. */
  hallTurned?: boolean;
  hallMargins?: HallMargins | null;
  /** Where the race information board and the TV hang (null: where they usually go). */
  hallBoards?: HallBoards | null;
  pitTables?: PitTable[];
  /** Where marshals and spectators stand: places to watch from. */
  viewPoints?: ViewPoint[];
  directionArrow: DriveDirectionArrow | null;
  /** The start / timing line drawn in the designer (null: from the arrow, if any). */
  startLine?: DriveStartLine | null;
  /** The finals grid placed in the designer, pole first. */
  gridPositions?: DriveGridPosition[];
  trackName?: string;
  onClose: () => void;
  /** Join this room as soon as the driver is signed in (the /race invite page). */
  joinRoom?: string;
  /** The room's track as it was read (JSON), to tell a later change by. */
  joinTrack?: string;
  /** Host a room on this track as soon as the driver is signed in (the sim's Multiplayer page). */
  /** Host a room as soon as it opens; "meeting" also opens race meeting setup. */
  hostOnOpen?: boolean | "meeting";
  /** That room's password ("": none). */
  hostPassword?: string;
  /** Timed practice: a countdown, then this many minutes; when the time is up the next crossing ends it. */
  timedMinutes?: number;
  /** A race against the computer (single player). */
  computerRace?: RaceSetup;
  /** A website track's id, when laps on it count for its lap records (single player, signed in). */
  recordTrackId?: string;
  /** The speed class to start with. */
  initialSpeedClass?: SpeedClass;
  /** Just play this back (its track is the one above). */
  replay?: { replay: Replay; kept: boolean };
  /** Label of the close button (default "Back to designer"). */
  closeLabel?: string;
  /** A replay opened on its own: straight to the main menu (its close button goes back to the list). */
  onMainMenu?: () => void;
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
  /** 0 (off) to 1. */
  setVolume: (volume: number) => void;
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
    setVolume(volume) {
      if (volume > 0) void ctx.resume().catch(() => undefined);
      master.gain.setTargetAtTime(0.18 * volume, ctx.currentTime, 0.05);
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

/** The same panel for a headset on its own, without redrawing a picture (see letters.ts). */
function createLightVrHud(): ReturnType<typeof createVrHud> {
  const [width, height, unit] = [512, 200, 0.5 / 512];
  const [right, top, r] = [(width / 2) * unit, (height / 2) * unit, 24 * unit];
  const shape = new THREE.Shape();
  shape.absarc(right - r, top - r, r, 0, Math.PI / 2);
  shape.absarc(r - right, top - r, r, Math.PI / 2, Math.PI);
  shape.absarc(r - right, r - top, r, Math.PI, Math.PI * 1.5);
  shape.absarc(right - r, r - top, r, Math.PI * 1.5, Math.PI * 2);
  const geometry = new THREE.ShapeGeometry(shape, 6);
  const material = new THREE.MeshBasicMaterial({ color: 0x0f151b, opacity: 0.78, transparent: true, depthTest: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 10;
  const letters = createLetters(width, height, unit, 180, { depthTest: false });
  letters.mesh.renderOrder = 11;
  mesh.add(letters.mesh);
  return {
    mesh,
    draw: (lines: string[]) =>
      letters.set(lines.map((text, i) => (i === 0 ? { text, x: 26, y: 66, size: 54, colour: "#ffffff", max: width - 52 } : { text, x: 26, y: 74 + i * 38, size: 30, colour: "#d5dde3", max: width - 52 }))),
    dispose: () => {
      letters.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}

function createVrHud() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 200;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false });
  const geometry = new THREE.PlaneGeometry(0.5, 0.195);
  const mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> = new THREE.Mesh(geometry, material);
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

/** Timed practice is run like a heat, and a race against the computer like a final: held on the line for the last 30 seconds. */
const PRACTICE_HOLD_MS = 30000;
const NO_LIMITS: Limits = {};

/** A race against the computer, when it's over. */
type RaceResult = {
  rows: Array<{ car: number; name: string; you: boolean; finished: boolean; laps: number; time: number; best: number | null }>;
  best: number | null;
  lapTimes: number[];
};

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

/**
 * The sim on a track. When the host of an online room moves it to another
 * track, the world is built again on that one, and the race (with its
 * connections) carries over.
 */
export default function TrackDriveSim(props: TrackDriveSimProps) {
  const [moved, setMoved] = useState<{ race: OnlineRace; track: RoomTrack; speedClass: SpeedClass; key: number } | null>(null);
  const move = (race: OnlineRace, track: RoomTrack, speedClass: SpeedClass) => setMoved((was) => ({ race, track, speedClass, key: (was?.key ?? 0) + 1 }));
  if (!moved) return <SimOnTrack {...props} onMove={move} />;
  const { track } = moved;
  return (
    <SimOnTrack
      key={moved.key}
      pieces={piecesFromRoom(track.pieces, track.laid) as DrivePiece[]}
      trackLength={track.trackLength}
      trackWidth={track.trackWidth}
      rostrum={track.rostrum as RostrumSide}
      rostrumHeight={deckHeight(normaliseHall(track.hall), normaliseRostrumHeight(track.rostrumHeight))}
      hall={normaliseHall(track.hall)}
      hallTurned={track.hallTurned === true}
      hallMargins={normaliseMargins(track.hallMargins)}
      hallBoards={normaliseBoards(track.hallBoards)}
      pitTables={normalisePitTables(track.pitTables)}
      viewPoints={normaliseViewPoints(track.viewPoints)}
      directionArrow={track.directionArrow as DriveDirectionArrow | null}
      startLine={cleanStartLine(track.startLine)}
      gridPositions={cleanGrid(track.gridPositions)}
      trackName={track.name}
      initialSpeedClass={moved.speedClass}
      closeLabel={props.closeLabel}
      onClose={props.onClose}
      onMove={move}
      carried={moved.race}
    />
  );
}

type SimOnTrackProps = TrackDriveSimProps & {
  /** The online race's room has moved to another track. */
  onMove: (race: OnlineRace, track: RoomTrack, speedClass: SpeedClass) => void;
  /** The race we were in before the room moved here. */
  carried?: OnlineRace;
};

function SimOnTrack({
  pieces,
  trackLength,
  trackWidth,
  rostrum,
  rostrumHeight = ROSTRUM_STANDARD,
  hall = "",
  hallTurned = false,
  hallMargins = null,
  hallBoards = null,
  pitTables = [],
  viewPoints = [],
  directionArrow,
  startLine = null,
  gridPositions = [],
  trackName,
  onClose,
  joinRoom,
  hostOnOpen,
  hostPassword = "",
  timedMinutes,
  computerRace,
  recordTrackId,
  initialSpeedClass,
  replay: replayOnOpen,
  closeLabel = "Back to designer",
  onMainMenu,
  joinTrack,
  onMove,
  carried,
}: SimOnTrackProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const audioRef = useRef<CarAudio | null>(null);
  const resetRef = useRef<() => void>(() => undefined);
  const onCloseRef = useRef(onClose);
  const onMainMenuRef = useRef(onMainMenu);

  const [cameraMode, setCameraMode] = useState<CameraMode>(() => {
    const saved = loadSimPrefs().camera as CameraMode | undefined;
    return saved && saved in CAMERA_LABELS && saved !== "top" ? saved : "rostrum";
  });
  const [speedClass, setSpeedClass] = useState<SpeedClass>(initialSpeedClass ?? "club");
  const [soundOn, setSoundOn] = useState(() => loadSimPrefs().sound !== false);
  const [volume, setVolume] = useState(() => volumeOf(loadSimPrefs()));
  const [pauseOpen, setPauseOpen] = useState(false);
  // Timed practice: what the HUD shows, and the result when it's over.
  const [practiceResult, setPracticeResult] = useState<{ laps: number; total: number; best: number | null; lapTimes: number[] } | null>(null);
  const [raceResult, setRaceResult] = useState<RaceResult | null>(null);
  /** Racing the computer: the car class can't be changed until it's over. */
  const [racingComputer, setRacingComputer] = useState(false);
  // Replays: the one playing, and the session just finished, to play.
  const [replayView, setReplayView] = useState<ReplayView | null>(null);
  const [replayKept, setReplayKept] = useState(replayOnOpen?.kept ?? false);
  const [lastReplay, setLastReplay] = useState<Replay | null>(null);
  const lastReplayRef = useRef<Replay | null>(null);
  lastReplayRef.current = lastReplay;
  const replayRef = useRef({
    /** Plays one back: this, or the session so far. false: there's nothing to see. */
    start: (replay?: Replay | null): boolean => void replay === null,
    stop: () => undefined as void,
    play: () => undefined as void,
    seek: (t: number) => void t,
    speed: (speed: number) => void speed,
    follow: (car: number) => void car,
    place: (place: number) => void place,
  });
  const keptIds = useRef(new Set<string>());
  const stepAlongRef = useRef<(dir: number) => void>(() => undefined);
  const [lapTimesOpen, setLapTimesOpen] = useState(false);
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
  const pauseOpenRef = useRef(false);
  pauseOpenRef.current = pauseOpen;
  const recordsRef = useRef<RecordKeeper | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [onlineOpen, setOnlineOpen] = useState(!!joinRoom);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState("");
  const [lockedRoom, setLockedRoom] = useState("");
  const [online, setOnline] = useState<OnlineRace | null>(null);
  const [onlineSnap, setOnlineSnap] = useState<OnlineSnapshot | null>(null);
  const onlineRef = useRef<OnlineRace | null>(null);
  onlineRef.current = online;
  const raceHooksRef = useRef({
    start: (slot: number, startAtLocal: number, laps: number, minutes: number) => void [slot, startAtLocal, laps, minutes],
    lobby: () => undefined as void,
    practice: (slot: number, count: number) => void [slot, count],
  });
  const autoJoinedRef = useRef(false);
  /** The room is moving to another track: the race goes with it. */
  const movingRef = useRef(false);
  /** Host: the class picked with the new track. */
  const nextClassRef = useRef<SpeedClass | null>(null);
  const [pickingTrack, setPickingTrack] = useState(false);
  /** Frames rendered while in VR, so we can tell if the headset is receiving the sim. */
  const xrFramesRef = useRef(0);
  const vrDiagnosticsRef = useRef({ contextLost: false });
  // Each class's own setup, and the one in use.
  const [carSetups, setCarSetups] = useState<CarSetups>(() => loadCurrentSetups());
  const carSetup = carSetups[speedClass] ?? carSetups.club;
  // (in a race meeting, held to the host's rules)
  const meeting = onlineSnap?.event && onlineSnap.event.stage !== "done" ? onlineSnap.event : null;
  const { minFdr, tyres } = meeting ? limitsFor(meeting, speedClass) : NO_LIMITS;
  const derivedNow = useMemo(() => deriveSetup(heldTo(carSetup, speedClass, { minFdr, tyres })), [carSetup, speedClass, minFdr, tyres]);
  const derivedRef = useRef(derivedNow);
  derivedRef.current = derivedNow;
  const expoRef = useRef({ steer: 0, throttle: 0 });
  expoRef.current = { steer: carSetup.steeringExpo, throttle: carSetup.throttleExpo };
  // (the MTC's says which motor it has)
  const motorRef = useRef(carSetup.motor);
  motorRef.current = carSetup.motor;
  const setupNameRef = useRef("");
  setupNameRef.current = carSetup.name;
  const toastRef = useRef<(message: string) => void>(() => undefined);
  // While a panel is open, keys and controllers don't drive the car.
  const controllersOpenRef = useRef(false);
  controllersOpenRef.current = pickingTrack || controllersOpen || setupOpen || onlineOpen || lapTimesOpen || pauseOpen || !!practiceResult || !!raceResult;
  const [hud, setHud] = useState<HudState>({
    what: "Open practice",
    time: "",
    note: "",
    driving: true,
    laps: 0,
    total: null,
    lap: formatTime(null),
    last: formatTime(null),
    best: formatTime(null),
    valid: true,
    speedKmh: 0,
    speedClass: "",
    places: [],
  });

  const settingsRef = useRef({ cameraMode, speedClass, soundOn, volume, inVr, livery });
  settingsRef.current = { cameraMode, speedClass, soundOn, volume, inVr, livery };
  onCloseRef.current = onClose;
  onMainMenuRef.current = onMainMenu;

  const hasLapTiming = directionArrow !== null || cleanStartLine(startLine) !== null;

  useEffect(() => {
    audioRef.current?.setVolume(soundOn ? volume : 0);
  }, [soundOn, volume]);

  useEffect(() => {
    saveSimPrefs({ camera: cameraMode, sound: soundOn, volume });
  }, [cameraMode, soundOn, volume]);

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

  // In a race meeting the car is the one for the class we're racing next; our
  // own is back when we leave the room.
  const ownClassRef = useRef<SpeedClass | null>(null);
  const meetingClass = online && onlineSnap ? online.meetingClass() : "";
  useEffect(() => {
    if (!online) {
      if (ownClassRef.current) setSpeedClass(ownClassRef.current);
      ownClassRef.current = null;
      return;
    }
    if (!(meetingClass in SPEED_CLASSES) || meetingClass === speedClass) return;
    ownClassRef.current ??= speedClass;
    setSpeedClass(meetingClass as SpeedClass);
    const now = online.getSnapshot().phase;
    if (now === "countdown" || now === "racing") return;
    resetRef.current();
    setToast(`You're in the ${SETUP_CLASSES[meetingClass as SpeedClass]} car now`);
  }, [online, meetingClass, speedClass]);

  // Show the results when a race ends.
  const phase = onlineSnap?.phase;
  useEffect(() => {
    if (phase === "results") setOnlineOpen(true);
  }, [phase]);

  // Leave the room when the sim closes.
  useEffect(
    () => () => {
      if (!movingRef.current) void onlineRef.current?.leave();
    },
    []
  );

  // The room has moved here: carry on with its race.
  useEffect(() => {
    if (!carried) return;
    startOnline(carried);
    setToast(`The room has moved to ${carried.track.name}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carried]);

  const roomTrack = (): RoomTrack => ({
    name: trackName?.trim() || "RC track",
    trackLength,
    trackWidth,
    rostrum,
    rostrumHeight,
    ...(hall ? { hall } : {}),
    hallMargins,
    hallBoards,
    pitTables,
    viewPoints,
    directionArrow: directionArrow
      ? { x: directionArrow.x, y: directionArrow.y, rotation: directionArrow.rotation }
      : null,
    startLine: cleanStartLine(startLine),
    gridPositions: cleanGrid(gridPositions),
    pieces: piecesForRoom(pieces, trackLength, trackWidth),
    ...(laidForRoom(pieces).length > 0 ? { laid: laidForRoom(pieces) } : {}),
  });

  const startOnline = (race: OnlineRace) => {
    race.onRaceStart = (slot, startAtLocal, laps, minutes) => raceHooksRef.current.start(slot, startAtLocal, laps, minutes);
    race.onLobby = () => raceHooksRef.current.lobby();
    race.onPractice = (slot, count) => raceHooksRef.current.practice(slot, count);
    race.onTrack = (next) => {
      movingRef.current = true;
      onMove(race, next, nextClassRef.current ?? settingsRef.current.speedClass);
    };
    race.onEventSave = (ev) => {
      const me = race.getSnapshot().players.find((p) => p.index === 0);
      if (!user) return;
      saveEvent(ev, { uid: user.uid, name: me?.name ?? "Host" }, race.connection.code)
        .then(() => setToast(ev.stage === "done" ? "Results saved" : "Qualifying results saved"))
        .catch((error) => setToast(`Couldn't save the results: ${error instanceof Error ? error.message : String(error)}`));
    };
    race.onLateDriver = (name) => setToast(`${name} has joined: put them in a heat in the race event window`);
    race.speedClass = settingsRef.current.speedClass;
    setOnline(race);
  };

  const hostRoom = async (meeting = false, password = "") => {
    if (!user || onlineBusy) return;
    setOnlineBusy(true);
    setOnlineError("");
    try {
      const name = await driverName(user);
      const track = roomTrack();
      const deferred = deferredEvents();
      const connection = await RoomConnection.host(user.uid, name, track, deferred.events, password);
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

  const joinRoomByCode = async (raw: string, password = "") => {
    const code = normaliseRoomCode(raw);
    if (!code) {
      setOnlineError("That room can't be found.");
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
      const connection = await RoomConnection.join(code, user.uid, name, deferred.events, password);
      const race = new OnlineRace(connection, { id: user.uid, name, livery }, roomTrack());
      race.loadedTrack = joinTrack ?? "";
      deferred.attach(race);
      startOnline(race);
    } catch (error) {
      if (error instanceof PasswordNeeded) setLockedRoom(code);
      if (!(error instanceof PasswordNeeded && password === "")) setOnlineError(error instanceof Error ? error.message : String(error));
    } finally {
      setOnlineBusy(false);
    }
  };

  const leaveRoom = () => {
    const race = onlineRef.current;
    setOnline(null);
    raceHooksRef.current.lobby();
    void race?.leave();
  };

  // Lap records, while signed in.
  useEffect(() => {
    recordsRef.current =
      user && recordTrackId
        ? new RecordKeeper(
            { id: recordTrackId, name: trackName?.trim() || "RC track" },
            user.uid,
            () => driverName(user),
            (time) => toastRef.current(`New lap record for you: ${formatTime(time)} on the leaderboard`)
          )
        : null;
  }, [user, recordTrackId, trackName]);

  // The sim's Multiplayer page hosts straight away.
  const autoHostedRef = useRef(false);
  useEffect(() => {
    if (hostOnOpen && user && !online && !autoHostedRef.current) {
      autoHostedRef.current = true;
      setOnlineOpen(true);
      void hostRoom(hostOnOpen === "meeting", hostPassword);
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
    setCarSetups((all) => ({ ...all, [next.car ?? speedClass]: next }));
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

    const track = buildTrack(pieces, trackLength, trackWidth, directionArrow, hallMargins, rostrum, startLine, gridPositions, pitTables, hall, hallBoards);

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
    // Sharp draws at least twice as finely as the screen shows, up to three
    // times; Fast no finer than a plain screen.
    const simPrefs = loadSimPrefs();
    const quality = pictureOf(simPrefs);
    const screen = window.devicePixelRatio || 1;
    renderer.setPixelRatio(quality === "sharp" ? Math.min(Math.max(screen * 1.5, 2), 3) : Math.min(screen, quality === "fast" ? 1 : 2));
    const vrPicture = { aa: vrAa(simPrefs), scale: vrScale(simPrefs), edges: vrEdges(simPrefs) };
    const vrAntialias = createVrAntialias(renderer);
    /** Frames a second in the headset, shown under the speed if wanted. */
    const rate = { on: simPrefs.vrRate === true, frames: 0, since: 0, shown: 0 };
    renderer.setSize(viewport.clientWidth, viewport.clientHeight);
    // A headset on its own goes without moving shadows: they take a third of the
    // drawing. The baked ones on the floor, and the soft one under each car, stay.
    const headset = inHeadsetBrowser();
    const screenTime = screenClock();
    const keeper = pictureKeeper();
    let keepSmooth = simPrefs.vrSmooth !== false;
    let frameWork = 0;
    renderer.shadowMap.enabled = !headset;
    if (headset) {
      const sharpest = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      renderer.capabilities.getMaxAnisotropy = () => sharpest;
    }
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
    const fill = new THREE.HemisphereLight(0xf4f1ea, 0xb0a89c, 1.7);
    scene.add(fill);
    const overhead = new THREE.DirectionalLight(0xfff6ea, 1.1);
    const span = Math.max(trackLength, trackWidth);
    overhead.position.set(trackLength / 2 + span * 0.12, 12, trackWidth / 2 + span * 0.18);
    overhead.target.position.set(trackLength / 2, 0, trackWidth / 2);
    overhead.castShadow = !headset;
    // Standalone headsets and phones get a lighter shadow map.
    const lowPower = quality === "fast" || /OculusBrowser|Quest|Pico|Android|iPhone|iPad/i.test(navigator.userAgent);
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
      hallMargins,
      pitTables,
      rostrumHeight,
      hall,
      hallTurned
    );

    // The race information board and the TV, on the walls the track wants
    // them, on brackets clear of the steel columns.
    const boards: Array<{ group: THREE.Group; update: (state: BoardState) => void; dispose: () => void }> = [];
    const bracketShape = new THREE.BoxGeometry(0.5, 0.5, 0.16);
    const bracketSteel = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.5 });
    const boardSpots = placeBoards(hallBoards, rostrum, environment.bounds, environment.wallClear);
    for (const key of BOARD_KEYS) {
      const spot = boardSpots[key];
      if (!spot) continue;
      const board = key === "info" ? createInfoBoard() : createRaceTv(renderer.capabilities.getMaxAnisotropy(), headset);
      const bracket = new THREE.Mesh(bracketShape, bracketSteel);
      bracket.position.z = -0.08;
      board.group.add(bracket);
      board.group.position.set(spot.x + Math.cos(spot.facing) * 0.16, BOARD_CENTRE, spot.y + Math.sin(spot.facing) * 0.16);
      board.group.rotation.y = Math.PI / 2 - spot.facing;
      scene.add(board.group);
      boards.push(board);
    }
    // The timing board in a corner, if the track has one, facing the drivers.
    const corner = cornerSpot(hallBoards, rostrum, cornerBounds(hall, environment.bounds, trackLength, trackWidth), environment.rostrum);
    let timingStand: THREE.Object3D | null = null;
    if (corner) {
      const board = createTimingBoard(renderer.capabilities.getMaxAnisotropy());
      board.group.position.set(corner.x, 0, corner.y);
      board.group.rotation.y = Math.PI / 2 - corner.facing;
      scene.add(board.group);
      boards.push(board);
      timingStand = board.group;
    }

    // Soft contact shadows on the floor and carpet from everything standing
    // on them, baked on the GPU now and again once the detailed props load.
    const bakeGround = () => {
      try {
        const b = environment.bounds;
        const groundBounds = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
        const occlusion = bakeGroundOcclusion(renderer, timingStand ? [environment.hall, timingStand] : [environment.hall], groundBounds);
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
    const joinedShapes: THREE.BufferGeometry[] = [];
    const plainMaterials: THREE.Material[] = [];
    const farItems: Array<{ dispose: () => void }> = [];
    void environment.propsReady.then(async (loaded) => {
      if (loaded && !simClosed) bakeGround();
      if (!headset) return;
      await environment.picturesReady;
      if (simClosed) return;
      plainHall(environment.hall, { sky: fill, sun: overhead, hall: envTarget.texture, hallIntensity: scene.environmentIntensity }, (material) => plainMaterials.push(material));
      joinStill(environment.hall, [environment.roof, ...environment.ground], (shape) => joinedShapes.push(shape));
      // What's behind everything else goes last, so what's hidden is never coloured in.
      environment.ground.forEach((mesh, i) => (mesh.renderOrder = 2 - i));
      environment.backdrop.forEach((mesh) => (mesh.renderOrder = 2));
      // The signs on the walls are never close enough for all of their triangles.
      for (const board of boards) void addFarShapes(board.group, (item) => farItems.push(item), 0.15, 0.01);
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

    const vrHud = headset ? createLightVrHud() : createVrHud();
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
    // The gates a lap has to go through, so that one that misses some of the track out doesn't count.
    const gates = new LapGates(racingLine, barrierField, track);
    const linePrefs = loadSimPrefs();
    const lineState = {
      mesh: null as THREE.Mesh | null,
      builtFor: "",
      on: linePrefs.lineOn === true,
      style: (LINE_STYLES.some(([k]) => k === linePrefs.lineStyle) ? linePrefs.lineStyle : "multi") as LineStyle,
    };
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
      const own = partOf(derivedRef.current, feelOf(settingsRef.current.speedClass));
      const top = cls.maxSpeed * own.maxSpeedFactor;
      const drive = cls.drive * own.driveFactor;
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
    audio?.setVolume(settingsRef.current.soundOn ? settingsRef.current.volume : 0);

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
    // when called, at releaseAt, and our clock runs from then (ownStart).
    // ahead: a finals grid past the line, so the clock runs from the start
    // signal and the first crossing completes lap 1.
    const race = {
      active: false, startAt: 0, laps: 0, minutes: 0, lastCross: -1, finished: false, go: false, watching: false, timeUp: false,
      rolling: false, releaseAt: 0, ownStart: -1, ahead: false,
      logged: false, // the lap log's session is this race
    };
    // Seconds on this car's race clock: from the start signal or, in a heat, from when it was called.
    const raceClock = () => (performance.now() - (race.rolling ? race.ownStart : race.startAt)) / 1000;
    // Timed practice (single player): countdown, then the time; the crossing after the time is up ends it.
    const practice = { active: false, startAt: 0, minutes: timedMinutes ?? 0, go: false, timeUp: false, finished: false, lapTimes: [] as number[] };
    // A race against the computer: you are car 1, its cars 2 on. Times on its
    // clock are simTime's, from the start signal (goAt); it stops while a window is open.
    const versus = {
      active: false,
      no: 0,
      /** The countdown's zero, and the start signal a little after (performance.now() times). */
      countTo: 0,
      startAt: 0,
      go: false,
      goAt: 0,
      ahead: [] as boolean[], // who starts past the line (us last)
      finished: false, // you've finished (it goes on until the last car has)
      over: false,
      endedAt: 0,
      flag: -1, // the winner's time (below 0: nobody's finished)
      cross: -1,
      best: null as number | null, // your best lap in it, once you have
      lapTimes: [] as number[],
      order: [] as number[], // the finishing order
    };
    let opponents: AiDriver[] = [];
    // The ghost: your best lap on this layout in this car class, in practice.
    const ghost = new Ghost();
    const ghostLayout = layoutKey([
      // (tape doesn't change a lap)
      pieces.filter((p) => !isTape(p.type)).map((p) => [p.type, p.length, p.x, p.y, p.rotation, ...(p.type === "arc" ? [p.bend ?? 0] : []), ...(isFlexType(p.type) ? (p.pts ?? []) : [])]),
      trackLength,
      trackWidth,
      track.startLine && [track.startLine.a, track.startLine.b, track.startLine.dir],
    ]);
    const ghostState = {
      on: linePrefs.ghost !== false,
      openFor: "", // the car class it's open for
      model: null as ReturnType<typeof buildCarModel> | null,
      checked: 0, // when its parts were last made see-through (they load one by one)
    };
    const ghostRuns = () => ghostState.on && !!track.startLine && !versus.active && !onlineRef.current;
    // Which class this lap was driven in ("" if it changed on the way, or the
    // lap started from a grid past the line, so isn't a whole one).
    let lapClass = "";
    // For the boards: when the driving started, and the time at our last lap.
    let openedAt = performance.now();
    let soloCross = -1;
    let soloClock = 0;
    // Online, between an event's races: we're not in the next one, so our car is off the track.
    let sidelined = false;
    // Places to watch from when not driving: the rostrum, then the track's
    // marshal and spectator points.
    const pointSpots = viewPoints.map((p) => fitViewPoint(p, environment.bounds, environment.rostrum, STEPS_RUN));
    const watchPlaces = ["Rostrum", ...pointLabels(viewPoints)];
    let watchAt = 0;
    // The session being recorded, and the replay being watched.
    const recorder = new ReplayRecorder();
    const recording = { key: "", cars: [] as ReplayCar[], laps: [] as number[], cross: [] as number[], over: 0 };
    const player = {
      rec: null as Replay | null,
      t: 0,
      playing: true,
      speed: 1,
      follow: -1,
      cars: [] as ReturnType<typeof buildCarModel>[],
      tags: [] as ReturnType<typeof makeNameTag>[],
    };
    const isWatching = () => !!player.rec || (race.active && race.watching) || sidelined;
    const voice = createRaceVoice(linePrefs.voice ?? "");
    const announcer = new Announcer();
    let toastTimer: ReturnType<typeof setTimeout> | null = null;

    const showToast = (message: string) => {
      setToast(message);
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => setToast(""), Math.max(1600, message.length * 60));
    };
    toastRef.current = showToast;

    const resetCar = () => {
      car = createCarState(track.start.x, track.start.y, track.start.heading);
      gates.begin();
      lapStart = null;
      lapValid = true;
      cameraState.initialised = false;
    };
    resetRef.current = () => {
      // In a race, a reset puts the car back where it is (a marshal), not on the grid.
      if ((race.active && race.watching) || sidelined) return;
      if (race.active) {
        if (performance.now() >= race.releaseAt) marshal();
        return;
      }
      if (versus.active && !versus.over) {
        marshal();
        return;
      }
      resetCar();
      showToast("Reset");
    };

    // Recent positions, so the marshal knows which way the car was going.
    const trail: Array<{ t: number; x: number; y: number }> = [];
    const marshal = () => {
      if ((race.active && performance.now() < race.releaseAt) || (versus.active && !versus.go) || sidelined) return;
      const past = trail.find((p) => simTime - p.t <= 1.5);
      const travel = past ? { x: car.x - past.x, y: car.y - past.y } : null;
      // Facing the way the track goes, towards the racing line.
      const near = racingLine ? marshalToLine(barrierField, car, racingLine.points) : marshalPose(barrierField, car, travel);
      // Over a barrier, or after a cut: back to the last gate it went through.
      const back = lapStart !== null ? gates.backTo(near) : null;
      if (back) gates.cut = false;
      const pose = back ?? near;
      if (!back && lapStart !== null) gates.putAt(pose);
      car = createCarState(pose.x, pose.y, pose.heading);
      trail.length = 0;
      // Being put back on the track doesn't count as crossing the line.
      if (track.startLine) previousSide = lineSide(car.x, car.y);
      cameraState.initialised = false;
      showToast(back ? "Marshal: back to where you left the track" : "Marshal");
    };

    /** In a room: ready for the next race, or not after all. */
    const sayReady = (toggle = true) => {
      const room = onlineRef.current;
      if (!room?.asksReady() || (room.selfReady && !toggle)) return false;
      room.setReady(!room.selfReady);
      showToast(room.selfReady ? "You're ready" : "Not ready");
      return true;
    };
    /** Watching: from the next place along (the rostrum, then the points). */
    const switchPlace = (dir: number) => {
      if (!isWatching()) return;
      if (settingsRef.current.cameraMode !== "rostrum" && !player.rec) {
        settingsRef.current.cameraMode = "rostrum";
        setCameraMode("rostrum");
      } else if (watchPlaces.length > 1) watchAt = (watchAt + dir + watchPlaces.length) % watchPlaces.length;
      else showToast("Only the rostrum: this track has no marshal or spectator points");
      cameraState.initialised = false;
      if (player.rec) showReplayView();
    };
    const cycleCamera = () => {
      if (player.rec) {
        switchPlace(1);
        return;
      }
      const list = settingsRef.current.inVr ? VR_CAMERAS : DESKTOP_CAMERAS;
      const index = list.indexOf(settingsRef.current.cameraMode);
      const next = list[(index + 1) % list.length];
      settingsRef.current.cameraMode = next;
      setCameraMode(next);
      cameraState.initialised = false;
    };

    /** The view zoomed in (1) or out (-1) a step, on a monitor: each camera has its own. */
    const zoomSteps: Record<string, number> = { ...loadSimPrefs().zoom };
    const zoomed = { now: 1, view: "" };
    const zoomView = (dir: number) => {
      if (renderer.xr.isPresenting) return;
      const mode = player.rec ? "rostrum" : settingsRef.current.cameraMode;
      zoomSteps[mode] = zoomLimit((zoomSteps[mode] ?? 0) + dir);
      saveSimPrefs({ zoom: zoomSteps });
    };
    const wheelSteps = zoomWheel();
    // (only over the track itself: a wheel over a panel scrolls that; and Ctrl with it is the browser's own zoom)
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || renderer.xr.isPresenting) return;
      event.preventDefault();
      const dir = wheelSteps(event);
      if (dir) zoomView(dir);
    };
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    // Input -------------------------------------------------------------
    const keys = new Set<string>();
    const bound = loadKeys(linePrefs);
    const held = (action: KeyAction) => bound[action].some((key) => key !== "" && keys.has(key));
    const keyNote = (action: KeyAction) => {
      const key = bound[action].find(Boolean);
      return key ? `  (${keyLabel(key)})` : "";
    };
    /** The menu (Esc or the pause key): in the headset its own, or the page's. */
    const togglePause = () => {
      keys.clear();
      if (renderer.xr.isPresenting) {
        if (menu.open) closeMenu();
        else openMenu();
      } else setPauseOpen((open) => !open && !controllersOpenRef.current);
    };
    const run: Partial<Record<KeyAction, () => void>> = {
      reset: () => resetRef.current(),
      camera: () => cycleCamera(),
      marshal: () => marshal(),
      line: () => toggleRacingLine(),
      sound: () => setSoundOn((on) => !on),
      pause: togglePause,
      ready: () => sayReady(),
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      // Keep the designer's own shortcuts from firing while driving.
      event.stopPropagation();
      if (player.rec && !menu.open) {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const jobs: Record<string, () => void> = {
          " ": () => replayRef.current.play(),
          arrowleft: () => replayRef.current.seek(player.t - 5),
          arrowright: () => replayRef.current.seek(player.t + 5),
          arrowup: () => switchPlace(-1),
          arrowdown: () => switchPlace(1),
          f: () => nextCar(1),
          home: () => replayRef.current.seek(0),
          escape: () => (renderer.xr.isPresenting ? togglePause() : replayRef.current.stop()),
        };
        if (zoomKey(key)) {
          event.preventDefault();
          zoomView(zoomKey(key));
          return;
        }
        const job = jobs[key] ?? (bound.camera.includes(key) ? () => switchPlace(1) : bound.sound.includes(key) ? run.sound : undefined);
        if (!job) return;
        event.preventDefault();
        if (!event.repeat || key === "arrowleft" || key === "arrowright") job();
        return;
      }
      if (controllersOpenRef.current) {
        const typing = (event.target as Element | null)?.matches?.("input:not([type=range]), select, textarea");
        if (key === "escape" || (bound.pause.includes(key) && !typing && pauseOpenRef.current)) {
          setControllersOpen(false);
          setSetupOpen(false);
          setLapTimesOpen(false);
          setPauseOpen(false);
        }
        return;
      }
      if (menu.open) {
        event.preventDefault();
        if (!event.repeat || key.startsWith("arrow")) menuKey(key);
        return;
      }
      if (key === "escape") {
        event.preventDefault();
        if (!event.repeat) togglePause();
        return;
      }
      // Watching: up and down are the places to watch from.
      if ((key === "arrowup" || key === "arrowdown") && isWatching()) {
        event.preventDefault();
        if (!event.repeat) switchPlace(key === "arrowup" ? -1 : 1);
        return;
      }
      const action = (Object.keys(bound) as KeyAction[]).find((a) => bound[a].includes(key));
      // (the browser's own shortcuts are left alone)
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!action) {
        if (!zoomKey(key)) return;
        event.preventDefault();
        zoomView(zoomKey(key));
        return;
      }
      event.preventDefault();
      // Along the rostrum (held down, it keeps going).
      if (action === "standLeft" || action === "standRight") {
        stepAlongRef.current(action === "standLeft" ? -1 : 1);
        return;
      }
      if (event.repeat) return;
      keys.add(key);
      run[action]?.();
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
    const standardItems: MenuItem[] = [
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
          if (versus.active && !versus.over) return;
          const next = cycle(Object.keys(SPEED_CLASSES) as SpeedClass[], settingsRef.current.speedClass, dir);
          settingsRef.current.speedClass = next;
          setSpeedClass(next);
        },
      },
      {
        label: "Livery",
        value: () => LIVERIES[liveryFor(settingsRef.current.livery, carOf(settingsRef.current.speedClass))].label,
        change: (dir) => {
          const which = carOf(settingsRef.current.speedClass);
          const next = cycle(liveriesFor(which), liveryFor(settingsRef.current.livery, which), dir);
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
        label: "Volume",
        value: () => `${Math.round(settingsRef.current.volume * 100)}%`,
        change: (dir) => {
          settingsRef.current.volume = Math.min(1, Math.max(0, Math.round(settingsRef.current.volume * 10 + dir) / 10));
          setVolume(settingsRef.current.volume);
        },
      },
      headset
        ? {
            label: "Keep it smooth",
            value: () => (keepSmooth ? "On" : "Off"),
            change: () => {
              keepSmooth = !keepSmooth;
              saveSimPrefs({ vrSmooth: keepSmooth });
            },
          }
        : {
            label: "Anti-aliasing",
            value: () => VR_AA_CHOICES.find(([n]) => n === vrPicture.aa)![1],
            change: (dir) => {
              vrPicture.aa = cycle(VR_AA_CHOICES.map(([n]) => n), vrPicture.aa, dir);
              saveSimPrefs({ vrAa: vrPicture.aa });
            },
          },
      {
        label: "Show frame rate",
        value: () => (rate.on ? "On" : "Off"),
        change: () => {
          rate.on = !rate.on;
          saveSimPrefs({ vrRate: rate.on });
        },
      },
      {
        label: "Resolution  (next time in VR)",
        value: () => `${Math.round(vrPicture.scale * 100)}%`,
        change: (dir) => {
          vrPicture.scale = cycle(VR_SCALES, vrPicture.scale, dir);
          saveSimPrefs({ vrScale: vrPicture.scale });
        },
      },
      ...(headset
        ? [
            {
              label: "Edges of the view",
              value: () => EDGE_CHOICES.find(([n]) => n === vrPicture.edges)![1],
              change: (dir: number) => {
                vrPicture.edges = cycle(EDGE_CHOICES.map(([n]) => n), vrPicture.edges, dir);
                renderer.xr.setFoveation(vrPicture.edges);
                saveSimPrefs({ vrEdges: vrPicture.edges });
              },
            },
          ]
        : []),
      {
        label: "Racing line",
        value: () => (lineState.on ? "On" : "Off"),
        change: () => toggleRacingLine(),
      },
      {
        label: "Ghost car",
        value: () => (ghostState.on ? "On" : "Off"),
        change: () => {
          ghostState.on = !ghostState.on;
          saveSimPrefs({ ghost: ghostState.on });
        },
      },
      {
        label: `Marshal car${keyNote("marshal")}`,
        run: () => {
          marshal();
          closeMenu();
        },
      },
      {
        label: `Reset to start${keyNote("reset")}`,
        run: () => {
          resetRef.current();
          closeMenu();
        },
      },
      ...(timedMinutes || computerRace
        ? [
            {
              label: computerRace ? "Race again" : "Start again",
              run: () => {
                if (!onlineRef.current) practiceRestartRef.current();
                closeMenu();
              },
            },
          ]
        : []),
      {
        label: "Setup Sheet  (leaves VR)",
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
        label: closeLabel,
        run: () => {
          closeMenu();
          exitVrSession();
          onCloseRef.current();
        },
      },
    ];
    let menuItems = standardItems;
    const watchItem: MenuItem = { label: "Watch from", value: () => watchPlaces[watchAt], change: (dir) => switchPlace(dir) };
    const replayItems: MenuItem[] = [
      watchItem,
      {
        label: "Follow",
        value: () => (player.follow < 0 ? "The leader" : (player.rec?.cars[player.follow]?.name ?? "")),
        change: (dir) => nextCar(dir),
      },
      {
        label: "Speed",
        value: () => `${player.speed}×`,
        change: (dir) => replayRef.current.speed(cycle(REPLAY_SPEEDS, player.speed, dir)),
      },
      {
        label: "From the beginning",
        run: () => {
          replayRef.current.seek(0);
          closeMenu();
        },
      },
      {
        label: replayOnOpen ? closeLabel : "Leave the replay",
        run: () => {
          closeMenu();
          if (replayOnOpen) exitVrSession();
          replayRef.current.stop();
        },
      },
    ];
    // Past the replay, as the bar's second button does.
    if (!replayOnOpen || onMainMenu)
      replayItems.push({
        label: replayOnOpen ? "Main menu" : closeLabel,
        run: () => {
          closeMenu();
          exitVrSession();
          (replayOnOpen ? (onMainMenuRef.current ?? onCloseRef.current) : onCloseRef.current)();
        },
      });
    const replayNow: MenuItem = {
      label: "Watch the replay",
      run: () => {
        closeMenu();
        if (!replayRef.current.start()) showToast("Nothing to watch yet: drive a little first");
      },
    };
    /** What a room adds to the menu: saying you're ready, and (the host) racing without whoever isn't. */
    const roomItems = (): MenuItem[] => {
      const room = onlineRef.current;
      if (!room) return [replayNow];
      const items: MenuItem[] = [];
      if (isWatching()) items.push(watchItem);
      if (room.asksReady())
        items.push({
          label: "Ready to race",
          value: () => (room.selfReady ? "Yes" : "No"),
          change: () => void sayReady(),
        });
      if (room.getSnapshot().role === "host") {
        if (room.waitText())
          items.push({
            label: `Race without those not ready  (${room.notReady().length})`,
            run: () => {
              room.leaveOutNotReady();
              closeMenu();
            },
          });
        else if (room.getSnapshot().phase === "lobby" && !room.getSnapshot().event && !room.getSnapshot().waiting)
          items.push({
            label: "Start the race",
            run: () => {
              room.askToStart();
              closeMenu();
            },
          });
      }
      return items;
    };
    const drawMenu = () =>
      vrMenu.draw(
        menuItems.map((item) => ({ label: item.label, value: item.value?.() })),
        menu.index
      );
    function openMenu() {
      menuItems = player.rec
        ? [standardItems[0], ...replayItems, ...standardItems.filter((item) => ["Sound", "Volume", "Anti-aliasing", "Exit VR"].includes(item.label))]
        : [standardItems[0], ...roomItems(), ...standardItems.slice(1)];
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

    // Watching, with a gamepad's d-pad or a VR stick: up and down change where
    // from; in a replay left and right skip 5 seconds and A or the trigger
    // plays and pauses.
    const readWatchControllers = () => {
      const act = (id: string, up: boolean, down: boolean, left: boolean, right: boolean, play: boolean) => {
        if (edge(`${id}-up`, up)) switchPlace(-1);
        if (edge(`${id}-down`, down)) switchPlace(1);
        if (edge(`${id}-left`, left) && player.rec) replayRef.current.seek(player.t - 5);
        if (edge(`${id}-right`, right) && player.rec) replayRef.current.seek(player.t + 5);
        if (edge(`${id}-play`, play) && player.rec) replayRef.current.play();
      };
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad?.connected || pad.mapping !== "standard") continue;
        const on = (i: number) => !!pad.buttons[i]?.pressed;
        act(`watch${pad.index}`, on(12), on(13), on(14), on(15), on(0));
      }
      for (const source of renderer.xr.getSession()?.inputSources ?? []) {
        const pad = source.gamepad;
        if (!pad || source.hand) continue;
        const [x, y] = [pad.axes[2] ?? 0, pad.axes[3] ?? 0];
        act(`watch-${source.handedness}`, y < -0.6, y > 0.6, x < -0.6, x > 0.6, !!pad.buttons[0]?.pressed);
        if (player.rec && edge(`${source.handedness}-b`, !!pad.buttons[5]?.pressed)) {
          if (source.handedness === "left") openMenu();
          else switchPlace(1);
        }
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
      if (isWatching()) readWatchControllers();
      if (player.rec) return { throttle: 0, brake: 0, steer: 0 };
      // Keyboard (steering ramps in like a servo rather than snapping).
      const left = held("left");
      const right = held("right");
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
      addThrottle(held("throttle") ? 1 : 0);
      addBrake(held("brake") ? 1 : 0);

      const mergeSteer = (value: number) => {
        if (Math.abs(value) > Math.abs(steer)) steer = value;
      };

      // USB controllers: transmitter dongles, wheels, pedals, gamepads.
      // These also work while in VR (e.g. a transmitter on a PC streaming
      // to a headset). Ignored while the setup panel is open.
      let usbControllerActive = false;
      // A gamepad's Start opens and closes the menu.
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (pad?.connected && pad.mapping === "standard" && !bindingsRef.current[pad.id] && edge(`pad${pad.index}-start`, !!pad.buttons[9]?.pressed)) {
          if (pauseOpenRef.current || menu.open || !controllersOpenRef.current) togglePause();
        }
      }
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
          if (edge(`pad${pad.index}-ready`, !!pad.buttons[0]?.pressed)) sayReady(false);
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
    const rostrumMiddle = new THREE.Vector3(
      // Leaning over the rail, so the rail doesn't fill the desktop view.
      rostrumPlacementData.x + Math.cos(rostrumPlacementData.facing) * 0.45,
      rostrumHeight + 1.7,
      rostrumPlacementData.y + Math.sin(rostrumPlacementData.facing) * 0.45
    );
    const rostrumEye = rostrumMiddle.clone();
    // Where along the rostrum you stand: metres to the right of the middle,
    // and how far there you've got.
    const stand = { at: 0, now: 0, place: "" };
    const standLimit = Math.max(0, rostrumPlacementData.span / 2 - STAND_END);
    const alongRostrum = new THREE.Vector3(-Math.sin(rostrumPlacementData.facing), 0, Math.cos(rostrumPlacementData.facing));
    const stepAlong = (dir: number) => {
      if (settingsRef.current.cameraMode === "rostrum") stand.at = THREE.MathUtils.clamp(stand.at + dir * STAND_STEP, -standLimit, standLimit);
    };
    stepAlongRef.current = stepAlong;
    // Your place on the rostrum: the middle, or in a room one of your own,
    // with everyone side by side in car order. It's given out again when who's
    // there changes; until then you can move.
    const updateStand = (dt: number) => {
      const snap = onlineRef.current?.getSnapshot();
      const me = onlineRef.current?.selfId ?? "";
      const racing = !!snap && (snap.phase === "countdown" || snap.phase === "racing") && snap.drivers.includes(me);
      const ids = !snap ? [] : racing ? snap.drivers : snap.players.map((p) => p.id);
      const place = `${ids.indexOf(me)} of ${ids.length}`;
      if (place !== stand.place) {
        stand.place = place;
        stand.at = standPlace(ids.indexOf(me), ids.length, standLimit);
      }
      const left = stand.at - stand.now;
      if (left) {
        stand.now = Math.abs(left) <= dt * 3 ? stand.at : stand.now + Math.sign(left) * dt * 3;
        rostrumEye.copy(rostrumMiddle).addScaledVector(alongRostrum, stand.now);
      }
    };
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

    let rateEye = 0;
    const updateCamera = (dt: number) => {
      updateStand(dt);
      const mode: CameraMode = player.rec ? "rostrum" : settingsRef.current.cameraMode;
      // Watching from a marshal or spectator point rather than the rostrum.
      const point = mode === "rostrum" && isWatching() ? pointSpots[watchAt - 1] : undefined;
      const fx = Math.cos(view.heading);
      const fz = Math.sin(view.heading);
      const carPos = new THREE.Vector3(view.x, 0, view.y);

      if (renderer.xr.isPresenting) {
        vrHud.mesh.visible = true;
        vrHud.mesh.scale.setScalar(1);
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
          const turn = point ? Math.atan2(point.x - trackLength / 2, point.y - trackWidth / 2) : -rostrumPlacementData.facing - Math.PI / 2;
          vrOffset.set(vrHome.x, 0, vrHome.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
          // The readout, in front of where you stand (at the rostrum only for a replay).
          vrHud.mesh.position.set(vrHome.x, 0.95, vrHome.z - 0.75);
          vrHud.mesh.rotation.x = -0.45;
          if (point) {
            // On the floor there, facing the middle of the track.
            rig.position.set(point.x - vrOffset.x, eyeLift, point.y - vrOffset.z);
            rig.rotation.set(0, turn, 0);
            return;
          }
          rig.position.set(
            rostrumPlacementData.x + Math.cos(rostrumPlacementData.facing) * VR_EYE_AHEAD - vrOffset.x,
            rostrumHeight + eyeLift,
            rostrumPlacementData.y + Math.sin(rostrumPlacementData.facing) * VR_EYE_AHEAD - vrOffset.z
          );
          rig.position.addScaledVector(alongRostrum, stand.now);
          rig.rotation.set(0, turn, 0);
          // On the rostrum the timing board does the job of the readout, but only the readout has the frame rate.
          vrHud.mesh.visible = !!player.rec || rate.on;
          if (rate.on && !player.rec) {
            // Above the track, small, and still unless you sit down or stand up.
            if (Math.abs(realEye - rateEye) > 0.15) rateEye = realEye;
            vrHud.mesh.position.set(vrHome.x, rateEye + 0.12, vrHome.z - 1);
            vrHud.mesh.rotation.x = 0.12;
            vrHud.mesh.scale.setScalar(0.7);
          }
        }
        return;
      }

      vrHud.mesh.visible = false;
      rig.position.set(0, 0, 0);
      rig.rotation.set(0, 0, 0);
      rig.scale.setScalar(1);
      camera.up.set(0, 1, 0);
      const zoomTo = zoomTimes(zoomSteps[mode] ?? 0);
      zoomed.now = mode === zoomed.view ? THREE.MathUtils.lerp(zoomed.now, zoomTo, smoothFactor(12, dt)) : zoomTo;
      zoomed.view = mode;

      if (mode === "rostrum") {
        tmpLook.copy(carPos);
        if (!cameraState.initialised) {
          cameraState.look.copy(tmpLook);
          cameraState.initialised = true;
        }
        cameraState.look.lerp(tmpLook, smoothFactor(9, dt));
        if (point) camera.position.set(point.x, POINT_EYE, point.y);
        else camera.position.copy(rostrumEye);
        camera.lookAt(cameraState.look);
        // Gentle zoom, like a driver's eyes following the car.
        const distance = camera.position.distanceTo(cameraState.look);
        camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(2.6 / distance)), 28, point ? 72 : 62);
        camera.fov = zoomFov(camera.fov, zoomed.now);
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
        camera.fov = zoomFov(65, zoomed.now);
      } else if (mode === "onboard") {
        camera.position.set(view.x + fx * 0.22, 0.075, view.y + fz * 0.22);
        camera.lookAt(view.x + fx * 2, 0.04, view.y + fz * 2);
        camera.fov = zoomFov(80, zoomed.now);
      } else {
        const aspect = camera.aspect;
        const fov = 50;
        const halfV = THREE.MathUtils.degToRad(fov / 2);
        const needed = Math.max((trackWidth + 1.5) / 2, (trackLength + 1.5) / 2 / aspect) / zoomed.now;
        const x = zoomMiddle(view.x, trackLength, needed * aspect);
        const y = zoomMiddle(view.y, trackWidth, needed);
        camera.position.set(x, needed / Math.tan(halfV), y + 0.001);
        camera.up.set(0, 0, -1);
        camera.lookAt(x, 0, y);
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

    // The laps from here on are logged as a new session: the race, or practice.
    const beginLaps = () => {
      const title = onlineRef.current?.getSnapshot().raceTitle;
      race.logged = race.active;
      const what = race.active
        ? `${title || "Race"} · ${race.minutes > 0 ? `${race.minutes} min` : `${race.laps} laps`}`
        : onlineRef.current
          ? onlineRef.current.practiceOn
            ? `Practice · ${onlineRef.current.getSnapshot().practice!.minutes} min`
            : "Online practice"
          : practice.active && !practice.finished
            ? `Timed practice · ${practice.minutes} min`
            : versus.active && !versus.over
              ? `Race · ${computerRace!.laps} laps`
              : "Open practice";
      lapLog.begin(what, trackName ?? "");
    };
    /** Practice: says the lap just done, if it's wanted (Options, or the Lap times window). */
    const sayLap = (time: number, isBest: boolean) => {
      const prefs = loadSimPrefs();
      const best = prefs.sayBest === true && isBest;
      if ((prefs.sayLaps === true || best) && settingsRef.current.soundOn) voice.lap(`${best ? "Fastest lap, " : ""}${spokenLap(time)}`);
    };

    const startLap = () => {
      gates.begin();
      lapStart = simTime;
      lapValid = true;
      lapClass = settingsRef.current.speedClass;
      if (ghostState.openFor !== lapClass) {
        ghost.open(ghostLayout, lapClass);
        ghostState.openFor = lapClass;
      }
      ghost.beginLap();
    };
    const updateLaps = () => {
      if (!track.startLine) return;
      const home = (race.active && race.finished) || (versus.active && (versus.finished || versus.over));
      if (lapStart !== null && gates.moved(previous, car) && !home) {
        const key = bound.marshal.find(Boolean);
        showToast(`Track cut: this lap won't count. ${key ? keyLabel(key) : "The marshal"} puts you back`);
      }
      const side = lineSide(car.x, car.y);
      if (withinLine(car.x, car.y)) {
        if (previousSide < 0 && side >= 0) {
          if (lapStart === null) startLap();
          else if (gates.ok && gates.done === 0 && !gates.cut && lapValid) {
            // (the marshal put it back just behind the line: the same lap goes on)
          } else if (simTime - lapStart > 2) {
            const time = simTime - lapStart;
            lapValid = lapValid && gates.round();
            const whole = lapValid && lapClass !== "" && !onlineRef.current;
            if (ghostRuns()) ghost.endLap(time, whole);
            if (whole) recordsRef.current?.lap(lapClass, time, setupNameRef.current);
            // (not the slowing-down laps after a race)
            if (!(race.active && race.finished) && !(versus.active && versus.finished && !versus.over)) lapLog.add(time, lapValid, SPEED_CLASSES[settingsRef.current.speedClass].label);
            if (lapValid) {
              const home = versus.active && (versus.finished || versus.over);
              if (!home) laps += 1; // (a race's count stands when it's over)
              lastLap = time;
              const isBest = bestLap === null || time < bestLap;
              if (isBest) bestLap = time;
              soloCross = (performance.now() - (practice.active ? practice.startAt : openedAt)) / 1000;
              const own = recording.cars.findIndex((c) => c.you);
              if (own >= 0 && !home) recorder.lap(recordClock(), own, laps, race.active ? raceClock() : versus.active ? simTime - versus.goAt : soloCross, time, bestLap!);
              if (practice.active && practice.go && !practice.finished && !race.active) {
                practice.lapTimes.push(time);
                const elapsed = (performance.now() - practice.startAt) / 1000;
                if (elapsed >= practice.minutes * 60) {
                  practice.finished = true;
                  setPracticeResult({ laps, total: elapsed, best: bestLap, lapTimes: [...practice.lapTimes] });
                  beginLaps();
                }
              } else if (versus.active && !home) {
                versus.lapTimes.push(time);
                versus.cross = simTime - versus.goAt;
                if (finishesRace(laps, versus.cross, computerRace!.laps, versus.flag)) {
                  versus.finished = true;
                  versus.best = bestLap;
                  if (versus.flag < 0) versus.flag = versus.cross;
                }
              } else if (race.active && !race.finished) {
                race.lastCross = raceClock();
                if (race.minutes > 0 ? race.lastCross >= race.minutes * 60 : laps >= race.laps) {
                  race.finished = true;
                  onlineRef.current?.finish(race.lastCross, laps);
                }
              }
              if (!race.active && (!versus.active || versus.over)) sayLap(time, isBest);
              if (!race.active) onlineRef.current?.practiceLap(time);
            }
            startLap();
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
    type RemoteCar = { model: ReturnType<typeof buildCarModel>; livery: LiveryId; tag: ReturnType<typeof makeNameTag>; lastSeen: number; wheels: [number, number] };
    const remotes = new Map<string, RemoteCar>();
    const remoteStates: CarState[] = [];
    let remotePeople: CarState[] = []; // (those of them that people drive)
    const roomDrivers = new RoomDrivers(track, racingLine, { side: lineSide, within: withinLine });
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
      const lockRatio = Math.min(1.5, Math.abs(steer) / CAR.maxSteer);
      const inner = Math.sign(steer) * lockRatio * CAR.maxSteerInner;
      const outer = Math.sign(steer) * lockRatio * CAR.maxSteerOuter;
      model.frontPivots[0].rotation.y = -(steer > 0 ? inner : outer);
      model.frontPivots[1].rotation.y = -(steer > 0 ? outer : inner);
      for (const spinner of model.spinners) spinner.rotation.z = -wheelSpin;
    };
    const updateRemotes = (wallNow: number) => {
      remoteStates.length = 0;
      remotePeople = [];
      const online = onlineRef.current;
      if (!online) {
        for (const id of [...remotes.keys()]) disposeRemote(id);
        return;
      }
      for (const other of online.remoteCars()) {
        let remote = remotes.get(other.id);
        if (!remote) {
          const model = buildCarModel(renderer, other.livery);
          model.setCar(other.car);
          const tag = makeNameTag(other.name);
          model.root.add(tag.sprite);
          scene.add(model.root);
          remote = { model, livery: other.livery, tag, lastSeen: wallNow, wheels: [0, 0] };
          remotes.set(other.id, remote);
        }
        remote.model.setCar(other.car);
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
        remote.wheels = [p.steer, p.wheelSpin];
        otherCar.vx = p.vx;
        otherCar.vy = p.vy;
        otherCar.yawRate = p.yawRate;
        remoteStates.push(otherCar);
        if (!online.live.has(other.id)) remotePeople.push(otherCar);
      }
      for (const [id, remote] of remotes) {
        if (remote.lastSeen !== wallNow) remote.model.root.visible = false;
        if (wallNow - remote.lastSeen > 10000) disposeRemote(id);
      }
    };

    // The computer's cars --------------------------------------------------
    type ComputerCar = { model: ReturnType<typeof buildCarModel>; tag: ReturnType<typeof makeNameTag>; from: ReturnType<typeof viewPose> };
    const computerCars: ComputerCar[] = [];
    const stepOpponents = (last: boolean) => {
      opponents.forEach((d, i) => {
        // (drawn between where it was before the frame's last step and where that takes it)
        if (last) computerCars[i].from = viewPose(d.car);
        if (d.step(PHYSICS_DT, settingsRef.current.speedClass, track, derivedRef.current)) {
          d.previousSide = lineSide(d.car.x, d.car.y);
          return;
        }
        const side = lineSide(d.car.x, d.car.y);
        if (!d.finished && d.previousSide < 0 && side >= 0 && withinLine(d.car.x, d.car.y)) {
          if (d.lapStart === null) d.lapStart = simTime;
          else if (simTime - d.lapStart > 2) {
            const time = simTime - d.lapStart;
            d.laps += 1;
            d.best = Math.min(d.best ?? Infinity, time);
            d.lapStart = simTime;
            d.cross = simTime - versus.goAt;
            d.finished = finishesRace(d.laps, d.cross, computerRace!.laps, versus.flag);
            if (d.finished && versus.flag < 0) versus.flag = d.cross;
            recorder.lap(simTime, i + 1, d.laps, d.cross, time, d.best);
          }
        }
        d.previousSide = side;
      });
      opponents.forEach((d, i) => {
        collideCars(car, d.car);
        for (let k = i + 1; k < opponents.length; k += 1) collideCars(d.car, opponents[k].car);
      });
    };
    const drawGhost = () => {
      const pose = ghostRuns() && lapStart !== null && ghostState.openFor === settingsRef.current.speedClass ? ghost.poseAt(simTime - lapStart) : null;
      if (pose && !ghostState.model) {
        ghostState.model = buildCarModel(renderer, "silver");
        scene.add(ghostState.model.root);
      }
      const model = ghostState.model;
      if (!model) return;
      model.root.visible = !!pose;
      if (!pose) return;
      if (simTime - ghostState.checked > 0.2 || ghostState.checked === 0) {
        ghostState.checked = simTime;
        model.root.traverse((part) => {
          const mesh = part as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = false;
          for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            if (m.userData.ghost) continue;
            m.userData.ghost = true;
            m.transparent = true;
            m.opacity *= 0.4;
            m.needsUpdate = true;
          }
        });
      }
      model.root.position.set(pose.x, 0, pose.y);
      model.root.rotation.set(0, -pose.heading, 0);
      model.root.translateX(aheadOf(settingsRef.current.speedClass, derivedRef.current));
      poseWheels(model, pose.steer, 0);
    };
    const opponentQuat = new THREE.Quaternion();
    const drawOpponents = (alpha: number) => {
      opponents.forEach((d, i) => {
        const { model, from } = computerCars[i];
        const to = viewPose(d.car);
        opponentQuat.set(...to.quat);
        // (back on the line: straight there)
        if (Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) > 0.1) {
          model.root.position.set(to.x, to.y, to.z);
          model.root.quaternion.copy(opponentQuat);
        } else {
          model.root.position.set(from.x + (to.x - from.x) * alpha, from.y + (to.y - from.y) * alpha, from.z + (to.z - from.z) * alpha);
          model.root.quaternion.set(...from.quat).slerp(opponentQuat, alpha);
        }
        model.root.translateX(aheadOf(settingsRef.current.speedClass, derivedRef.current));
        poseWheels(model, d.car.steer, d.car.wheelSpin);
        model.setTravel(d.car.travel);
      });
    };
    /** How far round a car is: laps, plus the way round this one (on the grid behind the line, just short of it). */
    const progress = (c: CarState, done: number, started: boolean, around = -1) => {
      const n = racingLine!.points.length;
      const part = nearestOnLine(racingLine!, c.x, c.y, around) / n;
      return done + (!started && part > 0.5 ? part - 1 : part);
    };
    /** You and the computer's cars, in race order. */
    const versusCars = () => {
      const you = { id: "1", car: 1, name: "You", you: true, laps, cross: versus.cross, best: versus.finished || versus.over ? versus.best : bestLap, finished: versus.finished };
      const cars = [
        { ...you, at: racePlace(laps, versus.cross, versus.finished || versus.over, progress(car, laps, lapStart !== null)) },
        ...opponents.map((d, i) => ({
          id: String(i + 2),
          car: i + 2,
          name: d.name,
          you: false,
          laps: d.laps,
          cross: d.cross,
          best: d.best,
          finished: d.finished,
          at: racePlace(d.laps, d.cross, d.finished, progress(d.car, d.laps, d.lapStart !== null, d.index)),
        })),
      ];
      return cars.sort((a, b) => b.at - a.at);
    };
    /** Cars still to finish, and the seconds they have. */
    const stillRacing = () => opponents.filter((d) => !d.finished).length + (versus.finished ? 0 : 1);
    const versusLeft = () => versus.flag + END_WINDOW - (simTime - versus.goAt);
    /** It's over when the last car has finished, or its time is up. */
    const checkVersus = () => {
      if (versus.go && !versus.over && versus.flag >= 0 && (stillRacing() === 0 || versusLeft() <= 0)) finishVersus();
    };
    const finishVersus = () => {
      if (!versus.finished) versus.best = bestLap;
      versus.endedAt = simTime - versus.goAt;
      const rows = versusCars().map((c) => ({ ...c, time: c.finished ? c.cross : 0 }));
      versus.over = true;
      versus.order = rows.filter((r) => r.laps > 0).map((r) => r.car);
      setRacingComputer(false);
      setRaceResult({ rows, best: versus.best, lapTimes: [...versus.lapTimes] });
      lapLog.finish(rows.map((r) => ({ name: r.name, laps: r.laps, time: r.time, best: r.best ?? 0, you: r.you })));
      beginLaps();
    };
    const endVersus = () => {
      versus.active = false;
      versus.finished = false;
      versus.over = false;
      opponents = [];
      for (const { model, tag } of computerCars.splice(0)) {
        scene.remove(model.root);
        model.dispose();
        tag.dispose();
      }
      setRacingComputer(false);
      setRaceResult(null);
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
        if (room && room.computers().length > 0 && !roomDrivers.begin(room, startSpots(Math.max(room.gridSize, 1), rolling), startAtLocal, performance.now()))
          toastRef.current("The computer drivers can't find their way round this track");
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
        gates.begin();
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
        race.ownStart = race.releaseAt;
        race.ahead = spots.ahead(slot);
        beginLaps();
        cameraState.initialised = false;
        keys.clear();
        setOnlineOpen(false);
        closeMenu();
      },
      lobby: () => {
        if (race.active && race.watching) resetCar();
        race.active = false;
        race.watching = false;
        voice.quiet();
        if (race.logged) beginLaps();
      },
      // The host starts a timed practice: everyone to the start, lap times afresh.
      practice: (slot, count) => {
        const pose = startSpots(Math.max(count, slot + 1), false).poses[Math.max(0, slot)];
        practice.active = false;
        car = createCarState(pose.x, pose.y, pose.heading);
        trail.length = 0;
        laps = 0;
        gates.begin();
        lapStart = null;
        lapValid = true;
        lastLap = null;
        bestLap = null;
        if (track.startLine) previousSide = lineSide(car.x, car.y);
        beginLaps();
        const minutes = onlineRef.current?.getSnapshot().practice?.minutes ?? 0;
        voice.play([{ say: `Practice has started. ${minutes} minutes`, now: false }], settingsRef.current.soundOn);
        cameraState.initialised = false;
        keys.clear();
        setOnlineOpen(false);
        closeMenu();
      },
    };

    // Timed practice: held on the grid for 30 seconds, then the clock runs.
    let practiceNo = 0;
    const startPractice = () => {
      if (!practice.minutes || !track.startLine) return;
      const pose = gridPose(0);
      car = createCarState(pose.x, pose.y, pose.heading);
      trail.length = 0;
      laps = 0;
      gates.begin();
      lapStart = null;
      lapValid = true;
      lastLap = null;
      bestLap = null;
      soloCross = -1;
      practiceNo += 1;
      previousSide = lineSide(car.x, car.y);
      Object.assign(practice, { active: true, startAt: performance.now() + PRACTICE_HOLD_MS, go: false, timeUp: false, finished: false, lapTimes: [] });
      cameraState.initialised = false;
      keys.clear();
      setPracticeResult(null);
      beginLaps();
    };
    // A race against the computer: held on the grid for 30 seconds and then a
    // final's random pause, the player at the back.
    const startVersus = () => {
      if (!computerRace) return;
      if (!racingLine) {
        showToast(track.startLine ? "The computer's cars can't find their way round this track: open practice instead" : "No race: this track has no start line");
        return;
      }
      const count = Math.min(MOST_OPPONENTS, Math.max(1, computerRace.opponents));
      const spots = startSpots(count + 1, false);
      opponents = createOpponents(racingLine, computerRace.skill, settingsRef.current.speedClass, derivedRef.current, spots.poses.slice(0, count));
      opponents.forEach((d, i) => {
        d.previousSide = lineSide(d.car.x, d.car.y);
        if (!computerCars[i]) {
          const model = buildCarModel(renderer, d.livery);
          model.setCar(carOf(settingsRef.current.speedClass));
          const tag = makeNameTag(d.name);
          model.root.add(tag.sprite);
          scene.add(model.root);
          computerCars[i] = { model, tag, from: viewPose(d.car) };
        }
        computerCars[i].from = viewPose(d.car);
      });
      const pose = spots.poses[count];
      car = createCarState(pose.x, pose.y, pose.heading);
      trail.length = 0;
      laps = 0;
      gates.begin();
      lapStart = null;
      lapValid = true;
      lastLap = null;
      bestLap = null;
      previousSide = lineSide(car.x, car.y);
      practiceNo += 1;
      const countTo = performance.now() + PRACTICE_HOLD_MS;
      const [least, most] = FINAL_PAUSE_MS;
      Object.assign(versus, {
        active: true,
        no: practiceNo,
        countTo,
        startAt: countTo - FINAL_BEEPS_END_MS + least + Math.random() * (most - least),
        go: false,
        ahead: spots.poses.map((_, slot) => spots.ahead(slot)),
        finished: false,
        over: false,
        flag: -1,
        cross: -1,
        lapTimes: [],
        order: [],
      });
      cameraState.initialised = false;
      keys.clear();
      setRacingComputer(true);
      setRaceResult(null);
      beginLaps();
    };
    practiceRestartRef.current = computerRace ? startVersus : startPractice;
    beginLaps();
    practiceRestartRef.current();
    let wasOnline = false;
    let wasPractice = false; // a room's timed practice
    let wasWaiting = false;

    const clockText = (seconds: number) => {
      const s = Math.max(0, Math.ceil(seconds));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    /** "starts in 0:12", then (a final's random pause) "stand by". */
    const untilStart = (online: OnlineRace, at: number) =>
      at < online.countTo ? `starts in ${clockText((online.countTo - at) / 1000)}` : "· stand by";

    /** m:ss for a clock going up. */
    const elapsedText = (seconds: number) => {
      const s = Math.max(0, Math.floor(seconds));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    const leftText = (seconds: number) => (seconds > 0 ? `${clockText(seconds)} left` : "Finish this lap");

    // What the page's display shows (RaceHud.tsx).
    const hudState = (at: number): HudState => {
      const out = liveHud(at);
      if (isWatching()) out.camera = settingsRef.current.cameraMode === "rostrum" ? watchPlaces[watchAt] : CAMERA_LABELS[settingsRef.current.cameraMode];
      return out;
    };
    const liveHud = (at: number): HudState => {
      const online = onlineRef.current;
      const out: HudState = {
        what: "Open practice",
        time: "",
        note: "",
        driving: true,
        laps,
        total: null,
        lap: formatTime(lapStart === null ? null : simTime - lapStart),
        last: formatTime(lastLap),
        best: formatTime(bestLap),
        valid: lapValid && !gates.cut,
        speedKmh: Math.abs(car.forwardSpeed) * 3.6,
        speedClass: SPEED_CLASSES[settingsRef.current.speedClass].label.replace("21.5T/17.5T", motorRef.current).replace("Open", motorRef.current),
        places: [],
      };
      if (!online && versus.active) {
        out.total = computerRace!.laps;
        out.what = `Race · ${computerRace!.laps} laps`;
        if (!versus.go) {
          out.time = clockText((versus.countTo - at) / 1000);
          out.note = at < versus.countTo ? "to the start" : "Stand by";
        } else {
          out.time = elapsedText(versus.over ? versus.endedAt : simTime - versus.goAt);
          if (versus.over) out.note = "Finished";
          else if (versus.flag >= 0) out.note = endNote(versus.finished, stillRacing(), versusLeft());
        }
        out.places = versusCars();
        return out;
      }
      if (!online) {
        const since = (at - (practice.active ? practice.startAt : openedAt)) / 1000;
        out.time = since < 0 ? clockText(-since) : elapsedText(practice.finished ? soloClock : since);
        if (practice.active) {
          out.what = `Timed practice · ${practice.minutes} min`;
          out.note = since < 0 ? "to the start" : practice.finished ? "Finished" : leftText(practice.minutes * 60 - since);
        }
        return out;
      }
      const snap = online.getSnapshot();
      if (race.active) {
        out.driving = !race.watching;
        out.total = race.minutes > 0 ? null : race.laps;
        out.what = `${snap.raceTitle || "Race"} · ${race.minutes > 0 ? `${race.minutes} min` : `${race.laps} laps`}`;
        if (at < race.startAt) {
          out.time = clockText((online.countTo - at) / 1000);
          out.note = at < online.countTo ? "to the start" : "Stand by";
        } else {
          const clock = race.watching ? (at - race.startAt) / 1000 : Math.max(0, raceClock());
          out.time = elapsedText(clock);
          const left = online.endLeft();
          if (left >= 0) out.note = race.watching ? `${online.stillRacing()} to come · ${clockText(left)}` : endNote(race.finished, online.stillRacing(), left);
          else if (race.finished && !race.watching) out.note = "Finished";
          else if (race.rolling && !race.watching && at < race.releaseAt) out.note = "Wait to be called";
          else if (race.minutes > 0) out.note = leftText(race.minutes * 60 - clock);
        }
        if (race.watching) out.note = `Watching${out.note ? ` · ${out.note}` : ""}`;
      } else {
        out.driving = !sidelined;
        const due = online.nextDue();
        const left = online.nextLeft();
        out.what = `Room ${snap.code}`;
        out.note = sidelined ? "Watching" : "Practice";
        const session = snap.phase === "lobby" ? snap.practice : null;
        if (session) {
          out.what = `Practice · ${session.minutes} min`;
          if (session.over) out.note = "Practice is over";
          else {
            out.time = clockText(online.practiceLeft());
            out.note = "left";
          }
          out.placesBy = "Best";
          out.places = session.rows.map((r) => ({ id: r.id, car: online.carNumber(r.id), name: r.name, laps: r.best.toFixed(2), finished: false, you: r.id === online.selfId }));
        }
        // (while a practice runs, nobody's asked until the host wants the race)
        if ((online.sortedPlayers().length > 1 && (!online.practiceOn || snap.waiting)) || snap.event) {
          const due = online.dueDrivers();
          out.ready = (snap.phase === "lobby" && (!session || snap.waiting)) || snap.event
            ? snap.players.filter((p) => due.includes(p.id)).map((p) => ({ id: p.id, name: p.name, ready: p.ready ?? null, you: p.id === online.selfId }))
            : [];
          const key = bound.ready.find(Boolean);
          const wait = online.waitText();
          if (online.asksReady() && !online.selfReady) out.prompt = `${wait ? "Everyone's waiting: p" : "P"}ress ${key ? keyLabel(key) : "I'm ready"} when you're ready`;
          else if (wait) out.prompt = `On hold: ${wait}.${snap.role === "host" ? ` Open the room to race without ${online.notReady().length === 1 ? "them" : "some of them"}.` : ""}`;
        }
        if (due && left !== null) {
          out.what = `Next: ${raceTitle(due)}`;
          out.time = clockText(left);
          if (snap.nextHeld >= 0) out.note += " · on hold";
        }
      }
      if (snap.phase !== "lobby")
        out.places = snap.standings.map((r) => ({ id: r.id, car: online.carNumber(r.id), name: r.name, laps: r.laps, finished: r.finished, you: r.self }));
      return out;
    };

    // Race control's voice and beeps: an online event's races, and timed practice.
    const announce = (at: number) => {
      const online = onlineRef.current;
      let now: Announcement | null = null;
      if (online) now = online.announcement();
      else if (versus.active) {
        const id = `solo${versus.no}`;
        now = {
          id,
          name: "the race",
          kind: "final",
          gap: PRACTICE_HOLD_MS / 1000,
          left: versus.go ? null : (versus.countTo - at) / 1000,
          since: versus.go ? simTime - versus.goAt : null,
          minutes: 0,
          order: [],
          standings: [],
          finished: [...(versus.finished ? [1] : []), ...opponents.flatMap((d, i) => (d.finished ? [i + 2] : []))],
          over: versus.over ? { id, order: versus.order } : null,
        };
      } else if (practice.active) {
        const since = (at - practice.startAt) / 1000;
        now = {
          id: `solo${practiceNo}`,
          name: "timed practice",
          kind: "solo",
          gap: PRACTICE_HOLD_MS / 1000,
          left: since < 0 ? -since : null,
          since: since < 0 || practice.finished ? null : since,
          minutes: practice.minutes,
          order: [1],
          standings: [1],
          finished: [],
          over: null,
        };
      }
      if (now) voice.play(announcer.tick(now), settingsRef.current.soundOn);
      online?.announcing(voice.busy());
    };

    // Recording the session, for its replay ------------------------------
    /** The recording's clock: in a room the room's (it never stops), on your own the car's. */
    const recordClock = () => (onlineRef.current ? performance.now() / 1000 : simTime);
    const store = (replay: Replay | null) => {
      if (!replay) return;
      setLastReplay(replay);
      saveReplay(replay)
        .then(() => (keptIds.current.has(replay.id) ? keepReplay(replay.id, true) : undefined))
        .catch((error) => console.warn("Couldn't save the replay", error));
    };
    /** The others' laps, as the room has them (the race is closed as the last car finishes: its last lap is in the results). */
    const othersLaps = (clock: number) => {
      for (const r of onlineRef.current!.getSnapshot().standings) {
        const i = recording.cars.findIndex((c) => c.id === r.id);
        if (i < 0 || recording.cars[i].you) continue;
        const { laps } = r;
        const cross = r.finished && r.time !== null && recording.over > 0 ? r.time : r.cross;
        if (laps <= recording.laps[i]) continue;
        const time = laps === recording.laps[i] + 1 && recording.laps[i] > 0 ? cross - recording.cross[i] : -1;
        recording.laps[i] = laps;
        recording.cross[i] = cross;
        recorder.lap(clock, i, laps, cross, time, time > 0 && (r.best <= 0 || time < r.best) ? time : r.best);
      }
    };
    const record = (wallNow: number, alpha: number) => {
      const online = onlineRef.current;
      const room = online?.getSnapshot();
      const key = online
        ? race.active
          ? `race ${race.startAt}`
          : ""
        : versus.active && !versus.over
          ? `versus ${versus.no}`
          : practice.active && !practice.finished
            ? `timed ${practiceNo}`
            : "open";
      // (the cars are drawn up to a step behind)
      const clock = online ? wallNow / 1000 : simTime + (alpha - 1) * PHYSICS_DT;
      const startAt = online ? race.startAt : versus.active ? versus.startAt : practice.startAt;
      if (key !== recording.key) {
        if (recorder.on && recording.key.startsWith("race") && room?.phase === "results") othersLaps(clock);
        if (recorder.on) store(recorder.finish());
        if (key && key !== "open" && startAt - wallNow > REPLAY_LEAD * 1000) return;
        recording.key = key;
        if (!key) return;
        const me: ReplayCar = { id: "1", car: 1, name: "You", livery: settingsRef.current.livery, you: true };
        recording.cars = online
          ? (room!.drivers.length ? room!.drivers : room!.players.map((p) => p.id)).flatMap((id) => {
              const p = room!.players.find((one) => one.id === id);
              return p ? [{ id, car: online.carNumber(id), name: p.name, livery: p.livery, you: id === online.selfId }] : [];
            })
          : versus.active && !versus.over
            ? [me, ...opponents.map((d, i) => ({ id: String(i + 2), car: i + 2, name: d.name, livery: d.livery, you: false }))]
            : [me];
        recording.laps = recording.cars.map(() => 0);
        recording.cross = recording.cars.map(() => 0);
        recording.over = online && race.minutes <= 0 ? race.laps : 0;
        if (!recording.cars.length) return;
        recorder.begin(
          {
            what: online
              ? room!.raceTitle || "Race"
              : key === "open"
                ? "Open practice"
                : key.startsWith("versus")
                  ? `Race · ${computerRace!.laps} laps`
                  : `Timed practice · ${practice.minutes} min`,
            track: roomTrack(),
            speedClass: settingsRef.current.speedClass,
            minutes: online ? race.minutes : key.startsWith("timed") ? practice.minutes : 0,
            laps: online ? (race.minutes > 0 ? 0 : race.laps) : key.startsWith("versus") ? computerRace!.laps : 0,
            cars: recording.cars,
          },
          key === "open" ? REPLAY_LONGEST : 0
        );
        recorder.setStart(clock);
      }
      if (!recorder.on) return;
      if (key !== "open" && wallNow < startAt) recorder.setStart(clock + (startAt - wallNow) / 1000);
      const poses: number[] = [];
      recording.cars.forEach((c, i) => {
        const model = c.you ? carModel : online ? remotes.get(c.id)?.model : computerCars[i - 1]?.model;
        if (!model) {
          poses.push(0, 0, 0, 0, 0, 0, 1, 0, 0, 0);
          return;
        }
        const [p, q] = [model.root.position, model.root.quaternion];
        const own = c.you ? car : online ? null : opponents[i - 1]?.car;
        const [steer, spin] = own ? [own.steer, own.wheelSpin] : (remotes.get(c.id)?.wheels ?? [0, 0]);
        poses.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w, steer, spin, model.root.visible ? 1 : 0);
      });
      recorder.sample(clock, poses);
      if (online) othersLaps(clock);
    };

    // Playing one back ---------------------------------------------------
    /** The car the cameras follow: the one chosen, or whoever leads. */
    const followed = () => (player.follow >= 0 ? player.follow : replayPlaces(player.rec!, player.t)[0].index);
    const nextCar = (dir: number) => {
      const choices = (player.rec?.cars.length ?? 0) + 1; // (and the leader, -1)
      replayRef.current.follow(((player.follow + 1 + dir + choices) % choices) - 1);
    };
    const showReplayView = () => {
      const r = player.rec!;
      setReplayView({
        id: r.id,
        t: player.t,
        seconds: r.seconds,
        playing: player.playing,
        speed: player.speed,
        follow: player.follow,
        cars: r.cars,
        place: watchAt,
        places: watchPlaces,
      });
    };
    const clearReplay = () => {
      for (const model of player.cars.splice(0)) {
        scene.remove(model.root);
        model.dispose();
      }
      for (const tag of player.tags.splice(0)) tag.dispose();
      player.rec = null;
    };
    replayRef.current = {
      start: (replay) => {
        const now = replay ? null : recorder.soFar();
        const rec = replay ?? now ?? lastReplayRef.current;
        if (!rec || onlineRef.current) return false;
        if (now) store(now); // (it goes on being recorded after)
        clearReplay();
        voice.quiet();
        player.rec = rec;
        player.t = 0;
        player.playing = true;
        player.speed = 1;
        player.follow = rec.cars.findIndex((c) => c.you);
        watchAt = 0;
        for (const c of rec.cars) {
          const model = buildCarModel(renderer, c.livery in LIVERIES ? (c.livery as LiveryId) : "blaze");
          model.setCar(carOf(rec.speedClass));
          scene.add(model.root);
          player.cars.push(model);
          if (rec.cars.length > 1) {
            const tag = makeNameTag(c.name);
            model.root.add(tag.sprite);
            player.tags.push(tag);
          }
        }
        keys.clear();
        cameraState.initialised = false;
        setReplayKept(keptIds.current.has(rec.id) || (rec === replayOnOpen?.replay && replayOnOpen.kept));
        showReplayView();
        return true;
      },
      stop: () => {
        if (replayOnOpen) {
          onCloseRef.current();
          return;
        }
        clearReplay();
        keys.clear();
        cameraState.initialised = false;
        setReplayView(null);
      },
      play: () => {
        if (!player.rec) return;
        if (player.t >= player.rec.seconds) {
          player.t = 0;
          player.playing = true;
        } else player.playing = !player.playing;
        showReplayView();
      },
      seek: (t) => {
        if (!player.rec) return;
        player.t = Math.min(player.rec.seconds, Math.max(0, t));
        cameraState.initialised = false;
        showReplayView();
      },
      speed: (speed) => {
        player.speed = speed;
        if (player.rec) showReplayView();
      },
      follow: (index) => {
        player.follow = index;
        cameraState.initialised = false;
        if (player.rec) showReplayView();
      },
      place: (index) => {
        watchAt = index;
        cameraState.initialised = false;
        if (player.rec) showReplayView();
      },
    };
    const replayAt: number[] = [];
    const nose = new THREE.Vector3();
    const playReplay = (dt: number) => {
      const rec = player.rec!;
      if (player.playing && !menu.open) {
        player.t += dt * player.speed;
        if (player.t >= rec.seconds) {
          player.t = rec.seconds;
          player.playing = false;
        }
      }
      for (const { model } of computerCars) model.root.visible = false;
      if (ghostState.model) ghostState.model.root.visible = false;
      player.cars.forEach((model, i) => {
        replayPose(rec, i, player.t, replayAt);
        model.root.position.set(replayAt[0], replayAt[1], replayAt[2]);
        model.root.quaternion.set(replayAt[3], replayAt[4], replayAt[5], replayAt[6]);
        model.root.visible = replayAt[9] > 0.5;
        poseWheels(model, replayAt[7], replayAt[8]);
      });
      // The cameras follow the car watched.
      const model = player.cars[followed()];
      nose.set(1, 0, 0).applyQuaternion(model.root.quaternion);
      view.x = model.root.position.x;
      view.y = model.root.position.z;
      view.heading = Math.atan2(nose.z, nose.x);
    };
    const replayHud = (rec: Replay): HudState => {
      const places = replayPlaces(rec, player.t);
      const index = followed();
      const p = places.find((one) => one.index === index)!;
      // The session's clock: counting down to the start, then up.
      const since = player.t - rec.start;
      return {
        what: `Replay · ${rec.what}`,
        time: since < 0 ? clockText(-since) : elapsedText(since),
        note: player.t >= rec.seconds ? "The end" : !player.playing ? "Paused" : player.speed !== 1 ? `${player.speed}× speed` : since < 0 ? "to the start" : "",
        driving: true,
        laps: p.laps,
        total: rec.laps || null,
        lap: formatTime(p.finished || p.lapFrom < 0 ? null : player.t - p.lapFrom),
        last: formatTime(p.last > 0 ? p.last : null),
        best: formatTime(p.best > 0 ? p.best : null),
        valid: true,
        speedKmh: replaySpeed(rec, index, player.t) * 3.6,
        speedClass: SPEED_CLASSES[rec.speedClass as SpeedClass]?.label ?? "",
        places:
          rec.cars.length > 1
            ? places.map((one) => {
                const c = rec.cars[one.index];
                return { id: c.id, car: c.car, name: c.name, laps: one.laps, finished: one.finished, you: one.index === index };
              })
            : [],
        camera: watchPlaces[watchAt],
      };
    };
    const replayBoard = (rec: Replay): BoardState => {
      const places = replayPlaces(rec, player.t);
      const since = player.t - rec.start;
      return {
        timer: since < 0 ? Math.ceil(-since) : since,
        number: 0,
        round: 0,
        laps: places[0].laps,
        title: trackName?.trim() ?? "",
        caption: `Replay · ${rec.what}`,
        rows: boardRows(
          places.map((p) => ({ id: rec.cars[p.index].id, car: rec.cars[p.index].car, name: rec.cars[p.index].name, laps: p.laps, cross: p.cross, best: p.best })),
          rec.minutes * 60
        ),
      };
    };
    if (replayOnOpen) replayRef.current.start(replayOnOpen.replay);

    // What the boards show when driving alone: we're car 1.
    const soloBoard = (at: number): BoardState => {
      if (versus.active) {
        const cars = versusCars();
        return {
          timer: versus.over ? versus.endedAt : versus.go ? simTime - versus.goAt : Math.max(0, Math.ceil((versus.countTo - at) / 1000)),
          number: 0,
          round: 0,
          laps: Math.max(...cars.map((c) => c.laps)),
          title: trackName?.trim() ?? "",
          caption: `Race · ${computerRace!.laps} laps`,
          rows: boardRows(cars.map((c) => ({ ...c, best: c.best ?? -1 })), 0),
        };
      }
      const since = (at - (practice.active ? practice.startAt : openedAt)) / 1000;
      if (!practice.finished) soloClock = since < 0 ? Math.ceil(-since) : since;
      return {
        timer: soloClock,
        number: 0,
        round: 0,
        laps,
        title: trackName?.trim() ?? "",
        caption: practice.active ? `Timed practice · ${practice.minutes} min` : "Open practice",
        rows: boardRows([{ id: "1", car: 1, name: "You", laps, cross: laps > 0 ? soloCross : -1, best: bestLap ?? -1 }], practice.active ? practice.minutes * 60 : 0),
      };
    };

    // Development-only hook for inspecting the scene from the browser console.
    const debug = { freeCamera: false };
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __rcSim?: unknown }).__rcSim = { debug, camera, scene, renderer, THREE, carModel, getCar: () => car, derived: derivedRef, openMenu, vrMenu, marshal, gates, laps: () => ({ laps, lapStart, lapValid, lastLap, bestLap }), boards, versus, ghost, ghostState, lapClass: () => lapClass, getOpponents: () => opponents, attachOnline: startOnline, OnlineRace, replay: replayRef, recorder, player, watch: () => watchPlaces[watchAt] };
    }

    // Main loop ---------------------------------------------------------
    let lastTime: number | null = null;
    let lastWall = 0;
    let hudTimer = 0;
    let vrHudTimer = 0;
    let lastThrottle = 0;
    let wasPresenting = false;
    const tmpWheelYaw = { value: 0 };

    /** What the headset is being given, for the panel: each eye's picture, and the size that matches its screen. */
    const pictureSize = () => {
      const session = renderer.xr.getSession();
      const layer = session?.renderState.baseLayer;
      if (!session || !layer) return "";
      const native = XRWebGLLayer.getNativeFramebufferScaleFactor?.(session);
      return `${Math.round(layer.framebufferWidth / 2)} × ${layer.framebufferHeight} an eye${native ? `  screen ${Math.round(native * 100)}%` : ""}${session.frameRate ? `  aim ${Math.round(session.frameRate)}` : ""}`;
    };
    /** The part of its width really being drawn, in % (the headset may not do as `keeper` asks). */
    const pictureDrawn = () => {
      const layer = renderer.xr.getSession()?.renderState.baseLayer;
      const eye = renderer.xr.getCamera().cameras[0]?.viewport;
      return layer && eye ? Math.round((eye.z / (layer.framebufferWidth / 2)) * 100) : 100;
    };
    let reportedError = false;
    const frame = (time: number) => {
      const xrRate = headset && renderer.xr.isPresenting ? renderer.xr.getSession()?.frameRate : undefined;
      const now = headset && renderer.xr.isPresenting ? screenTime(time / 1000, xrRate) : time / 1000;
      // (the 30 seconds count from when the sim is first seen)
      if (lastTime === null && practice.active) practice.startAt = performance.now() + PRACTICE_HOLD_MS;
      if (lastTime === null && versus.active) {
        const late = performance.now() + PRACTICE_HOLD_MS - versus.countTo;
        versus.countTo += late;
        versus.startAt += late;
      }
      const dt = lastTime === null ? 1 / 60 : Math.min(0.05, Math.max(0, now - lastTime));
      lastTime = now;

      if (renderer.xr.isPresenting !== wasPresenting) {
        wasPresenting = renderer.xr.isPresenting;
        keeper.reset();
        if (wasPresenting) watchVrHome();
        else vrAntialias.free();
        cameraState.initialised = false;
        // VR renders everything twice at a high frame rate: use a lighter shadow map.
        const size = wasPresenting || lowPower ? 2048 : 4096;
        if (overhead.shadow.mapSize.x !== size) {
          overhead.shadow.mapSize.set(size, size);
          overhead.shadow.map?.dispose();
          overhead.shadow.map = null;
        }
      }
      if (renderer.xr.isPresenting) {
        xrFramesRef.current += 1;
        rate.frames += 1;
        if (headset) keeper.frame(time / 1000, frameWork, xrRate, keepSmooth, renderer);
        if (now - rate.since >= 1) {
          rate.shown = Math.round(rate.frames / (now - rate.since));
          rate.frames = 0;
          rate.since = now;
        }
      }

      const wallNow = performance.now();
      const online = onlineRef.current;
      online?.tick(time);
      if (race.active) {
        const phase = online?.getSnapshot().phase;
        if (phase !== "countdown" && phase !== "racing") {
          race.active = false;
          if (race.watching) resetCar(); // (it was on the leader)
          else if (phase === "results")
            lapLog.finish((online?.getSnapshot().standings ?? []).map((r) => ({ name: r.name, laps: r.laps, time: r.time ?? 0, best: Math.max(0, r.best), you: r.self })));
          if (race.logged) beginLaps();
        }
      }
      if (!!online !== wasOnline) {
        wasOnline = !!online;
        if (online && versus.active) endVersus(); // a room is everyone's: the computer's cars go
        if (!race.active) beginLaps();
      }
      // Nobody should miss that the race is being held up, headset on or not.
      const practising = !!online?.practiceOn;
      if (practising !== wasPractice) {
        wasPractice = practising;
        if (!practising && online?.getSnapshot().practice) voice.play([{ say: "Practice is over", now: false }], settingsRef.current.soundOn);
      }
      const waiting = !!online && online.waitText() !== "";
      if (waiting !== wasWaiting) {
        wasWaiting = waiting;
        if (waiting) {
          const count = online!.notReady().length;
          voice.play([{ say: `The start is on hold. ${count} driver${count === 1 ? " is" : "s are"} not ready`, now: false }], settingsRef.current.soundOn);
        }
      }
      const outNow = !!online && !race.active && !online.canDrive();
      if (outNow !== sidelined) {
        sidelined = outNow;
        if (!sidelined && !race.active) resetCar(); // on the track again
        cameraState.initialised = false;
      }
      // On your own, everything waits while a window or the VR menu is open (or
      // the page is hidden, when nothing is drawn): the clocks move on with it.
      const away = wallNow - (lastWall || wallNow);
      if (player.rec && online) replayRef.current.stop();
      const paused = !online && (!!player.rec || menu.open || (controllersOpenRef.current && !renderer.xr.isPresenting));
      if (paused || (!online && away > 1000)) {
        versus.countTo += away;
        versus.startAt += away;
        practice.startAt += away;
        openedAt += away;
      }
      lastWall = wallNow;
      if (versus.active && !versus.go && wallNow >= versus.startAt) {
        versus.go = true;
        versus.goAt = simTime;
        // From a grid past the line the clock runs from the start signal.
        opponents.forEach((d, i) => {
          if (versus.ahead[i]) d.lapStart = simTime;
        });
        if (versus.ahead[opponents.length]) {
          gates.beginAt(car);
          lapStart = simTime;
          lapClass = "";
        }
      }
      // Held on the grid until the lights go out (a race, or timed practice).
      const holding =
        (race.active && (wallNow < race.startAt || (race.rolling && !race.watching && wallNow < race.releaseAt))) ||
        (versus.active && !versus.go) ||
        (practice.active && !race.active && wallNow < practice.startAt);
      if (practice.active && !practice.go && wallNow >= practice.startAt) practice.go = true;
      if (practice.active && practice.go && !practice.timeUp && wallNow - practice.startAt >= practice.minutes * 60000) {
        practice.timeUp = true;
      }
      if (race.active && wallNow >= race.startAt && !race.go) {
        race.go = true;
        online?.markRacing();
        // From a grid past the line the clock runs from the start signal.
        if (race.ahead && !race.watching) {
          gates.beginAt(car);
          lapStart = simTime;
          lapClass = "";
        }
      }
      const runFrom = race.rolling ? race.ownStart : race.startAt;
      // The winner's home: the race ends at our next crossing (or did, before word of it came).
      if (race.active && online && race.minutes === 0 && !race.finished && online.flagAt >= 0 && race.lastCross > online.flagAt) {
        race.finished = true;
        online.finish(race.lastCross, laps);
      }
      if (race.active && race.minutes > 0 && !race.timeUp && runFrom >= 0 && wallNow - runFrom >= race.minutes * 60000) {
        race.timeUp = true;
      }
      voice.setVolume(settingsRef.current.volume);
      if ((!paused || versus.over) && !player.rec) announce(wallNow);
      const watching = (race.active && race.watching) || sidelined;
      if (watching && online) {
        // Our (hidden, parked) car sits on the leader, so the cameras follow them.
        const cars = online.remoteCars();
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
      carModel.root.visible = !watching && !player.rec;
      if (online) roomDrivers.step(dt, wallNow, watching ? remotePeople : [...remotePeople, car]);
      else roomDrivers.stop();
      updateRemotes(wallNow);
      const colliders = track.circles;

      const rawInput = readInput(dt);
      const steerIn = expo(rawInput.steer, expoRef.current.steer);
      const input = holding
        ? { throttle: 0, brake: 1, steer: steerIn }
        : { throttle: expo(rawInput.throttle, expoRef.current.throttle), brake: rawInput.brake, steer: steerIn };
      lastThrottle = input.throttle;
      const speedClassNow = settingsRef.current.speedClass;
      carModel.setCar(carOf(speedClassNow));
      carModel.setWheelbase(derivedRef.current.mtc!.base);
      ghostState.model?.setCar(carOf(speedClassNow));
      if (online) {
        online.car = carOf(speedClassNow);
        online.speedClass = speedClassNow;
      }

      car.impact = 0;
      if (!watching && !paused) accumulator += dt;
      while (accumulator >= PHYSICS_DT) {
        previous.x = car.x;
        previous.y = car.y;
        previous.heading = car.heading;
        previousView = viewPose(car);
        stepCar(car, input, speedClassNow, PHYSICS_DT, track.segments, colliders, derivedRef.current, track.bumps, track.strips);
        if (updateTipped(car, PHYSICS_DT)) marshal();
        for (const other of remoteStates) collideCars(car, other, false);
        if (versus.active && versus.go) {
          stepOpponents(accumulator < 2 * PHYSICS_DT);
          checkVersus();
        }
        simTime += PHYSICS_DT;
        updateLaps();
        if (lapStart !== null) {
          if (lapClass !== speedClassNow) lapClass = "";
          else if (ghostRuns()) ghost.record(simTime - lapStart, car);
        }
        accumulator -= PHYSICS_DT;
      }
      const lastTrail = trail[trail.length - 1];
      if (!lastTrail || simTime - lastTrail.t >= 0.05) trail.push({ t: simTime, x: car.x, y: car.y });
      while (trail.length > 0 && simTime - trail[0].t > 2) trail.shift();

      const ahead = aheadOf(speedClassNow, derivedRef.current);
      online?.update(
        wallNow,
        {
          x: car.x + Math.cos(car.heading) * ahead,
          y: car.y + Math.sin(car.heading) * ahead,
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
      carModel.root.translateX(ahead); // (its weight may not be where its model has it)
      tmpWheelYaw.value = car.steer;
      poseWheels(carModel, car.steer, car.wheelSpin);
      drawOpponents(alpha);
      drawGhost();
      carModel.setTravel(car.travel);
      if (player.rec) playReplay(dt);
      else if (!replayOnOpen) record(wallNow, alpha);

      if (!debug.freeCamera) updateCamera(dt);

      if (player.rec) {
        const speed = player.playing ? replaySpeed(player.rec, followed(), player.t) * Math.min(1, player.speed) : 0;
        const top = SPEED_CLASSES[player.rec.speedClass in SPEED_CLASSES ? (player.rec.speedClass as SpeedClass) : "club"].maxSpeed;
        audio?.update(speed, top, Math.min(0.6, speed / top), 0, 0);
      } else audio?.update(paused ? 0 : car.forwardSpeed, SPEED_CLASSES[speedClassNow].maxSpeed, paused ? 0 : lastThrottle, paused ? 0 : car.slip, car.impact);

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
        const state = player.rec ? replayBoard(player.rec) : online ? online.boardState() : soloBoard(wallNow);
        for (const board of boards) board.update(state);
        // (a headset on its own can't see the page while it's in VR, and redrawing it costs frames)
        if (!headset || !renderer.xr.isPresenting) setHud(player.rec ? replayHud(player.rec) : hudState(wallNow));
        if (player.rec) showReplayView();
      }

      if (renderer.xr.isPresenting) {
        vrHudTimer += dt;
        if (vrHudTimer > (headset ? 0.5 : 0.25)) {
          vrHudTimer = 0;
          if (player.rec) {
            const h = replayHud(player.rec);
            vrHud.draw([
              `${player.playing ? "Replay" : "Paused"}  ${h.time}${player.speed !== 1 ? `   ${player.speed}×` : ""}`,
              `${player.rec.cars[followed()].name}   ${h.laps} lap${h.laps === 1 ? "" : "s"}   ${h.speedKmh.toFixed(0)} km/h`,
              `Camera: ${watchPlaces[watchAt]}`,
            ]);
          } else vrHud.draw([
            `${(Math.abs(car.forwardSpeed) * 3.6).toFixed(0)} km/h${rate.on ? `   ${rate.shown} fps` : ""}`,
            rate.on && headset
              ? `Work ${keeper.workMs.toFixed(1)} ms   Picture ${pictureDrawn()}%`
              : track.startLine
              ? `Lap ${formatTime(lapStart === null ? null : simTime - lapStart)}${lapValid && !gates.cut ? "" : " (cut)"}`
              : "No start line – draw one in the designer",
            practice.active && !practice.finished && !race.active
              ? `Timed practice  ${(() => {
                  if (wallNow < practice.startAt) return `starts in ${clockText((practice.startAt - wallNow) / 1000)}`;
                  const left = practice.minutes * 60 - (wallNow - practice.startAt) / 1000;
                  return left > 0 ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")} left` : "finish this lap";
                })()}   ${laps} laps`
              : versus.active
              ? (() => {
                  if (!versus.go) return wallNow < versus.countTo ? `Race starts in ${clockText((versus.countTo - wallNow) / 1000)}` : "Race · stand by";
                  const position = versusCars().findIndex((c) => c.you) + 1;
                  return `${versus.finished ? "Finished " : ""}P${position} of ${opponents.length + 1}${versus.finished ? "" : versus.flag >= 0 ? "   Finish this lap" : `   Lap ${laps + 1}/${computerRace!.laps}`}`;
                })()
              : race.active && online
              ? (() => {
                  if (race.watching) return `Watching ${online.getSnapshot().raceTitle || "the race"}`;
                  if (wallNow < race.startAt) return `${online.getSnapshot().raceTitle || "Race"} ${untilStart(online, wallNow)}`;
                  const standings = online.getSnapshot().standings;
                  const position = standings.findIndex((row) => row.self) + 1;
                  if (race.rolling && wallNow < race.releaseAt) return "Wait to be called";
                  if (race.minutes > 0 && !race.finished) {
                    const left = race.minutes * 60 - raceClock();
                    return `P${position} of ${standings.length}   ${laps} laps   ${left > 0 ? `${Math.floor(left / 60)}:${String(Math.ceil(left) % 60).padStart(2, "0")} left` : "finish this lap"}`;
                  }
                  return race.finished
                    ? `Finished P${position} of ${standings.length}`
                    : online.flagAt >= 0
                    ? `P${position} of ${standings.length}   Finish this lap`
                    : `P${position} of ${standings.length}   Lap ${Math.min(laps + 1, race.laps)}/${race.laps}`;
                })()
              : online && online.nextDue() && online.nextLeft() !== null
              ? `${raceTitle(online.nextDue()!)} in ${clockText(online.nextLeft() ?? 0)} · ${sidelined ? "watching" : "practice"}`
              : online?.practiceOn
              ? `Practice ${clockText(online.practiceLeft())} left   Best ${formatTime(bestLap)}`
              : track.startLine
                ? `Last ${formatTime(lastLap)}   Best ${formatTime(bestLap)}`
                : "A: reset  B: camera",
            ...(rate.on ? [pictureSize()] : []),
          ]);
        }
      }

      vrMenu.mesh.visible = menu.open && renderer.xr.isPresenting;
      updateRacingLine();
      // Seen from the top, the roof would be in the way.
      environment.roof.visible = settingsRef.current.inVr || settingsRef.current.cameraMode !== "top" || !!player.rec;
      if (headset) chooseShapes(camera);
      if (renderer.xr.isPresenting) vrAntialias.render(scene, camera, vrPicture.aa);
      else renderer.render(scene, camera);
    };
    // An error must never stop the render loop: in VR that would freeze the
    // headset and the page. Report it once and keep going.
    renderer.setAnimationLoop((time: number) => {
      try {
        const started = performance.now();
        frame(time);
        frameWork = performance.now() - started;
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
      if (recorder.on) store(recorder.finish());
      clearReplay();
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
      joinedShapes.forEach((shape) => shape.dispose());
      plainMaterials.forEach((material) => material.dispose());
      farItems.forEach((item) => item.dispose());
      envTarget.dispose();
      carModel.dispose();
      for (const id of [...remotes.keys()]) disposeRemote(id);
      endVersus();
      ghostState.model?.dispose();
      raceHooksRef.current = { start: () => undefined, lobby: () => undefined, practice: () => undefined };
      liveryRef.current = () => undefined;
      vrAntialias.dispose();
      vrHud.dispose();
      vrMenu.dispose();
      if (lineState.mesh) {
        lineState.mesh.geometry.dispose();
        (lineState.mesh.material as THREE.Material).dispose();
      }
      simClosed = true;
      boards.forEach((board) => board.dispose());
      bracketShape.dispose();
      bracketSteel.dispose();
      voice.dispose();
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
      renderer.xr.setFramebufferScaleFactor(vrScale(loadSimPrefs()));
      await setSessionWithBaseLayer(renderer, session);
      if (inHeadsetBrowser()) {
        renderer.xr.setFoveation(vrEdges(loadSimPrefs()));
        void steadyFrameRate(session);
      }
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

  const driveKeys = loadKeys();
  const kbd = (...actions: KeyAction[]) => {
    const names = actions.flatMap((action) => driveKeys[action].filter(Boolean));
    return names.map((key, i) => (
      <span key={key}>
        {i > 0 && "/"}
        <kbd>{keyLabel(key)}</kbd>
      </span>
    ));
  };
  const cameraList = inVr ? VR_CAMERAS : DESKTOP_CAMERAS;

  return (
    <div className={styles.overlay} role="dialog" aria-label="Drive track simulator">
      <div ref={viewportRef} className={styles.viewport} />

      <RaceHud state={hud} timing={hasLapTiming} />

      {replayView && (
        <div className={styles.bottomBar}>
          <ReplayBar
            view={replayView}
            kept={replayKept}
            closeLabel={replayOnOpen ? closeLabel : "Leave the replay"}
            onPlay={() => replayRef.current.play()}
            onSeek={(t) => replayRef.current.seek(t)}
            onSpeed={(speed) => replayRef.current.speed(speed)}
            onFollow={(car) => replayRef.current.follow(car)}
            onPlace={(place) => replayRef.current.place(place)}
            onKeep={() => {
              const on = !replayKept;
              setReplayKept(on);
              if (on) keptIds.current.add(replayView.id);
              else keptIds.current.delete(replayView.id);
              keepReplay(replayView.id, on).catch(() => setToast("Couldn't save the replay in this browser"));
            }}
            onClose={() => replayRef.current.stop()}
            exitLabel={replayOnOpen ? (onMainMenu ? "Main menu" : undefined) : closeLabel}
            onExit={replayOnOpen ? onMainMenu : onClose}
          />
        </div>
      )}

      <div className={styles.bottomBar} hidden={!!replayView}>
        {!setupOpen && !controllersOpen && !onlineOpen ? (
          <div className={`${styles.panel} ${styles.help}`}>
            <div>
              {kbd("throttle")} throttle · {kbd("brake")} brake · {kbd("left", "right")} steer · {kbd("standLeft", "standRight")} move
              along the rostrum
            </div>
            <div>
              {kbd("marshal")} marshal · {kbd("camera")} camera · {kbd("reset")} reset · {kbd("line")} racing line · <kbd>+</kbd> <kbd>-</kbd> or the
              mouse wheel zoom · {kbd("sound")} mute ·{" "}
              <kbd>Esc</kbd> pause · Gamepads: RT/LT + left stick · 🎮 Controllers to set up a transmitter or wheel
            </div>
            {(online || viewPoints.length > 0) && (
              <div>
                Watching a race: <kbd>↑</kbd> <kbd>↓</kbd> (or the d-pad, or a VR stick) to watch from the track&apos;s marshal and spectator points
              </div>
            )}
            {vrSupported && <div>VR: right trigger throttle · left trigger brake · thumbstick steer · A reset · B camera · Y or Esc menu</div>}
          </div>
        ) : (
          <span />
        )}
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
            disabled={racingComputer || meetingClass !== ""}
            title={racingComputer ? "You can change the car class when the race is over" : meetingClass ? "The race meeting says which class you're driving" : undefined}
            aria-label="Car speed class"
          >
            {CAR_TYPES.map(({ name, classes }) => (
              <optgroup key={name} label={name}>
                {classes.map((key) => (
                  <option key={key} value={key}>
                    🏎 {SPEED_CLASSES[key].label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <select
            className={styles.select}
            value={liveryFor(livery, carOf(speedClass))}
            onChange={(event) => setLivery(event.target.value as LiveryId)}
            aria-label="Car livery"
          >
            {liveriesFor(carOf(speedClass)).map((key) => (
              <option key={key} value={key}>
                🎨 {LIVERIES[key].label}
              </option>
            ))}
          </select>
          <button type="button" className={styles.button} onClick={() => setSoundOn((on) => !on)}>
            {soundOn ? "🔊 Sound" : "🔇 Muted"}
          </button>
          <button type="button" className={styles.button} onClick={() => setPauseOpen(true)}>
            ⏸ Pause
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
          <button type="button" className={styles.button} onClick={() => setLapTimesOpen(true)}>
            ⏱ Lap times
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

      {pauseOpen && !replayView && !setupOpen && !controllersOpen && !lapTimesOpen && (
        <PauseMenu
          online={!!online}
          volume={volume}
          soundOn={soundOn}
          restart={online ? "" : computerRace ? "Start the race again" : timedMinutes ? "Start again" : ""}
          closeLabel={closeLabel}
          onVolume={(next) => {
            setVolume(next);
            setSoundOn(next > 0);
          }}
          onRestart={() => {
            setPauseOpen(false);
            practiceRestartRef.current();
          }}
          onSetup={() => setSetupOpen(true)}
          onControllers={() => setControllersOpen(true)}
          onLapTimes={() => setLapTimesOpen(true)}
          onReplay={() => {
            if (!replayRef.current.start()) toastRef.current("Nothing to watch yet: drive a little first");
          }}
          onResume={() => setPauseOpen(false)}
          onClose={onClose}
        />
      )}

      {practiceResult && !replayView && (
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
              {lastReplay && (
                <button type="button" className={styles.button} onClick={() => replayRef.current.start(lastReplay)}>
                  🎬 Watch the replay
                </button>
              )}
              <button type="button" className={styles.button} onClick={() => setLapTimesOpen(true)}>
                Save lap times…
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

      {raceResult && computerRace && !replayView && (
        <div className={styles.modalBackdrop}>
          <div className={styles.modal} role="dialog" aria-label="Race result">
            <div className={styles.modalHeader}>
              <h2>
                🏁{" "}
                {raceResult.rows[0].you ? "You won!" : `${raceResult.rows.find((r) => r.you)!.finished ? "You finished" : "Out of time:"} P${raceResult.rows.findIndex((r) => r.you) + 1} of ${raceResult.rows.length}`}
              </h2>
            </div>
            <p className={styles.modalText}>
              {trackName?.trim() || "Untitled track"} · {computerRace.laps} laps ·{" "}
              {SKILL_CHOICES.find(([key]) => key === computerRace.skill)?.[1]}
            </p>
            <table className={styles.eventTable}>
              <thead>
                <tr>
                  <th>Pos</th>
                  <th>Car</th>
                  <th>Driver</th>
                  <th>Result</th>
                  <th>Best lap</th>
                </tr>
              </thead>
              <tbody>
                {raceResult.rows.map((r, i) => (
                  <tr key={r.car} className={r.you ? styles.selfRow : undefined}>
                    <td>{i + 1}</td>
                    <td>{r.car}</td>
                    <td>{r.name}</td>
                    <td>{r.finished ? formatResult({ id: "", laps: r.laps, time: r.time }) : `${r.laps} lap${r.laps === 1 ? "" : "s"}, not finished`}</td>
                    <td>{formatTime(r.best)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ol className={styles.resultsList}>
              {raceResult.lapTimes.map((t, i) => (
                <li key={i} className={t === raceResult.best ? styles.selfRow : undefined}>
                  <span>Lap {i + 1}</span>
                  <span>{formatTime(t)}</span>
                </li>
              ))}
            </ol>
            <div className={styles.onlineActions}>
              <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={() => practiceRestartRef.current()}>
                Race again
              </button>
              {lastReplay && (
                <button type="button" className={styles.button} onClick={() => replayRef.current.start(lastReplay)}>
                  🎬 Watch the replay
                </button>
              )}
              <button type="button" className={styles.button} onClick={() => setLapTimesOpen(true)}>
                Save lap times…
              </button>
              <button type="button" className={styles.button} onClick={() => setRaceResult(null)}>
                Keep driving
              </button>
              <button type="button" className={styles.button} onClick={onClose}>
                {closeLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {onlineOpen && (
        <OnlinePanel
          snapshot={onlineSnap}
          race={online}
          selfId={user?.uid ?? ""}
          user={user}
          locked={lockedRoom}
          authReady={authReady}
          busy={onlineBusy}
          error={onlineError}
          onHost={(password) => void hostRoom(false, password)}
          onJoin={(code, password) => void joinRoomByCode(code, password)}
          onLeave={leaveRoom}
          onLobby={() => online?.backToLobby()}
          onChangeTrack={() => setPickingTrack(true)}
          onClose={() => setOnlineOpen(false)}
        />
      )}

      {pickingTrack && online && (
        <div className={styles.modalBackdrop} role="dialog" aria-label="Change track">
          <div className={styles.trackPicker}>
            <TrackPicker
              user={user}
              hostMode="change"
              onBack={() => setPickingTrack(false)}
              onDrive={(picked) => {
                setPickingTrack(false);
                nextClassRef.current = picked.speedClass;
                void online.changeTrack(toRoomTrack(picked.track)).then((problem) => {
                  if (problem) setToast(problem);
                });
              }}
            />
          </div>
        </div>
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
        <SetupSheet key={speedClass} setup={carSetup} speedClass={speedClass} limits={{ minFdr, tyres }} onChange={updateSetup} onClose={() => setSetupOpen(false)} />
      )}

      {lapTimesOpen && <LapTimes onClose={() => setLapTimesOpen(false)} />}

      {controllersOpen && (
        <ControllerSetup bindings={bindings} onChange={updateBindings} onClose={() => setControllersOpen(false)} />
      )}

    </div>
  );
}
