import { bindUnitQuad, linkProgram } from "../webglProgram";
import { compositeFragment, downFragment, screenVertex, spriteFragment, spriteVertex, trailFragment, upFragment } from "./effectsShaders";

const STRIDE = 12;
const LEVELS = 5;

type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };
type Batch = { data: Float32Array; count: number };

/** Draws the stage effects: instanced sprites into a scene buffer and a trail buffer (a
 * blur-and-fade feedback that leaves trails), a bloom chain over both, then one composite onto
 * the effects canvas above the keys. The owner supplies time and geometry; this has no clock.
 */
export class EffectsRenderer {
  private gl: WebGL2RenderingContext | null = null;
  private programs: Record<"sprite" | "trail" | "down" | "up" | "composite", WebGLProgram> | null = null;
  private uniforms = new Map<string, WebGLUniformLocation | null>();
  private quadVao: WebGLVertexArrayObject | null = null;
  private spriteVao: WebGLVertexArrayObject | null = null;
  private instances: WebGLBuffer | null = null;
  private corners: WebGLBuffer | null = null;
  private capacity = 0;
  private hdr = false;
  private scene: Target | null = null;
  private trails: [Target, Target] | null = null;
  private mips: Target[] = [];
  private size = { w: 0, h: 0 };
  private batches: Record<"scene" | "trail", Batch> = { scene: { data: new Float32Array(2048 * STRIDE), count: 0 }, trail: { data: new Float32Array(1024 * STRIDE), count: 0 } };
  private frame = { width: 0, height: 0, baseline: 0, dpr: 1 };
  private trailDirty = false;
  private lost = false;
  private disposed = false;
  private onLost = (event: Event) => {
    event.preventDefault();
    this.lost = true;
    this.canvas.style.visibility = "hidden";
    this.wake();
  };
  private onRestored = () => {
    this.lost = false;
    this.initialize();
    this.wake();
  };
  constructor(
    private canvas: HTMLCanvasElement,
    private wake: () => void,
  ) {
    canvas.addEventListener("webglcontextlost", this.onLost);
    canvas.addEventListener("webglcontextrestored", this.onRestored);
    this.initialize();
  }
  get available() {
    return !this.disposed && !this.lost && !!this.programs;
  }
  private initialize() {
    if (this.disposed) return;
    const gl = this.canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: "high-performance" });
    this.gl = gl;
    if (!gl) {
      this.canvas.dataset.effectRenderer = "canvas2d-fallback";
      return;
    }
    try {
      this.hdr = !!gl.getExtension("EXT_color_buffer_float");
      this.programs = {
        sprite: linkProgram(gl, spriteVertex, spriteFragment),
        trail: linkProgram(gl, screenVertex, trailFragment),
        down: linkProgram(gl, screenVertex, downFragment),
        up: linkProgram(gl, screenVertex, upFragment),
        composite: linkProgram(gl, screenVertex, compositeFragment),
      };
      this.uniforms.clear();
      this.quadVao = gl.createVertexArray();
      gl.bindVertexArray(this.quadVao);
      this.corners = bindUnitQuad(gl);
      this.spriteVao = gl.createVertexArray();
      this.instances = gl.createBuffer();
      if (!this.quadVao || !this.spriteVao || !this.instances) throw Error("Buffer allocation failed");
      gl.bindVertexArray(this.spriteVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
      this.capacity = 0;
      for (const location of [1, 2, 3]) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 4, gl.FLOAT, false, STRIDE * 4, (location - 1) * 16);
        gl.vertexAttribDivisor(location, 1);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
      this.size = { w: 0, h: 0 };
      this.canvas.dataset.effectRenderer = this.hdr ? "effects-webgl2-hdr" : "effects-webgl2";
    } catch {
      this.release();
      this.canvas.dataset.effectRenderer = "canvas2d-fallback";
    }
  }
  private uniform(program: keyof NonNullable<typeof this.programs>, name: string) {
    const key = `${program}:${name}`;
    if (!this.uniforms.has(key)) this.uniforms.set(key, this.gl!.getUniformLocation(this.programs![program], name));
    return this.uniforms.get(key)!;
  }
  private target(w: number, h: number): Target {
    const gl = this.gl!;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }
  private dropTargets() {
    const gl = this.gl;
    for (const t of [this.scene, ...(this.trails ?? []), ...this.mips]) {
      if (!t || !gl) continue;
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fbo);
    }
    this.scene = null;
    this.trails = null;
    this.mips = [];
  }
  private resize(w: number, h: number) {
    if (this.size.w === w && this.size.h === h && this.scene) return;
    this.dropTargets();
    this.size = { w, h };
    this.scene = this.target(w, h);
    const tw = Math.max(1, w >> 1), th = Math.max(1, h >> 1);
    this.trails = [this.target(tw, th), this.target(tw, th)];
    let mw = w, mh = h;
    for (let i = 0; i < LEVELS; i++) {
      mw = Math.max(1, mw >> 1);
      mh = Math.max(1, mh >> 1);
      this.mips.push(this.target(mw, mh));
    }
  }
  /** Start a frame. Coordinates of the sprites that follow are CSS pixels of the stage. */
  begin(width: number, height: number, baseline: number, ratio: number) {
    this.batches.scene.count = 0;
    this.batches.trail.count = 0;
    if (!this.available) return false;
    // Bound the buffer work on 4K / high-DPI windows; CSS geometry stays the same.
    const dpr = Math.min(2, ratio, Math.sqrt(3_000_000 / Math.max(1, width * height)));
    const w = Math.max(1, Math.round(width * dpr)), h = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.frame = { width, height, baseline, dpr };
    return true;
  }
  /** One sprite. `into`: the crisp scene, the trail buffer, or both. */
  sprite(into: "scene" | "trail" | "both", x: number, y: number, halfLength: number, halfWidth: number, rgb: readonly number[], alpha: number, angle: number, kind: number, phase = 0, seed = 0) {
    if (alpha <= 0.002 || halfLength <= 0 || halfWidth <= 0) return;
    if (into !== "trail") this.push(this.batches.scene, x, y, halfLength, halfWidth, rgb, alpha, angle, kind, phase, seed);
    if (into !== "scene") this.push(this.batches.trail, x, y, halfLength, halfWidth, rgb, alpha, angle, kind, phase, seed);
  }
  private push(b: Batch, x: number, y: number, l: number, w: number, rgb: readonly number[], alpha: number, angle: number, kind: number, phase: number, seed: number) {
    if ((b.count + 1) * STRIDE > b.data.length) {
      if (b.data.length >= 32768 * STRIDE) return;
      const grown = new Float32Array(b.data.length * 2);
      grown.set(b.data);
      b.data = grown;
    }
    const d = b.data, i = b.count++ * STRIDE;
    d[i] = x; d[i + 1] = y; d[i + 2] = l; d[i + 3] = w;
    d[i + 4] = rgb[0]; d[i + 5] = rgb[1]; d[i + 6] = rgb[2]; d[i + 7] = alpha;
    d[i + 8] = angle; d[i + 9] = kind; d[i + 10] = phase; d[i + 11] = seed;
  }
  private drawSprites(b: Batch) {
    if (!b.count) return;
    const gl = this.gl!;
    gl.useProgram(this.programs!.sprite);
    gl.uniform2f(this.uniform("sprite", "viewport"), this.frame.width, this.frame.height);
    gl.bindVertexArray(this.spriteVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    if (this.capacity < b.data.length) {
      gl.bufferData(gl.ARRAY_BUFFER, Math.max(b.data.byteLength, this.batches.scene.data.byteLength, this.batches.trail.data.byteLength), gl.DYNAMIC_DRAW);
      this.capacity = Math.max(b.data.length, this.batches.scene.data.length, this.batches.trail.data.length);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.count * STRIDE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, b.count);
    gl.bindVertexArray(null);
  }
  private pass(program: "trail" | "down" | "up" | "composite", into: Target | null, bind: () => void, blend: boolean) {
    const gl = this.gl!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, into?.fbo ?? null);
    gl.viewport(0, 0, into?.w ?? this.canvas.width, into?.h ?? this.canvas.height);
    gl.useProgram(this.programs![program]);
    bind();
    if (blend) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
    } else gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }
  private texture(unit: number, t: Target, program: "trail" | "down" | "up" | "composite", name: string) {
    const gl = this.gl!;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.uniform1i(this.uniform(program, name), unit);
  }
  /** Finish the frame: `trail` is the persistence (0 none), `rise` the trail's upward drift in pixels per frame. */
  end(opts: { trail: number; rise: number; bloom: number }) {
    if (!this.available) return;
    const gl = this.gl!;
    this.resize(this.canvas.width, this.canvas.height);
    const scene = this.scene!, [trailA, trailB] = this.trails!;
    const useTrail = opts.trail > 0;
    if (useTrail) {
      this.pass("trail", trailB, () => {
        this.texture(0, trailA, "trail", "source");
        gl.uniform2f(this.uniform("trail", "texel"), 1 / trailA.w, 1 / trailA.h);
        gl.uniform1f(this.uniform("trail", "decay"), opts.trail);
        gl.uniform1f(this.uniform("trail", "rise"), opts.rise);
      }, false);
      this.drawSprites(this.batches.trail);
      this.trails = [trailB, trailA];
      this.trailDirty = true;
    } else if (this.trailDirty) {
      for (const t of this.trails!) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      this.trailDirty = false;
    }
    const trail = this.trails![0];
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
    gl.viewport(0, 0, scene.w, scene.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.drawSprites(this.batches.scene);
    const bloom = opts.bloom > 0;
    if (bloom) {
      let source = scene;
      this.mips.forEach((mip, i) => {
        this.pass("down", mip, () => {
          this.texture(0, source, "down", "source");
          this.texture(1, i === 0 ? trail : source, "down", "extra");
          gl.uniform1f(this.uniform("down", "extraWeight"), i === 0 && useTrail ? 1 : 0);
          gl.uniform2f(this.uniform("down", "texel"), 1 / source.w, 1 / source.h);
        }, false);
        source = mip;
      });
      for (let i = this.mips.length - 1; i > 0; i--) {
        const from = this.mips[i];
        this.pass("up", this.mips[i - 1], () => {
          this.texture(0, from, "up", "source");
          gl.uniform2f(this.uniform("up", "texel"), 1 / from.w, 1 / from.h);
        }, true);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const { height, baseline, dpr } = this.frame;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, Math.max(0, Math.ceil((height - baseline) * dpr)), this.canvas.width, Math.max(0, Math.floor(baseline * dpr)));
    this.pass("composite", null, () => {
      this.texture(0, scene, "composite", "scene");
      this.texture(1, trail, "composite", "trail");
      this.texture(2, this.mips[0], "composite", "bloom");
      gl.uniform1f(this.uniform("composite", "bloomStrength"), bloom ? opts.bloom : 0);
      gl.uniform1f(this.uniform("composite", "useTrail"), useTrail ? 1 : 0);
      gl.uniform1f(this.uniform("composite", "hdr"), this.hdr ? 1 : 0);
    }, false);
    gl.disable(gl.SCISSOR_TEST);
    this.canvas.style.visibility = "visible";
    this.canvas.dataset.effectInstances = String(this.batches.scene.count + this.batches.trail.count);
  }
  /** Nothing to show: hide the canvas and forget the trails. */
  clear() {
    this.batches.scene.count = 0;
    this.batches.trail.count = 0;
    this.canvas.style.visibility = "hidden";
    this.canvas.dataset.effectInstances = "0";
    const gl = this.gl;
    if (gl && this.available && this.trails && this.trailDirty) {
      for (const t of this.trails) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.trailDirty = false;
    }
  }
  private release() {
    const gl = this.gl;
    this.dropTargets();
    if (gl) {
      gl.deleteBuffer(this.instances);
      gl.deleteBuffer(this.corners);
      gl.deleteVertexArray(this.quadVao);
      gl.deleteVertexArray(this.spriteVao);
      for (const p of Object.values(this.programs ?? {})) gl.deleteProgram(p);
    }
    this.programs = null;
    this.instances = null;
    this.corners = null;
    this.quadVao = null;
    this.spriteVao = null;
    this.uniforms.clear();
  }
  dispose() {
    this.disposed = true;
    this.clear();
    this.release();
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
  }
}
