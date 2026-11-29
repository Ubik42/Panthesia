import { bindUnitQuad, linkProgram } from "../webglProgram";
import { downFragment, screenVertex, upFragment } from "./effectsShaders";

export type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };

/** Render targets and full-screen passes shared by the waterfall and the effects layer. */
export class GpuTargets {
  readonly hdr: boolean;
  private quad: WebGLVertexArrayObject;
  private corners: WebGLBuffer;
  constructor(readonly gl: WebGL2RenderingContext) {
    this.hdr = !!gl.getExtension("EXT_color_buffer_float");
    this.quad = gl.createVertexArray()!;
    gl.bindVertexArray(this.quad);
    this.corners = bindUnitQuad(gl);
    gl.bindVertexArray(null);
  }
  target(w: number, h: number): Target {
    const gl = this.gl;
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
  drop(t: Target | null | undefined) {
    if (!t) return;
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fbo);
  }
  /** Draw the unit quad over `into` (null: the canvas) with `program`; `bind` sets its uniforms. */
  pass(program: WebGLProgram, into: Target | null, size: { w: number; h: number }, bind: () => void, blend: boolean) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, into?.fbo ?? null);
    gl.viewport(0, 0, into?.w ?? size.w, into?.h ?? size.h);
    gl.useProgram(program);
    bind();
    if (blend) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
    } else gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }
  texture(program: WebGLProgram, unit: number, t: Target, name: string) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
  }
  dispose() {
    this.gl.deleteVertexArray(this.quad);
    this.gl.deleteBuffer(this.corners);
  }
}

/** Dual-filter (Kawase) bloom: downsample a source (plus an optional second one) through five
 * half-size levels, then upsample back additively. The result is the first level. */
export class BloomChain {
  private down: WebGLProgram;
  private up: WebGLProgram;
  private mips: Target[] = [];
  private key = "";
  constructor(private g: GpuTargets, private levels = 5) {
    this.down = linkProgram(g.gl, screenVertex, downFragment);
    this.up = linkProgram(g.gl, screenVertex, upFragment);
  }
  /** Run on `source` (and `extra` added with `extraWeight` on the first level); returns the glow. */
  run(source: Target, extra?: Target, extraWeight = 0): Target {
    const g = this.g, gl = g.gl;
    const key = `${source.w}x${source.h}`;
    if (key !== this.key) {
      for (const m of this.mips) g.drop(m);
      this.mips = [];
      let w = source.w, h = source.h;
      for (let i = 0; i < this.levels; i++) {
        w = Math.max(1, w >> 1);
        h = Math.max(1, h >> 1);
        this.mips.push(g.target(w, h));
      }
      this.key = key;
    }
    let from = source;
    this.mips.forEach((mip, i) => {
      g.pass(this.down, mip, mip, () => {
        g.texture(this.down, 0, from, "source");
        g.texture(this.down, 1, i === 0 && extra ? extra : from, "extra");
        gl.uniform1f(gl.getUniformLocation(this.down, "extraWeight"), i === 0 && extra ? extraWeight : 0);
        gl.uniform2f(gl.getUniformLocation(this.down, "texel"), 1 / from.w, 1 / from.h);
      }, false);
      from = mip;
    });
    for (let i = this.mips.length - 1; i > 0; i--) {
      const level = this.mips[i];
      g.pass(this.up, this.mips[i - 1], this.mips[i - 1], () => {
        g.texture(this.up, 0, level, "source");
        gl.uniform2f(gl.getUniformLocation(this.up, "texel"), 1 / level.w, 1 / level.h);
      }, true);
    }
    return this.mips[0];
  }
  dispose() {
    for (const m of this.mips) this.g.drop(m);
    this.mips = [];
    this.g.gl.deleteProgram(this.down);
    this.g.gl.deleteProgram(this.up);
  }
}
