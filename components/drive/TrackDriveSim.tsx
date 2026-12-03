"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import styles from "./TrackDriveSim.module.css";
import {
  buildTrack,
  type DriveDirectionArrow,
  type DrivePiece,
  type RostrumSide,
} from "./trackGeometry";
import { buildEnvironment, ROSTRUM_HEIGHT, ROSTRUM_RAIL_HEIGHT } from "./hallScene";

/** Driver eye height above the rostrum deck: at least 40 cm over the rail. */
const EYE_MIN = Math.max(1.5, ROSTRUM_RAIL_HEIGHT + 0.4);
const EYE_MAX = 2.0;
import { buildCarModel, LIVERIES, type LiveryId } from "./carModel";
import { buildDistanceField, marshalPose } from "./laneLine";
import { createTimingBoard } from "./timingBoard";
import { bakeGroundOcclusion, setGroundUv1 } from "./groundBake";
import {
  CAR,
  SPEED_CLASSES,
  createCarState,
  stepCar,
  type CarInput,
  type CarState,
  type SpeedClass,
} from "./carPhysics";
import ControllerSetup from "./ControllerSetup";
import SetupSheet from "./SetupSheet";
import { deriveSetup, loadCurrentSetup, saveCurrentSetup, type CarSetup } from "./carSetup";
import { loadBindings, readBoundInput, saveBindings, type BindingMap } from "./controllerConfig";

export type TrackDriveSimProps = {
  pieces: DrivePiece[];
  trackLength: number;
  trackWidth: number;
  rostrum: RostrumSide;
  directionArrow: DriveDirectionArrow | null;
  trackName?: string;
  onClose: () => void;
};

type CameraMode = "rostrum" | "chase" | "onboard" | "top";

const CAMERA_LABELS: Record<CameraMode, string> = {
  rostrum: "Rostrum",
  chase: "Chase",
  onboard: "Onboard",
  top: "Top-down",
};

const DESKTOP_CAMERAS: CameraMode[] = ["rostrum", "chase", "onboard", "top"];
const VR_CAMERAS: CameraMode[] = ["rostrum", "chase", "onboard"];

const LIVERY_KEY = "rc-sim-livery";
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
  directionArrow,
  trackName,
  onClose,
}: TrackDriveSimProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const audioRef = useRef<CarAudio | null>(null);
  const resetRef = useRef<() => void>(() => undefined);
  const onCloseRef = useRef(onClose);

  const [cameraMode, setCameraMode] = useState<CameraMode>("rostrum");
  const [speedClass, setSpeedClass] = useState<SpeedClass>("club");
  const [soundOn, setSoundOn] = useState(true);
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
  /** Frames rendered while in VR, so we can tell if the headset is receiving the sim. */
  const xrFramesRef = useRef(0);
  const vrDiagnosticsRef = useRef({ contextLost: false });
  const [carSetup, setCarSetup] = useState<CarSetup>(() => loadCurrentSetup());
  const derivedRef = useRef(deriveSetup(carSetup));
  // While a panel is open, keys and controllers don't drive the car.
  const controllersOpenRef = useRef(false);
  controllersOpenRef.current = controllersOpen || setupOpen;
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

  const hasLapTiming = directionArrow !== null;

  useEffect(() => {
    audioRef.current?.setEnabled(soundOn);
  }, [soundOn]);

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
    if (xr) {
      xr.isSessionSupported("immersive-vr")
        .then((supported) => {
          if (!cancelled) setVrSupported(supported);
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const saved = loadBindings();
    bindingsRef.current = saved;
    setBindings(saved);
  }, []);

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

    const track = buildTrack(pieces, trackLength, trackWidth, directionArrow);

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
    scene.add(new THREE.HemisphereLight(0xf4f1ea, 0x6b5a44, 0.8));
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
      trackName?.trim() ? trackName.trim().toUpperCase() : "RC TRACK SIM"
    );

    // LED timing board just off the right-hand edge of the track, as seen
    // from the rostrum, angled to face the drivers.
    const board = createTimingBoard(trackName?.trim() || "RC Track Sim");
    {
      const r = environment.rostrum;
      const fwd = { x: Math.cos(r.facing), y: Math.sin(r.facing) };
      const right = { x: -fwd.y, y: fwd.x };
      const halfRight = (Math.abs(right.x) * trackLength + Math.abs(right.y) * trackWidth) / 2;
      const halfFwd = (Math.abs(fwd.x) * trackLength + Math.abs(fwd.y) * trackWidth) / 2;
      const bx = trackLength / 2 + right.x * (halfRight + 1.2) - fwd.x * halfFwd * 0.4;
      const bz = trackWidth / 2 + right.y * (halfRight + 1.2) - fwd.y * halfFwd * 0.4;
      board.group.position.set(bx, 0, bz);
      board.group.rotation.y = Math.atan2(r.x - bx, r.y - bz);
      scene.add(board.group);
    }

    // Soft contact shadows on the floor and carpet from everything standing
    // on them, baked on the GPU now and again once the detailed props load.
    const bakeGround = () => {
      try {
        const b = environment.bounds;
        const groundBounds = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
        const occlusion = bakeGroundOcclusion(renderer, [environment.hall, board.group], groundBounds);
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
      resetCar();
      showToast("Reset");
    };

    // Recent positions, so the marshal knows which way the car was going.
    const trail: Array<{ t: number; x: number; y: number }> = [];
    const marshal = () => {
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
          // Stand at the front of the deck, just behind the rail, like a driver.
          rig.position.set(
            rostrumPlacementData.x + Math.cos(rostrumPlacementData.facing) * 0.45,
            ROSTRUM_HEIGHT + eyeLift,
            rostrumPlacementData.y + Math.sin(rostrumPlacementData.facing) * 0.45
          );
          rig.rotation.set(0, -rostrumPlacementData.facing - Math.PI / 2, 0);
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
          } else if (simTime - lapStart > 2) {
            const time = simTime - lapStart;
            if (lapValid) {
              laps += 1;
              lastLap = time;
              const isBest = bestLap === null || time < bestLap;
              if (isBest) bestLap = time;
              showToast(isBest ? `Best lap ${formatTime(time)}` : `Lap ${formatTime(time)}`);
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

    // Development-only hook for inspecting the scene from the browser console.
    const debug = { freeCamera: false };
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __rcSim?: unknown }).__rcSim = { debug, camera, scene, renderer, THREE, carModel, getCar: () => car, derived: derivedRef, openMenu, vrMenu, marshal, board };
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

      const input = readInput(dt);
      lastThrottle = input.throttle;
      const speedClassNow = settingsRef.current.speedClass;

      car.impact = 0;
      accumulator += dt;
      while (accumulator >= PHYSICS_DT) {
        previous.x = car.x;
        previous.y = car.y;
        previous.heading = car.heading;
        stepCar(car, input, speedClassNow, PHYSICS_DT, track.segments, track.circles, derivedRef.current);
        simTime += PHYSICS_DT;
        updateLaps();
        accumulator -= PHYSICS_DT;
      }
      const lastTrail = trail[trail.length - 1];
      if (!lastTrail || simTime - lastTrail.t >= 0.05) trail.push({ t: simTime, x: car.x, y: car.y });
      while (trail.length > 0 && simTime - trail[0].t > 2) trail.shift();

      // Car visuals.
      const alpha = accumulator / PHYSICS_DT;
      const jumped = Math.hypot(car.x - previous.x, car.y - previous.y) > 0.1; // reset/marshal
      view.x = jumped ? car.x : previous.x + (car.x - previous.x) * alpha;
      view.y = jumped ? car.y : previous.y + (car.y - previous.y) * alpha;
      view.heading = jumped ? car.heading : previous.heading + (car.heading - previous.heading) * alpha;
      carModel.root.position.set(view.x, 0, view.y);
      carModel.root.rotation.y = -view.heading;
      // Positive Ackermann: the inside wheel turns more than the outside one
      // (25° and 18° at full lock).
      tmpWheelYaw.value = car.steer;
      const lockRatio = Math.abs(car.steer) / CAR.maxSteer;
      const inner = Math.sign(car.steer) * lockRatio * CAR.maxSteerInner;
      const outer = Math.sign(car.steer) * lockRatio * CAR.maxSteerOuter;
      // frontPivots[0] is the right wheel, [1] the left; turning right (steer > 0)
      // makes the right wheel the inside one.
      carModel.frontPivots[0].rotation.y = -(car.steer > 0 ? inner : outer);
      carModel.frontPivots[1].rotation.y = -(car.steer > 0 ? outer : inner);
      for (const spinner of carModel.spinners) spinner.rotation.z = -car.wheelSpin;
      // A touch of body roll for feel.
      const lateralG = car.yawRate * car.forwardSpeed;
      carModel.root.rotation.x = THREE.MathUtils.clamp(lateralG * 0.004, -0.06, 0.06);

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
              : "No start line – add a direction arrow",
            track.startLine ? `Last ${formatTime(lastLap)}   Best ${formatTime(bestLap)}` : "A: reset  B: camera",
          ]);
        }
      }

      vrMenu.mesh.visible = menu.open && renderer.xr.isPresenting;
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
      liveryRef.current = () => undefined;
      vrHud.dispose();
      vrMenu.dispose();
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
              Add a race-direction arrow in the designer to get a start/finish line and lap timing.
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
            ✕ Back to designer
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

      {!setupOpen && !controllersOpen && (
      <div className={`${styles.panel} ${styles.help}`}>
        <div>
          <kbd>W</kbd>/<kbd>↑</kbd> throttle · <kbd>S</kbd>/<kbd>↓</kbd> brake · <kbd>A</kbd>
          <kbd>D</kbd>/<kbd>←</kbd><kbd>→</kbd> steer
        </div>
        <div>
          <kbd>Space</kbd> marshal · <kbd>C</kbd> camera · <kbd>R</kbd> reset · <kbd>Esc</kbd> back to designer · Gamepads: RT/LT + left stick · 🎮 Controllers to set up a transmitter or wheel
        </div>
        {vrSupported && <div>VR: right trigger throttle · left trigger brake · thumbstick steer · A reset · B camera · Y or Esc menu</div>}
      </div>
      )}
    </div>
  );
}
