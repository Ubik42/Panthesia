import { linkProgram } from "../webglProgram";
import { BloomChain, GpuTargets, type Target } from "./bloom";
import { compositeFragment, screenVertex, spriteFragment, spriteVertex, trailFragment } from "./effectsShaders";

const STRIDE = 12;

type Batch = { data: Float32Array; count: number };

/** Draws the stage effects: instanced sprites into a scene buffer and a trail buffer (a
 * blur-and-fade feedback that leaves trails), a bloom chain over both, then one composite onto
 * the effects canvas. Light may spill over the keys; the owner keeps particles above them.
 * The owner supplies time and geometry; this has no clock.
 */
export class EffectsRenderer {
  private gl: WebGL2RenderingContext | null = null;
  private g: GpuTargets | null = null;
  private bloom: BloomChain | null = null;
  private programs: Record<"sprite" | "trail" | "composite", WebGLProgram> | null = null;
  private spriteVao: WebGLVertexArrayObject | null = null;
  private instances: WebGLBuffer | null = null;
  private corners: WebGLBuffer | null = null;
  private capacity = 0;
  private scene: Target | null = null;
  private trails: [Target, Target] | null = null;
  private size = { w: 0, h: 0 };
  private batches: Record<"scene" | "trail", Batch> = { scene: { data: new Float32Array(2048 * STRIDE), count: 0 }, trail: { data: new Float32Array(1024 * STRIDE), count: 0 } };
  private frame = { width: 0, height: 0 };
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
      this.g = new GpuTargets(gl);
      this.bloom = new BloomChain(this.g);
      this.programs = {
        sprite: linkProgram(gl, spriteVertex, spriteFragment),
        trail: linkProgram(gl, screenVertex, trailFragment),
        composite: linkProgram(gl, screenVertex, compositeFragment),
      };
      this.spriteVao = gl.createVertexArray();
      this.instances = gl.createBuffer();
      this.corners = gl.createBuffer();
      if (!this.spriteVao || !this.instances || !this.corners) throw Error("Buffer allocation failed");
      gl.bindVertexArray(this.spriteVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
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
      this.canvas.dataset.effectRenderer = this.g.hdr ? "effects-webgl2-hdr" : "effects-webgl2";
    } catch {
      this.release();
      this.canvas.dataset.effectRenderer = "canvas2d-fallback";
    }
  }
  private resize(w: number, h: number) {
    if (this.size.w === w && this.size.h === h && this.scene) return;
    const g = this.g!;
    g.drop(this.scene);
    for (const t of this.trails ?? []) g.drop(t);
    this.size = { w, h };
    this.scene = g.target(w, h);
    const tw = Math.max(1, w >> 1), th = Math.max(1, h >> 1);
    this.trails = [g.target(tw, th), g.target(tw, th)];
  }
  /** Start a frame. Coordinates of the sprites that follow are CSS pixels of the stage. */
  begin(width: number, height: number, ratio: number) {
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
    this.frame = { width, height };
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
    const gl = this.gl!, program = this.programs!.sprite;
    gl.useProgram(program);
    gl.uniform2f(gl.getUniformLocation(program, "viewport"), this.frame.width, this.frame.height);
    gl.bindVertexArray(this.spriteVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    const need = Math.max(this.batches.scene.data.length, this.batches.trail.data.length);
    if (this.capacity < need) {
      gl.bufferData(gl.ARRAY_BUFFER, need * 4, gl.DYNAMIC_DRAW);
      this.capacity = need;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.count * STRIDE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, b.count);
    gl.bindVertexArray(null);
  }
  private clearTrails() {
    const gl = this.gl!;
    for (const t of this.trails ?? []) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.trailDirty = false;
  }
  /** Finish the frame: `trail` is the persistence (0 none), `rise` the trail's upward drift in pixels per frame. */
  end(opts: { trail: number; rise: number; bloom: number }) {
    if (!this.available) return;
    const gl = this.gl!, g = this.g!, p = this.programs!;
    this.resize(this.canvas.width, this.canvas.height);
    const scene = this.scene!, [trailA, trailB] = this.trails!;
    const useTrail = opts.trail > 0;
    if (useTrail) {
      g.pass(p.trail, trailB, trailB, () => {
        g.texture(p.trail, 0, trailA, "source");
        gl.uniform2f(gl.getUniformLocation(p.trail, "texel"), 1 / trailA.w, 1 / trailA.h);
        gl.uniform1f(gl.getUniformLocation(p.trail, "decay"), opts.trail);
        gl.uniform1f(gl.getUniformLocation(p.trail, "rise"), opts.rise);
      }, false);
      this.drawSprites(this.batches.trail);
      this.trails = [trailB, trailA];
      this.trailDirty = true;
    } else if (this.trailDirty) this.clearTrails();
    const trail = this.trails![0];
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
    gl.viewport(0, 0, scene.w, scene.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.drawSprites(this.batches.scene);
    const glow = opts.bloom > 0 ? this.bloom!.run(scene, useTrail ? trail : undefined, 1) : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    g.pass(p.composite, null, { w: this.canvas.width, h: this.canvas.height }, () => {
      g.texture(p.composite, 0, scene, "scene");
      g.texture(p.composite, 1, trail, "trail");
      g.texture(p.composite, 2, glow ?? scene, "bloom");
      gl.uniform1f(gl.getUniformLocation(p.composite, "bloomStrength"), glow ? opts.bloom : 0);
      gl.uniform1f(gl.getUniformLocation(p.composite, "useTrail"), useTrail ? 1 : 0);
      gl.uniform1f(gl.getUniformLocation(p.composite, "hdr"), g.hdr ? 1 : 0);
    }, false);
    this.canvas.style.visibility = "visible";
    this.canvas.dataset.effectInstances = String(this.batches.scene.count + this.batches.trail.count);
  }
  /** Nothing to show: hide the canvas and forget the trails. */
  clear() {
    this.batches.scene.count = 0;
    this.batches.trail.count = 0;
    this.canvas.style.visibility = "hidden";
    this.canvas.dataset.effectInstances = "0";
    if (this.available && this.trailDirty) this.clearTrails();
  }
  private release() {
    const gl = this.gl, g = this.g;
    if (g) {
      g.drop(this.scene);
      for (const t of this.trails ?? []) g.drop(t);
    }
    this.bloom?.dispose();
    g?.dispose();
    if (gl) {
      gl.deleteBuffer(this.instances);
      gl.deleteBuffer(this.corners);
      gl.deleteVertexArray(this.spriteVao);
      for (const p of Object.values(this.programs ?? {})) gl.deleteProgram(p);
    }
    this.scene = null;
    this.trails = null;
    this.bloom = null;
    this.g = null;
    this.programs = null;
    this.instances = null;
    this.corners = null;
    this.spriteVao = null;
  }
  dispose() {
    this.disposed = true;
    this.clear();
    this.release();
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
  }
}
