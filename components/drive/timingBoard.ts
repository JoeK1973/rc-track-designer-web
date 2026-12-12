// An LED timing board, like the ones at the side of a club track: red
// seven-segment digits (with the unlit segments faintly visible) on a black
// panel, standing just off the right-hand edge of the track as seen from the
// rostrum.
//
// The panel is a fixed background plus one small texture per number, and a
// number is only redrawn when it changes. Redrawing and re-uploading the whole
// board several times a second caused dropped frames (judder) in VR.

import * as THREE from "three";

export type BoardData = {
  laps: number;
  lastLap: number | null;
  bestLap: number | null;
  currentLap: number | null;
  speedKmh: number;
};

/** Board layout in "canvas pixels" (the board is 1280 × 640 of them). */
const WIDTH = 1280;
const HEIGHT = 640;
const LIT = "#ff3418";
const GLOW = "rgba(255, 70, 30, 0.28)";
const UNLIT = "rgba(120, 18, 10, 0.32)";
const BLACK = "#0a0a0b";

// Segments lit for each character (a top, b top-right, c bottom-right,
// d bottom, e bottom-left, f top-left, g middle).
const SEGMENTS: Record<string, string> = {
  "0": "abcdef",
  "1": "bc",
  "2": "abged",
  "3": "abgcd",
  "4": "fgbc",
  "5": "afgcd",
  "6": "afgedc",
  "7": "abc",
  "8": "abcdefg",
  "9": "abcdfg",
  "-": "g",
  " ": "",
};

const digitWidth = (h: number) => h * 0.52;
const dotWidth = (h: number) => h * 0.21;
const SPACING = 0.12;

function fieldWidth(h: number, pattern: string) {
  let w = 0;
  for (const c of pattern) w += c === "." ? dotWidth(h) : digitWidth(h) + h * SPACING;
  return w + h * 0.15; // room for the slant
}

function segmentPath(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, t: number) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const nx = -uy;
  const ny = ux;
  const gap = t * 0.18;
  const h = t / 2;
  ctx.beginPath();
  ctx.moveTo(x1 + ux * gap, y1 + uy * gap);
  ctx.lineTo(x1 + ux * (gap + h) + nx * h, y1 + uy * (gap + h) + ny * h);
  ctx.lineTo(x2 - ux * (gap + h) + nx * h, y2 - uy * (gap + h) + ny * h);
  ctx.lineTo(x2 - ux * gap, y2 - uy * gap);
  ctx.lineTo(x2 - ux * (gap + h) - nx * h, y2 - uy * (gap + h) - ny * h);
  ctx.lineTo(x1 + ux * (gap + h) - nx * h, y1 + uy * (gap + h) - ny * h);
  ctx.closePath();
}

function paintSegment(ctx: CanvasRenderingContext2D, on: boolean, glowWidth: number) {
  if (on) {
    // A cheap glow: a soft wide outline under the lit segment.
    ctx.strokeStyle = GLOW;
    ctx.lineWidth = glowWidth;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
  ctx.fillStyle = on ? LIT : UNLIT;
  ctx.fill();
}

function drawDigit(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, char: string) {
  const w = digitWidth(h);
  const t = h * 0.12;
  const left = x + t / 2;
  const right = x + w - t / 2;
  const top = y + t / 2;
  const mid = y + h / 2;
  const bottom = y + h - t / 2;
  const segs: Record<string, [number, number, number, number]> = {
    a: [left, top, right, top],
    b: [right, top, right, mid],
    c: [right, mid, right, bottom],
    d: [left, bottom, right, bottom],
    e: [left, mid, left, bottom],
    f: [left, top, left, mid],
    g: [left, mid, right, mid],
  };
  const lit = SEGMENTS[char] ?? "";
  for (const [name, [x1, y1, x2, y2]] of Object.entries(segs)) {
    segmentPath(ctx, x1, y1, x2, y2, t);
    paintSegment(ctx, lit.includes(name), t * 0.5);
  }
}

function drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, on: boolean) {
  const r = h * 0.065;
  ctx.beginPath();
  ctx.arc(x + r * 1.6, y + h - r, r, 0, Math.PI * 2);
  paintSegment(ctx, on, r);
}

type Field = {
  pattern: string;
  h: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  value: string | null;
};

function createField(pattern: string, h: number): Field {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(fieldWidth(h, pattern) + 16);
  canvas.height = Math.ceil(h + 16);
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { pattern, h, canvas, ctx, texture, value: null };
}

/** Draws a fixed-width field; unused positions show as unlit "8"s. */
function paintField(field: Field, value: string) {
  if (field.value === value) return;
  field.value = value;
  const { ctx, canvas, pattern, h } = field;
  const padded = value.padStart(pattern.length, " ").slice(-pattern.length);
  ctx.fillStyle = BLACK;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  // A slight italic slant, as on most segment displays.
  ctx.transform(1, 0, -0.08, 1, (8 + h) * 0.08, 0);
  let x = 8;
  for (let i = 0; i < pattern.length; i += 1) {
    if (pattern[i] === ".") {
      drawDot(ctx, x, 8, h, padded[i] === ".");
      x += dotWidth(h);
    } else {
      drawDigit(ctx, x, 8, h, padded[i]);
      x += digitWidth(h) + h * SPACING;
    }
  }
  ctx.restore();
  field.texture.needsUpdate = true;
}

function lapTime(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return "--.--";
  return Math.min(99.99, seconds).toFixed(2);
}

const LAYOUT = [
  { key: "laps", label: "LAPS", x: 40, y: 92, h: 170, pattern: "88" },
  { key: "last", label: "LAST LAP", x: 322, y: 100, h: 155, pattern: "88.88" },
  { key: "best", label: "BEST LAP", x: 804, y: 100, h: 155, pattern: "88.88" },
  { key: "speed", label: "KM/H", x: 40, y: 388, h: 170, pattern: "88" },
  { key: "current", label: "LAP TIME", x: 322, y: 396, h: 155, pattern: "88.88" },
] as const;

type FieldKey = (typeof LAYOUT)[number]["key"];

/** standing: on its own legs, not hung on a wall. */
export function createTimingBoard(trackName: string, standing = true) {
  const disposables: Array<{ dispose: () => void }> = [];
  const keep = <T extends { dispose: () => void }>(item: T) => {
    disposables.push(item);
    return item;
  };

  // Physical board: 2.6 m wide panel on two posts, bottom edge 1.3 m up.
  const group = new THREE.Group();
  const boardW = 2.6;
  const boardH = (boardW * HEIGHT) / WIDTH;
  const bottom = 1.3;
  const centreY = bottom + boardH / 2;
  const scale = boardW / WIDTH;

  // Background: black panel with the white labels, drawn once.
  const background = document.createElement("canvas");
  background.width = WIDTH;
  background.height = HEIGHT;
  const bg = background.getContext("2d")!;
  bg.fillStyle = BLACK;
  bg.fillRect(0, 0, WIDTH, HEIGHT);
  bg.fillStyle = "#e8e8ec";
  bg.font = "bold 40px 'Arial Narrow', 'Roboto Condensed', Arial, sans-serif";
  bg.textBaseline = "top";
  for (const item of LAYOUT) bg.fillText(item.label, item.x + 8, item.y - 58);
  bg.fillStyle = "#9b9ba3";
  bg.font = "bold 30px 'Arial Narrow', Arial, sans-serif";
  bg.textAlign = "right";
  bg.textBaseline = "bottom";
  bg.fillText(trackName.toUpperCase(), WIDTH - 40, HEIGHT - 34, 330);
  const backgroundTexture = keep(new THREE.CanvasTexture(background));
  backgroundTexture.colorSpace = THREE.SRGBColorSpace;
  const faceGeometry = keep(new THREE.PlaneGeometry(boardW, boardH));
  const face = new THREE.Mesh(faceGeometry, keep(new THREE.MeshBasicMaterial({ map: backgroundTexture, toneMapped: false })));
  face.position.set(0, centreY, 0.051);
  group.add(face);

  // One small display per number, laid over the background.
  const fields = {} as Record<FieldKey, Field>;
  for (const item of LAYOUT) {
    const field = createField(item.pattern, item.h);
    keep(field.texture);
    fields[item.key] = field;
    const w = field.canvas.width;
    const h = field.canvas.height;
    const geometry = keep(new THREE.PlaneGeometry(w * scale, h * scale));
    const mesh = new THREE.Mesh(geometry, keep(new THREE.MeshBasicMaterial({ map: field.texture, toneMapped: false })));
    const cx = item.x - 8 + w / 2;
    const cy = item.y - 8 + h / 2;
    mesh.position.set((cx - WIDTH / 2) * scale, centreY - (cy - HEIGHT / 2) * scale, 0.053);
    group.add(mesh);
  }

  const frameMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.5, metalness: 0.3 }));
  const frame = new THREE.Mesh(keep(new THREE.BoxGeometry(boardW + 0.12, boardH + 0.12, 0.1)), frameMaterial);
  frame.position.y = centreY;
  frame.castShadow = standing; // not on the track under it
  group.add(frame);
  const postGeometry = keep(new THREE.BoxGeometry(0.08, centreY, 0.08));
  const footGeometry = keep(new THREE.BoxGeometry(0.12, 0.04, 0.7));
  for (const x of standing ? [-boardW / 2 + 0.25, boardW / 2 - 0.25] : []) {
    const post = new THREE.Mesh(postGeometry, frameMaterial);
    post.position.set(x, centreY / 2, -0.06);
    post.castShadow = true;
    group.add(post);
    const foot = new THREE.Mesh(footGeometry, frameMaterial);
    foot.position.set(x, 0.02, -0.06);
    group.add(foot);
  }

  const update = (data: BoardData) => {
    paintField(fields.laps, String(Math.min(99, data.laps)));
    paintField(fields.last, lapTime(data.lastLap));
    paintField(fields.best, lapTime(data.bestLap));
    paintField(fields.current, lapTime(data.currentLap));
    paintField(fields.speed, String(Math.min(99, Math.round(data.speedKmh))));
  };
  update({ laps: 0, lastLap: null, bestLap: null, currentLap: null, speedKmh: 0 });

  return {
    group,
    update,
    dispose: () => disposables.forEach((item) => item.dispose()),
  };
}
