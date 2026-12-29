// The race information board on the hall's wall (/models/info_board.glb): red
// LED digits for the round, time, heat, laps and the first ten cars. Its LEDs
// are one mesh whose texture coordinates point each dot at its digit's column
// and segment's row in a little texture, so lighting a number only changes
// that texture. The Godot game's scripts/info_board.gd is the same.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { BoardState } from "@/lib/online/raceBoard";

const COLUMNS = 32;
const ROWS = 8;
const COLON = 31;
/** Segments a to g, as bits. */
export const DIGITS: Record<string, number> = { 0: 63, 1: 6, 2: 91, 3: 79, 4: 102, 5: 109, 6: 125, 7: 7, 8: 127, 9: 111, " ": 0 };

const number = (n: number, width: number) => (n > 0 ? String(n).slice(-width).padStart(width) : " ".repeat(width));

/** All 29 digits: round, time, heat, laps, then the cars by position. */
export function boardDigits(state: BoardState) {
  let time = "    ";
  if (state.timer !== null) {
    const s = Math.min(5999, Math.max(0, Math.trunc(state.timer)));
    time = String(Math.floor(s / 60)).padStart(2, "0") + String(s % 60).padStart(2, "0");
  }
  const cars = Array.from({ length: 10 }, (_, i) => number(state.rows[i]?.car ?? 0, 2)).join("");
  return number(state.round, 1) + time + number(state.number, 2) + number(state.laps, 2) + cars;
}

export function createInfoBoard() {
  const group = new THREE.Group();
  const data = new Uint8Array(COLUMNS * ROWS * 4);
  const texture = new THREE.DataTexture(data, COLUMNS, ROWS);
  texture.colorSpace = THREE.SRGBColorSpace;
  const leds = new THREE.MeshStandardMaterial({
    color: 0x2a0503,
    roughness: 0.35,
    emissive: 0xffffff,
    emissiveMap: texture,
    emissiveIntensity: 1.6,
    side: THREE.DoubleSide,
  });
  const disposables: Array<{ dispose: () => void }> = [texture, leds];
  let shown = "";
  let disposed = false;
  new GLTFLoader().load("/models/info_board.glb", (gltf) => {
    gltf.scene.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      disposables.push(mesh.geometry, mesh.material as THREE.Material);
      if (mesh.name === "LEDs") mesh.material = leds;
    });
    if (disposed) {
      disposables.forEach((d) => d.dispose());
      return;
    }
    gltf.scene.rotation.y = Math.PI / 2; // its front faces -X
    gltf.scene.position.set(0, -0.5, 0.03);
    group.add(gltf.scene);
  });
  return {
    group,
    update(state: BoardState) {
      const digits = boardDigits(state);
      if (digits === shown) return;
      shown = digits;
      data.fill(0);
      const light = (column: number, row: number) => data.set([255, 26, 13, 255], (row * COLUMNS + column) * 4);
      [...digits].forEach((digit, column) => {
        for (let s = 0; s < 7; s += 1) if ((DIGITS[digit] ?? 0) & (1 << s)) light(column, s);
      });
      if (digits[1] !== " ") light(COLON, 0);
      texture.needsUpdate = true;
    },
    dispose() {
      disposed = true;
      disposables.forEach((d) => d.dispose());
    },
  };
}
