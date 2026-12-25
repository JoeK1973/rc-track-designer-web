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

/** Swaps the hall's materials for ones that take under half the work a pixel:
 * no shine, and none of the fine bumps that can't be made out from a rostrum.
 * Metal keeps its shine. Only once their pictures have loaded. */
export function plainHall(hall: THREE.Object3D, keep: (material: THREE.Material) => void) {
  const swapped = new Map<THREE.Material, THREE.Material>();
  const plain = (material: THREE.Material) => {
    const from = material as THREE.MeshStandardMaterial;
    if (!from.isMeshStandardMaterial) return material;
    if (from.metalness > 0.3) {
      from.normalMap = null;
      from.needsUpdate = true;
      return material;
    }
    const to = new THREE.MeshLambertMaterial({
      name: from.name,
      color: from.color,
      map: from.map,
      aoMap: from.aoMap,
      aoMapIntensity: from.aoMapIntensity,
      alphaMap: from.alphaMap,
      alphaTest: from.alphaTest,
      emissive: from.emissive,
      emissiveIntensity: from.emissiveIntensity,
      emissiveMap: from.emissiveMap,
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
    // The walls and roof draw their own pattern, the same way in either. Then the
    // light the shine gave back on average, or dark things (the carpet) go black.
    to.onBeforeCompile = (shader, renderer) => {
      from.onBeforeCompile.call(from, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_begin>",
        "diffuseColor.rgb = diffuseColor.rgb * 0.99 + 0.011;\n#include <normal_fragment_begin>"
      );
    };
    to.customProgramCacheKey = () => `plain ${from.customProgramCacheKey()}`;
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
    // (only hidden: some hold others, and their shapes are freed with the hall)
    for (const part of parts) part.mesh.layers.disableAll();
  }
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
