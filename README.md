<p align="center"><img src="assets/panthesia-banner.svg" alt="Panthesia" width="900"></p>

# Panthesia

开源的 Windows 钢琴练习软件：打开一首 MIDI、MusicXML 或 ABC 歌曲就能练，带瀑布流、五线谱跟随、等待模式和虚拟双手演示，适合用 MIDI 键盘自学钢琴的人。

> **English summary:** Panthesia is an open-source piano practice app for Windows, in the spirit of Synthesia and Neothesia. Open a MIDI, MusicXML or ABC file and practice it with a falling-notes view, a following score, a wait-for-input mode, chord and lyric overlays, animated virtual hands, and accompaniment/vocal stems that stay in sync when you change the tempo. Output goes to a built-in piano, SoundFont (`.sf2`), Windows MIDI devices or VST3 instruments. Built with Rust, Tauri and React; licensed GPL-3.0.

## 功能

- **打开就能练**：打开 MIDI、MusicXML、ABC 或 `.panthesia` 文件，进入歌曲页，一键开始连续播放或等待按键练习。
- **三种练习方式**：聆听（连续播放）、跟弹（你弹自己那只手）、等待（停在每个该你弹的音上，弹对才继续）；可按左手、右手或双手练习，支持循环、书签和变速。
- **演奏舞台**：WebGL 瀑布与光效、五线谱跟随（只有 MIDI 时自动生成练习谱）、和弦级数与和弦名、段落与歌词、虚拟双手演示。
- **歌曲页**：列出一首歌的全部资料（演奏、五线谱、ABC、谱页、原曲、人声、伴奏）与图层（手别、指法、和弦、段落、歌词），缺少的可以生成。
- **伴奏与人声**：加入 WAV、FLAC、MP3、Ogg 音频，打开歌曲时自动与演奏对齐；变速时音高不变。
- **自由演奏与录音**：带节拍器录音，录完保存为 `.mid` 并直接作为歌曲打开。
- **设备**：输入用 MIDI 键盘或电脑键盘；输出到内置钢琴、`.sf2` 音色库、Windows MIDI 设备或 VST3 插件（如 Pianoteq）。
- **数据跟着文件走**：你的修改（音轨与手别、指法、书签、和弦、伴奏）写在歌曲文件旁的同名 `.panthesia` 清单中，随文件移动和分享。曲库由 [Keel](https://github.com/Ubik42/Keel) 管理，见 [Keel 插件](integrations/keel-plugin/)。

支持的文件：MIDI（`.mid`、`.midi`、`.kar`）、MusicXML（`.musicxml`、`.mxl`、`.xml`）、ABC（`.abc`）、歌曲清单（`.panthesia`）。

## 快速开始（Getting Started）

目前没有发布预编译包，需要从源码构建。需要 Rust、Node.js/npm、Visual Studio C++ 生成工具（编译伴奏变速库）和 Windows WebView2。

```powershell
git clone https://github.com/Ubik42/Panthesia.git
cd Panthesia
.\scripts\build-practice.ps1 -Target Desktop -Configuration Debug
.\Open-Desktop.cmd
```

`Open-Web.cmd` 用于在本机浏览器中开发调试。制作便携运行包：

```powershell
.\scripts\package-practice.ps1 -Destination <新目录> -Configuration Release
```

## 文档

| 文档 | 内容 |
| --- | --- |
| [使用说明](docs/pages/guide.md) | 打开歌曲、练习方式、谱面、伴奏、录音、设备、在 Keel 中管理歌曲 |
| [启动与安装](docs/pages/installation.md) | 运行包与从源码运行 |
| [开发计划](docs/development/current-plan.md) | 目标与阶段 |
| [进度记录](docs/development/progress.md) | 最近进展 |

## 当前状态

开发中，版本 0.1.0。只在 Windows 上开发和测试。

## 许可

GPL-3.0，见 [LICENSE](LICENSE)。部分初始代码来自 [Neothesia](https://github.com/PolyMeilex/Neothesia)；光效、变速、虚拟双手等参考与第三方许可见 [NOTICE](NOTICE.md)。
