# 二至五期的模型、语音与渲染选择

[回到评审](README.md) · [一期识图和美化](IMAGE_MODELS.md) · [实施与预算](ROLLOUT.md) · [验收案例](VALIDATION.md)

**2026-12-12，待评审。** 下文核对公开接口、示例、许可和价格，并与 IMO 源码及本机环境比对。未安装这些候选模型、登录供应商账户、发送作品、消耗付费额度或验证三维与影片样片。硬件数字来自官方示例，不能作为本机性能承诺。确认总体设计后，仍须逐项通过运行、许可、隐私和费用检查。

## 先决定哪些能力能交给孩子

| 阶段 | 建议优先完成 | 独立验收的增强能力 |
| --- | --- | --- |
| 二 · 角色 | 用孩子确认过的轮廓、关节和分层原画做短动作。先用现有主机离线音色试听。按真网格标准验收查看器 | 在独立环境试跑混元 2.0 几何生成。完整纹理需更大节点或另行授权的服务。无可用模型时保留二维角色，明确记录三维生成未通过 |
| 三 · 游戏 | 复用确认过的角色、透明精灵图和动作片段。AI 只能选择已登记的模板、素材 ID 和合法参数 | 模型文件经校验、减面、压纹理后才可作为可选资源。使用权仅限站内的音色、动作或角色不能随游戏包导出 |
| 四 · 影片 | 先用已审核的故事分镜、分层角色、镜头、字幕和单句配音渲染短片。任一镜头可重做 | 完成图生视频试验后再开放生成式镜头。模板渲染、生成式片段、配音和剪辑分别标注来源 |
| 五 · 世界 | 共用角色、场景和时间轴，在二维编辑器内组合、录制或转成游戏关卡 | 通过模型预算和真机测试后再启用三维场景。低性能设备使用独立二维视图，保留可编辑布局 |

本机为 Windows，RTX 3070 Ti 8192 MiB，驱动 560.94，系统内存约 23.9 GiB。已检查的 Python 为 `torch 2.11.0+cpu`。桌面渲染、现有 Ollama 和其他进程还会占用显存。建议一台设备一次只接一个重任务，学习请求优先。独立环境先验证 CUDA、算子编译、空闲显存和模型启动，再登记能力。**无法满足条件时显示等待可用节点，不自动转付费云端。**

## 真三维与下载

先由孩子圈出主体，去背景后确认保留的细节，例如果实、翅膀或车轮。单图推断的背面可能与想象不同，可补一张侧面或背面。AI 补图须让孩子先确认，保留每张参考图的来源。优先试单图，只有模型能消费多视角时才生成额外视图。

| 候选 | 可核对的路径和输出 | 资源及取舍 |
| --- | --- | --- |
| [Hunyuan3D 2.0](https://github.com/Tencent-Hunyuan/Hunyuan3D-2) | Python 图生形状管线返回网格，可导出 GLB、OBJ。另有多视角版本和 0.6B 的 2mini | 官方给出形状 6 GB、形状加纹理 16 GB。当前卡只做形状可行性试验，先测基础版，再评估 mini。不要将 6 GB 当作所有变体的实测峰值 |
| [Hunyuan3D 2.1](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1) | Shape 生成几何，Paint 生成 PBR 材质，[服务示例](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1/blob/main/api_server.py)含 GLB | 官方分别为 10 GB、21 GB，全流程 29 GB。需另选足额节点，家庭现有卡暂不安排 |
| [TRELLIS](https://github.com/microsoft/TRELLIS) 和 [TRELLIS.2-4B](https://github.com/microsoft/TRELLIS.2) | Python 图生模型。前者选择网格提取为 GLB，单独的 Gaussian PLY 不满足网格验收。后者支持带材质的 GLB | 官方 NVIDIA 显存门槛分别 16、24 GB。优先评估 Linux/CUDA 独立节点。主仓库 MIT，交付还须核对模型卡、特征提取器和附属权重许可 |
| [腾讯云混元生 3D 专业版](https://cloud.tencent.com/document/product/1804/123447) | [提交和查询](https://cloud.tencent.com/document/product/1804/120838)分别用 `SubmitHunyuanTo3DProJob` 和 `QueryHunyuanTo3DProJob`。指定 `Model=3.1`、`GenerateType=Normal`，默认返回 OBJ 和 GLB，任务 ID 有效期 24 小时。该版本不能直接选 LowPoly | [中国站后付费](https://cloud.tencent.com/document/product/1804/123461)每服务积分 0.12 元，普通贴图每次 20 分即 2.40 元，另加 PBR 时合计 3.60 元。失败不扣服务积分。与 IMO 积分分开记账 |
| [Tripo H3.1](https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard) | `POST /v3/generation/image-to-model`，锁定 `v3.1-20260211`。异步返回任务 ID，成品例为 GLB，开启四边形会改为 FBX | [API 标价](https://developers.tripo3d.ai/en/pricing)每次无纹理 0.20 美元、标准纹理 0.30 美元，高清等附加项另计。用[账单中的实际扣费](https://developers.tripo3d.ai/en/docs/billing)核销。仅作为获授权后可用的候选 |
| [Meshy 6 / 6 Lite](https://docs.meshy.ai/en/api/image-to-3d) | `POST /openapi/v1/image-to-3d`，指定 `ai_model` 和 GLB 目标格式。完成后立即取回校验，[普通 API 结果](https://docs.meshy.ai/en/api/asset-retention)最多保存三天 | [API 价格表](https://docs.meshy.ai/en/api/pricing)中，6 的裸网格和默认 2K 纹理方案分别 20、30 credits，6 Lite 为 5、15。按实际购入的 API 额度换算，不能套用网页套餐或 Tripo 换算率 |

**使用边界**

若目标为中国大陆家庭且已获外发和付费许可，推荐先用合成图试腾讯云专业版。原因是费用能按人民币预估、支持多视角和自包含网格，且[该云服务适用的条款](https://cloud.tencent.com/document/product/1804/122967)与自行部署的社区权重不同。[大模型服务条款](https://cloud.tencent.com/document/product/301/97822)第 4.2、4.3 条约定未经另行授权不以输入改进模型，除另有约定外生成内容的权利归客户。仍须明确儿童服务适用性、输入输出审核、标识、数据落地与删除期限，不能把供应商审核当成 IMO 审核。

- 混元 [3D 2.0](https://github.com/Tencent-Hunyuan/Hunyuan3D-2/blob/main/LICENSE)、[3D 2.1](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1/blob/main/LICENSE) 及 [Video 1.5](https://github.com/Tencent-Hunyuan/HunyuanVideo-1.5/blob/main/LICENSE) 适用各自社区许可。地域排除欧盟、英国和韩国，限制也涉及输出的使用、分发与展示。按相应版本发布日期的前一自然月统计被许可方全部产品或服务，3D 超 100 万月活、Video 超 1 亿月活需另获授权。部署前核对地域、使用政策、用户条款和分发义务，无法保证适用范围时停用该路径。
- [Tripo API 条款](https://developers.tripo3d.ai/en/terms)允许有条件商用，规定数字同意年龄和监护要求。[隐私说明](https://www.tripo3d.ai/privacy)提及匿名化数据可用于改进模型，且服务不面向低于所列最低年龄的儿童。儿童场景、输入输出不训练及可删除范围需获得适用合同确认。
- [Meshy 条款](https://www.meshy.ai/terms-of-use)要求最低年龄及监护人许可、禁止输入个人可识别信息。非企业内容可能用于训练，支持申请退出。付费用户可设置私有，免费输出有署名条件。企业输出默认长期保留，应先落实删除周期。两家均默认关闭，不把成人密钥当作允许儿童使用的依据。

**从网格到作品馆**

1. 私有暂存，限制下载源、字节数、节点数、解压后贴图像素和三角面总数。用 [Khronos glTF Validator](https://github.com/KhronosGroup/glTF-Validator)检查格式，另行拒绝外链、无有效三角面、异常坐标和超预算资源。清理孤立碎片、修复法线、简化网格，原始结果与预览副本分别保存。
2. 先试移动版每个预览不超过 3 万三角面、单贴图最长边 1024 像素。四张 1024² RGBA8 贴图仅基础像素已约 16 MiB，另计 mipmap 和渲染缓冲。按真机实测调节。用 [Three.js](https://github.com/mrdoob/three.js/blob/dev/LICENSE) 的 [GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html)按需加载。旋转、平移、缩放、正侧背面、线框、光照、背景、自动转台、全屏均操作同一网格。切页停止绘制并释放纹理、几何体及渲染器。
3. 优先交付自包含 GLB。验证通过后才提供 [glTF](https://threejs.org/docs/pages/GLTFExporter.html) 带资源包、OBJ 配 MTL 和贴图、仅几何 STL。STL 不承诺可打印。FBX 只在确有对应资产及分发权时出现。验证骨架、蒙皮权重、动作轨道及关节映射后才播放对应动作。旋转展示单列。
4. 可另提供[轮廓挤出](https://threejs.org/docs/pages/ExtrudeGeometry.html)生成的实体纪念牌，明确命名为「轮廓浮雕」。它有侧壁和厚度，仍不能替代 AI 立体角色验收。平面贴图、转台视频和多视角图片只作预览。

## 动作、配音和角色对话

**保留孩子的线条。** 每个动作保存骨架版本、关键点、部件遮挡顺序、关键帧、速度、循环和背景。双足角色先做落脚、重心转移和手臂摆动。车轮按行驶距离滚动，鸟翼围绕翼根运动，植物按枝干顺序生长。让孩子拖动关节纠正位置。不能可靠拆分时，提示补画一层或选择适配整幅原画的镜头移动。

| 路径 | 能力与边界 | 决定 |
| --- | --- | --- |
| 自有二维骨架、分层与路径动画 | 原画分件、铰链或网格变形。可直接预览，按同一时间轴离线渲染。无需专用生成模型 | 优先，动作和音乐使用原创或已获授权的素材 |
| [Animated Drawings](https://github.com/facebookresearch/AnimatedDrawings) | 检测与分割人形、骨架重定向、BVH 动作，示例可导出透明 GIF 或 MP4。代码及模型权重 MIT，示例数据和动作另核验 | 可用合成双足图对比关节自动定位。动物和多肢角色优先自定义。未核得统一显存下限，不直接纳入在线服务 |
| [Live2D Cubism Web](https://docs.live2d.com/en/cubism-sdk-manual/model-web/) | 需要已制作的 `.moc3`、纹理、参数及 `.model3.json` 等，单张画无法自动获得完整表情绑定 | [扩展型应用](https://www.live2d.com/en/sdk/license/)需要事前评审和特殊发布许可。允许用户导入模型的场景先询价，暂缓引入 |
| [Wan2.2 Animate 14B](https://github.com/Wan-Video/Wan2.2) | 角色图配动作视频。动作迁移可能改变五官和轮廓 | 仅研究授权的原创角色与动作素材，不开放真人替换。当前 8 GiB 节点不承诺可运行 |

本机 FFmpeg 8.1 列出了 `gif`、`libwebp_anim`、`libx264`、`h264_nvenc`。实际编码、硬件驱动及各设备播放仍待验证。透明短循环试 GIF 与 Animated WebP，含音轨或长片用 MP4。GIF 检查调色板和边缘，WebP 检查循环和透明通道，MP4 检查音画同步、旋转方向及首帧。发行编码器前按[实际编译选项核对 FFmpeg 许可](https://ffmpeg.org/legal.html)，尤其是包含 libx264 的构建。

### 语音选择

| 路径 | 接口、结果与费用 | IMO 接入建议 |
| --- | --- | --- |
| 现有语音输入 | [oral.transcribe](../../oral.py) 将最多 30 秒音频转为 16 kHz 单声道，加载 [Whisper base](https://github.com/openai/whisper)，官方约 1 GB 显存，代码和权重 MIT，亦可 CPU 推理 | 现函数锁定英语。抽取带语言白名单的公共方法，原调用保持英语，画板允许中英，用户确认转写文本后才送到故事服务。原始录音默认不入馆 |
| 主机朗读 | [lan.py](../../lan.py) 的 `/api/narration` 使用 [host_speech.py](../../host_speech.py) 合成 WAV，支持 Windows 安装音色或 Linux espeak-ng | 优先本地试听。现有 [home_speech.py](../../home_speech.py) 也可能选在线音色。按最终处理位置筛选，离线策略屏蔽 edge-tts、远端浏览器音色和其他未授权外发。试听权和随片下载权分开核对 |
| [Azure Speech REST](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech) | 已有服务端 `POST /cognitiveservices/v1` 调用，`zh-CN-XiaoxiaoNeural` 返回 22050 Hz 单声道 PCM。按可计费字符计价 | 微软[估算示例](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits)为每百万字符 15 美元，[汉字按两个字符计](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/text-to-speech)，500 个纯汉字示例约 0.015 美元。实际以[区域报价](https://azure.microsoft.com/en-us/pricing/details/speech/)为准。[产品条款](https://www.microsoft.com/licensing/terms/en-US/product/MicrosoftAzure/all)给出付费层预置神经音色的输出使用权，商业导出需核对适用方案 |
| [CosyVoice-300M-SFT](https://huggingface.co/FunAudioLLM/CosyVoice-300M-SFT) / [Fun-CosyVoice3-0.5B-2512](https://huggingface.co/FunAudioLLM/Fun-CosyVoice3-0.5B-2512) | 模型卡均为 Apache 2.0。[固定说话人示例](https://github.com/FunAudioLLM/CosyVoice/blob/main/example.py)用 300M-SFT 的 `inference_sft` 输出 WAV | 先试固定授权音色。3 代需另核推理模式和声音来源。未核得统一显存下限，只在独立节点测 CPU、显存峰值和首句延迟 |
| [GPT-SoVITS v2ProPlus](https://github.com/RVC-Boss/GPT-SoVITS) | [API v2](https://github.com/RVC-Boss/GPT-SoVITS/blob/main/api_v2.py) 支持 `/tts` 和 WAV、OGG、AAC，涉及参考音频。[MIT 代码](https://github.com/RVC-Boss/GPT-SoVITS/blob/main/LICENSE)不覆盖所有权重和声音授权 | 暂不接入，不收集孩子或亲友声音制备声线，未验证该配置显存 |

角色对话用已确认的昵称、性格、能力和最近少量对话。先审输入，再审回复，最后配音。对索要联系方式、住址、学校、保密承诺、排他依赖等内容停止角色扮演，提示找可信任的大人。无可用模型时仍可播放固定授权台词。只有具备时间戳和对应口型的角色启用音素驱动，简单开合明确标作节奏动画。

## 电影中的生成式镜头

| 路径 | 已查证的能力和价格 | 处理意见 |
| --- | --- | --- |
| [Wan2.2 TI2V-5B](https://github.com/Wan-Video/Wan2.2) | Apache 2.0。官方图文生视频示例 `generate.py --task ti2v-5B`，1280×704 或竖版，卸载配置仍要求至少 24 GB，默认[输出 MP4](https://github.com/Wan-Video/Wan2.2/blob/main/generate.py) | 大显存节点首选评测。[Wan2.1](https://github.com/Wan-Video/Wan2.1) 的 8.19 GB 数字针对 T2V-1.3B 文生视频，不能据此承诺图生视频可用 |
| [HunyuanVideo 1.5](https://github.com/Tencent-Hunyuan/HunyuanVideo-1.5) | 图生视频支持 480p、720p 和 MP4。官方开启模型卸载后最低 14 GB，仍须预留系统内存 | 增配节点后可对比，受上文腾讯许可约束。禁用未经批准的外部提示词改写 |
| [Kling 3.0](https://kling.ai/document-api/updates/api) | 图生视频模型 `kling-v3`。[国际 API 基础价](https://kling.ai/document-api/productBilling/billingMethod)无原生音频的 720p 为 0.6 单位/秒，1080p 为 0.8 单位/秒。5 秒分别 3、4 单位，货币价待核视频包。未实测容器和编解码格式 | [付费 API 条款](https://kling.ai/document-api/guides/protocols/paid-service)有不训练约定，也有最低年龄和授权要求。儿童嵌入场景、商用分发、地域及合同未明确前不启用 |
| [Veo 3.1 Fast](https://docs.cloud.google.com/gemini/platform/models/video/generate-videos-from-first-and-last-frames) | `veo-3.1-fast-generate-001`，异步 `predictLongRunning`，返回 MP4。[云价格表](https://cloud.google.com/model-garden/pricing)列 720p 无声 0.08、带音频 0.10 美元每计价单位，未做账单换算 | **排除。** [Gemini API](https://ai.google.dev/gemini-api/terms)和 [Google Cloud 生成式 AI 通用服务条款](https://cloud.google.com/terms/service-terms)均限制面向或可能由未满 18 岁者访问的应用。切换 API 入口不能解决此条件 |

每个镜头锁定角色版本、配色、关键特征、参考帧、构图和时长。先显示低成本分镜和总额度，孩子可调整对白与镜头顺序。逐镜存片段、旁白、字幕时间码及版本。单改台词只重配该句音频并重新混流，改动角色只标记引用该角色的镜头待重做。合成时统一画幅、帧率和音频采样率，导出 MP4、封面和 SRT。自动审核覆盖视频、字幕与声音，无法完成审核时隔离待处理。

## 计算节点和实测门槛

1. **运行方式。** 优先封装原厂 Python 推理入口。使用 [ComfyUI v0.48.0](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.48.0) 时，将其作为节点内部执行器，按[官方路由](https://docs.comfy.org/development/comfyui-server/comms_routes)向 `/prompt` 交固定工作流，持久化返回的 `prompt_id`，用 `/ws` 看事件、`/history/{prompt_id}` 恢复查询。节点只接收预定义参数及授权资源 ID。禁用自动安装和外部服务节点，工作流、节点包、权重都锁定版本和摘要。其[主仓库 GPL-3.0](https://github.com/Comfy-Org/ComfyUI)与模型、插件许可单独核对。
2. **费用。** 自管模型按实测耗时、电力、设备摊销、存储、传输和运维估价。云端按供应商、地区、模型和选项保存报价版本，未获报价不能扣费。假设获准以 10 张合成图试腾讯云专业版普通贴图，后付费预算基数为 24 元。相同数量的 Tripo H3.1 标准纹理基数为 3 美元，均未另计附加项、税费和流量。第三方账单与家庭额度分账。请求结果未知先查原任务，不能再创建付费任务试探。
3. **试验。** 使用自行合成的双足、四足、汽车、幻想多肢、细线翅膀、带阴影纸图六类，每类两张。先跑不外发的固定流程。测量冷启动、热运行、显存及内存峰值、失败率、文件体积与对学习请求的影响。云端样本只在获得明确预算与许可后试验，超过预估即暂停。记录每项样本量，不能以一张成功截图替代可重复结果。
4. **判定。** 对每个样本逐项标记是否保留轮廓、主色、独特点和角色身份。三维记录正侧背、缺件、背面推断和贴图问题。动作检查脚滑、关节错位和循环接缝。影片检查跨镜身份、音画同步、单镜重做及中断恢复。任何越权访问、未审核交付、跨账户缓存复用、未经许可外发或重试重复扣额都会阻止该能力上线。
