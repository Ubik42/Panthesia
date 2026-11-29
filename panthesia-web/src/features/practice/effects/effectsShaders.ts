/** Shaders of the stage effects. The trail buffer (blur + decay feedback) follows the idea of
 * MIDIVisualizer's particlesblur pass (MIT, see third-party/MIDIVisualizer/LICENSE); the bloom is
 * the dual-filter (Kawase) down / up sampling chain. Sprites are analytic, without textures.
 */

/** Sprite kinds (instance attribute). */
export const KIND = { halo: 0, ring: 1, dot: 2, beam: 3, streak: 4, smoke: 5, segment: 6, star: 7 } as const;

export const spriteVertex = `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
layout(location=1) in vec4 place;   // center x, y, half length, half width (CSS px)
layout(location=2) in vec4 tint;    // linear rgb, alpha
layout(location=3) in vec4 shape;   // angle, kind, phase, seed
uniform vec2 viewport;
out vec2 uv;
out vec4 color;
flat out float kind;
out float phase;
flat out float seed;
flat out vec2 extent;
void main(){
  vec2 local = (corner * 2.0 - 1.0) * place.zw;
  float c = cos(shape.x), s = sin(shape.x);
  vec2 pixel = place.xy + vec2(local.x * c - local.y * s, local.x * s + local.y * c);
  gl_Position = vec4(pixel / viewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  uv = corner; color = tint; kind = shape.y; phase = shape.z; seed = shape.w; extent = place.zw;
}`;

export const spriteFragment = `#version 300 es
precision highp float;
in vec2 uv;
in vec4 color;
flat in float kind;
in float phase;
flat in float seed;
flat in vec2 extent;
out vec4 fragColor;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main(){
  vec2 p = uv * 2.0 - 1.0;
  float r = length(p);
  float m;
  float core = 0.0;
  if (kind < 0.5) {            // halo: wide soft glow with a hot centre
    m = exp(-r * r * 3.2) * (1.0 - smoothstep(0.85, 1.0, r));
    core = exp(-r * r * 26.0);
  } else if (kind < 1.5) {     // ring at radius phase
    float d = abs(r - (0.12 + 0.86 * phase));
    m = exp(-d * d * 900.0) + 0.35 * exp(-d * d * 90.0);
    m *= 1.0 - smoothstep(0.92, 1.0, r);
  } else if (kind < 2.5) {     // dot: round particle
    m = exp(-r * r * 6.0);
    core = exp(-r * r * 40.0);
  } else if (kind < 3.5) {     // beam: column, uv.y = 1 at the key; shimmer along it
    float across = exp(-p.x * p.x * 5.0);
    float along = pow(uv.y, 1.4);
    float shimmer = 0.88 + 0.12 * sin(uv.y * 7.0 - phase * 5.0 + seed * 6.28);
    m = across * along * shimmer;
    core = exp(-p.x * p.x * 60.0) * along;
  } else if (kind < 4.5) {     // streak: motion-blurred spark, head at uv.x = 1
    float across = exp(-p.y * p.y * 4.0);
    float along = smoothstep(-1.0, 0.6, p.x) * (1.0 - smoothstep(0.75, 1.0, p.x));
    m = across * along;
    core = exp(-p.y * p.y * 20.0) * smoothstep(0.2, 0.85, p.x) * (1.0 - smoothstep(0.85, 1.0, p.x));
  } else if (kind < 5.5) {     // smoke puff: soft blob broken up by value noise
    vec2 q = p * 2.2 + seed * 17.0 + vec2(0.0, phase * 1.5);
    float n = noise(q) * 0.6 + noise(q * 2.1 + 3.0) * 0.3 + noise(q * 4.3 + 7.0) * 0.1;
    m = exp(-r * r * 2.4) * smoothstep(0.25, 0.85, n) * (1.0 - smoothstep(0.8, 1.0, r));
  } else if (kind < 6.5) {     // segment: soft line with round ends (lightning, waves)
    float lx = max(abs(p.x) * extent.x - (extent.x - extent.y), 0.0) / extent.y;
    float d2 = lx * lx + p.y * p.y;
    m = exp(-d2 * 3.0);
    core = exp(-d2 * 18.0);
  } else {                     // star: round core with a four-point flare that twinkles
    float tw = 0.55 + 0.45 * sin(phase * 6.2832 * 3.0 + seed * 40.0);
    float flare = exp(-abs(p.x) * 14.0 - p.y * p.y * 30.0) + exp(-abs(p.y) * 14.0 - p.x * p.x * 30.0);
    m = exp(-r * r * 9.0) + flare * 0.7 * tw;
    core = exp(-r * r * 50.0);
  }
  float a = clamp(m * color.a, 0.0, 1.0);
  vec3 rgb = mix(color.rgb, vec3(1.0), clamp(core, 0.0, 1.0) * 0.65) * a;
  fragColor = vec4(rgb, a);
}`;

/** A full-screen triangle pair from the unit quad. */
export const screenVertex = `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
out vec2 uv;
void main(){ uv = corner; gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0); }`;

/** Trail feedback: the previous trail, slightly blurred, faded and drifted upward. */
export const trailFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D source;
uniform vec2 texel;
uniform float decay;
uniform float rise;
out vec4 fragColor;
void main(){
  vec2 at = uv - vec2(0.0, rise) * texel;
  vec4 c = texture(source, at) * 0.4;
  c += (texture(source, at + vec2(texel.x, 0.0)) + texture(source, at - vec2(texel.x, 0.0))) * 0.15;
  c += (texture(source, at + vec2(0.0, texel.y)) + texture(source, at - vec2(0.0, texel.y))) * 0.15;
  fragColor = c * decay;
}`;

/** Dual-filter downsample: centre and four diagonal taps at half-pixel offsets. */
export const downFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D source;
uniform sampler2D extra;      // the trail buffer, added on the first level
uniform float extraWeight;
uniform vec2 texel;
out vec4 fragColor;
vec4 tap(vec2 at){ return texture(source, at) + extraWeight * texture(extra, at); }
void main(){
  vec2 o = texel * 0.5;
  vec4 c = tap(uv) * 4.0;
  c += tap(uv + vec2(-o.x, -o.y)) + tap(uv + vec2(o.x, -o.y));
  c += tap(uv + vec2(-o.x, o.y)) + tap(uv + vec2(o.x, o.y));
  fragColor = c / 8.0;
}`;

/** Dual-filter upsample: eight taps in a tent around the pixel. */
export const upFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D source;
uniform vec2 texel;
out vec4 fragColor;
void main(){
  vec2 o = texel * 0.5;
  vec4 c = texture(source, uv + vec2(-o.x * 2.0, 0.0)) + texture(source, uv + vec2(o.x * 2.0, 0.0));
  c += texture(source, uv + vec2(0.0, -o.y * 2.0)) + texture(source, uv + vec2(0.0, o.y * 2.0));
  c += (texture(source, uv + vec2(-o.x, o.y)) + texture(source, uv + vec2(o.x, o.y))) * 2.0;
  c += (texture(source, uv + vec2(-o.x, -o.y)) + texture(source, uv + vec2(o.x, -o.y))) * 2.0;
  fragColor = c / 12.0;
}`;

/** Scene + trail + bloom onto the stage. Soft tone curve where the buffers keep values above 1. */
export const compositeFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D scene;
uniform sampler2D trail;
uniform sampler2D bloom;
uniform float bloomStrength;
uniform float useTrail;
uniform float hdr;
out vec4 fragColor;
void main(){
  vec3 c = texture(scene, uv).rgb + useTrail * texture(trail, uv).rgb + bloomStrength * texture(bloom, uv).rgb;
  c = hdr > 0.5 ? vec3(1.0) - exp(-c * 1.35) : min(c, vec3(1.0));
  float a = clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0);
  fragColor = vec4(c, a);
}`;
