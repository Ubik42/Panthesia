import type { EffectId, NoteStyle, PaletteId } from "./effectCatalog";

/** Animated backgrounds drawn by the waterfall shader under the notes. `picture` is the
 * player's colour or picture (StageBackgroundSettings). */
export type SceneId = "picture" | "stars" | "aurora" | "neon" | "ocean" | "embers" | "dusk";

export type SceneDef = {
  id: Exclude<SceneId, "picture">;
  /** Shader branch. */
  index: number;
  name: string;
  /** Sky gradient top, middle, bottom (toward the keys). */
  sky: readonly [string, string, string];
  /** Main light colour of the scene and a second one. */
  accent: string;
  accent2: string;
};

export const scenes: readonly SceneDef[] = [
  { id: "stars", index: 1, name: "星河", sky: ["#04050f", "#0a0c24", "#141637"], accent: "#5b4bd6", accent2: "#2f8fd8" },
  { id: "aurora", index: 2, name: "极光", sky: ["#020a10", "#04141c", "#08202a"], accent: "#2fe3a8", accent2: "#5f7dff" },
  { id: "neon", index: 3, name: "霓虹", sky: ["#07020f", "#160627", "#2a0838"], accent: "#ff3fb8", accent2: "#29d9ff" },
  { id: "ocean", index: 4, name: "深海", sky: ["#021526", "#031b33", "#020b18"], accent: "#3fb6ff", accent2: "#7ef0ff" },
  { id: "embers", index: 5, name: "余烬", sky: ["#0a0504", "#170a06", "#2a1208"], accent: "#ff8a3d", accent2: "#ffcf6a" },
  { id: "dusk", index: 6, name: "暮光", sky: ["#0d0a1f", "#2b1638", "#56254a"], accent: "#ff7aa8", accent2: "#ffb86b" },
];
export const sceneById = (id: SceneId) => scenes.find((s) => s.id === id);
export const isSceneId = (id: unknown): id is SceneId => id === "picture" || scenes.some((s) => s.id === id);

/** A whole look for the stage: background, note colours and style, strike effect, light. */
export type StageTheme = {
  id: string;
  name: string;
  description: string;
  scene: SceneId;
  palette: PaletteId;
  noteStyle: NoteStyle;
  effect: EffectId;
  noteGlow: number;
  ambient: boolean;
  material: "ivory" | "porcelain" | "glass";
};

export const stageThemes: readonly StageTheme[] = [
  { id: "starlight", name: "星河", description: "深空星云缓缓流动，霓虹音符发光", scene: "stars", palette: "violet", noteStyle: "neon", effect: "stardust", noteGlow: 70, ambient: true, material: "glass" },
  { id: "aurora", name: "极光", description: "极光帷幕随音乐起伏，玻璃质感的音符", scene: "aurora", palette: "aurora", noteStyle: "glass", effect: "bloom", noteGlow: 65, ambient: true, material: "glass" },
  { id: "neon", name: "霓虹", description: "合成器浪潮的地平线与网格，品红与青色", scene: "neon", palette: "neon", noteStyle: "neon", effect: "beams", noteGlow: 80, ambient: false, material: "glass" },
  { id: "ocean", name: "深海", description: "海面透下的光束与浮游微光", scene: "ocean", palette: "glacier", noteStyle: "glass", effect: "ripple", noteGlow: 60, ambient: true, material: "glass" },
  { id: "embers", name: "余烬", description: "暖色暗场里飘起火星", scene: "embers", palette: "gold", noteStyle: "gradient", effect: "sparks", noteGlow: 65, ambient: true, material: "ivory" },
  { id: "dusk", name: "暮光", description: "黄昏的粉紫渐变与柔光", scene: "dusk", palette: "ember", noteStyle: "gradient", effect: "bloom", noteGlow: 55, ambient: true, material: "porcelain" },
  { id: "focus", name: "专注", description: "安静的深色背景，音符清楚，只在落点发亮", scene: "stars", palette: "aurora", noteStyle: "classic", effect: "clean", noteGlow: 30, ambient: false, material: "ivory" },
];

type ThemePrefs = { pianoMaterial: StageTheme["material"]; stageScene: SceneId; effectsPalette: PaletteId; noteStyle: NoteStyle; effectStyle: EffectId; noteGlow: number; ambientLights: boolean; effectsEnabled: boolean };
export const themePatch = (t: StageTheme): ThemePrefs => ({
  stageScene: t.scene,
  effectsPalette: t.palette,
  noteStyle: t.noteStyle,
  effectStyle: t.effect,
  noteGlow: t.noteGlow,
  ambientLights: t.ambient,
  pianoMaterial: t.material,
  effectsEnabled: true,
});
/** The theme the current settings match, if any. */
export const matchingTheme = (p: ThemePrefs) =>
  stageThemes.find((t) => t.scene === p.stageScene && t.palette === p.effectsPalette && t.noteStyle === p.noteStyle && t.effect === p.effectStyle && t.ambient === p.ambientLights && t.noteGlow === p.noteGlow && t.material === p.pianoMaterial);
