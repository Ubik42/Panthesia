/** The stage effects a player can choose: what a key strike emits and how it looks.
 * Pure data; `pianoEffects.ts` reads it and drives the particle field and the renderer.
 * Lengths are in pixels for a white key 18 px wide and scale with the key width.
 */
export type EffectId =
  | "clean"
  | "sparks"
  | "bloom"
  | "smoke"
  | "fireworks"
  | "beams"
  | "ripple"
  | "comet"
  | "lightning"
  | "stardust";

/** How a particle is drawn. */
export type ParticleLook = "streak" | "dot" | "smoke" | "star";

export type Emitter = {
  /** fountain: a cone upwards from the key; burst: all directions from a point above the key;
   * rise: slow upward drift; drift: slow, any direction. */
  shape: "fountain" | "burst" | "rise" | "drift";
  /** Particles per strike at full velocity and density. */
  onStrike: number;
  /** Particles per second while the key is held. */
  whileHeld: number;
  speed: readonly [number, number];
  /** Half angle of the cone around straight up (radians). */
  spread: number;
  /** Downward acceleration (negative rises). */
  gravity: number;
  /** Velocity loss per second. */
  drag: number;
  /** Swirl speed of the curl-noise flow and its scale (1 / pixels). */
  turbulence: number;
  turbulenceScale: number;
  life: readonly [number, number];
  size: readonly [number, number];
  /** Size at the end of the life, as a multiple of the start size. */
  sizeEnd: number;
  look: ParticleLook;
  /** How white the particle starts (0 none, 1 white-hot). */
  hot: number;
  /** Opacity of each particle. */
  alpha: number;
};

export type EffectDef = {
  id: EffectId;
  name: string;
  description: string;
  emitter?: Emitter;
  /** Halo at the strike point: strength and radius in key widths. */
  halo: number;
  haloSize: number;
  haloLife: number;
  /** Expanding rings at the key's top edge. */
  rings: number;
  /** Light column: a short flash on the strike, or one that stays while the key is held. */
  beam: "none" | "flash" | "hold";
  /** Jagged electric arcs from the key. */
  lightning: boolean;
  /** Fireworks: the burst happens at a height above the key, reached by a short trail. */
  burstHeight?: readonly [number, number];
  /** Persistence of the trail buffer (0 none; 0.95 long trails) and how far it drifts up per frame. */
  trail: number;
  trailRise: number;
  /** Strength of the glow around bright parts. */
  bloom: number;
};

export const effects: readonly EffectDef[] = [
  {
    id: "sparks",
    name: "星火",
    description: "击键处向上喷出火星，带拖尾与辉光",
    emitter: {
      shape: "fountain", onStrike: 22, whileHeld: 16, speed: [170, 430], spread: 0.32, gravity: 260, drag: 1.1,
      turbulence: 55, turbulenceScale: 0.012, life: [500, 1300], size: [1.4, 2.6], sizeEnd: 0.25, look: "streak", hot: 0.6, alpha: 0.95,
    },
    halo: 0.85, haloSize: 2.2, haloLife: 420, rings: 0, beam: "none", lightning: false, trail: 0.8, trailRise: 0.5, bloom: 1,
  },
  {
    id: "bloom",
    name: "辉光",
    description: "柔和的大光晕与短光柱，星屑缓缓上浮",
    emitter: {
      shape: "rise", onStrike: 14, whileHeld: 6, speed: [30, 110], spread: 0.55, gravity: -30, drag: 0.6,
      turbulence: 25, turbulenceScale: 0.01, life: [800, 1700], size: [1.4, 2.6], sizeEnd: 0.6, look: "star", hot: 0.4, alpha: 0.85,
    },
    halo: 1.15, haloSize: 2.6, haloLife: 900, rings: 1, beam: "flash", lightning: false, trail: 0, trailRise: 0, bloom: 1.25,
  },
  {
    id: "smoke",
    name: "烟雾",
    description: "彩色烟雾从琴键升起，随气流卷曲",
    emitter: {
      shape: "rise", onStrike: 7, whileHeld: 12, speed: [35, 85], spread: 0.55, gravity: -24, drag: 0.5,
      turbulence: 95, turbulenceScale: 0.011, life: [1800, 3400], size: [9, 15], sizeEnd: 3.2, look: "smoke", hot: 0.1, alpha: 0.2,
    },
    halo: 0.45, haloSize: 2, haloLife: 600, rings: 0, beam: "none", lightning: false, trail: 0.86, trailRise: 0.7, bloom: 0.7,
  },
  {
    id: "fireworks",
    name: "焰火",
    description: "光迹升空后炸开成烟花，力度越大越绚烂",
    emitter: {
      shape: "burst", onStrike: 46, whileHeld: 0, speed: [70, 330], spread: Math.PI, gravity: 150, drag: 1.5,
      turbulence: 20, turbulenceScale: 0.01, life: [900, 1800], size: [1.3, 2.4], sizeEnd: 0.4, look: "star", hot: 0.35, alpha: 0.9,
    },
    burstHeight: [0.22, 0.62],
    halo: 0.5, haloSize: 1.6, haloLife: 300, rings: 0, beam: "flash", lightning: false, trail: 0.84, trailRise: 0, bloom: 1.15,
  },
  {
    id: "beams",
    name: "光柱",
    description: "按住的键升起一道光柱，松开后消散",
    emitter: {
      shape: "rise", onStrike: 4, whileHeld: 7, speed: [60, 160], spread: 0.35, gravity: -40, drag: 0.3,
      turbulence: 10, turbulenceScale: 0.01, life: [600, 1200], size: [1.2, 2], sizeEnd: 0.5, look: "dot", hot: 0.6, alpha: 0.8,
    },
    halo: 0.9, haloSize: 1.8, haloLife: 500, rings: 0, beam: "hold", lightning: false, trail: 0, trailRise: 0, bloom: 1.1,
  },
  {
    id: "ripple",
    name: "涟漪",
    description: "键面上扩散的多重光环与溅起的水滴",
    emitter: {
      shape: "fountain", onStrike: 8, whileHeld: 0, speed: [90, 190], spread: 0.6, gravity: 520, drag: 0.4,
      turbulence: 0, turbulenceScale: 0.01, life: [450, 800], size: [1.3, 2.2], sizeEnd: 0.7, look: "dot", hot: 0.5, alpha: 0.85,
    },
    halo: 0.6, haloSize: 1.8, haloLife: 500, rings: 3, beam: "none", lightning: false, trail: 0.55, trailRise: 0, bloom: 0.85,
  },
  {
    id: "comet",
    name: "流星",
    description: "明亮的光点笔直飞出，身后留下长长的尾迹",
    emitter: {
      shape: "fountain", onStrike: 6, whileHeld: 4, speed: [320, 620], spread: 0.1, gravity: 0, drag: 0.35,
      turbulence: 18, turbulenceScale: 0.008, life: [900, 1500], size: [2.2, 3.6], sizeEnd: 0.5, look: "dot", hot: 0.9, alpha: 1,
    },
    halo: 0.7, haloSize: 1.8, haloLife: 400, rings: 0, beam: "none", lightning: false, trail: 0.93, trailRise: 0, bloom: 1.05,
  },
  {
    id: "lightning",
    name: "电光",
    description: "击键迸发闪烁的电弧与火花",
    emitter: {
      shape: "fountain", onStrike: 8, whileHeld: 3, speed: [150, 360], spread: 0.7, gravity: 300, drag: 1.4,
      turbulence: 30, turbulenceScale: 0.015, life: [250, 600], size: [1.1, 1.9], sizeEnd: 0.3, look: "streak", hot: 0.9, alpha: 0.95,
    },
    halo: 1, haloSize: 2, haloLife: 300, rings: 0, beam: "none", lightning: true, trail: 0.55, trailRise: 0, bloom: 1.35,
  },
  {
    id: "stardust",
    name: "星尘",
    description: "闪烁的星点轻轻飘散，像夜空里的尘埃",
    emitter: {
      shape: "drift", onStrike: 14, whileHeld: 9, speed: [15, 70], spread: Math.PI, gravity: -12, drag: 0.25,
      turbulence: 40, turbulenceScale: 0.009, life: [2400, 4600], size: [1.2, 2.8], sizeEnd: 0.8, look: "star", hot: 0.5, alpha: 0.9,
    },
    halo: 0.45, haloSize: 1.8, haloLife: 500, rings: 0, beam: "none", lightning: false, trail: 0, trailRise: 0, bloom: 0.95,
  },
  {
    id: "clean",
    name: "简洁",
    description: "只在落点短暂发亮，适合专心练习",
    halo: 1.1, haloSize: 1.6, haloLife: 320, rings: 0, beam: "none", lightning: false, trail: 0, trailRise: 0, bloom: 0.45,
  },
];

export const effectIds = effects.map((e) => e.id);
export const effectById = (id: string): EffectDef => effects.find((e) => e.id === id) ?? effects[0];
export const isEffectId = (id: unknown): id is EffectId => typeof id === "string" && effectIds.includes(id as EffectId);

/** Note colours and the effects' glow, per palette. The hands' notes take `right` and `left`. */
export const effectPalettes = {
  aurora: { name: "极光", hint: "青绿与靛蓝", right: "#66edce", left: "#96a3ff", glow: "#a0fff0" },
  ember: { name: "余晖", hint: "琥珀与珊瑚", right: "#ffc478", left: "#ff819f", glow: "#ffe4ba" },
  violet: { name: "星云", hint: "紫藤与冰蓝", right: "#d6a0ff", left: "#79cfff", glow: "#eedcff" },
  neon: { name: "霓虹", hint: "品红与电光青", right: "#ff5fd2", left: "#3fe6ff", glow: "#ffd1f4" },
  glacier: { name: "冰川", hint: "雪白与冰蓝", right: "#d9f4ff", left: "#7fb8ff", glow: "#f2fbff" },
  gold: { name: "金辉", hint: "金色与暖橙", right: "#ffd75e", left: "#ff9d4d", glow: "#fff1c2" },
} as const;
export type PaletteId = keyof typeof effectPalettes;
export const paletteIds = Object.keys(effectPalettes) as PaletteId[];

/** The look of the falling notes on the waterfall. */
export const noteStyles = [
  { id: "classic", name: "经典", description: "圆角音符，顶部高光，深色描边" },
  { id: "neon", name: "霓虹", description: "发光的边线，半透明的内部" },
  { id: "glass", name: "玻璃", description: "通透的渐变，明亮的上沿" },
  { id: "gradient", name: "渐变", description: "越靠近琴键越亮" },
  { id: "flat", name: "纯色", description: "平涂，不加光影" },
] as const;
export type NoteStyle = (typeof noteStyles)[number]["id"];
export const isNoteStyle = (id: unknown): id is NoteStyle => noteStyles.some((s) => s.id === id);
