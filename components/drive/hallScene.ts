// The indoor venue for the driving simulator: a sports hall with blockwork
// walls, a varnished wooden floor and overhead lighting, with dark race
// carpet, foil-wrapped barrier pipes, rubber corner markers and a driver
// rostrum. All textures are drawn procedurally, so nothing is downloaded.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  rostrumPlacement,
  OVAL_LOOP_RADIUS,
  type BuiltTrack,
  type RostrumSide,
} from "./trackGeometry";
import { BUMP_HEIGHT, BUMP_RADIUS } from "./carPhysics";
import {
  effectiveMargins,
  HALL_SIDES,
  MIN_HALL,
  ROSTRUM_ROOM,
  TABLE_ROOM,
  WALL_DEPTH,
  type HallMargins,
  type HallSide,
} from "@/lib/hallMargins";

/** Height of the rostrum deck above the floor (metres). */
export const ROSTRUM_HEIGHT = 1.0;
/** Height of the rostrum handrail above the deck (metres). */
export const ROSTRUM_RAIL_HEIGHT = 1.0;
const HALL_HEIGHT = 7.5;

type Keep = <T extends { dispose: () => void }>(item: T) => T;

/* ------------------------------------------------------------------ */
/* Procedural textures                                                 */
/* ------------------------------------------------------------------ */

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return { element, ctx: element.getContext("2d")! };
}

/** Seeded random so the hall looks the same every time. */
function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toTexture(element: HTMLCanvasElement, renderer: THREE.WebGLRenderer, colour = true) {
  const texture = new THREE.CanvasTexture(element);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

/** Draws a soft blob that wraps around the tile edges (for seamless noise). */
function wrappedBlob(ctx: CanvasRenderingContext2D, size: number, x: number, y: number, r: number, colour: string) {
  for (const ox of [-size, 0, size]) {
    for (const oy of [-size, 0, size]) {
      const cx = x + ox;
      const cy = y + oy;
      if (cx + r < 0 || cy + r < 0 || cx - r > size || cy - r > size) continue;
      const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      gradient.addColorStop(0, colour);
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  }
}

function addPixelNoise(ctx: CanvasRenderingContext2D, size: number, amount: number, random: () => number) {
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (random() - 0.5) * amount;
    image.data[i] += n;
    image.data[i + 1] += n;
    image.data[i + 2] += n;
  }
  ctx.putImageData(image, 0, 0);
}

/** Dark needle-punch race carpet. One tile covers CARPET_TILE metres. */
const CARPET_TILE = 2;
function makeCarpetTextures(renderer: THREE.WebGLRenderer) {
  const size = 1024;
  const random = seededRandom(7);
  const { element, ctx } = canvas(size, size);
  ctx.fillStyle = "#2a2c30";
  ctx.fillRect(0, 0, size, size);
  // Large soft mottling (wear and pile direction).
  for (let i = 0; i < 260; i += 1) {
    const light = random() > 0.5;
    wrappedBlob(
      ctx,
      size,
      random() * size,
      random() * size,
      20 + random() * 120,
      light ? "rgba(120,124,132,0.05)" : "rgba(0,0,0,0.08)"
    );
  }
  // Fibre flecks.
  for (let i = 0; i < 26000; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const shade = random();
    ctx.fillStyle =
      shade > 0.97 ? "rgba(170,172,178,0.5)" : shade > 0.5 ? "rgba(95,98,106,0.35)" : "rgba(10,10,12,0.4)";
    const angle = random() * Math.PI;
    const length = 1 + random() * 3;
    ctx.fillRect(x, y, Math.cos(angle) * length + 1, Math.sin(angle) * length + 1);
  }
  addPixelNoise(ctx, size, 26, random);
  const map = toTexture(element, renderer);

  // Bump: fine fibre noise only.
  const bump = canvas(256, 256);
  const bumpImage = bump.ctx.createImageData(256, 256);
  for (let i = 0; i < bumpImage.data.length; i += 4) {
    const v = 110 + random() * 120;
    bumpImage.data[i] = v;
    bumpImage.data[i + 1] = v;
    bumpImage.data[i + 2] = v;
    bumpImage.data[i + 3] = 255;
  }
  bump.ctx.putImageData(bumpImage, 0, 0);
  const bumpMap = toTexture(bump.element, renderer, false);
  return { map, bumpMap };
}

/** Wooden floor texture tile size (the photo texture covers 1.7 m). */
const FLOOR_TILE = 1.7;
function makeFloorTexture(renderer: THREE.WebGLRenderer) {
  const size = 1024;
  const random = seededRandom(21);
  const { element, ctx } = canvas(size, size);
  const stripPx = size / (FLOOR_TILE / 0.065); // 65 mm strips
  for (let row = 0; row * stripPx < size; row += 1) {
    let x = -random() * 400;
    while (x < size) {
      const length = 280 + random() * 520;
      const hue = 30 + random() * 8;
      const light = 58 + random() * 12;
      ctx.fillStyle = `hsl(${hue}, ${48 + random() * 12}%, ${light}%)`;
      ctx.fillRect(x, row * stripPx, length, stripPx);
      // Grain.
      for (let g = 0; g < 14; g += 1) {
        ctx.fillStyle = `rgba(120,70,20,${0.04 + random() * 0.08})`;
        const gy = row * stripPx + random() * stripPx;
        ctx.fillRect(x, gy, length, 0.6 + random() * 1.2);
      }
      // End joint.
      ctx.fillStyle = "rgba(70,40,10,0.35)";
      ctx.fillRect(x, row * stripPx, 1.5, stripPx);
      x += length;
    }
    ctx.fillStyle = "rgba(70,40,10,0.25)";
    ctx.fillRect(0, row * stripPx, size, 1);
  }
  addPixelNoise(ctx, size, 10, random);
  return toTexture(element, renderer);
}

/** Painted concrete blockwork (440 × 215 mm blocks). One tile = 10 × 20 blocks. */
const BLOCK_W = 0.44;
const BLOCK_H = 0.215;
function makeBlockTextures(renderer: THREE.WebGLRenderer) {
  const width = 1024;
  const height = 1024;
  const random = seededRandom(5);
  const { element, ctx } = canvas(width, height);
  const bump = canvas(width, height);
  ctx.fillStyle = "#a99877";
  ctx.fillRect(0, 0, width, height);
  bump.ctx.fillStyle = "#202020";
  bump.ctx.fillRect(0, 0, width, height);
  const bw = width / 10;
  const bh = height / 20;
  const mortar = 3;
  for (let row = 0; row < 20; row += 1) {
    const offset = row % 2 === 0 ? 0 : bw / 2;
    for (let col = -1; col < 11; col += 1) {
      const x = col * bw + offset;
      const y = row * bh;
      const l = 70 + random() * 5;
      ctx.fillStyle = `hsl(${38 + random() * 4}, ${30 + random() * 6}%, ${l}%)`;
      ctx.fillRect(x + mortar / 2, y + mortar / 2, bw - mortar, bh - mortar);
      bump.ctx.fillStyle = "#d0d0d0";
      bump.ctx.fillRect(x + mortar / 2, y + mortar / 2, bw - mortar, bh - mortar);
      // Porous speckle.
      for (let s = 0; s < 90; s += 1) {
        ctx.fillStyle = random() > 0.5 ? "rgba(90,75,50,0.18)" : "rgba(255,250,235,0.18)";
        ctx.fillRect(x + random() * bw, y + random() * bh, 1.5, 1.5);
      }
    }
  }
  addPixelNoise(ctx, width, 8, random);
  addPixelNoise(bump.ctx, width, 40, random);
  return { map: toTexture(element, renderer), bumpMap: toTexture(bump.element, renderer, false) };
}

/** Vertical shading for the walls: darker where they meet the floor and ceiling. */
function makeWallShadeTexture() {
  const { element, ctx } = canvas(4, 256);
  const gradient = ctx.createLinearGradient(0, 256, 0, 0); // bottom (v=0) to top (v=1)
  gradient.addColorStop(0, "rgb(120,120,120)");
  gradient.addColorStop(0.03, "rgb(185,185,185)");
  gradient.addColorStop(0.12, "rgb(238,238,238)");
  gradient.addColorStop(0.3, "rgb(255,255,255)");
  gradient.addColorStop(0.88, "rgb(250,250,250)");
  gradient.addColorStop(1, "rgb(170,170,170)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 4, 256);
  const texture = new THREE.CanvasTexture(element);
  texture.channel = 1;
  return texture;
}

function makeCheckerTexture() {
  const { element, ctx } = canvas(64, 16);
  for (let x = 0; x < 8; x += 1) {
    for (let y = 0; y < 2; y += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "#f4f4f4" : "#111111";
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
  }
  const texture = new THREE.CanvasTexture(element);
  texture.wrapS = THREE.RepeatWrapping;
  texture.magFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeBackboardTexture() {
  const { element, ctx } = canvas(256, 150);
  ctx.fillStyle = "#f7f7f5";
  ctx.fillRect(0, 0, 256, 150);
  ctx.strokeStyle = "#d9481c";
  ctx.lineWidth = 7;
  ctx.strokeRect(6, 6, 244, 138);
  ctx.strokeRect(88, 64, 80, 62);
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeBannerTexture(text: string) {
  const { element, ctx } = canvas(1024, 128);
  ctx.fillStyle = "#f4d21c";
  ctx.fillRect(0, 0, 1024, 128);
  ctx.strokeStyle = "#1a1a1a";
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 1008, 112);
  ctx.fillStyle = "#151515";
  ctx.font = "bold 64px Arial, Helvetica, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 512, 68, 960);
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeExitSignTexture() {
  const { element, ctx } = canvas(128, 48);
  ctx.fillStyle = "#16a34a";
  ctx.fillRect(0, 0, 128, 48);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 26px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("EXIT", 70, 25);
  ctx.fillRect(10, 20, 22, 8);
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Loads a tiling texture from /public. */
function loadTexture(renderer: THREE.WebGLRenderer, keep: Keep, path: string, colour: boolean) {
  return new Promise<THREE.Texture>((resolve, reject) =>
    new THREE.TextureLoader().load(
      path,
      (texture) => {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        if (colour) texture.colorSpace = THREE.SRGBColorSpace;
        resolve(keep(texture));
      },
      undefined,
      reject
    )
  );
}

/** Multiplies an ambient-occlusion image into a colour image (both the same size). */
function multiplyAo(colour: THREE.Texture, ao: THREE.Texture) {
  const image = colour.image as HTMLImageElement;
  const { element, ctx } = canvas(image.width, image.height);
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(ao.image as HTMLImageElement, 0, 0);
  const texture = new THREE.CanvasTexture(element);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = colour.anisotropy;
  return texture;
}

/**
 * Material settings for things painted or stuck flat onto a surface (lines,
 * tape, start line): pulled towards the camera in the depth test so they
 * never flicker against the surface underneath.
 */
const DECAL = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 } as const;

/** Barrier beam cross-section (m): square foam wrapped in tape. */
const BEAM_W = 0.064;
const BEAM_H = 0.05;
const BEAM_CORNER = 0.008;
/** The tape texture covers once round the beam and 0.3 m along it. */
const TAPE_TILE = 0.3;

/** A square beam with rounded edges, lying along x, standing on y = 0. */
function beamGeometry(length: number) {
  // Cross-section in (z, y), anticlockwise, rounded corners.
  const section: Array<[number, number]> = [];
  const hw = BEAM_W / 2;
  const corners: Array<[number, number, number]> = [
    [hw - BEAM_CORNER, BEAM_CORNER, -Math.PI / 2],
    [hw - BEAM_CORNER, BEAM_H - BEAM_CORNER, 0],
    [-hw + BEAM_CORNER, BEAM_H - BEAM_CORNER, Math.PI / 2],
    [-hw + BEAM_CORNER, BEAM_CORNER, Math.PI],
  ];
  for (const [cz, cy, start] of corners) {
    for (let i = 0; i <= 4; i += 1) {
      const a = start + (i / 4) * (Math.PI / 2);
      section.push([cz + Math.cos(a) * BEAM_CORNER, cy + Math.sin(a) * BEAM_CORNER]);
    }
  }
  section.push(section[0]);
  const along: number[] = [0];
  for (let i = 1; i < section.length; i += 1) {
    along.push(along[i - 1] + Math.hypot(section[i][0] - section[i - 1][0], section[i][1] - section[i - 1][1]));
  }
  const perimeter = along[along.length - 1];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const end of [-1, 1]) {
    const x = (end * length) / 2;
    section.forEach(([z, y], i) => {
      positions.push(x, y, z);
      uvs.push(along[i] / perimeter, x / TAPE_TILE);
    });
  }
  const n = section.length;
  // Wound so the faces point outwards (inward-facing sides showed the beam's
  // base, which then fought with the carpet and flickered).
  for (let i = 0; i < n - 1; i += 1) indices.push(i, n + i, i + 1, i + 1, n + i, n + i + 1);
  // End caps.
  for (const [end, flip] of [[-1, true], [1, false]] as Array<[number, boolean]>) {
    const start = positions.length / 3;
    const x = (end * length) / 2;
    positions.push(x, BEAM_H / 2, 0);
    uvs.push(0.5, x / TAPE_TILE);
    section.forEach(([z, y]) => {
      positions.push(x, y, z);
      uvs.push(0.5 + z / BEAM_W, x / TAPE_TILE + y / TAPE_TILE);
    });
    for (let i = 0; i < n - 1; i += 1) {
      if (flip) indices.push(start, start + 1 + i, start + 2 + i);
      else indices.push(start, start + 2 + i, start + 1 + i);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Scales a geometry's UVs so a shared tiling texture keeps a fixed real-world size. */
function scaleUv(geometry: THREE.BufferGeometry, su: number, sv: number) {
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
  return geometry;
}

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

function box(
  keep: Keep,
  parent: THREE.Object3D,
  material: THREE.Material,
  size: [number, number, number],
  position: [number, number, number],
  options: { cast?: boolean; receive?: boolean; rotationY?: number } = {}
) {
  const mesh = new THREE.Mesh(keep(new THREE.BoxGeometry(...size)), material);
  mesh.position.set(...position);
  if (options.rotationY) mesh.rotation.y = options.rotationY;
  mesh.castShadow = options.cast ?? false;
  mesh.receiveShadow = options.receive ?? false;
  parent.add(mesh);
  return mesh;
}

/** A tube between two points. */
function tube(
  keep: Keep,
  parent: THREE.Object3D,
  material: THREE.Material,
  radius: number,
  a: THREE.Vector3,
  b: THREE.Vector3,
  cast = false
) {
  const direction = new THREE.Vector3().subVectors(b, a);
  const length = direction.length();
  const mesh = new THREE.Mesh(keep(new THREE.CylinderGeometry(radius, radius, length, 10)), material);
  mesh.position.copy(a).addScaledVector(direction, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = cast;
  parent.add(mesh);
  return mesh;
}

export type HallBounds = { minX: number; maxX: number; minZ: number; maxZ: number; height: number };

/* ------------------------------------------------------------------ */
/* The venue                                                           */
/* ------------------------------------------------------------------ */

export function buildEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  track: BuiltTrack,
  trackLength: number,
  trackWidth: number,
  rostrumSide: RostrumSide,
  bannerText: string,
  trackMargins: HallMargins | null = null
) {
  const disposables: Array<{ dispose: () => void }> = [];
  const keep: Keep = (item) => {
    disposables.push(item);
    return item;
  };
  const random = seededRandom(99);
  const placement = rostrumPlacement(rostrumSide, trackLength, trackWidth, trackMargins);

  // Hall size: the track plus the gap on each side, with room for the rostrum.
  const margins = effectiveMargins(trackMargins, rostrumSide);
  const wallAt = (side: HallSide) => margins[side].gap + WALL_DEPTH;
  const bounds: HallBounds = {
    minX: -wallAt("left"),
    maxX: trackLength + wallAt("right"),
    minZ: -wallAt("top"),
    maxZ: trackWidth + wallAt("bottom"),
    height: HALL_HEIGHT,
  };
  // Tiny tracks: extra length goes on the far side from the rostrum, extra
  // width on both.
  const least = MIN_HALL + 2 * WALL_DEPTH;
  const shortX = Math.max(0, least - (bounds.maxX - bounds.minX));
  const shortZ = Math.max(0, least - (bounds.maxZ - bounds.minZ));
  const toMinX = { right: 1, left: 0, top: 0.5, bottom: 0.5 }[rostrumSide];
  const toMinZ = { bottom: 1, top: 0, left: 0.5, right: 0.5 }[rostrumSide];
  bounds.minX -= shortX * toMinX;
  bounds.maxX += shortX * (1 - toMinX);
  bounds.minZ -= shortZ * toMinZ;
  bounds.maxZ += shortZ * (1 - toMinZ);
  const hallW = bounds.maxX - bounds.minX;
  const hallD = bounds.maxZ - bounds.minZ;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const hall = new THREE.Group();
  scene.add(hall);

  // Wooden sports floor: photo textures (Poly Haven "Wood Floor", CC0), with
  // the generated floor shown until they've loaded.
  const floorMaterial = keep(
    new THREE.MeshStandardMaterial({ map: keep(makeFloorTexture(renderer)), roughness: 0.32, metalness: 0 })
  );
  const loader = new THREE.TextureLoader();
  const photo = (file: string, colour: boolean) =>
    new Promise<THREE.Texture>((resolve, reject) =>
      loader.load(
        `/textures/wood_floor/${file}`,
        (texture) => {
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.RepeatWrapping;
          texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
          if (colour) texture.colorSpace = THREE.SRGBColorSpace;
          resolve(keep(texture));
        },
        undefined,
        reject
      )
    );
  void Promise.all([
    photo("wood_floor_diff_2k.jpg", true),
    photo("wood_floor_nor_gl_2k.jpg", false),
    photo("wood_floor_arm_2k.jpg", false),
  ])
    .then(([diffuse, normal, arm]) => {
      floorMaterial.map = diffuse;
      floorMaterial.normalMap = normal;
      floorMaterial.normalScale.set(0.6, 0.6);
      // Varnished: the texture's roughness (green channel), scaled down.
      floorMaterial.roughnessMap = arm;
      floorMaterial.roughness = 0.55;
      floorMaterial.color.set(0xfff4e6);
      floorMaterial.needsUpdate = true;
    })
    .catch(() => undefined);
  const floor = new THREE.Mesh(
    keep(scaleUv(new THREE.PlaneGeometry(hallW, hallD), hallW / FLOOR_TILE, hallD / FLOOR_TILE)),
    floorMaterial
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, -0.003, cz);
  floor.receiveShadow = true;
  hall.add(floor);

  // The race carpet covers 0.45 m past the track all round, or up to the wall.
  const over = (side: HallSide) => Math.min(0.45, wallAt(side));
  const carpetX = -over("left");
  const carpetZ = -over("top");
  const carpetW = trackLength + over("left") + over("right");
  const carpetD = trackWidth + over("top") + over("bottom");

  // Court markings on the wood, only the parts outside the carpet: they are
  // pulled towards the camera, so they would show through it.
  const lineMaterials = [
    keep(new THREE.MeshStandardMaterial({ color: 0xf5f5f0, roughness: 0.4, ...DECAL })),
    keep(new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4, ...DECAL })),
    keep(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, ...DECAL })),
  ];
  const courtRect = (inset: number, material: THREE.Material, y: number) => {
    const x0 = bounds.minX + inset;
    const x1 = bounds.maxX - inset;
    const z0 = bounds.minZ + inset;
    const z1 = bounds.maxZ - inset;
    const w = 0.05;
    const add = (sx: number, sz: number, px: number, pz: number) => {
      const line = new THREE.Mesh(keep(new THREE.PlaneGeometry(sx, sz)), material);
      line.rotation.x = -Math.PI / 2;
      line.position.set(px, y, pz);
      line.receiveShadow = true;
      hall.add(line);
    };
    // A line from a to b, less what the carpet (from..to) covers of it.
    const pieces = (a: number, b: number, crosses: boolean, from: number, to: number) =>
      (crosses
        ? [
            [a, Math.min(b, from)],
            [Math.max(a, to), b],
          ]
        : [[a, b]]
      ).filter(([p, q]) => q > p);
    for (const z of [z0, z1])
      for (const [p, q] of pieces(x0, x1, z > carpetZ && z < carpetZ + carpetD, carpetX, carpetX + carpetW))
        add(q - p, w, (p + q) / 2, z);
    for (const x of [x0, x1])
      for (const [p, q] of pieces(z0, z1, x > carpetX && x < carpetX + carpetW, carpetZ, carpetZ + carpetD))
        add(w, q - p, x, (p + q) / 2);
  };
  courtRect(0.9, lineMaterials[0], -0.002);
  courtRect(1.6, lineMaterials[1], -0.0021);
  courtRect(2.2, lineMaterials[2], -0.0022);

  // Walls ---------------------------------------------------------------
  const blocks = makeBlockTextures(renderer);
  keep(blocks.map);
  keep(blocks.bumpMap);
  const wallShade = keep(makeWallShadeTexture());
  const wallMaterial = keep(
    new THREE.MeshStandardMaterial({
      map: blocks.map,
      bumpMap: blocks.bumpMap,
      bumpScale: 1.2,
      roughness: 0.85,
      aoMap: wallShade,
      aoMapIntensity: 1,
    })
  );
  void Promise.all([
    loadTexture(renderer, keep, "/textures/wall/wall_diff.jpg", true),
    loadTexture(renderer, keep, "/textures/wall/wall_ao.jpg", false),
    loadTexture(renderer, keep, "/textures/wall/wall_nor_gl.jpg", false),
  ])
    .then(([colour, ao, normal]) => {
      wallMaterial.map = keep(multiplyAo(colour, ao));
      wallMaterial.normalMap = normal;
      wallMaterial.bumpMap = null;
      wallMaterial.color.setRGB(1.3, 1.27, 1.2); // lighter, warmer paint
      wallMaterial.needsUpdate = true;
    })
    .catch(() => undefined);
  const tileW = BLOCK_W * 10;
  const tileH = BLOCK_H * 20;
  const walls: Array<{ length: number; x: number; z: number; rot: number }> = [
    { length: hallW, x: cx, z: bounds.minZ, rot: 0 },
    { length: hallW, x: cx, z: bounds.maxZ, rot: Math.PI },
    { length: hallD, x: bounds.minX, z: cz, rot: Math.PI / 2 },
    { length: hallD, x: bounds.maxX, z: cz, rot: -Math.PI / 2 },
  ];
  const skirtingMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.7 }));
  for (const wall of walls) {
    const mesh = new THREE.Mesh(
      keep(scaleUv(new THREE.PlaneGeometry(wall.length, HALL_HEIGHT), wall.length / tileW, HALL_HEIGHT / tileH)),
      wallMaterial
    );
    mesh.position.set(wall.x, HALL_HEIGHT / 2, wall.z);
    mesh.rotation.y = wall.rot;
    mesh.receiveShadow = true;
    mesh.userData.noBake = true;
    // uv1: height up the wall, for the shading gradient.
    const position = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const uv1 = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i += 1) uv1[i * 2 + 1] = (position.getY(i) + HALL_HEIGHT / 2) / HALL_HEIGHT;
    mesh.geometry.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
    hall.add(mesh);
    const skirting = new THREE.Mesh(keep(new THREE.PlaneGeometry(wall.length, 0.12)), skirtingMaterial);
    skirting.position.set(wall.x, 0.06, wall.z);
    skirting.rotation.y = wall.rot;
    skirting.translateZ(0.005);
    hall.add(skirting);
  }

  // High windows along one long wall and an end wall.
  const windowMaterial = keep(
    new THREE.MeshStandardMaterial({ color: 0xdfe8f0, emissive: 0xe8f0f8, emissiveIntensity: 1.4, roughness: 0.2 })
  );
  const frameMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x5b6168, roughness: 0.5, metalness: 0.4 }));
  const windowCount = Math.max(2, Math.floor(hallW / 3.2));
  for (let i = 0; i < windowCount; i += 1) {
    const x = bounds.minX + (hallW * (i + 0.5)) / windowCount;
    box(keep, hall, frameMaterial, [2.3, 1.5, 0.06], [x, 5.6, bounds.minZ + 0.03]).userData.noBake = true;
    box(keep, hall, windowMaterial, [2.1, 1.3, 0.02], [x, 5.6, bounds.minZ + 0.07]).userData.noBake = true;
    box(keep, hall, frameMaterial, [0.05, 1.3, 0.03], [x, 5.6, bounds.minZ + 0.085]).userData.noBake = true;
  }
  box(keep, hall, frameMaterial, [0.06, 1.8, 4.6], [bounds.maxX - 0.03, 5.8, cz]).userData.noBake = true;
  box(keep, hall, windowMaterial, [0.02, 1.6, 4.4], [bounds.maxX - 0.07, 5.8, cz]).userData.noBake = true;

  // Ceiling, steel roof beams and light fittings ------------------------
  const ceiling = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(hallW, hallD)),
    // Lit by bounce light from the floor, which the scene doesn't simulate.
    keep(new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.9, emissive: 0x9a9da2, emissiveIntensity: 0.55 }))
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(cx, HALL_HEIGHT, cz);
  ceiling.userData.noBake = true;
  hall.add(ceiling);
  const beamMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x6b7480, roughness: 0.6, metalness: 0.5 }));
  const beamCount = Math.max(2, Math.round(hallW / 5));
  for (let i = 0; i <= beamCount; i += 1) {
    const x = bounds.minX + (hallW * i) / beamCount;
    box(keep, hall, beamMaterial, [0.22, 0.55, hallD], [x, HALL_HEIGHT - 0.28, cz]).userData.noBake = true;
  }
  const lampMaterial = keep(
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff8ee, emissiveIntensity: 6 })
  );
  const lampHousing = keep(new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.4, metalness: 0.6 }));
  const lampsX = Math.max(2, Math.round(hallW / 4.5));
  const lampsZ = Math.max(2, Math.round(hallD / 4.5));
  for (let i = 0; i < lampsX; i += 1) {
    for (let j = 0; j < lampsZ; j += 1) {
      const x = bounds.minX + (hallW * (i + 0.5)) / lampsX;
      const z = bounds.minZ + (hallD * (j + 0.5)) / lampsZ;
      box(keep, hall, lampHousing, [0.7, 0.1, 0.7], [x, HALL_HEIGHT - 0.9, z]).userData.noBake = true;
      box(keep, hall, lampMaterial, [0.6, 0.02, 0.6], [x, HALL_HEIGHT - 0.96, z]).userData.noBake = true;
      tube(keep, hall, lampHousing, 0.01, new THREE.Vector3(x, HALL_HEIGHT - 0.85, z), new THREE.Vector3(x, HALL_HEIGHT - 0.3, z)).userData.noBake = true;
    }
  }

  // Basketball backboards on the end walls -------------------------------
  const backboardTexture = keep(makeBackboardTexture());
  const backboardMaterial = keep(new THREE.MeshStandardMaterial({ map: backboardTexture, roughness: 0.3 }));
  const rimMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xe0531f, roughness: 0.4, metalness: 0.5 }));
  const netMaterial = keep(
    new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.6 })
  );
  for (const [wallX, dir, side] of [
    [bounds.minX, 1, "left"],
    [bounds.maxX, -1, "right"],
  ] as Array<[number, number, HallSide]>) {
    const group = new THREE.Group();
    // Too close behind the drivers, the hoop is raised out of their way.
    const raised = side === rostrumSide && margins[side].gap < 3.5 ? 1.1 : 0;
    group.position.set(wallX, raised, cz);
    group.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    // In the group's frame +z points into the hall.
    box(keep, group, backboardMaterial, [1.8, 1.05, 0.03], [0, 3.45, 1.2]);
    box(keep, group, beamMaterial, [0.08, 0.08, 1.2], [0.5, 3.6, 0.6]);
    box(keep, group, beamMaterial, [0.08, 0.08, 1.2], [-0.5, 3.6, 0.6]);
    const rim = new THREE.Mesh(keep(new THREE.TorusGeometry(0.23, 0.01, 8, 32)), rimMaterial);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 3.05, 1.2 + 0.25);
    group.add(rim);
    const net = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.23, 0.14, 0.4, 12, 3, true)), netMaterial);
    net.position.set(0, 2.85, 1.45);
    group.add(net);
    hall.add(group);
  }

  // Fire doors and exit sign on one end wall.
  const doorMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xb3201c, roughness: 0.45 }));
  const exitTexture = keep(makeExitSignTexture());
  const exitMaterial = keep(
    new THREE.MeshStandardMaterial({ map: exitTexture, emissive: 0xffffff, emissiveMap: exitTexture, emissiveIntensity: 1.2 })
  );
  const doorZ = bounds.minZ + Math.min(3, hallD * 0.2);
  box(keep, hall, frameMaterial, [0.08, 2.25, 1.95], [bounds.minX + 0.04, 1.12, doorZ]);
  box(keep, hall, doorMaterial, [0.05, 2.1, 0.88], [bounds.minX + 0.09, 1.05, doorZ - 0.45]);
  box(keep, hall, doorMaterial, [0.05, 2.1, 0.88], [bounds.minX + 0.09, 1.05, doorZ + 0.45]);
  box(keep, hall, exitMaterial, [0.04, 0.16, 0.42], [bounds.minX + 0.08, 2.5, doorZ]);

  // Blue crash mats against the far long wall, if there's room to leave them.
  const matsFit = margins.bottom.gap >= 0.3 && !margins.bottom.pitTables && rostrumSide !== "bottom" && hallW > 12;
  const matMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x1d3f9e, roughness: 0.8 }));
  for (let i = 0; i < (matsFit || !trackMargins ? 2 : 0); i += 1) {
    box(keep, hall, matMaterial, [2, 1.2, 0.12], [bounds.maxX - 2.5 - i * 2.2, 0.6, bounds.maxZ - 0.07], {
      receive: true,
    });
  }

  // Pit tables along the walls that have them, clear of the doors, the
  // rostrum and each other.
  const tableTop = keep(new THREE.MeshStandardMaterial({ color: 0xe7e7e2, roughness: 0.6 }));
  const tableLeg = keep(new THREE.MeshStandardMaterial({ color: 0x4b5058, roughness: 0.4, metalness: 0.6 }));
  const boxColours = [0xe11d48, 0x111827, 0x2563eb, 0xf59e0b, 0x16a34a, 0x9ca3af].map((c) =>
    keep(new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }))
  );
  const pits = new THREE.Group();
  hall.add(pits);
  // Each side's wall: its left-hand corner seen from inside, which way it runs
  // from there, and how far a table turns to stand against it.
  const wallFrames: Record<HallSide, { x: number; z: number; dx: number; dz: number; turn: number; long: number }> = {
    top: { x: bounds.minX, z: bounds.minZ, dx: 1, dz: 0, turn: 0, long: hallW },
    right: { x: bounds.maxX, z: bounds.minZ, dx: 0, dz: 1, turn: -Math.PI / 2, long: hallD },
    bottom: { x: bounds.maxX, z: bounds.maxZ, dx: -1, dz: 0, turn: Math.PI, long: hallW },
    left: { x: bounds.minX, z: bounds.maxZ, dx: 0, dz: -1, turn: Math.PI / 2, long: hallD },
  };
  const pitSpots: Array<{ x: number; z: number; turn: number }> = [];
  const withTables = HALL_SIDES.filter((side) => margins[side].pitTables);
  for (const side of withTables) {
    const wall = wallFrames[side];
    const end = withTables.length > 1 ? 1.6 : 1;
    const along = (x: number, z: number) => (x - wall.x) * wall.dx + (z - wall.z) * wall.dz;
    const clear: Array<[number, number]> = [
      [-1, end],
      [wall.long - end, wall.long + 1],
    ];
    if (side === "left") clear.push([along(0, doorZ) - 1.1, along(0, doorZ) + 1.1]);
    if (side === rostrumSide && margins[side].gap < ROSTRUM_ROOM + TABLE_ROOM) {
      const mid = along(placement.x, placement.y);
      clear.push([mid - placement.span / 2 - 1.5, mid + placement.span / 2 + 0.1]); // with its steps
    }
    clear.sort((a, b) => a[0] - b[0]);
    let from = clear[0][1];
    for (const [start, stop] of clear) {
      const room = start - from;
      const tables = room > 1.85 ? Math.max(1, Math.floor(room / 2.2)) : 0;
      for (let i = 0; i < tables; i += 1) {
        const u = from + (room * (i + 0.5)) / tables;
        // 0.6 m out from the wall.
        pitSpots.push({ x: wall.x + wall.dx * u - wall.dz * 0.6, z: wall.z + wall.dz * u + wall.dx * 0.6, turn: wall.turn });
      }
      from = Math.max(from, stop);
    }
  }
  for (const spot of pitSpots) {
    const pit = new THREE.Group();
    pit.position.set(spot.x, 0, spot.z);
    pit.rotation.y = spot.turn;
    pits.add(pit);
    box(keep, pit, tableTop, [1.8, 0.04, 0.75], [0, 0.74, 0], { cast: true, receive: true });
    for (const lx of [-0.8, 0.8]) {
      for (const lz of [-0.3, 0.3]) box(keep, pit, tableLeg, [0.035, 0.72, 0.035], [lx, 0.36, lz]);
    }
    // Pit boxes, chargers and a car on a stand.
    for (let k = 0; k < 3; k += 1) {
      const w = 0.25 + random() * 0.3;
      const h = 0.08 + random() * 0.22;
      box(
        keep,
        pit,
        boxColours[Math.floor(random() * boxColours.length)],
        [w, h, 0.3],
        [-0.6 + k * 0.6, 0.76 + h / 2, random() * 0.15 - 0.1],
        { cast: true }
      );
    }
    // Chair.
    box(keep, pit, tableLeg, [0.45, 0.04, 0.45], [0, 0.45, 0.75], { cast: true });
    box(keep, pit, tableLeg, [0.45, 0.45, 0.04], [0, 0.7, 0.98]);
  }

  // Race carpet ----------------------------------------------------------
  const carpetTextures = makeCarpetTextures(renderer);
  keep(carpetTextures.map);
  keep(carpetTextures.bumpMap);
  // Standard (not physical/sheen) material: the carpet fills most of the
  // view, and a cheaper shader helps hold the frame rate in VR.
  const carpetMaterial = keep(
    new THREE.MeshStandardMaterial({
      map: carpetTextures.map,
      bumpMap: carpetTextures.bumpMap,
      bumpScale: 0.6,
      roughness: 0.9,
    })
  );
  const carpet = new THREE.Mesh(
    keep(scaleUv(new THREE.PlaneGeometry(carpetW, carpetD), carpetW / CARPET_TILE, carpetD / CARPET_TILE)),
    carpetMaterial
  );
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(carpetX + carpetW / 2, 0, carpetZ + carpetD / 2);
  carpet.receiveShadow = true;
  hall.add(carpet);
  void Promise.all([
    loadTexture(renderer, keep, "/textures/carpet/carpet_diff.jpg", true),
    loadTexture(renderer, keep, "/textures/carpet/carpet_nor_gl.jpg", false),
  ])
    .then(([colour, normal]) => {
      carpetMaterial.map = colour;
      carpetMaterial.normalMap = normal;
      carpetMaterial.normalScale.set(0.8, 0.8);
      carpetMaterial.color.setScalar(1.8); // the baked colour is a touch dark
      carpetMaterial.bumpMap = null;
      carpetMaterial.needsUpdate = true;
    })
    .catch(() => undefined);

  // Taped carpet seams: the carpet comes in 2 m rolls running lengthways.
  const tapeMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x5f636a, roughness: 0.7, ...DECAL }));
  const tapeGeometry = keep(new THREE.PlaneGeometry(0.14, 0.045));
  const tapePositions: Array<[number, number, number]> = [];
  for (let z = 2; z < carpetD - 0.45; z += 2) {
    for (let x = 0.3; x < carpetW - 0.6; x += 0.55 + random() * 0.5) {
      tapePositions.push([x + carpetX, z + carpetZ + (random() - 0.5) * 0.01, (random() - 0.5) * 0.12]);
    }
  }
  const tapes = new THREE.InstancedMesh(tapeGeometry, tapeMaterial, tapePositions.length);
  const tmp = new THREE.Object3D();
  tapePositions.forEach(([x, z, rot], i) => {
    tmp.position.set(x, 0.0012, z);
    tmp.rotation.set(-Math.PI / 2, 0, rot);
    tmp.updateMatrix();
    tapes.setMatrixAt(i, tmp.matrix);
  });
  tapes.receiveShadow = true;
  hall.add(tapes);

  // Low black edging boards around the carpet, except where there's only the
  // wall: the others run up to it.
  const boardMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.55 }));
  const capMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xb8bec6, roughness: 0.35, metalness: 0.7 }));
  const boarded = (side: HallSide) => margins[side].gap >= 0.3;
  const o = (side: HallSide) => (boarded(side) ? 0.25 : wallAt(side));
  const edgeW = trackLength + o("left") + o("right");
  const edgeD = trackWidth + o("top") + o("bottom");
  const edgeX = (trackLength + o("right") - o("left")) / 2;
  const edgeZ = (trackWidth + o("bottom") - o("top")) / 2;
  const sides: Array<[HallSide, number, number, number, number]> = [
    ["top", edgeX, -o("top"), edgeW, 0],
    ["bottom", edgeX, trackWidth + o("bottom"), edgeW, 0],
    ["left", -o("left"), edgeZ, edgeD, Math.PI / 2],
    ["right", trackLength + o("right"), edgeZ, edgeD, Math.PI / 2],
  ];
  for (const [side, x, z, len, rot] of sides) {
    if (!boarded(side)) continue;
    box(keep, hall, boardMaterial, [len, 0.18, 0.025], [x, 0.09, z], { rotationY: rot, cast: true, receive: true });
    box(keep, hall, capMaterial, [len, 0.012, 0.035], [x, 0.186, z], { rotationY: rot });
  }

  // Barrier pieces: square foam beams wrapped in glass-fibre filament tape,
  // screwed together, with a translucent strap loop ("woggle") on the end
  // of oval pieces.
  const barrierMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xdcd9d0, roughness: 0.75 }));
  void Promise.all([
    loadTexture(renderer, keep, "/textures/tape/tape_diff.jpg", true),
    loadTexture(renderer, keep, "/textures/tape/tape_nor_gl.jpg", false),
  ])
    .then(([colour, normal]) => {
      barrierMaterial.map = colour;
      barrierMaterial.normalMap = normal;
      barrierMaterial.normalScale.set(0.35, 0.35); // fine fibre detail shimmers at a distance if stronger
      barrierMaterial.color.setScalar(1.35);
      barrierMaterial.needsUpdate = true;
    })
    .catch(() => undefined);
  const woggleMaterial = keep(
    new THREE.MeshPhysicalMaterial({
      color: 0xf1efe8,
      roughness: 0.45,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    })
  );
  const woggleGeometry = keep(new THREE.CylinderGeometry(1, 1, BEAM_H * 0.9, 48, 1, true));
  const washerMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.35, metalness: 0.8 }));
  const screwMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.4, metalness: 0.6 }));
  const washerGeometry = keep(new THREE.CylinderGeometry(0.009, 0.009, 0.0015, 16));
  const screwGeometry = keep(new THREE.CylinderGeometry(0.0045, 0.005, 0.0025, 12));
  const fixings: THREE.Matrix4[] = [];
  const fixing = new THREE.Object3D();

  // Where piece ends meet, and in which directions the pieces leave.
  const endKey = (p: { x: number; y: number }) => `${Math.round(p.x * 200)},${Math.round(p.y * 200)}`;
  const ends = new Map<string, Array<{ x: number; y: number }>>();
  for (const pipe of track.pipes) {
    const len = Math.hypot(pipe.b.x - pipe.a.x, pipe.b.y - pipe.a.y);
    if (len < 0.01) continue;
    const d = { x: (pipe.b.x - pipe.a.x) / len, y: (pipe.b.y - pipe.a.y) / len };
    for (const [p, dir] of [[pipe.a, d], [pipe.b, { x: -d.x, y: -d.y }]] as const) {
      const list = ends.get(endKey(p)) ?? [];
      list.push(dir);
      ends.set(endKey(p), list);
    }
  }
  /**
   * How far to extend a beam past its end point: enough to close up an
   * angled corner, but not at all where pieces carry on in a straight line
   * (overlapping, coplanar faces there flicker as they fight to be drawn).
   */
  const extension = (p: { x: number; y: number }, outward: { x: number; y: number }) => {
    const others = (ends.get(endKey(p)) ?? []).filter((dir) => Math.abs(dir.x + outward.x) + Math.abs(dir.y + outward.y) > 1e-6);
    if (others.length === 0) return 0;
    const straightOn = others.some((dir) => dir.x * outward.x + dir.y * outward.y > 0.985);
    return straightOn ? 0 : BEAM_W * 0.35;
  };
  let beamIndex = 0;

  for (const pipe of track.pipes) {
    const dx = pipe.b.x - pipe.a.x;
    const dz = pipe.b.y - pipe.a.y;
    const fullLength = Math.hypot(dx, dz);
    if (fullLength < 0.01) continue;
    const ux = dx / fullLength;
    const uz = dz / fullLength;
    const angle = Math.atan2(dz, dx);
    // Square beams overlap a little at the ends so corners close up; an oval
    // piece's beam stops where its strap loop begins.
    const startExtend = extension(pipe.a, { x: -ux, y: -uz });
    const startX = pipe.a.x - ux * startExtend;
    const startZ = pipe.a.y - uz * startExtend;
    const endTrim = pipe.oval ? OVAL_LOOP_RADIUS * 0.75 : -extension(pipe.b, { x: ux, y: uz });
    const endX = pipe.b.x - ux * endTrim;
    const endZ = pipe.b.y - uz * endTrim;
    const length = Math.hypot(endX - startX, endZ - startZ);

    const beam = new THREE.Mesh(keep(beamGeometry(length)), barrierMaterial);
    beam.position.set((startX + endX) / 2, 0, (startZ + endZ) / 2);
    beam.rotation.y = -angle;
    // Alternate beams are a fraction of a millimetre bigger, so any faces
    // that still touch never sit exactly on top of each other.
    const grow = beamIndex % 2 === 0 ? 1 : 1.012;
    beam.scale.set(1, grow, grow);
    beamIndex += 1;
    beam.castShadow = true;
    beam.receiveShadow = true;
    hall.add(beam);

    // Screws with washers near each end, where the pieces are joined.
    for (const along of pipe.oval ? [0.09] : [0.09, fullLength - 0.09]) {
      if (along <= 0 || along >= fullLength) continue;
      fixing.position.set(pipe.a.x + ux * along, BEAM_H + 0.0008, pipe.a.y + uz * along);
      fixing.rotation.set(0, 0, 0);
      fixing.updateMatrix();
      fixings.push(fixing.matrix.clone());
    }

    if (pipe.oval) {
      const woggle = new THREE.Mesh(woggleGeometry, woggleMaterial);
      woggle.position.set(pipe.b.x, BEAM_H * 0.45, pipe.b.y);
      woggle.rotation.y = -angle;
      woggle.scale.set(OVAL_LOOP_RADIUS * 1.15, 1, OVAL_LOOP_RADIUS);
      woggle.castShadow = true;
      woggle.renderOrder = 1;
      hall.add(woggle);
    }
  }
  if (fixings.length > 0) {
    const washers = new THREE.InstancedMesh(washerGeometry, washerMaterial, fixings.length);
    const screws = new THREE.InstancedMesh(screwGeometry, screwMaterial, fixings.length);
    const lift = new THREE.Matrix4().makeTranslation(0, 0.0018, 0);
    fixings.forEach((matrix, i) => {
      washers.setMatrixAt(i, matrix);
      screws.setMatrixAt(i, matrix.clone().multiply(lift));
    });
    hall.add(washers, screws);
    disposables.push(washers, screws);
  }

  // Rubber corner markers: shallow dishes, flush at the rim and 10 mm high in
  // the middle (the same shape the physics drives over).
  const discProfile = [new THREE.Vector2(0, 0), new THREE.Vector2(BUMP_RADIUS, 0)];
  for (let k = 1; k <= 10; k += 1) {
    const rr = BUMP_RADIUS * (1 - k / 10);
    discProfile.push(new THREE.Vector2(rr, BUMP_HEIGHT * (1 - (rr * rr) / (BUMP_RADIUS * BUMP_RADIUS))));
  }
  const markerGeometry = keep(new THREE.LatheGeometry(discProfile, 40));
  const markerMaterials = {
    yellow: keep(new THREE.MeshStandardMaterial({ color: 0xf2c218, roughness: 0.55 })),
    red: keep(new THREE.MeshStandardMaterial({ color: 0xd9531e, roughness: 0.55 })),
  };
  for (const marker of track.markers) {
    const mesh = new THREE.Mesh(markerGeometry, markerMaterials[marker.colour]);
    mesh.position.set(marker.c.x, 0.0005, marker.c.y);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    hall.add(mesh);
  }

  // Start / finish line and a direction chevron --------------------------
  if (track.startLine) {
    const { a, b, dir, centre } = track.startLine;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const checker = keep(makeCheckerTexture());
    checker.repeat.set(Math.max(1, len / 0.16), 1);
    const line = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(len, 0.08)),
      keep(new THREE.MeshStandardMaterial({ map: checker, roughness: 0.9, ...DECAL }))
    );
    line.rotation.x = -Math.PI / 2;
    line.receiveShadow = true;
    const holder = new THREE.Group();
    holder.add(line);
    holder.position.set((a.x + b.x) / 2, 0.002, (a.y + b.y) / 2);
    holder.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
    hall.add(holder);

    const shape = new THREE.Shape();
    shape.moveTo(0.22, 0);
    shape.lineTo(-0.05, 0.16);
    shape.lineTo(0.02, 0);
    shape.lineTo(-0.05, -0.16);
    shape.closePath();
    const chevron = new THREE.Mesh(
      keep(new THREE.ShapeGeometry(shape)),
      keep(new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, roughness: 0.9, ...DECAL }))
    );
    chevron.rotation.x = -Math.PI / 2;
    const chevronHolder = new THREE.Group();
    chevronHolder.add(chevron);
    chevronHolder.position.set(centre.x + dir.x * 0.6, 0.002, centre.y + dir.y * 0.6);
    chevronHolder.rotation.y = -Math.atan2(dir.y, dir.x);
    hall.add(chevronHolder);
  }

  // Driver rostrum: aluminium staging with handrails and a club banner ----
  const rostrum = new THREE.Group();
  rostrum.position.set(placement.x, 0, placement.y);
  rostrum.rotation.y = -placement.facing;
  // Local frame: +x faces the track, z runs along the rostrum.
  const aluminium = keep(new THREE.MeshStandardMaterial({ color: 0xc4c9cf, roughness: 0.35, metalness: 0.8 }));
  const deckMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x3d3f42, roughness: 0.9 }));
  const span = placement.span;
  const rostrumFrame = new THREE.Group();
  rostrum.add(rostrumFrame);
  box(keep, rostrumFrame, deckMaterial, [1.3, 0.06, span], [0, ROSTRUM_HEIGHT - 0.03, 0], { cast: true, receive: true });
  box(keep, rostrumFrame, aluminium, [1.32, 0.08, 0.04], [0, ROSTRUM_HEIGHT - 0.06, span / 2]);
  box(keep, rostrumFrame, aluminium, [1.32, 0.08, 0.04], [0, ROSTRUM_HEIGHT - 0.06, -span / 2]);
  const legs = Math.max(2, Math.round(span / 1.5) + 1);
  for (let i = 0; i < legs; i += 1) {
    const z = -span / 2 + 0.05 + ((span - 0.1) * i) / (legs - 1);
    for (const x of [-0.6, 0.6]) {
      tube(keep, rostrumFrame, aluminium, 0.024, new THREE.Vector3(x, 0, z), new THREE.Vector3(x, ROSTRUM_HEIGHT - 0.06, z), true);
    }
    // Cross bracing.
    tube(keep, rostrumFrame, aluminium, 0.012, new THREE.Vector3(-0.6, 0.15, z), new THREE.Vector3(0.6, ROSTRUM_HEIGHT - 0.15, z));
  }
  // Handrails (front and back) with posts.
  const posts = Math.max(2, Math.round(span / 1.2) + 1);
  for (const x of [0.62, -0.62]) {
    for (const h of [0.5, 1.0]) {
      tube(
        keep,
        rostrumFrame,
        aluminium,
        0.02,
        new THREE.Vector3(x, ROSTRUM_HEIGHT + h, -span / 2),
        new THREE.Vector3(x, ROSTRUM_HEIGHT + h, span / 2)
      );
    }
    for (let i = 0; i < posts; i += 1) {
      const z = -span / 2 + (span * i) / (posts - 1);
      tube(keep, rostrumFrame, aluminium, 0.02, new THREE.Vector3(x, ROSTRUM_HEIGHT, z), new THREE.Vector3(x, ROSTRUM_HEIGHT + 1.0, z));
    }
  }
  // Banner on the front rail.
  const bannerTexture = keep(makeBannerTexture(bannerText));
  const banner = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(Math.min(span * 0.6, 3.2), 0.42)),
    keep(new THREE.MeshStandardMaterial({ map: bannerTexture, roughness: 0.7 }))
  );
  banner.position.set(0.645, ROSTRUM_HEIGHT + 0.72, 0);
  banner.rotation.y = Math.PI / 2;
  rostrum.add(banner);
  // Plain back, so drivers don't see the lettering reversed.
  const bannerBack = new THREE.Mesh(
    banner.geometry,
    keep(new THREE.MeshStandardMaterial({ color: 0x2a2c2f, roughness: 0.8 }))
  );
  bannerBack.position.copy(banner.position).setX(banner.position.x - 0.004);
  bannerBack.rotation.y = -Math.PI / 2;
  rostrum.add(bannerBack);
  // Steps at one end.
  const stepCount = Math.max(3, Math.round(ROSTRUM_HEIGHT / 0.2));
  for (let i = 0; i < stepCount; i += 1) {
    const h = ((i + 1) * ROSTRUM_HEIGHT) / stepCount;
    box(keep, rostrumFrame, deckMaterial, [0.9, 0.04, 0.26], [-0.1, h - 0.02, span / 2 + 0.2 + (stepCount - i) * 0.24], {
      cast: true,
    });
  }
  tube(
    keep,
    rostrumFrame,
    aluminium,
    0.018,
    new THREE.Vector3(0.36, 0.9, span / 2 + 0.2 + stepCount * 0.24),
    new THREE.Vector3(0.36, ROSTRUM_HEIGHT + 0.9, span / 2 + 0.2)
  );
  hall.add(rostrum);

  // Detailed pit set-ups and rostrum staging modelled in Blender
  // (tools/blender/build_props.py) replace the simple versions once loaded.
  let disposed = false;
  const propsReady = new Promise<boolean>((resolve) => {
    new GLTFLoader().load(
      "/models/props.glb",
      (gltf) => {
        if (disposed) return resolve(false);
        gltf.scene.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          keep(mesh.geometry);
          (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => {
            keep(m);
            // Fully metallic tubes mirror the dark carpet; real staging reads as silver.
            if (m.name === "Aluminium" || m.name === "Steel") {
              const metal = m as THREE.MeshStandardMaterial;
              metal.metalness = 0.55;
              metal.roughness = 0.38;
            }
          });
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        });
        const find = (name: string) => gltf.scene.getObjectByName(name);
        const pitModels = [find("PitA"), find("PitB")].filter(Boolean) as THREE.Object3D[];
        const bay = find("RostrumBay");
        const steps = find("RostrumSteps");
        if (pitModels.length) {
          pits.clear();
          pitSpots.forEach((spot, i) => {
            const pit = pitModels[i % pitModels.length].clone();
            pit.position.set(spot.x, 0, spot.z);
            pit.rotation.set(0, spot.turn, 0);
            pits.add(pit);
          });
        }
        if (bay && steps) {
          rostrumFrame.clear();
          const bayLength = 1.5;
          const count = Math.max(1, Math.ceil(span / bayLength - 0.15));
          for (let i = 0; i < count; i += 1) {
            const section = bay.clone();
            section.position.set(0, 0, -span / 2 + ((i + 0.5) * span) / count);
            section.scale.set(1, 1, span / (count * bayLength));
            rostrumFrame.add(section);
          }
          const stairs = steps.clone();
          stairs.position.set(-0.1, 0, span / 2);
          stairs.rotation.set(0, Math.PI, 0);
          rostrumFrame.add(stairs);
        }
        resolve(true);
      },
      undefined,
      () => resolve(false)
    );
  });

  return {
    propsReady,
    rostrum: placement,
    bounds,
    margins,
    hall,
    ground: [floor, carpet],
    dispose: () => {
      disposed = true;
      disposables.forEach((item) => item.dispose());
      tapes.dispose();
    },
  };
}
