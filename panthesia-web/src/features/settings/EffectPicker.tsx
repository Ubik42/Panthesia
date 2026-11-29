import type { DisplayPreferences } from "./displayPreferences";
import { effectPalettes, effects, noteStyles, paletteIds } from "../practice/effects/effectCatalog";
import "./pianoAppearance.css";

type Change = (patch: Partial<DisplayPreferences>) => void;

/** Effect, note style and palette choice: on the settings page and in the stage's effects panel. */
export function EffectPicker({ value, change, compact }: { value: DisplayPreferences; change: Change; compact?: boolean }) {
  return (
    <>
      <div className="effect-gallery" data-compact={compact || undefined} role="radiogroup" aria-label="落键特效样式">
        {effects.map((effect) => (
          <button key={effect.id} type="button" role="radio" className="effect-card" title={effect.description} aria-checked={value.effectsEnabled && value.effectStyle === effect.id} onClick={() => change({ effectStyle: effect.id, effectsEnabled: true })}>
            <strong>{effect.name}</strong>
            {!compact && <span>{effect.description}</span>}
          </button>
        ))}
      </div>
      <div className="ui-row">
        <span>音符样式</span>
        <span className="ui-segmented" role="group" aria-label="音符样式">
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
