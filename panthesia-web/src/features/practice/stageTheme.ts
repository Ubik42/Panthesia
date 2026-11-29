import type { DisplayPreferences } from "../settings/displayPreferences";

/* Colors of the waterfall area. Canvas and WebGL read them from here, not from inline literals. */

const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
/** `color` moved toward black (amount < 0) or white (amount > 0), 0..1. */
function shade(color: string, amount: number) {
  const [r, g, b] = rgba(color);
  const t = amount < 0 ? 0 : 1,
    a = Math.abs(amount);
  return `#${hex2((r + (t - r) * a) * 255)}${hex2((g + (t - g) * a) * 255)}${hex2((b + (t - b) * a) * 255)}`;
}
/** Relative luminance (sRGB) of a colour, 0..1. */
export function luminance(color: string) {
  const [r, g, b] = rgba(color).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** The waterfall's gradient for a chosen background colour: the colour at the top, a little
 * deeper toward the keys. */
export function backdropFor(color: string) {
  const light = luminance(color) > 0.4;
  return { top: color, middle: shade(color, light ? -0.03 : 0.04), bottom: shade(color, light ? -0.07 : 0.09) };
}
const darkInk = {
  grid: "#ccd7ea",
  barLine: "#ffd27a",
  beatLine: "#8fb8ff",
  halfLine: "#c3ccda",
  fineLine: "#8a95a8",
  keyColumn: "#a6b9d2",
  measureLabel: "#aab8cc",
  chord: "#c9d7ff",
  currentChord: "#f4f7ff",
  lyric: "#aebbd3",
  lyricSung: "#ffe7a3",
};
const lightInk = {
  grid: "#5d6b82",
  barLine: "#a35f00",
  beatLine: "#2f5bb5",
  halfLine: "#6b7688",
  fineLine: "#98a1b0",
  keyColumn: "#7f8da3",
  measureLabel: "#5a6678",
  chord: "#3d4f8f",
  currentChord: "#16204a",
  lyric: "#4e5a70",
  lyricSung: "#8a5a00",
};
let inkFor = "";
/** Grid, labels, chords and lyrics in ink that reads on the chosen background. */
export function applyStageInk(background: string) {
  if (background === inkFor) return;
  inkFor = background;
  Object.assign(stageInk, luminance(background) > 0.4 ? lightInk : darkInk);
}

/** One colour per pitch class (C, C#, … B) for the "按音高" note palette: a colour wheel around
 * the circle of fifths, so neighbouring keys of a scale stay distinct. */
export const pitchColors = [
  "#ff6b6b", "#5ec8f5", "#ffd166", "#b38cf0", "#7ee08a", "#ff9f5a",
  "#4f8ff7", "#ffe873", "#f07ad8", "#5be0c4", "#ffb35c", "#8fa2ff",
] as const;

/** Virtual hands: flat off-white skin, a soft grey outline, a shadow on the keys. */
export const handSkin = {
  fill: "#e9b896",
  sheen: "#ffd9c2",
  outline: "#8a5a44",
  shadow: "#0b0e1466",
} as const;

/** Glow that rises from the keyboard, keyed by the effect palette. */
export const stageAtmospheres = {
  aurora: "#245a6150",
  ember: "#58372755",
  violet: "#44336055",
  neon: "#5a234f55",
  glacier: "#2b465e50",
  gold: "#5a472455",
} as const satisfies Record<DisplayPreferences["effectsPalette"], string>;

export const stageInk = {
  grid: "#ccd7ea",
  /** Grid levels: bar line, beat, half beat, finer subdivisions. */
  barLine: "#ffd27a",
  beatLine: "#8fb8ff",
  halfLine: "#c3ccda",
  fineLine: "#8a95a8",
  keyColumn: "#a6b9d2",
  measureLabel: "#aab8cc",
  required: "#efd484",
  fingerOnBlack: "#f2d694",
  chord: "#c9d7ff",
  currentChord: "#f4f7ff",
  lyric: "#aebbd3",
  lyricSung: "#ffe7a3",
  shadow: "#000000c0",
  ledBase: "#ffffff1a",
  handBay: "#0c0f15",
  sectionTag: "#ffd27a",
  sectionText: "#2a1d05",
  fingerOnWhite: "#294432",
};

/** Section colours on the waterfall and the timeline: sections of the same kind (副歌, 副歌 2,
 * Chorus') share one, in order of first appearance. */
export const sectionPalette = ["#6c8cff", "#ff9f5a", "#5fd0a0", "#e07ad8", "#f2cf5b", "#5ec4e8"] as const;

/** Fallboard and rail above the keys. */
export const keyboardFrame = { fallboard: "#303544", edge: "#777b91" } as const;

/** White key surface from the front edge (top) to the key bottom, keyed by material. */
export const keyMaterials = {
  ivory: { edge: "#c3c1b1", face: "#fff6df", foot: "#dfd4b9", label: "#53635e" },
  porcelain: { edge: "#dce4ef", face: "#ffffff", foot: "#dae4f2", label: "#53635e" },
  glass: { edge: "#789bac", face: "#abcbd8", foot: "#496c83", label: "#eff7ff" },
} as const satisfies Record<DisplayPreferences["pianoMaterial"], unknown>;

export const keyInk = {
  rail: "#a6475a",
  required: "#f4db9e",
  activeFoot: "#e0fff3",
  activeLabel: "#53635e",
  seam: "#101b3025",
  lip: "#ffffff80",
  activeLip: "#ffffffa0",
  black: { top: "#303b4d", middle: "#182230", activeMiddle: "#3f807e", bottom: "#080d15", required: "#b68e43" },
  blackShine: ["#ffffff20", "#ffffff04", "#ffffff0c"] as const,
  blackEdge: "#ffffff25",
  blackLabel: "#e9edf1",
};

export type Rgba = readonly [number, number, number, number];

const parsed = new Map<string, Rgba>();
let probe: CanvasRenderingContext2D | null = null;

/** Straight (not premultiplied) RGBA in 0..1. Accepts any CSS color; hex is parsed without the DOM. */
export function rgba(color: string): Rgba {
  let value = parsed.get(color);
  if (value) return value;
  let hex = /^#([0-9a-f]{3,8})$/i.exec(color)?.[1];
  if (!hex) {
    probe ??= document.createElement("canvas").getContext("2d");
    if (probe) {
      probe.fillStyle = "#000";
      probe.fillStyle = color;
      const normal = String(probe.fillStyle);
      hex = /^#([0-9a-f]{6})$/i.exec(normal)?.[1];
      const channels = /rgba?\(([^)]+)\)/.exec(normal)?.[1].split(",").map(Number);
      if (!hex && channels)
        value = [channels[0] / 255, channels[1] / 255, channels[2] / 255, channels[3] ?? 1];
    }
  }
  if (!value) {
    const full =
      hex && hex.length <= 4 ? [...hex].map((c) => c + c).join("") : (hex ?? "66edce");
    const n = (i: number) => parseInt(full.slice(i, i + 2), 16) / 255;
    value = [n(0), n(2), n(4), full.length >= 8 ? n(6) : 1];
  }
  if (parsed.size >= 256) parsed.clear();
  parsed.set(color, value);
  return value;
}
