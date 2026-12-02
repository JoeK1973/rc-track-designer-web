"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import styles from "./TrackDriveSim.module.css";
import {
  buildTrack,
  rostrumPlacement,
  MARKER_RADIUS,
  OVAL_LOOP_RADIUS,
  PIPE_RADIUS,
  type BuiltTrack,
  type DriveDirectionArrow,
  type DrivePiece,
  type RostrumSide,
} from "./trackGeometry";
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

/** Height of the rostrum deck above the floor (metres). */
const ROSTRUM_HEIGHT = 1.6;
const PHYSICS_DT = 1 / 500;

type Hud = {
  speedKmh: number;
  currentLap: number | null;
  lastLap: number | null;
  bestLap: number | null;
  laps: number;
  lapValid: boolean;
};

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
/* Scene construction                                                  */
/* ------------------------------------------------------------------ */

function makeCarpetTexture(renderer: THREE.WebGLRenderer) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#4b5f70";
  ctx.fillRect(0, 0, size, size);
  // Carpet fibre noise.
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 22;
    image.data[i] += n;
    image.data[i + 1] += n;
    image.data[i + 2] += n;
  }
  ctx.putImageData(image, 0, 0);
  // Faint 1 m grid, like the designer.
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

function makeCheckerTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 16;
  const ctx = canvas.getContext("2d")!;
  for (let x = 0; x < 8; x += 1) {
    for (let y = 0; y < 2; y += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "#ffffff" : "#111111";
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.magFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  track: BuiltTrack,
  trackLength: number,
  trackWidth: number,
  rostrumSide: RostrumSide
) {
  const disposables: Array<{ dispose: () => void }> = [];
  const keep = <T extends { dispose: () => void }>(item: T) => {
    disposables.push(item);
    return item;
  };

  // Hall floor.
  const floor = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(200, 200)),
    keep(new THREE.MeshStandardMaterial({ color: 0x80878d, roughness: 0.95 }))
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(trackLength / 2, -0.002, trackWidth / 2);
  floor.receiveShadow = true;
  scene.add(floor);

  // Carpet track surface.
  const carpetTexture = keep(makeCarpetTexture(renderer));
  carpetTexture.repeat.set(trackLength, trackWidth);
  const carpet = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(trackLength + 0.5, trackWidth + 0.5)),
    keep(new THREE.MeshStandardMaterial({ map: carpetTexture, roughness: 1 }))
  );
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(trackLength / 2, 0, trackWidth / 2);
  carpet.receiveShadow = true;
  scene.add(carpet);

  // Perimeter boards.
  const boardMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xf2f4f5, roughness: 0.7 }));
  const boardStripe = keep(new THREE.MeshStandardMaterial({ color: 0xe54b38, roughness: 0.7 }));
  const o = 0.25;
  const sides: Array<[number, number, number, number]> = [
    [trackLength / 2, -o, trackLength + 2 * o, 0],
    [trackLength / 2, trackWidth + o, trackLength + 2 * o, 0],
    [-o, trackWidth / 2, trackWidth + 2 * o, Math.PI / 2],
    [trackLength + o, trackWidth / 2, trackWidth + 2 * o, Math.PI / 2],
  ];
  for (const [x, z, len, rot] of sides) {
    const board = new THREE.Mesh(keep(new THREE.BoxGeometry(len, 0.22, 0.03)), boardMaterial);
    board.position.set(x, 0.11, z);
    board.rotation.y = rot;
    board.castShadow = true;
    board.receiveShadow = true;
    scene.add(board);
    const stripe = new THREE.Mesh(keep(new THREE.BoxGeometry(len, 0.04, 0.032)), boardStripe);
    stripe.position.set(x, 0.19, z);
    stripe.rotation.y = rot;
    scene.add(stripe);
  }

  // Track pieces: round border pipes with dark connectors at each end.
  const pipeMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.45 }));
  const jointMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x24303a, roughness: 0.6 }));
  const jointGeometry = keep(new THREE.SphereGeometry(PIPE_RADIUS * 1.18, 14, 10));
  const loopGeometry = keep(new THREE.TorusGeometry(OVAL_LOOP_RADIUS, PIPE_RADIUS, 10, 28));

  for (const pipe of track.pipes) {
    const dx = pipe.b.x - pipe.a.x;
    const dz = pipe.b.y - pipe.a.y;
    const length = Math.hypot(dx, dz);
    if (length < 0.01) continue;
    const angle = Math.atan2(dz, dx);

    const geometry = keep(new THREE.CylinderGeometry(PIPE_RADIUS, PIPE_RADIUS, length, 16));
    const mesh = new THREE.Mesh(geometry, pipeMaterial);
    mesh.rotation.z = Math.PI / 2; // lie along X
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.position.set((pipe.a.x + pipe.b.x) / 2, PIPE_RADIUS, (pipe.a.y + pipe.b.y) / 2);
    holder.rotation.y = -angle;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(holder);

    for (const end of pipe.oval ? [pipe.a] : [pipe.a, pipe.b]) {
      const joint = new THREE.Mesh(jointGeometry, jointMaterial);
      joint.position.set(end.x, PIPE_RADIUS, end.y);
      joint.castShadow = true;
      scene.add(joint);
    }

    if (pipe.oval) {
      const loop = new THREE.Mesh(loopGeometry, pipeMaterial);
      loop.rotation.x = Math.PI / 2;
      loop.position.set(pipe.b.x, PIPE_RADIUS, pipe.b.y);
      loop.castShadow = true;
      scene.add(loop);
    }
  }

  // Floor markers.
  const markerGeometry = keep(new THREE.CylinderGeometry(MARKER_RADIUS * 0.85, MARKER_RADIUS, 0.035, 32));
  const markerMaterials = {
    yellow: keep(new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.5 })),
    red: keep(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 })),
  };
  for (const marker of track.markers) {
    const mesh = new THREE.Mesh(markerGeometry, markerMaterials[marker.colour]);
    mesh.position.set(marker.c.x, 0.0175, marker.c.y);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // Start / finish line and a direction chevron.
  if (track.startLine) {
    const { a, b, dir, centre } = track.startLine;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const checker = keep(makeCheckerTexture());
    checker.repeat.set(Math.max(1, len / 0.16), 1);
    const line = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(len, 0.08)),
      keep(new THREE.MeshStandardMaterial({ map: checker, roughness: 0.9 }))
    );
    line.rotation.x = -Math.PI / 2;
    const holder = new THREE.Group();
    holder.add(line);
    holder.position.set((a.x + b.x) / 2, 0.003, (a.y + b.y) / 2);
    holder.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
    line.receiveShadow = true;
    scene.add(holder);

    const shape = new THREE.Shape();
    shape.moveTo(0.22, 0);
    shape.lineTo(-0.05, 0.16);
    shape.lineTo(0.02, 0);
    shape.lineTo(-0.05, -0.16);
    shape.closePath();
    const chevron = new THREE.Mesh(
      keep(new THREE.ShapeGeometry(shape)),
      keep(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }))
    );
    chevron.rotation.x = -Math.PI / 2;
    const chevronHolder = new THREE.Group();
    chevronHolder.add(chevron);
    chevronHolder.position.set(centre.x + dir.x * 0.6, 0.003, centre.y + dir.y * 0.6);
    chevronHolder.rotation.y = -Math.atan2(dir.y, dir.x);
    scene.add(chevronHolder);
  }

  // Rostrum (driver stand).
  const placement = rostrumPlacement(rostrumSide, trackLength, trackWidth);
  const rostrum = new THREE.Group();
  rostrum.position.set(placement.x, 0, placement.y);
  rostrum.rotation.y = -placement.facing;
  const deckMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x3a4652, roughness: 0.8 }));
  const railMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xe54b38, roughness: 0.5, metalness: 0.2 }));
  const deck = new THREE.Mesh(keep(new THREE.BoxGeometry(1.2, 0.08, placement.span)), deckMaterial);
  deck.position.y = ROSTRUM_HEIGHT - 0.04;
  deck.castShadow = true;
  deck.receiveShadow = true;
  rostrum.add(deck);
  const legGeometry = keep(new THREE.BoxGeometry(0.06, ROSTRUM_HEIGHT, 0.06));
  for (const lx of [-0.55, 0.55]) {
    for (const lz of [-placement.span / 2 + 0.05, 0, placement.span / 2 - 0.05]) {
      const leg = new THREE.Mesh(legGeometry, deckMaterial);
      leg.position.set(lx, ROSTRUM_HEIGHT / 2, lz);
      leg.castShadow = true;
      rostrum.add(leg);
    }
  }
  const rail = new THREE.Mesh(keep(new THREE.BoxGeometry(0.05, 0.05, placement.span)), railMaterial);
  rail.position.set(0.57, ROSTRUM_HEIGHT + 0.95, 0);
  rostrum.add(rail);
  const postGeometry = keep(new THREE.BoxGeometry(0.04, 0.95, 0.04));
  const posts = Math.max(2, Math.round(placement.span / 1.2) + 1);
  for (let i = 0; i < posts; i += 1) {
    const post = new THREE.Mesh(postGeometry, railMaterial);
    post.position.set(0.57, ROSTRUM_HEIGHT + 0.475, -placement.span / 2 + (placement.span * i) / (posts - 1));
    rostrum.add(post);
  }
  scene.add(rostrum);

  return {
    rostrum: placement,
    dispose: () => disposables.forEach((item) => item.dispose()),
  };
}

type CarModel = {
  root: THREE.Group;
  frontPivots: THREE.Group[];
  spinners: THREE.Group[];
  dispose: () => void;
};

function buildCarModel(): CarModel {
  const disposables: Array<{ dispose: () => void }> = [];
  const keep = <T extends { dispose: () => void }>(item: T) => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  const bodyMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xe54b38, roughness: 0.25, metalness: 0.1 }));
  const darkMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x1b232b, roughness: 0.6 }));
  const glassMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x14202b, roughness: 0.1, metalness: 0.4 }));
  const whiteMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.4 }));
  const tyreMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }));
  const rimMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xd0d4d8, roughness: 0.3, metalness: 0.6 }));

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(keep(geometry), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  };

  add(new THREE.BoxGeometry(0.36, 0.006, 0.17), darkMaterial, 0, 0.012, 0); // chassis
  add(new THREE.BoxGeometry(0.4, 0.04, 0.19), bodyMaterial, 0, 0.045, 0); // lower body
  const nose = add(new THREE.BoxGeometry(0.09, 0.03, 0.188), bodyMaterial, 0.17, 0.068, 0);
  nose.rotation.z = -0.25;
  add(new THREE.BoxGeometry(0.17, 0.04, 0.15), glassMaterial, -0.01, 0.085, 0); // cabin
  add(new THREE.BoxGeometry(0.11, 0.008, 0.14), bodyMaterial, -0.02, 0.107, 0); // roof
  add(new THREE.BoxGeometry(0.4, 0.012, 0.03), whiteMaterial, 0, 0.066, 0); // racing stripe
  // Rear wing.
  add(new THREE.BoxGeometry(0.05, 0.005, 0.19), darkMaterial, -0.19, 0.11, 0);
  add(new THREE.BoxGeometry(0.03, 0.04, 0.005), darkMaterial, -0.185, 0.088, 0.06);
  add(new THREE.BoxGeometry(0.03, 0.04, 0.005), darkMaterial, -0.185, 0.088, -0.06);
  // Headlight stickers.
  add(new THREE.BoxGeometry(0.004, 0.012, 0.035), whiteMaterial, 0.2, 0.05, 0.06);
  add(new THREE.BoxGeometry(0.004, 0.012, 0.035), whiteMaterial, 0.2, 0.05, -0.06);

  const tyreGeometry = keep(new THREE.CylinderGeometry(CAR.wheelRadius, CAR.wheelRadius, 0.026, 22));
  const rimGeometry = keep(new THREE.BoxGeometry(CAR.wheelRadius * 1.5, CAR.wheelRadius * 0.35, 0.028));

  const frontPivots: THREE.Group[] = [];
  const spinners: THREE.Group[] = [];
  const track = 0.085;
  for (const [x, z, front] of [
    [CAR.a, track, true],
    [CAR.a, -track, true],
    [-CAR.b, track, false],
    [-CAR.b, -track, false],
  ] as Array<[number, number, boolean]>) {
    const pivot = new THREE.Group();
    pivot.position.set(x, CAR.wheelRadius, z);
    const spinner = new THREE.Group();
    const tyre = new THREE.Mesh(tyreGeometry, tyreMaterial);
    tyre.rotation.x = Math.PI / 2;
    tyre.castShadow = true;
    const rim = new THREE.Mesh(rimGeometry, rimMaterial);
    spinner.add(tyre, rim);
    pivot.add(spinner);
    root.add(pivot);
    spinners.push(spinner);
    if (front) frontPivots.push(pivot);
  }

  return { root, frontPivots, spinners, dispose: () => disposables.forEach((d) => d.dispose()) };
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
    lines.slice(1).forEach((line, i) => ctx.fillText(line, 26, 112 + i * 38));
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
  const [vrSupported, setVrSupported] = useState(false);
  const [inVr, setInVr] = useState(false);
  const [vrError, setVrError] = useState("");
  const [toast, setToast] = useState("");
  const [controllersOpen, setControllersOpen] = useState(false);
  const [bindings, setBindings] = useState<BindingMap>({});
  const [unconfiguredPad, setUnconfiguredPad] = useState("");
  const bindingsRef = useRef<BindingMap>({});
  const controllersOpenRef = useRef(false);
  controllersOpenRef.current = controllersOpen;
  const [hud, setHud] = useState<Hud>({
    speedKmh: 0,
    currentLap: null,
    lastLap: null,
    bestLap: null,
    laps: 0,
    lapValid: true,
  });

  const settingsRef = useRef({ cameraMode, speedClass, soundOn, inVr });
  settingsRef.current = { cameraMode, speedClass, soundOn, inVr };
  onCloseRef.current = onClose;

  const hasLapTiming = directionArrow !== null;

  useEffect(() => {
    audioRef.current?.setEnabled(soundOn);
  }, [soundOn]);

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

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    rendererRef.current = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(viewport.clientWidth, viewport.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local-floor");
    viewport.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9fb0bd);
    scene.fog = new THREE.Fog(0x9fb0bd, 25, 90);

    const camera = new THREE.PerspectiveCamera(55, viewport.clientWidth / viewport.clientHeight, 0.02, 300);
    const rig = new THREE.Group();
    rig.add(camera);
    scene.add(rig);

    // Lighting.
    scene.add(new THREE.HemisphereLight(0xe8eef3, 0x5d6166, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    const span = Math.max(trackLength, trackWidth);
    sun.position.set(trackLength / 2 + span * 0.3, span * 1.2, trackWidth / 2 + span * 0.4);
    sun.target.position.set(trackLength / 2, 0, trackWidth / 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const shadowExtent = span / 2 + 2.5;
    sun.shadow.camera.left = -shadowExtent;
    sun.shadow.camera.right = shadowExtent;
    sun.shadow.camera.top = shadowExtent;
    sun.shadow.camera.bottom = -shadowExtent;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = span * 4;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.01;
    scene.add(sun, sun.target);

    const environment = buildEnvironment(scene, renderer, track, trackLength, trackWidth, rostrum);
    const carModel = buildCarModel();
    scene.add(carModel.root);

    const vrHud = createVrHud();
    vrHud.mesh.position.set(0, 0.95, -0.75);
    vrHud.mesh.rotation.x = -0.45;
    vrHud.mesh.visible = false;
    rig.add(vrHud.mesh);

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
        if (key === "escape") setControllersOpen(false);
        return;
      }
      if (!gameKeys.has(key)) return;
      event.preventDefault();
      if (event.repeat) return;
      keys.add(key);
      if (key === "r") resetRef.current();
      if (key === "c") cycleCamera();
      if (key === "escape" && !renderer.xr.isPresenting) onCloseRef.current();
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

    const readInput = (dt: number): CarInput => {
      // Keyboard (steering ramps in like a servo rather than snapping).
      const left = keys.has("arrowleft") || keys.has("a");
      const right = keys.has("arrowright") || keys.has("d");
      const target = (right ? 1 : 0) - (left ? 1 : 0);
      const rate = target === 0 ? 7 : 4;
      keyboardSteer += Math.max(-rate * dt, Math.min(rate * dt, target - keyboardSteer));
      let throttle = keys.has("arrowup") || keys.has("w") ? 1 : 0;
      let brake = keys.has("arrowdown") || keys.has("s") || keys.has(" ") ? 1 : 0;
      let steer = keyboardSteer;

      const mergeSteer = (value: number) => {
        if (Math.abs(value) > Math.abs(steer)) steer = value;
      };

      // USB controllers: transmitter dongles, wheels, pedals, gamepads.
      // These also work while in VR (e.g. a transmitter on a PC streaming
      // to a headset). Ignored while the setup panel is open.
      if (!controllersOpenRef.current && typeof navigator.getGamepads === "function") {
        for (const pad of navigator.getGamepads()) {
          if (!pad || !pad.connected) continue;
          const binding = bindingsRef.current[pad.id];
          if (binding) {
            const bound = readBoundInput(pad, binding);
            mergeSteer(bound.steer);
            throttle = Math.max(throttle, bound.throttle);
            brake = Math.max(brake, bound.brake);
            if (edge(`pad${pad.index}-reset`, bound.reset)) resetRef.current();
            if (edge(`pad${pad.index}-camera`, bound.camera)) cycleCamera();
            continue;
          }
          // Unmapped devices only work if they use the standard gamepad layout.
          if (pad.mapping !== "standard") continue;
          mergeSteer(deadzone(pad.axes[0] ?? 0));
          throttle = Math.max(throttle, pad.buttons[7]?.value ?? 0, Math.max(0, -deadzone(pad.axes[3] ?? 0)));
          brake = Math.max(brake, pad.buttons[6]?.value ?? 0, Math.max(0, deadzone(pad.axes[3] ?? 0)));
          if (edge(`pad${pad.index}-reset`, !!pad.buttons[1]?.pressed)) resetRef.current();
          if (edge(`pad${pad.index}-camera`, !!pad.buttons[3]?.pressed)) cycleCamera();
        }
      }

      // VR controllers (xr-standard mapping).
      const session = renderer.xr.getSession();
      if (session) {
        for (const source of session.inputSources) {
          const pad = source.gamepad;
          if (!pad) continue;
          const hand = source.handedness;
          const trigger = pad.buttons[0]?.value ?? 0;
          const stickX = deadzone(pad.axes[2] ?? 0, 0.12);
          const stickY = deadzone(pad.axes[3] ?? 0, 0.12);
          mergeSteer(stickX);
          if (hand === "left") {
            brake = Math.max(brake, trigger);
          } else {
            throttle = Math.max(throttle, trigger);
            // Right stick forward/back also works as throttle/brake.
            throttle = Math.max(throttle, Math.max(0, -stickY));
            brake = Math.max(brake, Math.max(0, stickY));
          }
          if (edge(`${hand}-a`, !!pad.buttons[4]?.pressed)) resetRef.current();
          if (edge(`${hand}-b`, !!pad.buttons[5]?.pressed)) cycleCamera();
        }
      }

      return { throttle, brake, steer };
    };

    // Cameras -----------------------------------------------------------
    const rostrumPlacementData = environment.rostrum;
    const rostrumEye = new THREE.Vector3(
      // Leaning over the rail, so the rail doesn't fill the desktop view.
      rostrumPlacementData.x + Math.cos(rostrumPlacementData.facing) * 0.75,
      ROSTRUM_HEIGHT + 1.65,
      rostrumPlacementData.y + Math.sin(rostrumPlacementData.facing) * 0.75
    );
    const cameraState = {
      initialised: false,
      position: new THREE.Vector3(),
      look: new THREE.Vector3(),
      rigYaw: 0,
    };
    const tmpLook = new THREE.Vector3();
    const tmpPos = new THREE.Vector3();

    const updateCamera = (dt: number) => {
      const mode = settingsRef.current.cameraMode;
      const fx = Math.cos(car.heading);
      const fz = Math.sin(car.heading);
      const carPos = new THREE.Vector3(car.x, 0, car.y);

      if (renderer.xr.isPresenting) {
        vrHud.mesh.visible = true;
        // The headset drives the camera; we move the rig (the player's feet).
        if (mode === "chase" || mode === "onboard") {
          const scale = mode === "chase" ? 0.12 : 0.065;
          const back = mode === "chase" ? 0.55 : -0.22;
          const targetYaw = -car.heading - Math.PI / 2;
          if (!cameraState.initialised) {
            cameraState.rigYaw = targetYaw;
            cameraState.initialised = true;
          }
          const yawRate = mode === "chase" ? 4 : 30;
          cameraState.rigYaw += shortestAngle(cameraState.rigYaw, targetYaw) * smoothFactor(yawRate, dt);
          rig.scale.setScalar(scale);
          rig.position.set(car.x - fx * back, 0, car.y - fz * back);
          rig.rotation.set(0, cameraState.rigYaw, 0);
        } else {
          rig.scale.setScalar(1);
          rig.position.set(rostrumPlacementData.x, ROSTRUM_HEIGHT, rostrumPlacementData.y);
          rig.rotation.set(0, -rostrumPlacementData.facing - Math.PI / 2, 0);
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
        tmpPos.set(car.x - fx * 0.85, 0.42, car.y - fz * 0.85);
        tmpLook.set(car.x + fx * 0.6, 0.05, car.y + fz * 0.6);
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
        camera.position.set(car.x + fx * 0.22, 0.075, car.y + fz * 0.22);
        camera.lookAt(car.x + fx * 2, 0.04, car.y + fz * 2);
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

    // Main loop ---------------------------------------------------------
    let lastTime: number | null = null;
    let hudTimer = 0;
    let vrHudTimer = 0;
    let lastThrottle = 0;
    let wasPresenting = false;
    const tmpWheelYaw = { value: 0 };

    renderer.setAnimationLoop((time: number) => {
      const now = time / 1000;
      const dt = lastTime === null ? 1 / 60 : Math.min(0.05, Math.max(0, now - lastTime));
      lastTime = now;

      if (renderer.xr.isPresenting !== wasPresenting) {
        wasPresenting = renderer.xr.isPresenting;
        cameraState.initialised = false;
      }

      const input = readInput(dt);
      lastThrottle = input.throttle;
      const speedClassNow = settingsRef.current.speedClass;

      car.impact = 0;
      accumulator += dt;
      while (accumulator >= PHYSICS_DT) {
        stepCar(car, input, speedClassNow, PHYSICS_DT, track.segments, track.circles);
        simTime += PHYSICS_DT;
        updateLaps();
        accumulator -= PHYSICS_DT;
      }

      // Car visuals.
      carModel.root.position.set(car.x, 0, car.y);
      carModel.root.rotation.y = -car.heading;
      tmpWheelYaw.value = -car.steer;
      for (const pivot of carModel.frontPivots) pivot.rotation.y = tmpWheelYaw.value;
      for (const spinner of carModel.spinners) spinner.rotation.z = -car.wheelSpin;
      // A touch of body roll for feel.
      const lateralG = car.yawRate * car.forwardSpeed;
      carModel.root.rotation.x = THREE.MathUtils.clamp(lateralG * 0.004, -0.06, 0.06);

      updateCamera(dt);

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

      renderer.render(scene, camera);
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
      carModel.dispose();
      vrHud.dispose();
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
        optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"],
      });
      session.addEventListener("end", () => {
        setInVr(false);
        settingsRef.current.inVr = false;
      });
      await renderer.xr.setSession(session);
      settingsRef.current.inVr = true;
      setInVr(true);
      if (settingsRef.current.cameraMode === "top") {
        settingsRef.current.cameraMode = "rostrum";
        setCameraMode("rostrum");
      }
    } catch (error) {
      setVrError(error instanceof Error ? error.message : "Could not start VR.");
    }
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
          <button type="button" className={styles.button} onClick={() => setSoundOn((on) => !on)}>
            {soundOn ? "🔊 Sound" : "🔇 Muted"}
          </button>
          <button type="button" className={styles.button} onClick={() => resetRef.current()}>
            ↺ Reset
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

      {controllersOpen && (
        <ControllerSetup bindings={bindings} onChange={updateBindings} onClose={() => setControllersOpen(false)} />
      )}

      <div className={`${styles.panel} ${styles.help}`}>
        <div>
          <kbd>W</kbd>/<kbd>↑</kbd> throttle · <kbd>S</kbd>/<kbd>↓</kbd> brake &amp; reverse · <kbd>A</kbd>
          <kbd>D</kbd>/<kbd>←</kbd><kbd>→</kbd> steer
        </div>
        <div>
          <kbd>C</kbd> camera · <kbd>R</kbd> reset · <kbd>Esc</kbd> back to designer · Gamepads: RT/LT + left stick · 🎮 Controllers to set up a transmitter or wheel
        </div>
        {vrSupported && <div>VR: right trigger throttle · left trigger brake · thumbstick steer · A reset · B camera</div>}
      </div>
    </div>
  );
}
