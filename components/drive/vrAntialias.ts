// Anti-aliasing in the headset. The browser smooths edges with 4 samples a
// pixel and has no setting for it, so any other choice (off, 2× or 8×) is
// drawn into a picture of our own with that many samples, then copied to the
// headset's. Can be changed while in VR.

import type * as THREE from "three";

/** The browser's own. */
const BROWSER_SAMPLES = 4;

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform highp sampler2D picture;
out vec4 colour;
void main() {
  colour = texelFetch(picture, ivec2(gl_FragCoord.xy), 0);
}`;

type Buffers = {
  width: number;
  height: number;
  samples: number;
  /** What's drawn into, and (many samples) the plain picture it's averaged into. */
  draw: WebGLFramebuffer;
  resolved: WebGLFramebuffer;
  picture: WebGLTexture;
  renderbuffers: WebGLRenderbuffer[];
};

/** (three's own WebXR code uses this, but its types leave it out) */
type Renderer = THREE.WebGLRenderer & { setRenderTargetFramebuffer: (target: THREE.WebGLRenderTarget, framebuffer: WebGLFramebuffer | null) => void };

export function createVrAntialias(withoutTypes: THREE.WebGLRenderer) {
  const renderer = withoutTypes as Renderer;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  let buffers: Buffers | null = null;
  let program: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let broken = false;

  const free = () => {
    if (!buffers) return;
    gl.deleteFramebuffer(buffers.draw);
    gl.deleteFramebuffer(buffers.resolved);
    gl.deleteTexture(buffers.picture);
    for (const b of buffers.renderbuffers) gl.deleteRenderbuffer(b);
    buffers = null;
  };

  const make = (width: number, height: number, samples: number) => {
    free();
    const most = Math.min(...[gl.RGBA8, gl.DEPTH_COMPONENT24].map((f) => Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, f, gl.SAMPLES) ?? []))));
    const picture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const renderbuffer = (format: number) => {
      const b = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(samples, most), format, width, height);
      return b;
    };
    const depth = renderbuffer(gl.DEPTH_COMPONENT24);
    const resolved = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, resolved);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
    const draw = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, draw);
    const renderbuffers = [depth];
    if (samples > 0) {
      const colour = renderbuffer(gl.RGBA8);
      renderbuffers.push(colour);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
    } else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    buffers = { width, height, samples, draw, resolved, picture, renderbuffers };
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("The picture couldn't be made");
  };

  const makeProgram = () => {
    program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("The copy to the headset couldn't be made");
    vao = gl.createVertexArray();
  };

  return {
    /** Draws a frame in VR with this many samples a pixel (0 for none). */
    render(scene: THREE.Scene, camera: THREE.Camera, samples: number) {
      const target = renderer.getRenderTarget();
      const layer = renderer.xr.getSession()?.renderState.baseLayer;
      if (samples === BROWSER_SAMPLES || broken || !target || !layer) {
        if (buffers && samples === BROWSER_SAMPLES) free();
        renderer.render(scene, camera);
        return;
      }
      const { framebufferWidth: width, framebufferHeight: height } = layer;
      try {
        if (!program) makeProgram();
        if (!buffers || buffers.width !== width || buffers.height !== height || buffers.samples !== samples) make(width, height, samples);
      } catch (error) {
        // Not on this computer: the browser's own from now on.
        console.warn("VR anti-aliasing", error);
        broken = true;
        free();
        renderer.resetState();
        renderer.setRenderTargetFramebuffer(target, layer.framebuffer);
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        return;
      }
      const { draw, resolved, picture } = buffers!;
      // three draws as it would to the headset, only into ours.
      renderer.resetState();
      renderer.setRenderTargetFramebuffer(target, draw);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.resetState(); // (no scissor, blending, depth test or culling)
      if (samples > 0) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, draw);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resolved);
        gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      gl.viewport(0, 0, width, height);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, picture);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      renderer.resetState();
      renderer.setRenderTargetFramebuffer(target, layer.framebuffer);
    },
    /** Out of VR: gives the memory back. */
    free,
    dispose() {
      free();
      gl.deleteProgram(program);
      gl.deleteVertexArray(vao);
    },
  };
}
