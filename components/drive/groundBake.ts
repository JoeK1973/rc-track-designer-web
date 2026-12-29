// Bakes soft "ambient occlusion" for the ground (hall floor and race
// carpet): how much of the sky above each point is blocked by nearby things
// such as barrier pipes, tables, the rostrum and the timing board. It is
// computed once, on the GPU, when the simulator opens, by rendering the
// scene's depth from ~100 directions over the hemisphere and counting, for
// every ground texel, how many of them can see it. The result is used as the
// floor and carpet aoMap, which grounds everything with soft contact shadows.

import * as THREE from "three";

export type GroundBounds = { minX: number; maxX: number; minZ: number; maxZ: number };

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D depthMap;
  uniform mat4 lightViewProjection;
  uniform vec4 bounds; // minX, minZ, sizeX, sizeZ
  uniform float weight;
  uniform float texel;
  varying vec2 vUv;
  void main() {
    vec3 world = vec3(bounds.x + vUv.x * bounds.z, 0.004, bounds.y + vUv.y * bounds.w);
    vec4 clip = lightViewProjection * vec4(world, 1.0);
    vec3 ndc = clip.xyz / clip.w;
    vec2 uv = ndc.xy * 0.5 + 0.5;
    float depth = ndc.z * 0.5 + 0.5;
    float visible = 0.0;
    // 3x3 PCF for soft edges.
    for (int x = -1; x <= 1; x++) {
      for (int y = -1; y <= 1; y++) {
        float d = texture2D(depthMap, uv + vec2(float(x), float(y)) * texel).r;
        visible += depth - 0.00008 <= d ? 1.0 : 0.0;
      }
    }
    gl_FragColor = vec4(vec3(visible / 9.0 * weight), 1.0);
  }
`;

/**
 * @param occluders Objects that can block light (not the floor itself, walls
 *   or ceiling).
 * @returns A texture covering `bounds` (u along x, v along z): 1 = open, 0 = fully covered.
 */
export function bakeGroundOcclusion(
  renderer: THREE.WebGLRenderer,
  occluders: THREE.Object3D[],
  bounds: GroundBounds,
  options: { texelsPerMetre?: number; samples?: number } = {}
): THREE.Texture {
  const samples = options.samples ?? 96;
  const sizeX = bounds.maxX - bounds.minX;
  const sizeZ = bounds.maxZ - bounds.minZ;
  const perMetre = options.texelsPerMetre ?? 80;
  const maxSize = Math.min(4096, renderer.capabilities.maxTextureSize);
  const width = Math.min(maxSize, Math.ceil(sizeX * perMetre));
  const height = Math.min(maxSize, Math.ceil(sizeZ * perMetre));

  // Scene with just the occluders (temporarily re-parented copies of their transforms).
  const bakeScene = new THREE.Scene();
  const proxies: THREE.Mesh[] = [];
  const depthMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  for (const root of occluders) {
    root.updateMatrixWorld(true);
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.noBake || !mesh.visible) return;
      // (something repeated, such as a rostrum's rods, has to be drawn in all its places)
      const many = child as THREE.InstancedMesh;
      let proxy = new THREE.Mesh(mesh.geometry, depthMaterial);
      if (many.isInstancedMesh) {
        const all = new THREE.InstancedMesh(mesh.geometry, depthMaterial, many.count);
        all.instanceMatrix = many.instanceMatrix;
        proxy = all;
      }
      proxy.matrixAutoUpdate = false;
      proxy.matrix.copy(mesh.matrixWorld);
      proxy.matrixWorld.copy(mesh.matrixWorld);
      bakeScene.add(proxy);
      proxies.push(proxy);
    });
  }

  const depthSize = Math.min(2048, maxSize);
  const depthTarget = new THREE.WebGLRenderTarget(depthSize, depthSize, {
    depthTexture: new THREE.DepthTexture(depthSize, depthSize, THREE.UnsignedIntType),
  });
  const accumulation = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearFilter,
  });

  const quadMaterial = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      depthMap: { value: depthTarget.depthTexture },
      lightViewProjection: { value: new THREE.Matrix4() },
      bounds: { value: new THREE.Vector4(bounds.minX, bounds.minZ, sizeX, sizeZ) },
      weight: { value: 1 / samples },
      texel: { value: 1 / depthSize },
    },
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMaterial);
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const centre = new THREE.Vector3((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2);
  const radius = Math.hypot(sizeX, sizeZ) / 2 + 1;
  const lightCamera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 10, 70);

  const previousTarget = renderer.getRenderTarget();
  const previousXr = renderer.xr.enabled;
  const previousShadows = renderer.shadowMap.autoUpdate;
  const previousClear = renderer.getClearColor(new THREE.Color());
  const previousAlpha = renderer.getClearAlpha();
  const previousAutoClear = renderer.autoClear;
  renderer.xr.enabled = false;
  renderer.shadowMap.autoUpdate = false;
  // Each pass adds to the total, so nothing may clear it automatically.
  renderer.autoClear = false;

  renderer.setRenderTarget(accumulation);
  renderer.setClearColor(0x000000, 1);
  renderer.clear(true, true, true);

  // Cosine-weighted directions over the hemisphere (Hammersley sequence),
  // skipping the lowest elevations, which the hall walls would block anyway.
  const minElevation = THREE.MathUtils.degToRad(12);
  const viewProjection = new THREE.Matrix4();
  for (let i = 0; i < samples; i += 1) {
    let bits = i;
    bits = ((bits << 16) | (bits >>> 16)) >>> 0;
    bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0;
    bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0;
    bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0;
    bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0;
    const u = (i + 0.5) / samples;
    const v = bits / 4294967296;
    const sinMin = Math.sin(minElevation);
    const cosTheta = Math.sqrt(1 - u * (1 - sinMin * sinMin)); // elevation weighting ~ cosine
    const sinTheta = Math.sqrt(1 - cosTheta * cosTheta);
    const phi = 2 * Math.PI * v;
    const dir = new THREE.Vector3(sinTheta * Math.cos(phi), cosTheta, sinTheta * Math.sin(phi));

    lightCamera.position.copy(centre).addScaledVector(dir, 40);
    lightCamera.up.set(0, 1, 0);
    if (Math.abs(dir.y) > 0.999) lightCamera.up.set(0, 0, 1);
    lightCamera.lookAt(centre);
    lightCamera.updateMatrixWorld(true);
    lightCamera.updateProjectionMatrix();

    renderer.setRenderTarget(depthTarget);
    renderer.clear(true, true, true);
    renderer.render(bakeScene, lightCamera);

    viewProjection.multiplyMatrices(lightCamera.projectionMatrix, lightCamera.matrixWorldInverse);
    quadMaterial.uniforms.lightViewProjection.value.copy(viewProjection);
    renderer.setRenderTarget(accumulation);
    renderer.render(quadScene, quadCamera);
  }

  renderer.setRenderTarget(previousTarget);
  renderer.setClearColor(previousClear, previousAlpha);
  renderer.xr.enabled = previousXr;
  renderer.shadowMap.autoUpdate = previousShadows;
  renderer.autoClear = previousAutoClear;

  depthTarget.depthTexture?.dispose();
  depthTarget.dispose();
  quad.geometry.dispose();
  quadMaterial.dispose();
  depthMaterial.dispose();

  const texture = accumulation.texture;
  texture.channel = 1;
  // Keep the render target alive with the texture.
  (texture.userData as { target?: THREE.WebGLRenderTarget }).target = accumulation;
  return texture;
}

/** Sets a "uv1" attribute that maps a horizontal plane's vertices onto `bounds`. */
export function setGroundUv1(mesh: THREE.Mesh, bounds: GroundBounds) {
  mesh.updateMatrixWorld(true);
  const geometry = mesh.geometry;
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const uv1 = new Float32Array(position.count * 2);
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    uv1[i * 2] = (v.x - bounds.minX) / (bounds.maxX - bounds.minX);
    uv1[i * 2 + 1] = (v.z - bounds.minZ) / (bounds.maxZ - bounds.minZ);
  }
  geometry.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
}
