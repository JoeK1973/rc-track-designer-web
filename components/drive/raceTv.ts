// The TV on the hall's wall: the race clock, the heat or final number and
// everyone's predicted result, average and best lap. Drawn only when something
// on it changes. The Godot game's scripts/race_tv.gd is the same.

import * as THREE from "three";
import { BOARD_SIZES } from "@/lib/hallBoards";
import type { BoardState } from "@/lib/online/raceBoard";
import { createLetters } from "./letters";

const W = 1280;
const H = 720;
const FRAME = 0.015;
const GREEN = "#128a2e";
const BLUE = "#1d3fd1";
const FONT = "Arial, Helvetica, sans-serif";

/** light: for a headset on its own, half as sharp, and the clock ticks without redrawing the picture. */
export function createRaceTv(anisotropy: number, light = false) {
  const sharpness = light ? 0.5 : 1;
  const group = new THREE.Group();
  const [width, height] = BOARD_SIZES.tv;
  const body = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.35 });
  const casing = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.045), body);
  const canvas = document.createElement("canvas");
  canvas.width = W * sharpness;
  canvas.height = H * sharpness;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(sharpness, sharpness);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  const glass = new THREE.MeshBasicMaterial({ map: texture, color: 0xdedede, toneMapped: false });
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(width - FRAME * 2, height - FRAME * 2), glass);
  picture.position.z = 0.0235;
  group.add(casing, picture);
  const ticking = light ? createLetters(W, H, (width - FRAME * 2) / W, 8, { toneMapped: false }) : null;
  if (ticking) {
    ticking.mesh.position.z = 0.0275;
    group.add(ticking.mesh);
  }

  /** Text from x (or, aligned right, up to x), cut to its width. */
  const text = (words: string | number, x: number, y: number, font: string, colour: string, max = 0, right = false) => {
    ctx.font = font;
    ctx.fillStyle = colour;
    let shownText = String(words);
    while (max > 0 && shownText.length > 1 && ctx.measureText(shownText).width > max) shownText = shownText.slice(0, -1);
    ctx.textAlign = right ? "right" : "left";
    ctx.fillText(shownText, x, y);
  };

  let shown = "";
  return {
    group,
    update(state: BoardState) {
      const timer = state.timer === null ? null : Math.min(5999, Math.max(0, Math.trunc(state.timer)));
      const clock = timer === null ? "--:--" : `${String(Math.floor(timer / 60)).padStart(2, "0")}:${String(timer % 60).padStart(2, "0")}`;
      ticking?.set([{ text: clock, x: 36, y: 142, size: 140, colour: "#000000" }]);
      const key = JSON.stringify([ticking ? 0 : timer, state.number, state.title, state.caption, state.rows]);
      if (key === shown) return;
      shown = key;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      if (!ticking) text(clock, 36, 142, `bold 140px ${FONT}`, "#000000");
      if (state.number > 0) text(state.number, 1244, 142, `bold 140px ${FONT}`, "#000000", 0, true);
      text(state.title, 470, 78, `bold 34px ${FONT}`, "#4a4f57", 610);
      text(state.caption, 470, 128, `bold 30px ${FONT}`, "#7a808a", 610);
      ctx.fillStyle = BLUE;
      ctx.fillRect(0, 168, W, 8);
      const heading = `italic bold 32px ${FONT}`;
      text("Pos", 36, 222, heading, BLUE);
      text("Car", 122, 222, heading, BLUE);
      text("Name", 214, 222, heading, BLUE);
      text("Predicted", 600, 222, heading, BLUE);
      text("Average", 1092, 222, heading, BLUE, 0, true);
      text("Best", 1244, 222, heading, BLUE, 0, true);
      const row = `bold 33px ${FONT}`;
      state.rows.slice(0, 10).forEach((r, i) => {
        const y = 272 + i * 47;
        text(i + 1, 84, y, row, GREEN, 0, true);
        text(r.car, 176, y, row, GREEN, 0, true);
        text(r.name, 214, y, row, GREEN, 370);
        text(r.predicted, 600, y, row, GREEN);
        text(r.place, 838, y, row, GREEN);
        text(r.average, 1092, y, row, GREEN, 0, true);
        text(r.best, 1244, y, row, GREEN, 0, true);
      });
      texture.needsUpdate = true;
    },
    dispose() {
      ticking?.dispose();
      for (const d of [casing.geometry, picture.geometry, body, glass, texture]) d.dispose();
    },
  };
}
