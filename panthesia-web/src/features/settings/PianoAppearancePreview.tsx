import { applyStageInk, backdropFor, luminance, stageAtmospheres } from "../practice/stageTheme";
import { productLabel } from "./displayPreferences";
import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { DisplayPreferences } from "./displayPreferences";
import { PianoKeyboard } from "../practice/pianoKeyboard";
import { PianoEffects, effectPalettes } from "../practice/pianoEffects";
import { createWaterfallLayer } from "../practice/waterfallLayer";
import { presetUrl, useImageTone } from "../../stage/backgroundPresets";
import { sceneById } from "../practice/effects/stageThemes";
import { paintGrid } from "../../stage/waterfallGrid";
import { useStageBackground } from "../../stage/stageBackground";
import "./pianoAppearance.css";

const LOW = 48, HIGH = 84;
const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(p % 12);
const whites: number[] = [], blacks: number[] = [];
for (let p = LOW; p <= HIGH; p++) (isBlack(p) ? blacks : whites).push(p);
const geometry = (pitch: number, width: number) => {
  const unit = width / whites.length, below = whites.filter((p) => p < pitch).length;
  return isBlack(pitch) ? { x: below * unit - unit * 0.3, w: unit * 0.6 } : { x: below * unit, w: unit };
};

/** A short phrase: left-hand bass and right-hand arpeggios, runs and a closing chord (seconds). */
type DemoNote = { at: number; pitch: number; length: number; hand: "left" | "right"; velocity: number };
const phrase: DemoNote[] = [];
const add = (at: number, pitch: number, length: number, hand: "left" | "right", velocity = 96) => phrase.push({ at, pitch, length, hand, velocity });
[[48, 60, 64, 67, 72], [45, 57, 60, 64, 69], [41, 53, 57, 60, 65], [43, 55, 59, 62, 67]].forEach((chord, bar) => {
  const t = bar * 1.2;
  add(t, Math.max(LOW, chord[0]), 1.1, "left", 104);
  chord.slice(1).forEach((p, i) => add(t + 0.15 * i, p + 12, 0.28, "right", 78 + i * 9));
  add(t + 0.75, chord[4] + 7 > HIGH ? chord[4] : chord[4] + 7, 0.4, "right", 118);
});
[72, 74, 76, 77, 79, 81, 83, 84].forEach((p, i) => add(4.8 + i * 0.09, p, 0.12, "right", 88 + i * 4));
add(5.7, 48, 1.4, "left", 120);
for (const p of [60, 64, 67, 72, 76]) add(5.7, p, 1.4, "right", 112);
const LOOP = 7.6, LEAD = 1.6;
const previewMeasures = Array.from({ length: 12 }, (_, i) => ({ startTick: (i - 2) * 1920, endTick: (i - 1) * 1920, numerator: 4, denominator: 4 }));

/** The stage in miniature: the same waterfall layer, keyboard and effects as the practice stage, playing a loop. */
export function PianoAppearancePreview({ value }: { value: DisplayPreferences }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const waterfallCanvas = useRef<HTMLCanvasElement>(null);
  const effectsCanvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(true);
  const ownBackground = useStageBackground();
  const scene = sceneById(value.stageScene);
  const picture = scene ? null :
    value.backgroundImage === "custom" ? ownBackground : value.backgroundImage.startsWith("preset:") ? presetUrl(value.backgroundImage.slice(7)) : null;
  const imageTone = useImageTone(picture);
  const tone = scene ? scene.sky[1] : picture ? (imageTone ?? value.stageColor) : value.stageColor;
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const palette = effectPalettes[value.effectsPalette];
    const keyboard = new PianoKeyboard(value, whites, blacks, geometry, palette.right);
    let frame = 0, stopped = false, visible = true, energy = 0;
    const wake = () => schedule();
    const effects = new PianoEffects(effectsCanvas.current!, wake);
    const layer = createWaterfallLayer(waterfallCanvas.current!, ctx, wake);
    const reduced = value.reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    const paint = (now: number) => {
      frame = 0;
      const width = el.clientWidth, height = el.clientHeight, ratio = Math.min(2, devicePixelRatio || 1);
      if (!width || !height) return;
      if (el.width !== Math.ceil(width * ratio) || el.height !== Math.ceil(height * ratio)) {
        el.width = Math.ceil(width * ratio);
        el.height = Math.ceil(height * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      applyStageInk(tone);
      const keyboardHeight = Math.min(78, height * 0.32), baseline = height - keyboardHeight;
      const lively = value.effectsEnabled && !reduced;
      layer.begin(width, height, baseline, ratio, {
        ...(scene ? { top: scene.sky[0], middle: scene.sky[1], bottom: scene.sky[2] } : backdropFor(tone)),
        atmosphere: scene ? `${scene.accent}44` : luminance(tone) > 0.4 || picture ? "#00000000" : stageAtmospheres[value.effectsPalette],
        opacity: scene ? 1 : picture ? 0 : value.backgroundOpacity / 100,
        scene: scene?.index ?? 0,
        accent2: scene?.accent2,
        time: reduced ? 0 : (now - start) / 1000,
        energy,
        glow: lively ? (value.noteGlow / 100) * 1.5 : 0,
        vignette: scene ? 0.35 : 0,
      });
      const time = playing ? (((now - start) / 1000) % (LOOP + LEAD)) - LEAD : 0;
      const pps = baseline / 1.6;
      // The phrase is in 4/4 with a bar every 1.2 s: 480 ticks to the beat.
      const ticksPerSecond = 480 / 0.3, now_tick = time * ticksPerSecond;
      paintGrid(layer, [{ start: now_tick, end: now_tick + 1.6 * ticksPerSecond, offset: 0 }], previewMeasures, 480, now_tick, pps / ticksPerSecond, baseline, width, value);
      const pressed: { pitch: number; color: string; velocity: number; identity: string }[] = [];
      const colors = new Map<number, string>();
      const strength = value.effectsIntensity / 100;
      const glow = value.effectsEnabled && !reduced && value.noteStyle !== "flat" ? (value.noteStyle === "neon" ? 9 : 5) * strength * (0.4 + value.effectsGlow / 100) : 0;
      phrase.forEach((n, i) => {
        const color = n.hand === "left" ? palette.left : palette.right;
        const bottom = baseline - (n.at - time) * pps, top = baseline - (n.at + n.length - time) * pps;
        if (bottom < 0 || top > baseline) return;
        if (time >= n.at && time < n.at + n.length) {
          pressed.push({ pitch: n.pitch, color, velocity: n.velocity, identity: `${i}:${Math.floor((now - start) / 1000 / (LOOP + LEAD))}` });
          colors.set(n.pitch, color);
        }
        const key = geometry(n.pitch, width), clipped = Math.min(bottom, baseline);
        layer.note(key.x + 2, top, Math.max(2, key.w - 4), Math.max(6, clipped - top), color, 0.88, glow, value.noteStyle, time >= n.at && time < n.at + n.length);
      });
      layer.end();
      ctx.fillStyle = palette.right;
      ctx.fillRect(0, baseline - 2, width, 2);
      if (value.effectsEnabled) {
        effects.update({
          now, position: time, status: "playing", source: `preview:${width}:${height}`, strikes: pressed, effect: value.effectStyle,
          strength, density: value.effectsDensity / 100, reduced, baseline, geometry: (p) => geometry(p, width),
        });
        effects.paint(ctx, now, width, ratio, { strength, glow: (value.effectsGlow / 100) * 1.6, reduced, wave: value.effectsWave, waveColor: palette.glow, ambient: value.ambientLights ? [palette.glow, scene?.accent2 ?? palette.left] : undefined, energy });
      } else effects.clear();
      const target = Math.min(1, pressed.reduce((sum, p) => sum + p.velocity / 127, 0) / 5);
      energy += (target - energy) * (target > energy ? 0.3 : 0.04);
      keyboard.paint(ctx, {
        width, height, dpr: ratio, keyboardHeight, pressed: pressed.map((p) => p.pitch), required: [], played: new Set(), colors,
        labels: new Map([...whites, ...blacks].map((p) => [p, productLabel(p, "key", value, { own: true })])),
      });
      if ((playing || effects.active) && visible && !stopped && !document.hidden) schedule();
    };
    const schedule = () => {
      if (!frame && !stopped) frame = requestAnimationFrame(paint);
    };
    const resize = new ResizeObserver(() => schedule());
    resize.observe(el);
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) schedule();
    });
    seen.observe(el);
    const shown = () => !document.hidden && schedule();
    document.addEventListener("visibilitychange", shown);
    schedule();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      effects.dispose();
      layer.dispose();
      resize.disconnect();
      seen.disconnect();
      document.removeEventListener("visibilitychange", shown);
    };
  }, [value, playing, tone, picture, scene]);
  return (
    <figure className="piano-appearance-preview">
      <figcaption>
        <button type="button" onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
          {playing ? <Pause size={13} /> : <Play size={13} />}
          {playing ? "暂停演示" : "播放演示"}
        </button>
      </figcaption>
      <div className="piano-preview-surface">
        {picture && <div className="piano-preview-picture" style={{ backgroundImage: `url("${picture}")`, opacity: value.backgroundImageOpacity / 100 }} aria-hidden="true" />}
        <canvas ref={waterfallCanvas} className="piano-preview-waterfall" aria-hidden="true" />
        <canvas ref={canvas} className="piano-preview-stage" aria-label="演奏舞台外观与特效预览" role="img" />
        <canvas ref={effectsCanvas} className="piano-gpu-effects" aria-hidden="true" />
      </div>
    </figure>
  );
}
