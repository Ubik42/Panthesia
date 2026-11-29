import type { Emitter, ParticleLook } from "./effectCatalog";

const LOOKS: readonly ParticleLook[] = ["streak", "dot", "smoke", "star"];
const FIELDS = 16;

/** CPU particles in one typed array (positions in CSS pixels of the stage).
 * Forces: gravity, drag and a divergence-free swirl (the curl of a smooth stream function),
 * which keeps particles from spreading out evenly.
 */
export class ParticleField {
  private data: Float32Array;
  private count = 0;
  constructor(private capacity = 6000) {
    this.data = new Float32Array(capacity * FIELDS);
  }
  get size() {
    return this.count;
  }
  clear() {
    this.count = 0;
  }
  /** Emit `n` particles from (x, y). `scale` is the key width over 18 px; `energy` 0–1 brightens and speeds them. */
  emit(n: number, x: number, y: number, e: Emitter, rgb: readonly number[], energy: number, now: number, scale: number, lifeScale = 1) {
    const d = this.data;
    for (let k = 0; k < n && this.count < this.capacity; k++) {
      const i = this.count++ * FIELDS;
      const speed = (e.speed[0] + Math.random() * (e.speed[1] - e.speed[0])) * (0.65 + 0.35 * energy) * Math.sqrt(scale);
      let angle: number;
      if (e.shape === "burst" || e.shape === "drift") angle = Math.random() * Math.PI * 2;
      else angle = -Math.PI / 2 + (Math.random() * 2 - 1) * e.spread;
      const jitter = e.shape === "burst" ? 2 : 6 * scale;
      d[i] = x + (Math.random() - 0.5) * jitter;
      d[i + 1] = y - Math.random() * 2;
      d[i + 2] = Math.cos(angle) * speed;
      d[i + 3] = Math.sin(angle) * speed * (e.shape === "drift" ? 0.6 : 1) - (e.shape === "drift" ? 12 : 0);
      d[i + 4] = now;
      d[i + 5] = (e.life[0] + Math.random() * (e.life[1] - e.life[0])) * lifeScale;
      d[i + 6] = (e.size[0] + Math.random() * (e.size[1] - e.size[0])) * scale;
      d[i + 7] = e.sizeEnd;
      d[i + 8] = rgb[0];
      d[i + 9] = rgb[1];
      d[i + 10] = rgb[2];
      d[i + 11] = LOOKS.indexOf(e.look);
      d[i + 12] = Math.random();
      d[i + 13] = e.hot;
      d[i + 14] = e.alpha * (0.55 + 0.45 * energy);
      d[i + 15] = 0;
    }
  }
  step(seconds: number, now: number, e: Emitter | undefined) {
    if (!e) {
      this.count = 0;
      return;
    }
    const d = this.data;
    const g = e.gravity * seconds,
      keep = Math.exp(-e.drag * seconds),
      swirl = e.turbulence * seconds,
      s = e.turbulenceScale,
      t = now * 0.00035;
    let write = 0;
    for (let read = 0; read < this.count; read++) {
      const i = read * FIELDS;
      if (now - d[i + 4] >= d[i + 5]) continue;
      let x = d[i], y = d[i + 1], vx = d[i + 2], vy = d[i + 3];
      if (swirl) {
        // Stream function psi = sin(ax + t) cos(by - 0.7t) + 0.5 sin(cx - dy + 1.3t); velocity = (dpsi/dy, -dpsi/dx).
        const ax = x * s, by = y * s * 1.3, cx = x * s * 2.1, dy = y * s * 1.7;
        const a = ax + t, b = by - 0.7 * t, c = cx - dy + 1.3 * t;
        const dpdx = s * Math.cos(a) * Math.cos(b) + 0.5 * s * 2.1 * Math.cos(c);
        const dpdy = -s * 1.3 * Math.sin(a) * Math.sin(b) - 0.5 * s * 1.7 * Math.cos(c);
        vx += (dpdy / s) * swirl * 4;
        vy += (-dpdx / s) * swirl * 4;
      }
      vy += g;
      vx *= keep;
      vy *= keep;
      x += vx * seconds;
      y += vy * seconds;
      if (write !== read) d.copyWithin(write * FIELDS, i, i + FIELDS);
      const o = write * FIELDS;
      d[o] = x;
      d[o + 1] = y;
      d[o + 2] = vx;
      d[o + 3] = vy;
      write++;
    }
    this.count = write;
  }
  /** Visit live particles: position, velocity, age 0–1, size now, colour, look, seed, hotness, alpha. */
  visit(now: number, f: (x: number, y: number, vx: number, vy: number, age: number, size: number, r: number, g: number, b: number, look: ParticleLook, seed: number, hot: number, alpha: number) => void) {
    const d = this.data;
    for (let p = 0; p < this.count; p++) {
      const i = p * FIELDS;
      const age = Math.min(1, (now - d[i + 4]) / d[i + 5]);
      const size = d[i + 6] * (1 + (d[i + 7] - 1) * age);
      f(d[i], d[i + 1], d[i + 2], d[i + 3], age, size, d[i + 8], d[i + 9], d[i + 10], LOOKS[d[i + 11]], d[i + 12], d[i + 13], d[i + 14]);
    }
  }
}
