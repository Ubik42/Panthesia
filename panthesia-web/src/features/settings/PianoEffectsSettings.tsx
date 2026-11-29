import type { DisplayPreferences } from "./displayPreferences";
import { StageBackgroundSettings } from "./StageBackgroundSettings";
import { EffectPicker } from "./EffectPicker";

type Change = (patch: Partial<DisplayPreferences>) => void;

/** A percentage slider row: name on the left, slider and value on the right. */
function Percent({ label, value, change, min = 0 }: { label: string; value: number; change: (value: number) => void; min?: number }) {
  return (
    <label>
      <span>{label}</span>
      <span className="settings-range">
        <input aria-label={label} type="range" min={min} max="100" value={value} onChange={(e) => change(Number(e.target.value))} />
        <output>{value}%</output>
      </span>
    </label>
  );
}

/** Stage appearance on the settings page: backdrop, key light, virtual hands, practice grid. */
export function PianoEffectsSettings({ value, change }: { value: DisplayPreferences; change: Change }) {
  return (
    <>
      <section aria-labelledby="appearance-theme">
        <h3 id="appearance-theme">界面</h3>
        <div className="ui-row">
          <span>主题</span>
          <span className="ui-segmented" role="group" aria-label="界面主题">
            <button type="button" aria-pressed={value.theme === "light"} onClick={() => change({ theme: "light" })}>
              浅色
            </button>
            <button type="button" aria-pressed={value.theme === "dark"} onClick={() => change({ theme: "dark" })}>
              深色
            </button>
          </span>
        </div>
      </section>

      <section aria-labelledby="appearance-keys">
        <h3 id="appearance-keys">舞台主题</h3>
        <EffectPicker value={value} change={change} />
        {value.stageScene === "picture" && <StageBackgroundSettings heading="颜色与图片" value={value} change={change} />}
        <Percent label="音符辉光" value={value.noteGlow} change={(noteGlow) => change({ noteGlow })} />
        <label>
          <input type="checkbox" checked={value.ambientLights} onChange={(e) => change({ ambientLights: e.target.checked })} />
          浮动的柔光光斑
        </label>
        <Percent label="亮度" value={value.effectsIntensity} change={(effectsIntensity) => change({ effectsIntensity })} />
        <Percent label="粒子数量" value={value.effectsDensity} change={(effectsDensity) => change({ effectsDensity })} />
        <Percent label="特效辉光" value={value.effectsGlow} change={(effectsGlow) => change({ effectsGlow })} />
        <label>
          <input type="checkbox" checked={value.effectsWave} onChange={(e) => change({ effectsWave: e.target.checked })} />
          琴键上沿的光波，随发声的音起伏
        </label>
        <label>
          <span>琴键材质</span>
          <select aria-label="琴键材质" value={value.pianoMaterial} onChange={(e) => change({ pianoMaterial: e.target.value as DisplayPreferences["pianoMaterial"] })}>
            <option value="ivory">暖象牙</option>
            <option value="porcelain">白瓷</option>
            <option value="glass">冰晶玻璃</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={value.reduceMotion} onChange={(e) => change({ reduceMotion: e.target.checked })} />
          减少动画，只保留短暂击键高亮
        </label>
        <p className="parameter-help">特效随力度变化，踩下踏板时停留更久；配色同时决定左右手音符的颜色。同时遵循系统的“减少动画”。</p>
      </section>

      <section aria-labelledby="appearance-hands">
        <h3 id="appearance-hands">虚拟双手</h3>
        <label>
          <input type="checkbox" aria-label="虚拟双手演示" checked={value.virtualHands} onChange={(e) => change({ virtualHands: e.target.checked })} />
          演示当前歌曲的左右手与指法
        </label>
        <Percent label="手部不透明度" min={20} value={value.virtualHandOpacity} change={(virtualHandOpacity) => change({ virtualHandOpacity })} />
      </section>

      <section aria-labelledby="appearance-grid">
        <h3 id="appearance-grid">练习网格</h3>
        <label>
          <span>细分密度</span>
          <select aria-label="网格细分" value={value.gridSubdivision} onChange={(e) => change({ gridSubdivision: Number(e.target.value) as DisplayPreferences["gridSubdivision"] })}>
            <option value={4}>四分音符</option>
            <option value={8}>八分音符</option>
            <option value={16}>十六分音符</option>
            <option value={32}>三十二分音符</option>
          </select>
        </label>
        <Percent label="小节线" value={value.barOpacity} change={(barOpacity) => change({ barOpacity })} />
        <Percent label="拍线" value={value.beatOpacity} change={(beatOpacity) => change({ beatOpacity })} />
        <Percent label="细分线" value={value.subdivisionOpacity} change={(subdivisionOpacity) => change({ subdivisionOpacity })} />
        <p className="parameter-help">小节线为金色实线，拍线为蓝色实线，半拍为长虚线，更细的分割为点线；每隔一拍有一条浅色底纹。6/8、9/8、12/8 按附点四分音符分拍。</p>
        <div className="settings-row-actions">
          <button type="button" onClick={() => change({ gridSubdivision: 16, barOpacity: 75, beatOpacity: 45, subdivisionOpacity: 30 })}>清楚对拍</button>
          <button type="button" onClick={() => change({ gridSubdivision: 8, barOpacity: 55, beatOpacity: 25, subdivisionOpacity: 18 })}>柔和网格</button>
          <button type="button" onClick={() => change({ barOpacity: 0, beatOpacity: 0, subdivisionOpacity: 0 })}>隐藏网格</button>
        </div>
      </section>
    </>
  );
}
