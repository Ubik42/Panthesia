import { EffectSprites } from "./effectSprites";
import { effectById, type EffectDef, type EffectId } from "./effects/effectCatalog";
import { EffectsRenderer } from "./effects/effectsRenderer";
import { KIND } from "./effects/effectsShaders";
import { ParticleField } from "./effects/particleField";

export { effectPalettes } from "./effects/effectCatalog";

/** Read-only visual state of the stage effects. Musical timing and input stay in the engine. */
type Strike = { pitch: number; color: string; velocity?: number; identity?: string };
type Key = { x: number; w: number };
type Rgb = readonly number[];
type Pulse = { x: number; y: number; w: number; rgb: Rgb; color: string; born: number; life: number; energy: number; beam: boolean; rings: boolean };
type Beam = { x: number; w: number; rgb: Rgb; since: number; energy: number; released?: number };
type Bolt = { x: number; y: number; top: number; w: number; rgb: Rgb; born: number; life: number; points: number[]; next: number };
type Rocket = { x: number; y0: number; y1: number; w: number; rgb: Rgb; born: number; life: number; energy: number };

export type EffectFrame = {
  now: number;
  position: number;
  status: string;
  epoch?: number;
  /** Changes when the song, mode or stage size changes: everything restarts. */
  source: string;
  strikes: Strike[];
  effect: EffectId;
  /** 0–1: overall brightness. */
  strength: number;
  /** 0–1: how many particles. */
  density: number;
  reduced: boolean;
  pedal?: number;
  baseline: number;
  geometry: (pitch: number) => Key | undefined;
};

const WHITE = [1, 1, 1];

export class PianoEffects {
  private sprites = new EffectSprites();
  private field = new ParticleField();
  private gpu?: EffectsRenderer;
  private pulses: Pulse[] = [];
  private beams = new Map<number, Beam>();
  private bolts: Bolt[] = [];
  private rockets: Rocket[] = [];
  private held = new Map<number, Strike>();
  private flow = new Map<number, number>();
  private colors = new Map<string, Rgb>();
  private def: EffectDef = effectById("sparks");
  private trailUntil = 0;
  private last = 0;
  private source = "";
  private position = 0;
  private time = 0;
  private status = "";
  private epoch: number | undefined;
  private baseline = 0;
  /** Keys sounding this frame (for the key light) and the slow ambient lights. */
  private lit: { x: number; w: number; rgb: Rgb; energy: number }[] = [];
  private motes = Array.from({ length: 56 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random(), phase: Math.random() * 6.28, speed: 0.6 + Math.random() * 0.8 }));
  /** Seconds since the previous frame: trails draw each particle's path over it, not a dot. */
  private dt = 0;
  constructor(canvas?: HTMLCanvasElement, wake: () => void = () => {}) {
    if (canvas) this.gpu = new EffectsRenderer(canvas, wake);
  }
  dispose() {
    this.clear();
    this.gpu?.dispose();
  }
  get renderer() {
    return this.gpu?.available ? "effects-webgl2" : "canvas2d";
  }
  clear() {
    this.pulses = [];
    this.beams.clear();
    this.bolts = [];
    this.rockets = [];
    this.held.clear();
    this.flow.clear();
    this.field.clear();
    this.trailUntil = 0;
    this.time = 0;
    this.gpu?.clear();
  }
  private rgb(color: string): Rgb {
    let rgb = this.colors.get(color);
    if (!rgb) {
      const hex = /^#[0-9a-f]{6}/i.test(color) ? parseInt(color.slice(1, 7), 16) : 0x66edce;
      rgb = [(hex >>> 16) / 255, ((hex >>> 8) & 255) / 255, (hex & 255) / 255];
      if (this.colors.size >= 128) this.colors.clear();
      this.colors.set(color, rgb);
    }
    return rgb;
  }
  update(input: EffectFrame) {
    const { now, position, status, source, strikes, strength, reduced, baseline, geometry } = input;
    const def = (this.def = effectById(input.effect));
    const elapsed = this.time ? (now - this.time) / 1000 : 0;
    const changed =
      source !== this.source ||
      input.epoch !== this.epoch ||
      (this.status === "playing" && status !== "playing") ||
      position < this.position - 0.025 ||
      Math.abs(position - this.position) > Math.max(0.35, elapsed * 4) ||
      elapsed > 0.5;
    const resetting = changed && this.source !== "";
    if (changed) this.clear();
    const seconds = Math.min(0.04, Math.max(0, elapsed));
    this.dt = seconds;
    this.source = source;
    this.epoch = input.epoch;
    this.position = position;
    this.status = status;
    this.time = now;
    this.last = now;
    this.baseline = baseline;
    const emitter = reduced ? undefined : def.emitter;
    const density = 0.25 + 1.5 * Math.max(0, Math.min(1, input.density));
    const sustain = 1 + ((input.pedal ?? 0) / 127) * 0.4;
    this.field.step(seconds, now, emitter);
    this.pulses = this.pulses.filter((p) => now - p.born < p.life);
    this.bolts = this.bolts.filter((b) => now - b.born < b.life);
    const sounding = new Set<number>();
    this.lit = [];
    for (const strike of strikes) {
      const key = geometry(strike.pitch);
      if (!key || strength === 0) continue;
      sounding.add(strike.pitch);
      {
        const k = geometry(strike.pitch)!;
        this.lit.push({ x: k.x + k.w / 2, w: k.w, rgb: this.rgb(strike.color), energy: 0.3 + (0.7 * Math.min(127, Math.max(1, strike.velocity ?? 88))) / 127 });
      }
      const rgb = this.rgb(strike.color);
      const energy = 0.3 + (0.7 * Math.min(127, Math.max(1, strike.velocity ?? 88))) / 127;
      const center = key.x + key.w / 2, scale = key.w / 18;
      const fresh = !(this.held.has(strike.pitch) && this.held.get(strike.pitch)?.identity === strike.identity);
      if (fresh && !resetting) {
        this.pulses.push({ x: center, y: baseline, w: key.w, rgb, color: strike.color, born: now, life: def.haloLife * (reduced ? 0.4 : 1) * sustain, energy, beam: !reduced && def.beam === "flash", rings: !reduced && def.rings > 0 });
        if (!reduced) {
          if (emitter && emitter.shape === "burst") {
            const [low, high] = def.burstHeight ?? [0.3, 0.6];
            const rise = baseline * (low + Math.random() * (high - low)) * (0.7 + 0.3 * energy);
            this.rockets.push({ x: center + (Math.random() - 0.5) * key.w, y0: baseline, y1: baseline - rise, w: key.w, rgb, born: now, life: 220 + rise * 0.6, energy });
          } else if (emitter) this.field.emit(Math.round(emitter.onStrike * density * energy), center, baseline, emitter, rgb, energy, now, scale, sustain);
          if (def.lightning) this.bolts.push(this.bolt(center, baseline, key.w, rgb, energy, now));
        }
      } else if (!reduced && def.lightning && Math.random() < seconds * 2.5 && this.bolts.length < 24) this.bolts.push(this.bolt(center, baseline, key.w, rgb, energy * 0.8, now));
      if (emitter && emitter.whileHeld > 0) {
        const due = (this.flow.get(strike.pitch) ?? 0) + emitter.whileHeld * density * seconds;
        const whole = Math.floor(due);
        if (whole) this.field.emit(whole, center, baseline, emitter, rgb, energy * 0.8, now, scale, sustain);
        this.flow.set(strike.pitch, due - whole);
      }
      if (!reduced && def.beam === "hold") {
        const beam = this.beams.get(strike.pitch);
        if (!beam || beam.released !== undefined || fresh) this.beams.set(strike.pitch, { x: center, w: key.w, rgb, since: fresh || !beam ? now : beam.since, energy });
      }
    }
    for (const pitch of this.flow.keys()) if (!sounding.has(pitch)) this.flow.delete(pitch);
    for (const [pitch, beam] of this.beams) {
      if (!sounding.has(pitch) && beam.released === undefined) beam.released = now;
      if (beam.released !== undefined && now - beam.released > 380) this.beams.delete(pitch);
    }
    this.rockets = this.rockets.filter((r) => {
      if (now - r.born < r.life) return true;
      if (emitter) this.field.emit(Math.round(emitter.onStrike * density * r.energy), r.x, r.y1, emitter, r.rgb, r.energy, now, r.w / 18, sustain);
      this.pulses.push({ x: r.x, y: r.y1, w: r.w, rgb: r.rgb, color: "", born: now, life: 420, energy: r.energy, beam: false, rings: false });
      return false;
    });
    for (const b of this.bolts) if (now >= b.next) this.jag(b, now);
    if (this.pulses.length > 120) this.pulses.splice(0, this.pulses.length - 120);
    this.held = new Map(strikes.map((s) => [s.pitch, s]));
  }
  private bolt(x: number, y: number, w: number, rgb: Rgb, energy: number, now: number): Bolt {
    const b: Bolt = { x, y, top: y - this.baseline * (0.25 + 0.4 * energy * Math.random() + 0.1), w, rgb, born: now, life: 240 + 160 * energy, points: [], next: 0 };
    this.jag(b, now);
    return b;
  }
  /** A new jagged path for the bolt (midpoint displacement), redrawn a few times while it lives. */
  private jag(b: Bolt, now: number) {
    let pts = [b.x, b.y, b.x + (Math.random() - 0.5) * b.w * 2, b.top];
    let spread = (b.y - b.top) * 0.28;
    for (let level = 0; level < 5; level++) {
      const next: number[] = [];
      for (let i = 0; i < pts.length - 2; i += 2) {
        const mx = (pts[i] + pts[i + 2]) / 2 + (Math.random() - 0.5) * spread, my = (pts[i + 1] + pts[i + 3]) / 2;
        next.push(pts[i], pts[i + 1], mx, my);
      }
      next.push(pts[pts.length - 2], pts[pts.length - 1]);
      pts = next;
      spread *= 0.55;
    }
    b.points = pts;
    b.next = now + 45 + Math.random() * 40;
  }
  paint(ctx: CanvasRenderingContext2D, now: number, width: number, ratio: number, options: { strength: number; glow: number; reduced: boolean; wave: boolean; waveColor: string; keyLight?: boolean; ambient?: readonly [string, string]; energy?: number }) {
    const def = this.def, baseline = this.baseline;
    const { strength, reduced } = options;
    const g = this.gpu;
    if (g?.begin(width, ctx.canvas.height / ratio, ratio)) {
      if (options.ambient && !reduced) this.ambient(g, now, width, options.energy ?? 0, this.rgb(options.ambient[0]), this.rgb(options.ambient[1]));
      // Key light: the sounding keys glow, the light spills onto the keys and rises a little.
      if (options.keyLight !== false)
        for (const k of this.lit) {
          const a = strength * (0.55 + 0.45 * k.energy);
          g.sprite("scene", k.x, baseline + k.w * 0.15, k.w * 1.5, k.w * 1.1, k.rgb, a * 0.55, 0, KIND.halo);
          g.sprite("scene", k.x, baseline - k.w * 1.8, k.w * 0.7, k.w * 1.8, k.rgb, a * 0.38, 0, KIND.beam, now / 1000, k.x);
          g.sprite("scene", k.x, baseline - 1, k.w * 0.9, 1.6, WHITE, a * 0.9, 0, KIND.segment);
        }
      const trailOn = !reduced && def.trail > 0;
      const into = trailOn ? "both" : "scene";
      for (const p of this.pulses) {
        const t = Math.min(1, (now - p.born) / p.life), fade = (1 - t) ** 1.6 * strength;
        const r = p.w * def.haloSize * (0.6 + 0.4 * p.energy) * (1 + 0.25 * t);
        g.sprite("scene", p.x, p.y, r, r * 0.62, p.rgb, fade * def.halo, 0, KIND.halo);
        if (p.rings)
          for (let ring = 0; ring < def.rings; ring++) {
            const wave = def.rings > 1 ? (t * 1.4 + ring / def.rings) % 1 : t;
            g.sprite(into, p.x, p.y, p.w * 5, p.w * 1.15, p.rgb, fade * (1 - wave) * 0.9, 0, KIND.ring, wave);
          }
        if (p.beam) {
          const h = baseline * 0.42 * (1 - t * 0.6) * p.energy;
          g.sprite("scene", p.x, p.y - h / 2, p.w * 0.85, h / 2, p.rgb, fade * 0.8, 0, KIND.beam, now / 1000, p.x);
        }
      }
      for (const beam of this.beams.values()) {
        const grow = Math.min(1, (now - beam.since) / 260);
        const fade = beam.released === undefined ? 1 : Math.max(0, 1 - (now - beam.released) / 380);
        const h = baseline * (0.45 + 0.55 * beam.energy) * grow;
        g.sprite("scene", beam.x, baseline - h / 2, beam.w * 0.75, h / 2, beam.rgb, fade * strength * 0.7, 0, KIND.beam, now / 1000, beam.x);
        g.sprite("scene", beam.x, baseline, beam.w * 1.6, beam.w * 0.8, beam.rgb, fade * strength * 0.6, 0, KIND.halo);
      }
      for (const r of this.rockets) {
        const t = Math.min(1, (now - r.born) / r.life), e = 1 - (1 - t) ** 2, y = r.y0 + (r.y1 - r.y0) * e;
        const len = Math.max(6, (r.y0 - y) * 0.5);
        g.sprite(into, r.x, y + len / 2, len / 2, r.w * 0.12, r.rgb, strength * 0.8, -Math.PI / 2, KIND.streak);
        g.sprite("scene", r.x, y, r.w * 0.35, r.w * 0.35, WHITE, strength * 0.9, 0, KIND.dot);
      }
      for (const b of this.bolts) {
        const t = (now - b.born) / b.life, flicker = (0.55 + 0.45 * Math.random()) * (1 - t) * strength;
        const pts = b.points, scale = b.w / 18;
        for (let i = 0; i < pts.length - 2; i += 2) {
          const x0 = pts[i], y0 = pts[i + 1], x1 = pts[i + 2], y1 = pts[i + 3];
          const len = Math.hypot(x1 - x0, y1 - y0) / 2, angle = Math.atan2(y1 - y0, x1 - x0);
          g.sprite(into, (x0 + x1) / 2, (y0 + y1) / 2, len + 3 * scale, 3 * scale, b.rgb, flicker * 0.45, angle, KIND.segment);
          g.sprite("scene", (x0 + x1) / 2, (y0 + y1) / 2, len + 1, Math.max(0.8, 1.1 * scale), WHITE, flicker, angle, KIND.segment);
        }
      }
      if (!reduced)
        this.field.visit(now, (x, y, vx, vy, age, size, r, gr, b, look, seed, hot, alpha) => {
          if (y > baseline + 1) return;
          const white = hot * (1 - age) ** 2;
          const rgb = [r + (1 - r) * white, gr + (1 - gr) * white, b + (1 - b) * white];
          const a = alpha * strength;
          if (look === "streak") {
            const speed = Math.hypot(vx, vy), len = Math.min(size * 14, Math.max(size * 1.6, speed * 0.045));
            const angle = Math.atan2(vy, vx);
            g.sprite(into, x - (Math.cos(angle) * len) / 2, y - (Math.sin(angle) * len) / 2, len / 2, size, rgb, a * (1 - age * age), angle, KIND.streak);
          } else if (look === "dot" || look === "star") {
            const fade = look === "dot" ? 1 - age * age : 1 - age ** 3;
            if (look === "dot") g.sprite("scene", x, y, size * 2.2, size * 2.2, rgb, a * fade, 0, KIND.dot);
            else g.sprite("scene", x, y, size * 3.4, size * 3.4, rgb, a * fade, 0, KIND.star, age + now / 4000, seed);
            // In the trail the particle leaves its whole path of this frame, so trails are continuous.
            if (trailOn) {
              const path = Math.hypot(vx, vy) * this.dt / 2;
              g.sprite("trail", x - (vx * this.dt) / 2, y - (vy * this.dt) / 2, path + size, size * 0.9, rgb, a * fade * 0.8, Math.atan2(vy, vx), KIND.segment);
            }
          } else {
            const puff = a * Math.min(1, age * 7) * (1 - age) ** 1.3;
            g.sprite("scene", x, y, size, size, rgb, puff, seed * 6.28, KIND.smoke, age, seed);
            if (trailOn) g.sprite("trail", x, y, size, size, rgb, puff * 0.12, seed * 6.28, KIND.smoke, age, seed);
          }
        });
      if (options.wave && !reduced) this.wave(g, now, width, strength, this.rgb(options.waveColor));
      const used = this.pulses.length + this.field.size + this.bolts.length + this.rockets.length + this.beams.size;
      if (trailOn && used) this.trailUntil = now + (Math.log(0.004) / Math.log(def.trail)) * 17;
      g.end({ trail: trailOn ? def.trail : 0, rise: def.trailRise, bloom: def.bloom * options.glow });
      return;
    }
    this.paint2d(ctx, now, width, ratio, strength, reduced);
  }
  /** Slow out-of-focus lights over the whole stage, brighter while more is sounding. */
  private ambient(g: EffectsRenderer, now: number, width: number, energy: number, a: Rgb, b: Rgb) {
    const t = now / 1000, height = this.baseline;
    for (const [i, m] of this.motes.entries()) {
      const y = (((m.y - t * 0.012 * m.speed) % 1) + 1) % 1;
      const x = m.x * width + Math.sin(t * 0.25 * m.speed + m.phase) * 24;
      const fade = Math.min(1, y * 6) * Math.min(1, (1 - y) * 4);
      const size = (2 + m.z * 7) * (0.9 + 0.1 * Math.sin(t * 1.3 + m.phase));
      const alpha = (0.1 + 0.22 * m.z) * (0.55 + 0.9 * energy) * fade * (0.7 + 0.3 * Math.sin(t * 0.9 + m.phase * 3));
      g.sprite("scene", x, y * height, size, size, i % 3 ? a : b, alpha, 0, KIND.dot);
    }
  }
  /** A glowing line along the top of the keys that swells under the sounding notes. */
  private wave(g: EffectsRenderer, now: number, width: number, strength: number, glow: Rgb) {
    const bumps: { x: number; a: number; s: number }[] = [];
    for (const p of this.pulses) bumps.push({ x: p.x, a: p.w * 1.1 * p.energy * (1 - Math.min(1, (now - p.born) / p.life)) + p.w * 0.4, s: p.w * 4 });
    for (const beam of this.beams.values()) bumps.push({ x: beam.x, a: beam.w * 0.8, s: beam.w * 4 });
    if (!bumps.length && !this.field.size) return;
    const step = 9, y0 = this.baseline - 3;
    let px = 0, py = y0;
    for (let x = 0; x <= width + step; x += step) {
      let amp = 0;
      for (const b of bumps) amp += b.a * Math.exp(-(((x - b.x) / b.s) ** 2));
      const y = y0 - amp * (0.65 + 0.35 * Math.sin(now * 0.007 + x * 0.045)) - 1.5 * Math.sin(now * 0.0021 + x * 0.013);
      if (x > 0) {
        const len = Math.hypot(x - px, y - py) / 2, angle = Math.atan2(y - py, x - px);
        g.sprite("scene", (x + px) / 2, (y + py) / 2, len + 4, 4, glow, strength * 0.22, angle, KIND.segment);
        g.sprite("scene", (x + px) / 2, (y + py) / 2, len + 1, 1.1, glow, strength * 0.75, angle, KIND.segment);
      }
      px = x;
      py = y;
    }
  }
  /** Without WebGL2: halos and plain dots. */
  private paint2d(ctx: CanvasRenderingContext2D, now: number, width: number, ratio: number, strength: number, reduced: boolean) {
    const baseline = this.baseline;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, baseline + 1);
    ctx.clip();
    ctx.globalCompositeOperation = "lighter";
    for (const p of this.pulses) {
      if (!p.color) continue;
      const t = Math.min(1, (now - p.born) / p.life);
      ctx.globalAlpha = (1 - t) ** 2 * strength * 0.65;
      this.sprites.glow(ctx, p.color, p.x, p.y, Math.max(1, p.w * this.def.haloSize), ratio);
      if (p.beam) this.sprites.beam(ctx, p.color, p.x - p.w / 2, baseline, p.w, 200 * (1 - t));
    }
    if (!reduced)
      this.field.visit(now, (x, y, _vx, _vy, age, size, r, g, b) => {
        ctx.globalAlpha = (1 - age) * strength * 0.85;
        ctx.fillStyle = `rgb(${r * 255},${g * 255},${b * 255})`;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(0.8, size), 0, Math.PI * 2);
        ctx.fill();
      });
    ctx.restore();
  }
  get active() {
    return this.lit.length > 0 || this.pulses.length > 0 || this.field.size > 0 || this.bolts.length > 0 || this.rockets.length > 0 || this.beams.size > 0 || this.last < this.trailUntil;
  }
  get particleCount() {
    return this.field.size;
  }
}
