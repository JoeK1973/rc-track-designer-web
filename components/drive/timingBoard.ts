// An LED timing board, like the ones at the side of a club track: red
// seven-segment digits (with the unlit segments faintly visible) on a black
// panel, standing just off the right-hand edge of the track as seen from the
// rostrum.

import * as THREE from "three";

export type BoardData = {
  laps: number;
  lastLap: number | null;
  bestLap: number | null;
  currentLap: number | null;
  speedKmh: number;
};

const WIDTH = 1280;
const HEIGHT = 640;
const LIT = "#ff3418";
const UNLIT = "rgba(120, 18, 10, 0.32)";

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

function drawDigit(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, char: string) {
  const w = h * 0.52;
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
    const on = lit.includes(name);
    ctx.fillStyle = on ? LIT : UNLIT;
    ctx.shadowBlur = on ? h * 0.12 : 0;
    ctx.fill();
  }
  return w;
}

function drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, on: boolean) {
  const r = h * 0.065;
  ctx.beginPath();
  ctx.arc(x + r * 1.6, y + h - r, r, 0, Math.PI * 2);
  ctx.fillStyle = on ? LIT : UNLIT;
  ctx.shadowBlur = on ? h * 0.12 : 0;
  ctx.fill();
  return r * 3.2;
}

/**
 * Draws a fixed-width field, e.g. pattern "88.88" with value "12.34".
 * Unused positions show as unlit "8"s, like a real LED board.
 */
function drawField(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, pattern: string, value: string) {
  const padded = value.padStart(pattern.length, " ").slice(-pattern.length);
  ctx.save();
  ctx.shadowColor = LIT;
  // A slight italic slant, as on most segment displays.
  ctx.transform(1, 0, -0.08, 1, (y + h) * 0.08, 0);
  let cx = x;
  for (let i = 0; i < pattern.length; i += 1) {
    if (pattern[i] === ".") {
      cx += drawDot(ctx, cx, y, h, padded[i] === ".");
    } else {
      cx += drawDigit(ctx, cx, y, h, padded[i]) + h * 0.12;
    }
  }
  ctx.restore();
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number) {
  ctx.save();
  ctx.fillStyle = "#e8e8ec";
  ctx.font = "bold 40px 'Arial Narrow', 'Roboto Condensed', Arial, sans-serif";
  ctx.textBaseline = "top";
  ctx.fillText(text, x, y);
  ctx.restore();
}

function lapTime(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return "--.--";
  return Math.min(99.99, seconds).toFixed(2);
}

export function createTimingBoard(trackName: string) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  let lastKey = "";
  const draw = (data: BoardData) => {
    const fields = {
      laps: String(Math.min(99, data.laps)),
      last: lapTime(data.lastLap),
      best: lapTime(data.bestLap),
      current: lapTime(data.currentLap),
      speed: String(Math.min(99, Math.round(data.speedKmh))),
    };
    const key = Object.values(fields).join("|");
    if (key === lastKey) return;
    lastKey = key;

    ctx.fillStyle = "#0a0a0b";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    label(ctx, "LAPS", 48, 34);
    label(ctx, "LAST LAP", 330, 34);
    label(ctx, "BEST LAP", 812, 34);
    drawField(ctx, 40, 92, 170, "88", fields.laps);
    drawField(ctx, 322, 100, 155, "88.88", fields.last);
    drawField(ctx, 804, 100, 155, "88.88", fields.best);

    label(ctx, "KM/H", 48, 330);
    label(ctx, "LAP TIME", 330, 330);
    drawField(ctx, 40, 388, 170, "88", fields.speed);
    drawField(ctx, 322, 396, 155, "88.88", fields.current);

    ctx.save();
    ctx.fillStyle = "#9b9ba3";
    ctx.font = "bold 30px 'Arial Narrow', Arial, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(trackName.toUpperCase(), WIDTH - 40, HEIGHT - 34, 330);
    ctx.restore();
    texture.needsUpdate = true;
  };
  draw({ laps: 0, lastLap: null, bestLap: null, currentLap: null, speedKmh: 0 });

  // Physical board: 2.6 m wide panel on two posts, bottom edge 1.3 m up.
  const group = new THREE.Group();
  const boardW = 2.6;
  const boardH = (boardW * HEIGHT) / WIDTH;
  const bottom = 1.3;
  const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.5, metalness: 0.3 });
  const frameGeometry = new THREE.BoxGeometry(boardW + 0.12, boardH + 0.12, 0.1);
  const frame = new THREE.Mesh(frameGeometry, frameMaterial);
  frame.position.y = bottom + boardH / 2;
  frame.castShadow = true;
  group.add(frame);
  const faceGeometry = new THREE.PlaneGeometry(boardW, boardH);
  const faceMaterial = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  const face = new THREE.Mesh(faceGeometry, faceMaterial);
  face.position.set(0, bottom + boardH / 2, 0.051);
  group.add(face);
  const postGeometry = new THREE.BoxGeometry(0.08, bottom + boardH / 2, 0.08);
  for (const x of [-boardW / 2 + 0.25, boardW / 2 - 0.25]) {
    const post = new THREE.Mesh(postGeometry, frameMaterial);
    post.position.set(x, (bottom + boardH / 2) / 2, -0.06);
    post.castShadow = true;
    group.add(post);
  }
  const footGeometry = new THREE.BoxGeometry(0.12, 0.04, 0.7);
  for (const x of [-boardW / 2 + 0.25, boardW / 2 - 0.25]) {
    const foot = new THREE.Mesh(footGeometry, frameMaterial);
    foot.position.set(x, 0.02, -0.06);
    group.add(foot);
  }

  return {
    group,
    update: draw,
    dispose: () => {
      texture.dispose();
      frameMaterial.dispose();
      frameGeometry.dispose();
      faceGeometry.dispose();
      faceMaterial.dispose();
      postGeometry.dispose();
      footGeometry.dispose();
    },
  };
}
