# 数学习径产品介绍制作工程

[产品介绍 PPTX](presentation/IMO-产品介绍.pptx) · [PDF](presentation/IMO-产品介绍.pdf) · [逐页预览](presentation/preview) · [Coral D 版成片](video/output) · [宣传图](posters) · [质量报告](quality-report.md)

本次评审采用本地 Qwen 配音。Vivian 配横、竖两部宣传片，Serena 配功能演示。成片位置、试听结果、显卡实测及本机重做命令见[配音与交付记录](video/voice-production.md)。下方一键生成命令对应仓库内的 Coral D 版。

## 阅读顺序

1. [产品分析](product-analysis/product-overview.md)、[功能清单](product-analysis/feature-inventory.md)、[实现与内容核对](product-analysis/implementation-evidence.md)、[品牌规范](product-analysis/brand-guidelines.md)。
2. [制作方案](production-plan.md)、[逐镜时间表](video/storyboard.md)、[完整解说](video/narration.md)。
3. [SRT](video/subtitles)、[独立解说音轨](assets/audio)、[原始录屏](assets/recordings)、[界面截图](assets/screenshots)、[素材来源](assets/sources.md)。

## Windows 一键生成

在仓库根目录打开 PowerShell。适配 Python 3.14、Chrome 稳定版、Windows PowerPoint 桌面版、微软雅黑。FFmpeg 由 imageio-ffmpeg 提供，也可放入 PATH；ffprobe 使用 PATH 或现有家庭版的 %LOCALAPPDATA%/MathAtlas/media/bin/ffprobe.exe。浏览器录屏需要 Playwright 的 FFmpeg 组件。

```powershell
python -m venv marketing/.venv
. ./marketing/.venv/Scripts/Activate.ps1
python -m pip install -r marketing/scripts/requirements.txt
python -m playwright install ffmpeg
powershell -ExecutionPolicy Bypass -File ./marketing/scripts/generate-all.ps1
```

本机已安装依赖时，直接运行最后一行。命令会重建同名成品，保留自行编辑的版本时请先另存。制作库、录屏中间文件与临时凭据只在本地临时目录使用。预览是单独进程，启动 `python marketing/scripts/demo_host.py` 后，控制台显示回环地址及一次性密码。

仅更新分镜或重新混音可运行 `python marketing/video/source/render.py`，已有分句直接从本地读取。改写解说后，使用配置了 OPENAI_API_KEY 的终端运行 `python marketing/video/source/render.py --generate-voice`，仅缺少的录音会调用计费 API。

## 更新内容

- 改讲解和分镜时编辑 video/source/films.json。每项依次为素材名称、秒数、镜头标题、操作路径和解说；竖线分隔分句。outline.py 重建分镜与文本。render.py 从 assets/audio/Coral-D-takes.zip 读取已生成的 D 版 AI 旁白，以实际音频长度生成字幕，在同一时间线上合成画面、语音和轻音乐。
- 改 PPT 时编辑 presentation/source/slides.json。每页的内容、配色和版式由 build.py 生成，export.ps1 通过 PowerPoint 重新渲染。
- 产品 UI 更新后调整 scripts/capture.py 的可访问标签与选择器；业务操作走当前本机产品入口。录制与用户预览为不同数据库。scripts/flight.py 采集纸翼穿风，scripts/details.py 核对完整题库入口与英语听读等细节。
- 局部重做可以依次执行各 Python 脚本，文件名和调用顺序见 generate-all.ps1。verify.py 复查输出并生成报告；每次重做后应查看 PDF 和视频抽帧，并在计划投放的设备上试听。

主应用不引用本目录或制作依赖。对外发布、部署和推送均由产品负责人决定。
