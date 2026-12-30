// Straight lines on a hall's floor, as one mesh: paint, or tape stuck to it.

import * as THREE from "three";

export type FloorLine = [[number, number], [number, number], number, number]; // from, to, how wide, colour

export function linesOnFloor(keep: <T extends { dispose(): void }>(thing: T) => T, hall: THREE.Object3D, lines: FloorLine[], height: number, roughness: number) {
  const [positions, colours, indices]: number[][] = [[], [], []];
  const paint = new THREE.Color();
  lines.forEach(([[ax, ay], [bx, by], wide, colour], i) => {
    const long = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [((bx - ax) / long) * (wide / 2), ((by - ay) / long) * (wide / 2)];
    paint.setHex(colour);
    for (const [x, y] of [[ax - ux + uy, ay - uy - ux], [bx + ux + uy, by + uy - ux], [bx + ux - uy, by + uy + ux], [ax - ux - uy, ay - uy + ux]]) {
      positions.push(x, height, y);
      colours.push(paint.r, paint.g, paint.b);
    }
    for (const k of [0, 2, 1, 0, 3, 2]) indices.push(i * 4 + k);
  });
  const geometry = keep(new THREE.BufferGeometry());
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
  mesh.receiveShadow = true;
  hall.add(mesh);
}

const DOT_COLOURS = { orange: 0xee5200, green: 0x00a836 };
const AROUND = 40;

/** Bot dots: thin discs flat on the floor, all of them one mesh. */
export function dotsOnFloor(keep: <T extends { dispose(): void }>(thing: T) => T, hall: THREE.Object3D, dots: Array<{ c: { x: number; y: number }; r: number; colour: "orange" | "green" }>, height: number, roughness: number) {
  const [positions, normals, colours, indices]: number[][] = [[], [], [], []];
  const paint = new THREE.Color();
  dots.forEach(({ c, r, colour }, i) => {
    const first = i * (AROUND + 1);
    paint.setHex(DOT_COLOURS[colour]);
    for (let k = -1; k < AROUND; k += 1) {
      const angle = (k / AROUND) * Math.PI * 2;
      const out = k < 0 ? 0 : r;
      positions.push(c.x + Math.cos(angle) * out, height, c.y + Math.sin(angle) * out);
      normals.push(0, 1, 0);
      colours.push(paint.r, paint.g, paint.b);
      if (k >= 0) indices.push(first, first + 1 + ((k + 1) % AROUND), first + 1 + k);
    }
  });
  const geometry = keep(new THREE.BufferGeometry());
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
  mesh.receiveShadow = true;
  hall.add(mesh);
}
