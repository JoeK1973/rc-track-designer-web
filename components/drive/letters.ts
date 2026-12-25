// Text that changes while driving, for a headset on its own. Redrawing a
// canvas sends the headset's graphics chip a new picture, which held up a frame
// each time (Joe's Quest 2: the car hopped twice a second, as the frame rate
// panel was redrawn). Here the letters are drawn once, on one sheet, and
// changing the text only moves the corners of a few squares.

import * as THREE from "three";

const SIZE = 64;
const ROW = 84;
const SHEET = [1024, 512] as const;
const LETTERS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("") + "×·–";

type Letter = { x: number; y: number; width: number };
let sheet: { texture: THREE.CanvasTexture; letters: Map<string, Letter> } | null = null;

/** Every letter in bold Arial, made the first time it's wanted and then kept. */
function letterSheet() {
  if (sheet) return sheet;
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = SHEET;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, ...SHEET);
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold ${SIZE}px Arial, Helvetica, sans-serif`;
  const letters = new Map<string, Letter>();
  let x = 4;
  let y = 0;
  for (const letter of LETTERS) {
    const width = ctx.measureText(letter).width;
    if (x + width + 8 > SHEET[0]) {
      x = 4;
      y += ROW;
    }
    ctx.fillText(letter, x, y + SIZE);
    letters.set(letter, { x, y, width });
    x += Math.ceil(width) + 8;
  }
  const texture = new THREE.CanvasTexture(canvas); // (used as an alphaMap: white is solid)
  texture.anisotropy = 4;
  sheet = { texture, letters };
  return sheet;
}

/** x, y: the start of the line and its foot, in the panel's own pixels from its
 * top left; max: squeezed to fit this width. */
export type LettersLine = { text: string; x: number; y: number; size: number; colour: string; max?: number };

/** Lines of text on a panel of so many pixels, `unit` metres each, centred on the mesh. */
export function createLetters(width: number, height: number, unit: number, most: number, look: THREE.MeshBasicMaterialParameters = {}) {
  const { texture, letters } = letterSheet();
  const position = new THREE.BufferAttribute(new Float32Array(most * 12), 3).setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(most * 8), 2).setUsage(THREE.DynamicDrawUsage);
  const colour = new THREE.BufferAttribute(new Float32Array(most * 12), 3).setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", position);
  geometry.setAttribute("uv", uv);
  geometry.setAttribute("color", colour);
  geometry.setIndex(Array.from({ length: most }, (_, i) => [0, 1, 2, 2, 1, 3].map((k) => i * 4 + k)).flat());
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({ alphaMap: texture, vertexColors: true, transparent: true, depthWrite: false, ...look });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const tint = new THREE.Color();
  let shown = "";
  return {
    mesh,
    set(lines: LettersLine[]) {
      const key = JSON.stringify(lines);
      if (key === shown) return;
      shown = key;
      let n = 0;
      for (const line of lines) {
        const found = [...line.text].map((letter) => letters.get(letter) ?? letters.get(" ")!);
        const scale = line.size / SIZE;
        const long = found.reduce((sum, letter) => sum + letter.width, 0) * scale;
        const across = scale * (line.max && long > line.max ? line.max / long : 1);
        tint.set(line.colour);
        const top = (height / 2 - (line.y - SIZE * scale)) * unit;
        const foot = top - ROW * scale * unit;
        let x = line.x;
        for (const letter of found) {
          if (n === most) break;
          // (a pixel more each side, for its soft edge)
          const left = (x - across - width / 2) * unit;
          const right = (x + (letter.width + 1) * across - width / 2) * unit;
          const [u0, u1] = [(letter.x - 1) / SHEET[0], (letter.x + letter.width + 1) / SHEET[0]];
          const [v0, v1] = [1 - letter.y / SHEET[1], 1 - (letter.y + ROW) / SHEET[1]];
          position.array.set([left, top, 0, left, foot, 0, right, top, 0, right, foot, 0], n * 12);
          uv.array.set([u0, v0, u0, v1, u1, v0, u1, v1], n * 8);
          for (let k = 0; k < 4; k += 1) tint.toArray(colour.array, n * 12 + k * 3);
          x += letter.width * across;
          n += 1;
        }
      }
      geometry.setDrawRange(0, n * 6);
      position.needsUpdate = uv.needsUpdate = colour.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      texture.dispose(); // (only the chip's copy: it's sent again if it's wanted)
    },
  };
}
