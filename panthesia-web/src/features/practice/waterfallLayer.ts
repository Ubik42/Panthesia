import { rgba, type Rgba } from "./stageTheme";
import { bindUnitQuad, linkProgram } from "./webglProgram";
import { BloomChain, GpuTargets, type Target } from "./effects/bloom";
import { screenVertex } from "./effects/effectsShaders";
import { sceneGlsl } from "./effects/sceneShaders";
import type { NoteStyle } from "./effects/effectCatalog";

const STYLE: Record<NoteStyle, number> = { classic: 0, neon: 1, glass: 2, gradient: 3, flat: 4 };

export type Backdrop = {
  top: string;
  middle: string;
  bottom: string;
  atmosphere: string;
  /** 0–1: how much the backdrop covers what lies behind the stage (a background image). */
  opacity: number;
  /** Animated scene (`SceneDef.index`; 0 the plain gradient), its second light colour, the time
   * in seconds and how much is sounding (0–1, smoothed). */
  scene?: number;
  accent2?: string;
  time?: number;
  energy?: number;
  /** Strength of the notes' glow (0 none) and of the darkened corners (0–1). */
  glow?: number;
  vignette?: number;
};

/** Everything under the note labels: backdrop, key columns, grid lines and note bodies.
 * Calls between begin and end paint in call order. Coordinates are CSS pixels.
 */
export interface WaterfallLayer {
  readonly renderer: string;
  begin(width: number, height: number, baseline: number, dpr: number, backdrop: Backdrop): void;
  /** A filled rectangle; `dash` draws horizontal on/off segments in CSS pixels. */
  rect(x: number, y: number, w: number, h: number, color: string, alpha: number, dash?: readonly [number, number]): void;
  /** A rounded note body in one of the note styles, with an optional outer glow. */
  note(x: number, top: number, w: number, h: number, color: string, alpha: number, glow: number, style?: NoteStyle, sounding?: boolean): void;
  end(): void;
  dispose(): void;
}

/** One instanced WebGL2 draw per frame into a scene buffer, the notes once more into a glow
 * buffer for their bloom, then one composite. Falls back to the 2D layer when the context is missing or lost. */
export function createWaterfallLayer(
  gpuCanvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  wake: () => void,
): WaterfallLayer {
  const gpu = new WaterfallGpu(gpuCanvas, wake);
  const fallback = new Waterfall2d(ctx);
  let active: WaterfallLayer = fallback;
  return {
    get renderer() {
      return active.renderer;
    },
    begin(width, height, baseline, dpr, backdrop) {
      active = gpu.available ? gpu : fallback;
      gpuCanvas.style.visibility = active === gpu ? "visible" : "hidden";
      active.begin(width, height, baseline, dpr, backdrop);
    },
    rect: (...a) => active.rect(...a),
    note: (...a) => active.note(...a),
    end: () => active.end(),
    dispose: () => gpu.dispose(),
  };
}

const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
layout(location=1) in vec4 rect;
layout(location=2) in vec4 tint;
layout(location=3) in vec4 shape;
uniform vec2 viewport;
out vec2 local;
flat out vec4 box;
flat out vec4 color;
flat out vec4 params;
void main(){
  float pad = shape.x == 1.0 ? shape.z * 2.0 + 1.0 : 0.0;
  vec2 pixel = rect.xy - pad + corner * (rect.zw + 2.0 * pad);
  local = pixel - rect.xy;
  box = rect; color = tint; params = shape;
  gl_Position = vec4(pixel / viewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}`;

// kind 0: flat or dashed rectangle; kind 1: note; kind 2: backdrop.
// shape.w of a note: the note style, plus 10 while it sounds.
const fragment = `#version 300 es
precision highp float;
in vec2 local;
flat in vec4 box;
flat in vec4 color;
flat in vec4 params;
uniform float ratio;
uniform vec3 sky[3];
uniform vec4 atmosphere;
uniform float baseline;
uniform float backdropOpacity;
uniform float glowPass;
out vec4 fragColor;
${sceneGlsl}
void main(){
  vec2 size = box.zw;
  if (params.x == 2.0) {
    if (glowPass > 0.5) discard;
    vec3 c;
    if (scene > 0.5) c = sceneColor(local, size, sky[0], sky[1], sky[2], atmosphere.rgb);
    else {
      float t = clamp(local.y / max(1.0, size.y), 0.0, 1.0);
      c = t < 0.6 ? mix(sky[0], sky[1], t / 0.6) : mix(sky[1], sky[2], (t - 0.6) / 0.4);
    }
    // The glow that rises from the keys, stronger while notes sound.
    vec2 center = vec2(size.x * 0.5, baseline);
    float reach = max(size.x * 0.6, baseline);
    float a = atmosphere.a * clamp(1.0 - distance(local, center) / reach, 0.0, 1.0) * (0.8 + 0.6 * energy);
    // Premultiplied: the glow stays visible over a see-through backdrop.
    float o = max(backdropOpacity, a);
    fragColor = vec4(mix(c * backdropOpacity, atmosphere.rgb * a, a / max(o, 0.0001)), o);
    return;
  }
  if (params.x == 0.0) {
    if (glowPass > 0.5) discard;
    if (params.z > 0.0 && mod(local.x, params.z + params.w) >= params.z) discard;
    fragColor = vec4(color.rgb * color.a, color.a);
    return;
  }
  float radius = params.y;
  vec2 q = abs(local - size * 0.5) - size * 0.5 + radius;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
  float cover = clamp(0.5 - d * ratio, 0.0, 1.0);
  float across = local.x / max(1.0, size.x);
  float down = clamp(local.y / max(1.0, size.y), 0.0, 1.0);
  float hot = step(9.5, params.w);
  float style = params.w - hot * 10.0;
  vec3 rgb = color.rgb;
  if (glowPass > 0.5) {
    // The light a note gives off: its body, brighter while it sounds.
    float a = color.a * cover * (style > 0.5 && style < 1.5 ? 0.9 : 0.7) * (1.0 + hot * 1.2);
    fragColor = vec4(mix(rgb, vec3(1.0), hot * 0.25) * a, a);
    return;
  }
  float body = 1.0;
  float glowColorMix = 0.0;
  if (style < 0.5) {
    // Classic: soft right edge, a top highlight and a dark rim that keeps touching notes apart.
    body = across < 0.45 ? 1.0 : mix(1.0, 0.69, (across - 0.45) / 0.55);
    float shine = step(1.65, local.y) * step(local.y, 2.35) * step(3.0, local.x) * step(local.x, size.x - 3.0);
    rgb = mix(rgb, vec3(1.0), shine * 0.33);
    float rim = clamp((d + 1.4) * ratio, 0.0, 1.0) * step(4.0, min(size.x, size.y));
    rgb = mix(rgb, rgb * 0.32, rim);
    body = mix(body, 1.0, rim);
  } else if (style < 1.5) {
    // Neon: a bright tube along the outline, a faint see-through inside.
    float edge = exp(-pow(max(-d - 1.2, 0.0), 2.0) * 0.35);
    rgb = mix(rgb * 0.75, mix(rgb, vec3(1.0), 0.45), edge);
    body = mix(0.18 + hot * 0.4, 1.0, edge);
    glowColorMix = 0.2;
  } else if (style < 2.5) {
    // Glass: clear body with a sheen down the left side and bright top and bottom edges.
    float sheen = exp(-pow((across - 0.22) * 6.0, 2.0)) * 0.5;
    float rims = max(exp(-local.y * 0.9), exp(-(size.y - local.y) * 0.9));
    float sides = exp(-max(-d, 0.0) * 0.8);
    rgb = mix(rgb, vec3(1.0), clamp(sheen + rims * 0.6 + sides * 0.25, 0.0, 0.8));
    body = 0.42 + 0.35 * sheen + 0.5 * rims + 0.35 * sides + hot * 0.25;
  } else if (style < 3.5) {
    // Gradient: dim at the top, bright toward the keys (the note's leading edge).
    float lift = pow(down, 1.6);
    rgb = mix(rgb * 0.42, mix(rgb, vec3(1.0), 0.32), lift);
    body = mix(0.7, 1.0, lift);
  }
  if (hot > 0.5) {
    // A sounding note burns white where it meets the keys.
    float edge = exp(-(size.y - local.y) * 0.11);
    rgb = mix(rgb, vec3(1.0), clamp(edge * 0.75 + 0.12, 0.0, 0.85));
    body = max(body, edge);
  }
  float glow = params.z > 0.0 ? exp(-max(d, 0.0) * max(d, 0.0) / (params.z * params.z * 0.5)) * 0.55 : 0.0;
  float a = color.a * clamp(cover * body + (1.0 - cover) * glow, 0.0, 1.0);
  vec3 lit = mix(rgb, color.rgb, (1.0 - cover) * (1.0 - glowColorMix));
  fragColor = vec4(lit * a, a);
}`;

/** Scene + note glow + vignette onto the canvas. */
const compositeFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D scene;
uniform sampler2D glow;
uniform float glowStrength;
uniform float vignette;
uniform float hdr;
out vec4 fragColor;
void main(){
  vec4 s = texture(scene, uv);
  vec2 p = (uv - 0.5) * vec2(1.0, 1.2);
  float v = 1.0 - vignette * smoothstep(0.35, 0.95, length(p) * 1.15);
  vec3 g = glowStrength * texture(glow, uv).rgb;
  vec3 c = s.rgb * v + (hdr > 0.5 ? vec3(1.0) - exp(-g * 1.2) : min(g, vec3(1.0)));
  fragColor = vec4(c, clamp(max(s.a, max(g.r, max(g.g, g.b))), 0.0, 1.0));
}`;

const STRIDE = 12;
const UNIFORMS = ["viewport", "ratio", "sky", "atmosphere", "baseline", "backdropOpacity", "glowPass", "scene", "time", "energy", "accent2"];

class WaterfallGpu implements WaterfallLayer {
  readonly renderer = "webgl2";
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private composite: WebGLProgram | null = null;
  private g: GpuTargets | null = null;
  private bloom: BloomChain | null = null;
  private scene: Target | null = null;
  private glowTarget: Target | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private instances: WebGLBuffer | null = null;
  private corners: WebGLBuffer | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private data = new Float32Array(1024 * STRIDE);
  private capacity = 0;
  private count = 0;
  private frame = { glow: 0, vignette: 0 };
  private lost = false;
  private disposed = false;
  private onLost = (event: Event) => {
    event.preventDefault();
    this.lost = true;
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
    return !this.disposed && !this.lost && !!this.program;
  }
  private initialize() {
    if (this.disposed) return;
    const gl = this.canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: "high-performance",
    });
    this.gl = gl;
    if (!gl) return;
    try {
      const program = linkProgram(gl, vertex, fragment);
      this.program = program;
      this.composite = linkProgram(gl, screenVertex, compositeFragment);
      this.g = new GpuTargets(gl);
      this.bloom = new BloomChain(this.g);
      this.vao = gl.createVertexArray();
      this.instances = gl.createBuffer();
      if (!this.vao || !this.instances) throw Error("Buffer allocation failed");
      gl.bindVertexArray(this.vao);
      this.corners = bindUnitQuad(gl);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
      this.capacity = 0;
      for (const location of [1, 2, 3]) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 4, gl.FLOAT, false, STRIDE * 4, (location - 1) * 16);
        gl.vertexAttribDivisor(location, 1);
      }
      gl.bindVertexArray(null);
      for (const name of UNIFORMS) this.uniforms[name] = gl.getUniformLocation(program, name);
      gl.disable(gl.DEPTH_TEST);
    } catch {
      this.release();
    }
  }
  begin(width: number, height: number, baseline: number, dpr: number, backdrop: Backdrop) {
    const gl = this.gl!, g = this.g!;
    const w = Math.max(1, Math.round(width * dpr)),
      h = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (!this.scene || this.scene.w !== w || this.scene.h !== h) {
      g.drop(this.scene);
      g.drop(this.glowTarget);
      this.scene = g.target(w, h);
      this.glowTarget = g.target(Math.max(1, w >> 1), Math.max(1, h >> 1));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
    gl.viewport(0, 0, w, h);
    const bottom = rgba(backdrop.bottom);
    const opacity = Math.max(0, Math.min(1, backdrop.opacity));
    gl.clearColor(bottom[0] * opacity, bottom[1] * opacity, bottom[2] * opacity, opacity);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    const u = this.uniforms;
    gl.uniform2f(u.viewport, width, height);
    gl.uniform1f(u.ratio, dpr);
    gl.uniform1f(u.baseline, baseline);
    gl.uniform1f(u.backdropOpacity, opacity);
    gl.uniform3fv(u.sky, [backdrop.top, backdrop.middle, backdrop.bottom].flatMap((c) => rgba(c).slice(0, 3)));
    gl.uniform4fv(u.atmosphere, rgba(backdrop.atmosphere));
    gl.uniform1f(u.scene, backdrop.scene ?? 0);
    gl.uniform1f(u.time, backdrop.time ?? 0);
    gl.uniform1f(u.energy, backdrop.energy ?? 0);
    gl.uniform3fv(u.accent2, rgba(backdrop.accent2 ?? backdrop.atmosphere).slice(0, 3));
    this.frame = { glow: backdrop.glow ?? 0, vignette: backdrop.vignette ?? 0 };
    this.count = 0;
    this.push(0, 0, width, baseline, [0, 0, 0, 1], 1, 2, 0, 0, 0);
  }
  private push(x: number, y: number, w: number, h: number, c: Rgba, alpha: number, kind: number, radius: number, a: number, b: number) {
    if ((this.count + 1) * STRIDE > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    const d = this.data,
      i = this.count++ * STRIDE;
    d[i] = x; d[i + 1] = y; d[i + 2] = w; d[i + 3] = h;
    d[i + 4] = c[0]; d[i + 5] = c[1]; d[i + 6] = c[2]; d[i + 7] = c[3] * alpha;
    d[i + 8] = kind; d[i + 9] = radius; d[i + 10] = a; d[i + 11] = b;
  }
  rect(x: number, y: number, w: number, h: number, color: string, alpha: number, dash?: readonly [number, number]) {
    if (w > 0 && h > 0 && alpha > 0) this.push(x, y, w, h, rgba(color), alpha, 0, 0, dash?.[0] ?? 0, dash?.[1] ?? 0);
  }
  note(x: number, top: number, w: number, h: number, color: string, alpha: number, glow: number, style: NoteStyle = "classic", sounding = false) {
    if (w > 0 && h > 0 && alpha > 0) this.push(x, top, w, h, rgba(color), alpha, 1, Math.min(style === "neon" ? 6 : 5, w / 4, h / 2), glow, STYLE[style] + (sounding ? 10 : 0));
  }
  end() {
    const gl = this.gl!, g = this.g!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    if (this.capacity < this.data.length) {
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      this.capacity = this.data.length;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * STRIDE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(this.uniforms.glowPass, 0);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
    let glow: Target | null = null;
    if (this.frame.glow > 0) {
      const t = this.glowTarget!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, t.w, t.h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(this.uniforms.glowPass, 1);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
      glow = this.bloom!.run(t);
    }
    gl.bindVertexArray(null);
    const composite = this.composite!;
    g.pass(composite, null, { w: this.canvas.width, h: this.canvas.height }, () => {
      g.texture(composite, 0, this.scene!, "scene");
      g.texture(composite, 1, glow ?? this.scene!, "glow");
      gl.uniform1f(gl.getUniformLocation(composite, "glowStrength"), glow ? this.frame.glow : 0);
      gl.uniform1f(gl.getUniformLocation(composite, "vignette"), this.frame.vignette);
      gl.uniform1f(gl.getUniformLocation(composite, "hdr"), g.hdr ? 1 : 0);
    }, false);
    this.canvas.dataset.instances = String(this.count);
  }
  private release() {
    const gl = this.gl;
    this.g?.drop(this.scene);
    this.g?.drop(this.glowTarget);
    this.bloom?.dispose();
    this.g?.dispose();
    if (gl) {
      gl.deleteBuffer(this.instances);
      gl.deleteBuffer(this.corners);
      gl.deleteVertexArray(this.vao);
      gl.deleteProgram(this.program);
      gl.deleteProgram(this.composite);
    }
    this.scene = null;
    this.glowTarget = null;
    this.bloom = null;
    this.g = null;
    this.program = null;
    this.composite = null;
    this.instances = null;
    this.corners = null;
    this.vao = null;
  }
  dispose() {
    this.disposed = true;
    this.release();
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
  }
}

/** Plain 2D path for machines without WebGL2: same geometry, flat fills, no glow. */
class Waterfall2d implements WaterfallLayer {
  readonly renderer = "canvas2d";
  constructor(private ctx: CanvasRenderingContext2D) {}
  begin(width: number, _height: number, baseline: number, _dpr: number, backdrop: Backdrop) {
    const ctx = this.ctx;
    const sky = ctx.createLinearGradient(0, 0, 0, baseline);
    sky.addColorStop(0, backdrop.top);
    sky.addColorStop(0.6, backdrop.middle);
    sky.addColorStop(1, backdrop.bottom);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, backdrop.opacity));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, baseline);
    ctx.restore();
    const glow = ctx.createRadialGradient(width / 2, baseline, 0, width / 2, baseline, Math.max(width * 0.6, baseline));
    glow.addColorStop(0, backdrop.atmosphere);
    glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, baseline);
  }
  rect(x: number, y: number, w: number, h: number, color: string, alpha: number, dash?: readonly [number, number]) {
    const ctx = this.ctx;
    ctx.globalAlpha = alpha;
    if (!dash) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = h;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x, y + h / 2);
      ctx.lineTo(x + w, y + h / 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }
  note(x: number, top: number, w: number, h: number, color: string, alpha: number) {
    const ctx = this.ctx;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, top, w, h, Math.min(5, w / 4, h / 2));
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  end() {}
  dispose() {}
}
