import type { DisplayPreferences } from "./displayPreferences";
import { effectPalettes, effects, noteStyles, paletteIds } from "../practice/effects/effectCatalog";
import { matchingTheme, sceneById, scenes, stageThemes, themePatch } from "../practice/effects/stageThemes";
import "./pianoAppearance.css";

type Change = (patch: Partial<DisplayPreferences>) => void;

/** The stage's look: a whole theme, or its parts (background scene, strike effect, note style,
 * palette). On the settings page and in the stage's effects panel. */
export function EffectPicker({ value, change, compact }: { value: DisplayPreferences; change: Change; compact?: boolean }) {
  const current = matchingTheme(value);
  return (
    <>
      <div className="theme-gallery" data-compact={compact || undefined} role="radiogroup" aria-label="舞台主题">
        {stageThemes.map((theme) => {
          const scene = sceneById(theme.scene), palette = effectPalettes[theme.palette];
          return (
            <button key={theme.id} type="button" role="radio" className="theme-card" title={theme.description} aria-checked={current?.id === theme.id} onClick={() => change(themePatch(theme))}>
              <span className="theme-swatch" aria-hidden="true" style={{ background: scene ? `radial-gradient(120% 70% at 50% 100%, ${scene.accent}99, transparent 70%), linear-gradient(${scene.sky.join(", ")})` : undefined }}>
                <i style={{ background: palette.right, boxShadow: `0 0 8px ${palette.right}` }} />
                <i style={{ background: palette.left, boxShadow: `0 0 8px ${palette.left}` }} />
              </span>
              <strong>{theme.name}</strong>
              {!compact && <span>{theme.description}</span>}
            </button>
          );
        })}
      </div>
      <div className="ui-row">
        <span>背景</span>
        <span className="ui-segmented effect-switch" role="group" aria-label="舞台背景场景">
          {scenes.map((scene) => (
            <button key={scene.id} type="button" aria-pressed={value.stageScene === scene.id} onClick={() => change({ stageScene: scene.id })}>
              {scene.name}
            </button>
          ))}
          <button type="button" aria-pressed={value.stageScene === "picture"} title="纯色或图片" onClick={() => change({ stageScene: "picture" })}>
            图片
          </button>
        </span>
      </div>
      <div className="ui-row">
        <span>特效</span>
        <span className="ui-segmented effect-switch" role="group" aria-label="特效开关">
          <button type="button" aria-pressed={value.effectsEnabled} onClick={() => change({ effectsEnabled: true })}>开</button>
          <button type="button" aria-pressed={!value.effectsEnabled} onClick={() => change({ effectsEnabled: false })}>关</button>
        </span>
      </div>
      <div className="effect-gallery" data-compact={compact || undefined} data-off={!value.effectsEnabled || undefined} role="radiogroup" aria-label="落键特效样式">
        {effects.map((effect) => (
          <button key={effect.id} type="button" role="radio" className="effect-card" title={effect.description} aria-checked={value.effectStyle === effect.id} onClick={() => change({ effectStyle: effect.id, effectsEnabled: true })}>
            <strong>{effect.name}</strong>
            {!compact && <span>{effect.description}</span>}
          </button>
        ))}
      </div>
      <div className="ui-row">
        <span>音符样式</span>
        <span className="ui-segmented effect-switch" role="group" aria-label="音符样式">
          {noteStyles.map((style) => (
            <button key={style.id} type="button" title={style.description} aria-pressed={value.noteStyle === style.id} onClick={() => change({ noteStyle: style.id })}>
              {style.name}
            </button>
          ))}
        </span>
      </div>
      <div className="ui-row">
        <span>配色</span>
        <span className="effect-palettes" role="radiogroup" aria-label="配色">
          {paletteIds.map((id) => {
            const palette = effectPalettes[id];
            return (
              <button key={id} type="button" role="radio" aria-checked={value.effectsPalette === id} title={palette.hint} onClick={() => change({ effectsPalette: id })}>
                <i style={{ background: palette.right }} />
                <i style={{ background: palette.left }} />
                {palette.name}
              </button>
            );
          })}
        </span>
      </div>
    </>
  );
}
