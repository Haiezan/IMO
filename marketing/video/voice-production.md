# 产品介绍与配音交付记录

2026 年 12 月 5 日，本轮制作完成从产品调研、演示库采集到成片配音的本地交付。内容以孩子放学后练习、整理书桌、家长确认和兑现共读心愿为主线。共交付 25 页可编辑 PPTX 及 PDF、10 张宣传图、32 张产品截图、15 段原始录屏，以及三部带中文字幕的介绍视频。[制作方案](../production-plan.md) · [素材及画面验收](../quality-report.md)

## 最终配音与成片

家庭场景的横、竖宣传片使用 Vivian，逐步引导操作的演示片使用 Serena。两种声音都来自本地 Qwen3-TTS 12Hz 0.6B CustomVoice。成片保留原画面、字幕时间和项目轻音乐，分句生成、必要时保音高变速，再按字幕起点混音。

| 本地交付文件 | 时长 | 分辨率 | 字幕条数 | 文件大小 |
|---|---:|---|---:|---:|
| IMO-产品宣传片-Vivian.mp4 | 1:43 | 1920 × 1080 | 18 | 5,797,011 B |
| IMO-功能演示-Serena.mp4 | 3:54 | 1920 × 1080 | 31 | 8,504,300 B |
| IMO-竖屏宣传片-Vivian.mp4 | 0:30 | 1080 × 1920 | 8 | 3,653,782 B |

三部成片均通过 FFmpeg 完整解码，H.264 画面与 AAC 音轨时长逐片一致。另用本地 SenseVoice 转写分句，与解说原稿比对。「纸翼穿风」等游戏名出现同音字差异，审听游戏片段时可对照[解说稿](narration.md)。仓库的 [video/output](output) 收录上一轮 Coral D 版，Qwen 成片保存在制作机的独立目录。

## 试听与模型选择

同稿试听使用「傍晚，书包放下了。今天，你想先完成哪一件小事？数学习径，陪孩子走好下一步。」OpenAI Coral D 版作为自然对话参考。Vivian 的开场为 10.24 秒，Kokoro zf_xiaoxiao 为 8.03 秒，D 版为 12.55 秒。对比后保留 Qwen 模型，已将本机 Kokoro 模型、音色权重和下载包移入回收站。sherpa-onnx 运行库继续承担语音转写核验。

五声连播共 54.4 秒，依次为 Vivian、Serena、Uncle_Fu、Dylan、Eric，间隔一秒。前两位是女声，后三位是男声。本机 0.6B 版通过 speaker 切换预设，推理代码会忽略自然语言语气指令。分句和停顿可调；保留预设音色并用文字指导情绪时，可选支持该能力的 1.7B CustomVoice。[官方音色与调用说明](https://github.com/QwenLM/Qwen3-TTS#custom-voice-generate)

## 本机生成效率

使用 RTX 3070 Ti 8 GB、BF16 和 SDPA 单次测试 Vivian 长旁白。模型加载耗时 1.90 秒，四段语音共 52.32 秒，纯生成耗时 65.53 秒。加入三处各 0.35 秒的停顿后，WAV 时长 53.37 秒，从脚本启动到写盘共 72.89 秒。按本次纯生成时间折算，每分钟语音约需 75 秒。该数字仅对应这段文案和本机配置。

## 查找与重做

在本次 Windows 制作机上，输出根目录位于当前用户目录下的 `.codex/visualizations/2026/12/05/01a243eb-a234-78b3-b701-aab09747e203`。其中 `Qwen视频配音` 保存上表三部 MP4，`voice-samples` 保存 `Qwen-五种中文音色.wav`、`Qwen-Vivian-long.wav` 和 D 版对照试听。

本机配音脚本读取本仓库的 [分镜](source/films.json)、[原字幕](subtitles) 与 [Coral 版画面](output)。在保留原有目录布局的制作机上运行以下命令，可复用分句缓存并重建三个 Qwen 版本。

```powershell
& 'F:/IMO-local-tts/venv/Scripts/python.exe' 'F:/IMO-local-tts/dub_films.py'
```

本机模型、虚拟环境、配音脚本和分句缓存位于 `F:/IMO-local-tts`。其中 `benchmark-vivian.json` 保存分段计时，`film-check.log` 保存台词核验结果。另一台机器需要另行准备模型、运行环境和脚本并调整输入输出路径。仓库的一键制作流程及原始配音缓存见[制作工程说明](../README.md)。
