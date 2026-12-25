// A lighter picture for headsets running the page in their own browser (a
// Quest, say), where a phone's chip draws everything twice. Headsets joined to
// a PC, and ordinary screens, never use any of this.

import * as THREE from "three";
import { inHeadsetBrowser } from "./simPrefs";

/** A car model's file: with fewer triangles and smaller pictures for a headset
 * (made with gltf-transform: weld, simplify, then pictures at most 1024 wide). */
export const carFile = (name: string) => (inHeadsetBrowser() ? `/models/light/${name}.glb` : `/models/${name}.glb`);

/** The slowest rate the headset offers that's still 60 or more: a rate it can't
 * keep up with is halved, which looks like blurring. */
export async function steadyFrameRate(session: XRSession) {
  const rates = [...(session.supportedFrameRates ?? [])].filter((rate) => rate >= 60).sort((a, b) => a - b);
  if (!rates.length || !session.updateTargetFrameRate) return;
  await session.updateTargetFrameRate(rates[0]).catch(() => undefined);
}

/** The hall's lights, for `plainHall`. */
export type HallLight = { sky: THREE.HemisphereLight; sun: THREE.DirectionalLight; hall: THREE.Texture; hallIntensity: number };

const LIT_VERTEX_HEAD = `
uniform vec3 litSky;
uniform vec3 litGround;
uniform vec3 litSun;
uniform vec3 litSunFrom;
uniform samplerCube litHall;
uniform float litHallIntensity;
varying vec3 vSoft;
varying vec3 vSun;
#ifdef DOUBLE_SIDED
varying vec3 vSoftBack;
varying vec3 vSunBack;
#endif
vec3 softLight(vec3 n) {
  return mix(litGround, litSky, 0.5 * n.y + 0.5) * RECIPROCAL_PI + textureLod(litHall, n, 20.0).rgb * litHallIntensity;
}
vec3 sunLight(vec3 n) {
  return litSun * max(dot(n, litSunFrom), 0.0) * RECIPROCAL_PI;
}
`;
const LIT_VERTEX = `
vec3 litNormal = normal;
#ifdef USE_INSTANCING
mat3 litTurn = mat3(instanceMatrix);
litNormal = litTurn * (litNormal / vec3(dot(litTurn[0], litTurn[0]), dot(litTurn[1], litTurn[1]), dot(litTurn[2], litTurn[2])));
#endif
mat3 litModel = mat3(modelMatrix);
litNormal = normalize(litModel * (litNormal / vec3(dot(litModel[0], litModel[0]), dot(litModel[1], litModel[1]), dot(litModel[2], litModel[2]))));
vSoft = softLight(litNormal);
vSun = sunLight(litNormal);
#ifdef DOUBLE_SIDED
vSoftBack = softLight(-litNormal);
vSunBack = sunLight(-litNormal);
#endif
`;
const LIT_FRAGMENT_HEAD = `
varying vec3 vSoft;
varying vec3 vSun;
#ifdef DOUBLE_SIDED
varying vec3 vSoftBack;
varying vec3 vSunBack;
#endif
`;
const litFragment = (glow: number) => `
#ifdef DOUBLE_SIDED
vec3 litSoft = gl_FrontFacing ? vSoft : vSoftBack;
vec3 litSunny = gl_FrontFacing ? vSun : vSunBack;
#else
vec3 litSoft = vSoft;
vec3 litSunny = vSun;
#endif
vec3 outgoingLight = reflectedLight.indirectDiffuse * litSoft + diffuseColor.rgb * (litSunny + ${glow.toFixed(3)});
`;

/** Swaps the hall's materials for ones that take a fraction of the work a dot:
 * no shine, no fine bumps (they can't be made out from a rostrum), and the light
 * worked out at each corner of a shape, which on flat things comes to the same.
 * Metal and anything that glows keep theirs. Only once their pictures have loaded. */
export function plainHall(hall: THREE.Object3D, light: HallLight, keep: (material: THREE.Material) => void) {
  const swapped = new Map<THREE.Material, THREE.Material>();
  const uniforms = {
    litSky: { value: light.sky.color.clone().multiplyScalar(light.sky.intensity) },
    litGround: { value: light.sky.groundColor.clone().multiplyScalar(light.sky.intensity) },
    litSun: { value: light.sun.color.clone().multiplyScalar(light.sun.intensity) },
    litSunFrom: { value: light.sun.position.clone().sub(light.sun.target.position).normalize() },
    litHall: { value: light.hall },
    litHallIntensity: { value: light.hallIntensity },
  };
  const plain = (material: THREE.Material) => {
    const from = material as THREE.MeshStandardMaterial;
    if (!from.isMeshStandardMaterial) return material;
    if (from.metalness > 0.3 || from.emissiveMap || from.emissive.getHex() !== 0) {
      from.normalMap = null;
      from.needsUpdate = true;
      return material;
    }
    const to = new THREE.MeshBasicMaterial({
      name: from.name,
      color: from.color,
      map: from.map,
      aoMap: from.aoMap,
      aoMapIntensity: from.aoMapIntensity,
      alphaMap: from.alphaMap,
      alphaTest: from.alphaTest,
      vertexColors: from.vertexColors,
      transparent: from.transparent,
      opacity: from.opacity,
      side: from.side,
      depthWrite: from.depthWrite,
      depthTest: from.depthTest,
      polygonOffset: from.polygonOffset,
      polygonOffsetFactor: from.polygonOffsetFactor,
      polygonOffsetUnits: from.polygonOffsetUnits,
    });
    to.defines = { PLAIN: "" };
    const glow = typeof from.userData.glow === "number" ? from.userData.glow : 0;
    // The walls and roof draw their own pattern, the same way in either. Then the
    // light the shine gave back on average, or dark things (the carpet) go black.
    to.onBeforeCompile = (shader, renderer) => {
      from.onBeforeCompile.call(from, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n${LIT_VERTEX_HEAD}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>\n${LIT_VERTEX}`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${LIT_FRAGMENT_HEAD}`)
        .replace("#include <specularmap_fragment>", "diffuseColor.rgb = diffuseColor.rgb * 0.99 + 0.011;")
        .replace("vec3 outgoingLight = reflectedLight.indirectDiffuse;", litFragment(glow));
    };
    to.customProgramCacheKey = () => `plain ${glow} ${from.customProgramCacheKey()}`;
    keep(to);
    return to;
  };
  hall.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const next = (material: THREE.Material) => {
      if (!swapped.has(material)) swapped.set(material, plain(material));
      return swapped.get(material)!;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(next) : next(mesh.material);
  });
}

/* Shapes with fewer triangles for things further off. ------------------- */

/** Nearer than this (metres), everything's drawn as it was made. */
const NEAR = 1.6;
const farMeshes = new Map<THREE.Mesh, { near: THREE.BufferGeometry; far: THREE.BufferGeometry }>();
/** Several cars are the same model: worked out once. */
const farIndices = new Map<string, Promise<Uint32Array>>();

/** `loose`: plain coloured things, whose hard edges needn't be kept exactly (one with a picture would smear). */
async function fewer(geometry: THREE.BufferGeometry, share: number, error: number, loose: boolean) {
  // @ts-expect-error (three has it, but its types leave it out)
  const { MeshoptSimplifier } = await import("three/examples/jsm/libs/meshopt_simplifier.module.js");
  await MeshoptSimplifier.ready;
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  const count = position.count;
  const points = new Float32Array(count * 3);
  const looks = new Float32Array(count * 5);
  for (let i = 0; i < count; i += 1) {
    points.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
    if (normal) looks.set([normal.getX(i), normal.getY(i), normal.getZ(i)], i * 5);
    if (uv) looks.set([uv.getX(i), uv.getY(i)], i * 5 + 3);
  }
  const index = geometry.index ? Uint32Array.from(geometry.index.array) : Uint32Array.from({ length: count }, (_, i) => i);
  const target = Math.floor((index.length * share) / 3) * 3;
  return MeshoptSimplifier.simplifyWithAttributes(index, points, 3, looks, 5, loose ? [0.05, 0.05, 0.05, 0, 0] : [0.3, 0.3, 0.3, 1, 1], null, target, error, loose ? ["Permissive", "Prune"] : [])[0] as Uint32Array;
}

/** Gives everything detailed in `object` a second shape for when it's further
 * off. `share`: of its triangles to aim for; `error`: how far a surface may move, of its size. */
export async function addFarShapes(object: THREE.Object3D, keep: (item: { dispose: () => void }) => unknown, share = 0.2, error = 0.02) {
  const meshes: THREE.Mesh[] = [];
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && !farMeshes.has(mesh) && !(mesh as THREE.InstancedMesh).isInstancedMesh && (mesh.geometry.index?.count ?? 0) > 1500 && !(mesh.material as THREE.MeshStandardMaterial).emissiveMap) meshes.push(mesh); // (a scoreboard's digits muddle)
  });
  const shapes = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  for (const mesh of meshes) {
    const near = mesh.geometry;
    const position = near.getAttribute("position");
    const loose = !(mesh.material as THREE.MeshStandardMaterial).map;
    const key = `${share} ${loose} ${near.index!.count} ${position.count} ${position.getX(0)} ${position.getY(position.count >> 1)}`;
    if (!farIndices.has(key)) farIndices.set(key, fewer(near, share, error, loose));
    let index: Uint32Array;
    try {
      index = await farIndices.get(key)!;
    } catch (error_) {
      console.warn("Far shapes", error_);
      return;
    }
    if (farMeshes.has(mesh) || mesh.geometry !== near) continue;
    let far = shapes.get(near);
    if (!far) {
      far = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(near.attributes)) far.setAttribute(name, attribute);
      far.setIndex(new THREE.BufferAttribute(index, 1));
      far.boundingSphere = near.boundingSphere;
      shapes.set(near, far);
      keep(far);
    }
    farMeshes.set(mesh, { near, far });
    keep({ dispose: () => farMeshes.delete(mesh) });
  }
}

const eye = new THREE.Vector3();
const there = new THREE.Vector3();
/** Before each frame: the full shape of what's close, the lighter one of the rest. */
export function chooseShapes(camera: THREE.Camera) {
  if (!farMeshes.size) return;
  eye.setFromMatrixPosition(camera.matrixWorld);
  for (const [mesh, { near, far }] of farMeshes) mesh.geometry = there.setFromMatrixPosition(mesh.matrixWorld).distanceToSquared(eye) > NEAR * NEAR ? far : near;
}

type Part = { mesh: THREE.Mesh; matrix: THREE.Matrix4 };

/** Several meshes' shapes as one. With `tint`, each part's material colour goes into the vertex colours. */
function joined(parts: Part[], tint: boolean) {
  const has = (name: string) => parts.some(({ mesh }) => mesh.geometry.hasAttribute(name));
  const count = parts.reduce((sum, { mesh }) => sum + mesh.geometry.getAttribute("position").count, 0);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const uv = has("uv") && !tint ? new Float32Array(count * 2) : null;
  const colour = has("color") || tint ? new Float32Array(count * 3).fill(1) : null;
  const indices: number[] = [];
  const v = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  let at = 0;
  for (const { mesh, matrix } of parts) {
    const g = mesh.geometry;
    const [p, n, t, c] = ["position", "normal", "uv", "color"].map((name) => g.getAttribute(name) as THREE.BufferAttribute | undefined);
    const material = mesh.material as THREE.MeshStandardMaterial;
    normalMatrix.getNormalMatrix(matrix);
    for (let i = 0; i < p!.count; i += 1) {
      v.fromBufferAttribute(p!, i).applyMatrix4(matrix).toArray(position, (at + i) * 3);
      if (n) v.fromBufferAttribute(n, i).applyMatrix3(normalMatrix).normalize().toArray(normal, (at + i) * 3);
      if (uv && t) uv.set([t.getX(i), t.getY(i)], (at + i) * 2);
      if (!colour) continue;
      const painted = c && (!tint || material.vertexColors);
      const rgb = painted ? [c.getX(i), c.getY(i), c.getZ(i)] : [1, 1, 1];
      if (tint) material.color.toArray().forEach((k, j) => (rgb[j] *= k));
      colour.set(rgb, (at + i) * 3);
    }
    // (a mirrored part's triangles are turned round, or they'd face inwards)
    const [b, d] = matrix.determinant() < 0 ? [2, 1] : [1, 2];
    const corners = g.index ? g.index.count : p!.count;
    const corner = (i: number) => at + (g.index ? g.index.getX(i) : i);
    for (let i = 0; i + 2 < corners; i += 3) indices.push(corner(i), corner(i + b), corner(i + d));
    at += p!.count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  if (uv) geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  if (colour) geometry.setAttribute("color", new THREE.BufferAttribute(colour, 3));
  geometry.setIndex(indices);
  return geometry;
}

const plainMesh = (object: THREE.Object3D): object is THREE.Mesh => {
  const mesh = object as THREE.Mesh;
  return mesh.isMesh && !(mesh as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(mesh.material) && !mesh.material.transparent;
};

/** Joins everything in the hall that never moves and shares a material, so it's
 * drawn in one go. Looks the same. Give the shapes it makes to `keep`. */
export function joinStill(hall: THREE.Object3D, leave: THREE.Object3D[], keep: (geometry: THREE.BufferGeometry) => void) {
  hall.updateMatrixWorld(true);
  const toHall = hall.matrixWorld.clone().invert();
  const groups = new Map<string, Part[]>();
  const look = (object: THREE.Object3D) => {
    if (!object.visible || leave.includes(object)) return;
    if (plainMesh(object) && !object.userData.noBake) {
      const material = object.material as THREE.Material;
      // Ones with vertex colours their material uses only join others that have them.
      const key = `${material.uuid} ${object.renderOrder} ${object.geometry.hasAttribute("color")}`;
      groups.set(key, [...(groups.get(key) ?? []), { mesh: object, matrix: toHall.clone().multiply(object.matrixWorld) }]);
    }
    object.children.forEach(look);
  };
  look(hall);
  for (const parts of groups.values()) {
    if (parts.length < 2) continue;
    const geometry = joined(parts, false);
    keep(geometry);
    const mesh = new THREE.Mesh(geometry, parts[0].mesh.material);
    mesh.renderOrder = parts[0].mesh.renderOrder;
    hall.add(mesh);
    // (some hold others: those are only hidden. Their shapes are freed with the hall)
    for (const { mesh: old } of parts) {
      if (old.children.length) old.layers.disableAll();
      else old.removeFromParent();
    }
  }
  // Nothing in it moves from here on, so don't work out where it all is every frame.
  hall.updateMatrixWorld(true);
  hall.updateMatrixWorld = () => undefined;
}

/** Joins an object's plain coloured parts (no pictures, not see-through) into one
 * mesh. `leave`: a material whose picture may still be on its way. */
export function joinColoured(object: THREE.Object3D, keep: <T extends { dispose: () => void }>(item: T) => T, leave: THREE.Material | null = null) {
  object.updateMatrixWorld(true);
  const toObject = object.matrixWorld.clone().invert();
  const parts: Part[] = [];
  object.traverse((child) => {
    if (plainMesh(child) && child !== object && child.material !== leave && !(child.material as THREE.MeshStandardMaterial).map)
      parts.push({ mesh: child, matrix: toObject.clone().multiply(child.matrixWorld) });
  });
  if (parts.length < 2) return;
  const material = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
  const mesh = new THREE.Mesh(keep(joined(parts, true)), material);
  for (const part of parts) part.mesh.removeFromParent();
  object.add(mesh);
}
