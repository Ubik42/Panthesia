import type { WaterfallLayer } from "../features/practice/waterfallLayer";
import type { DisplayPreferences } from "../features/settings/displayPreferences";
import { stageInk } from "../features/practice/stageTheme";

type Measure = { startTick: number; endTick: number; numerator: number; denominator: number };
type Window = { start: number; end: number; offset: number };

/** How a beat divides: simple meters in halves (8ths, 16ths, 32nds of a quarter beat);
 * compound meters (6/8, 9/8, 12/8) beat in dotted quarters, each of three 8ths, then halves. */
function beatOf(m: Measure, ppq: number) {
  const unit = (ppq * 4) / m.denominator;
  const compound = m.denominator === 8 && m.numerator % 3 === 0 && m.numerator > 3;
  const beat = compound ? unit * 3 : unit;
  const divisions = compound ? [beat / 3, beat / 6, beat / 12] : [beat / 2, beat / 4, beat / 8];
  return { beat, divisions };
}

/** Level of a grid line at `offset` ticks into the measure: 0 bar, 1 beat, 2 the first
 * division of the beat (half beat, or the 8th of a compound beat), 3 and 4 finer ones. */
function levelAt(offset: number, beat: number, divisions: readonly number[]) {
  const near = (value: number, step: number) => Math.abs(value / step - Math.round(value / step)) < 1e-3;
  if (offset < 1e-6) return 0;
  if (near(offset, beat)) return 1;
  for (let k = 0; k < divisions.length; k++) if (near(offset, divisions[k])) return 2 + k;
  return 5;
}

/** Bar lines, beats and their divisions down to the chosen grid, each level in its own colour,
 * weight and dash so a measure reads at a glance; every other beat lies on a faint band. */
export function paintGrid(
  layer: WaterfallLayer,
  windows: readonly Window[],
  measures: readonly Measure[],
  ppq: number,
  tick: number,
  pixels: number,
  baseline: number,
  width: number,
  display: Pick<DisplayPreferences, "barOpacity" | "beatOpacity" | "subdivisionOpacity" | "gridSubdivision">,
) {
  const bar = display.barOpacity / 100, beatAlpha = display.beatOpacity / 100, sub = display.subdivisionOpacity / 100;
  const levels = [
    { alpha: bar, color: stageInk.barLine, thickness: 2.6, dash: undefined },
    { alpha: Math.min(1, beatAlpha * 1.3), color: stageInk.beatLine, thickness: 1.6, dash: undefined },
    { alpha: Math.min(1, sub * 1.4), color: stageInk.halfLine, thickness: 1, dash: [9, 5] as const },
    { alpha: sub * 1.1, color: stageInk.fineLine, thickness: 0.8, dash: [3, 4] as const },
    { alpha: sub * 0.8, color: stageInk.fineLine, thickness: 0.7, dash: [1.5, 4.5] as const },
  ];
  const finest = (ppq * 4) / display.gridSubdivision;
  const y = (t: number, offset: number) => baseline - (t + offset - tick) * pixels;
  const first = (start: number) => {
    let lo = 0, hi = measures.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (measures[mid].startTick <= start) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(0, lo - 1);
  };
  const lines: { y: number; level: number }[] = [];
  for (const w of windows) {
    for (let mi = first(w.start); mi < measures.length; mi++) {
      const m = measures[mi];
      if (m.startTick > w.end) break;
      if (m.endTick < w.start) continue;
      const { beat, divisions } = beatOf(m, ppq);
      // Bands on every other beat, under the lines.
      if (beatAlpha > 0)
        for (let b = 1; m.startTick + b * beat < m.endTick - 0.01; b += 2) {
          const from = Math.max(m.startTick + b * beat, w.start), to = Math.min(m.startTick + (b + 1) * beat, m.endTick, w.end);
          if (to <= from) continue;
          const top = y(to, w.offset), bottom = y(from, w.offset);
          layer.rect(0, top, width, bottom - top, stageInk.beatLine, beatAlpha * 0.28);
        }
      // The finest division the chosen grid asks for (never finer than an 8th of the beat).
      const step = divisions.reduce((s, d) => (d >= finest - 1e-6 ? d : s), beat);
      for (let line = Math.max(0, Math.ceil((w.start - m.startTick) / step)); m.startTick + line * step < Math.min(m.endTick, w.end) - 0.01; line++) {
        const t = m.startTick + line * step;
        lines.push({ y: y(t, w.offset), level: levelAt(t - m.startTick, beat, divisions) });
      }
    }
  }
  // Finer lines first, so the stronger ones lie on top.
  for (let level = levels.length - 1; level >= 0; level--) {
    const style = levels[level];
    if (style.alpha <= 0) continue;
    for (const line of lines) {
      if (line.level !== level || line.y < -2 || line.y > baseline + 2) continue;
      layer.rect(0, line.y - style.thickness / 2, width, style.thickness, style.color, style.alpha, style.dash);
    }
  }
}
