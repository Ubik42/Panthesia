/** GLSL for the animated stage backgrounds (waterfall backdrop). `sceneColor` returns the colour
 * at a stage pixel; `energy` (0–1) is how much is sounding, smoothed, so the light breathes with
 * the music. Scene numbers follow `stageThemes.ts` (`SceneDef.index`). All procedural: value
 * noise, fbm and hashed cells, no textures.
 */
export const sceneGlsl = `
uniform float scene;
uniform float time;
uniform float energy;
uniform vec3 accent2;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
// Twinkling stars in hashed cells; density 0–1, drift moves the layer up the screen.
vec3 starLayer(vec2 q, float cells, float density, float drift, float seed){
  vec2 g = (q + vec2(0.0, time * drift)) * cells;
  vec2 id = floor(g), f = fract(g) - 0.5;
  float h = h21(id + seed);
  if (h < 1.0 - density) return vec3(0.0);
  vec2 o = vec2(h21(id + seed + 3.1), h21(id + seed + 7.7)) - 0.5;
  float d = length(f - o * 0.7);
  float tw = 0.55 + 0.45 * sin(time * (1.2 + h * 3.0) + h * 40.0);
  float core = smoothstep(0.09, 0.0, d) + 0.35 * smoothstep(0.22, 0.0, d);
  return mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.8), fract(h * 13.0)) * core * tw;
}
// Soft round lights (bokeh) in hashed cells, rising slowly.
vec3 bokeh(vec2 q, float cells, float rise, vec3 a, vec3 b, float seed){
  vec2 g = (q + vec2(0.0, time * rise)) * cells;
  vec2 id = floor(g), f = fract(g) - 0.5;
  float h = h21(id + seed);
  if (h < 0.72) return vec3(0.0);
  vec2 o = (vec2(h21(id + seed + 1.3), h21(id + seed + 5.1)) - 0.5) * 0.5;
  float r = 0.18 + 0.2 * h21(id + seed + 9.4);
  float d = length(f - o);
  float disc = smoothstep(r, r * 0.72, d) * (0.6 + 0.4 * smoothstep(r * 0.4, r, d));
  float pulse = 0.65 + 0.35 * sin(time * 0.7 + h * 30.0);
  return mix(a, b, fract(h * 7.0)) * disc * pulse;
}
vec3 sceneColor(vec2 px, vec2 size, vec3 sky0, vec3 sky1, vec3 sky2, vec3 accent){
  vec2 uv = px / max(size, vec2(1.0));          // 0..1, y down toward the keys
  float aspect = size.x / max(size.y, 1.0);
  vec2 q = vec2(uv.x * aspect, uv.y);
  vec3 c = uv.y < 0.6 ? mix(sky0, sky1, uv.y / 0.6) : mix(sky1, sky2, (uv.y - 0.6) / 0.4);
  float breath = 0.75 + 0.5 * energy;
  if (scene < 1.5) {
    // Stars: drifting nebula clouds and three star layers.
    vec2 n = q * 1.6 + vec2(time * 0.006, -time * 0.012);
    float warp = fbm(n * 1.3 + fbm(n * 0.7 + time * 0.015));
    c += accent * pow(warp, 2.6) * 0.9 * breath;
    c += accent2 * pow(fbm(n * 0.9 + 4.2 + warp), 3.2) * 0.7 * breath;
    c += starLayer(q, 90.0, 0.05, 0.004, 1.0) * 0.5 + starLayer(q, 55.0, 0.06, 0.007, 7.0) * 0.8 + starLayer(q, 28.0, 0.05, 0.011, 13.0);
  } else if (scene < 2.5) {
    // Aurora: three curtains bent by noise, with vertical rays, over faint stars.
    c += starLayer(q, 70.0, 0.04, 0.002, 3.0) * 0.5;
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float bend = fbm(vec2(q.x * 0.9 + fk * 3.1, time * 0.04 + fk));
      float line = 0.18 + 0.16 * fk + 0.1 * sin(q.x * 1.3 + time * 0.09 + fk * 2.0) + (bend - 0.5) * 0.35;
      float d = uv.y - line;
      float curtain = exp(-d * d * (d < 0.0 ? 60.0 : 9.0));
      float rays = 0.72 + 0.28 * vnoise(vec2(q.x * 8.0 + fk * 10.0, time * 0.2));
      c += mix(accent, accent2, fk / 2.0) * curtain * rays * 0.55 * breath;
    }
  } else if (scene < 3.5) {
    // Neon: a glowing horizon and a perspective grid running toward the keys.
    float horizon = 0.38;
    c += accent * exp(-abs(uv.y - horizon) * 14.0) * 0.8 * breath;
    c += starLayer(q, 60.0, 0.05, 0.0, 5.0) * smoothstep(horizon, 0.0, uv.y) * 0.6;
    if (uv.y > horizon) {
      float z = 1.0 / max(uv.y - horizon, 0.002);
      float gx = (uv.x - 0.5) * z * aspect * 0.55;
      float gz = z * 0.35 + time * 0.55;
      float lx = 1.0 - smoothstep(0.0, fwidth(gx) * 1.5, abs(fract(gx - 0.5) - 0.5));
      float lz = 1.0 - smoothstep(0.0, fwidth(gz) * 1.5, abs(fract(gz - 0.5) - 0.5));
      float line = max(lx, lz);
      float fade = smoothstep(horizon, horizon + 0.35, uv.y);
      c += mix(accent, accent2, uv.y) * clamp(line, 0.0, 1.0) * fade * 0.55 * breath;
    }
  } else if (scene < 4.5) {
    // Ocean: light shafts from the surface and drifting motes.
    float shaft = vnoise(vec2((q.x + uv.y * 0.45) * 5.0, time * 0.12)) * vnoise(vec2((q.x - uv.y * 0.2) * 9.0 + 3.0, time * 0.08));
    c += accent * pow(shaft, 1.8) * (1.0 - uv.y) * 0.9 * breath;
    c += accent2 * exp(-uv.y * 7.0) * 0.25;
    c += bokeh(q, 18.0, -0.012, accent, accent2, 2.0) * 0.18;
    c += starLayer(q, 80.0, 0.04, -0.01, 9.0) * 0.35;
  } else if (scene < 5.5) {
    // Embers: warm haze near the keys and soft rising lights.
    c += accent * pow(uv.y, 3.0) * 0.55 * (0.6 + 0.4 * fbm(q * 2.0 + vec2(0.0, -time * 0.1))) * breath;
    c += bokeh(q, 9.0, 0.02, accent, accent2, 4.0) * 0.32 * breath;
    c += bokeh(q, 16.0, 0.035, accent2, accent, 8.0) * 0.18;
  } else {
    // Dusk: a low sun glow and large soft lights.
    c += accent * exp(-length((uv - vec2(0.5, 1.05)) * vec2(1.0, 1.8)) * 2.2) * 0.7 * breath;
    c += bokeh(q, 6.0, 0.008, accent, accent2, 6.0) * 0.22;
    c += starLayer(q, 60.0, 0.03, 0.001, 11.0) * smoothstep(0.55, 0.0, uv.y) * 0.5;
  }
  return c;
}
`;
