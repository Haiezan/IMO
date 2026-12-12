# 一期模型选择与验证计划

2026-12-12 · [家庭版总体方案](README.md) · 价格按原厂公开标准档估算。运行证据见[验证记录](VALIDATION.md)。本次仅家庭 Ollama 做了合成样张连通性检查。未向第三方上传作品，未调用收费接口，未验证账号地区、生产配额、图生图效果或儿童画准确率。

## 建议评审的选择

| 环节 | 首选 | 未满足条件时 |
|---|---|---|
| 识物 | 云端家庭版经现有隧道调用家庭电脑的 `qwen3-vl:4b-instruct`。孩子点「画好了」后才分析，先显示明显的特征，再由孩子决定角色是什么。 | 手填、图标选择和稍后再试始终可用。家庭主机离线时不转发到外部服务。 |
| 美化 | 若家庭接受托管出图，先验证阿里云百炼北京按量 API，锁定 `qwen-image-2.0-2026-03-03`，单次只出一张。所有外部调用初始关闭。 | 若家庭要求全程自托管，先在独立计算环境试验 SDXL 1.0。未通过准入期间只提供绘画、保存、描摹和标明「本机调整」的非生成性编辑。 |
| 放行 | 通过内容审核、授权、成本和保真测试的具体组合才出现在魔法书。 | 无合格出图服务时保留基础创作，明确一期 AI 美化尚未验收。 |

选择依据是项目已有本地中文识图、家庭 GPU 显存有限、托管图生图可按张预估成本。最终效果按同一组自制样张盲评决定。家庭倾向全本地时可直接先做本地验证，付费服务不会自行启用。

## 现有代码能复用到哪一步

- [ink_vision.py](../../ink_vision.py) 已配置本地 `/api/chat`、视觉模型、图片编码及结构化回答。[english_dictation_ai.py](../../english_dictation_ai.py) 的 `read_page` 限回环直连，检查响应大小和截断，`assess` 区分模型建议与业务结果。提取通用客户端，保持原有手写及听写规则独立。识物允许多个主体及「看不清」，不能沿用八个汉字的分类器。
- [家庭云部署](../CLOUD_DEPLOYMENT.md) 支持 SSH 隧道。家用机实测不代表生产机已经在线。云端家庭版的草稿、文件和任务仍由家庭站点管理，界面需说清「使用家庭电脑识别」和「交给第三方生成」两种数据流。
- [family_media.py](../../family_media.py) 的 `normalize_photo` 仅为 JPEG 打卡照设计。新模块应单独对静态 PNG、JPEG、WebP 做解码、方向校正、像素及字节限制、去定位和私人元数据，保留绘图透明通道。传给模型的是当前可见图层合成的副本，隐藏图层、原始笔迹、家庭账号和其他作品留在家庭侧。
- [chinese_assessment.py](../../chinese_assessment.py) 已有队列、租约及条件更新。[model_usage.py](../../model_usage.py) 的 `account_scope`、`attempt` 记录账号、耗时和服务方报告的 token。异步执行器须重新建立账号上下文，在业务写事务外调用。每张费用、预留、回执及核账另记，缺少 token 保持空值。未发现可直接承担美化的现有服务。

## 识物模型对比

云服务由厂商负责推理，家庭电脑无需为其配显存。美元报价均按标准档每百万 token 计，未含税费、缓存折扣或其他工具费。

| 具体版本 | 输入与返回 | 价格及许可 | 一期判断 |
|---|---|---|---|
| [Ollama Qwen3-VL 4B Instruct](https://ollama.com/library/qwen3-vl:4b-instruct) | [REST](https://docs.ollama.com/capabilities/vision) 接受文字与 Base64 图。用 [JSON Schema](https://docs.ollama.com/capabilities/structured-outputs) 约束 `message.content`，再做业务校验。 | [权重为 Apache 2.0](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct)，可商用，分发须履行许可及适用声明义务。模型包约 3.3 GB，运行另需视觉编码、上下文和缓存空间。无外部按次推理费。 | 先用现有实例，分开统计冷启动和热请求。主要风险是把幻想细节改成常见物种，以及把纸面文字当指令。 |
| [OpenAI GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) | `gpt-5.4-mini-2026-03-17`，Responses API [图文输入](https://developers.openai.com/api/docs/guides/images-vision)，可返回结构化文本。 | 文本输入 $0.75，输出 $4.50。图片另按对应视觉 token 规则估算。仅作托管 API 候选。 | 先排除在中国内地家庭版路线外。仅在[受支持地区](https://help.openai.com/en/articles/5347006-openai-api-supported-countries-and-territories)且满足未成年人及数据处理条件的部署复评。 |
| [Gemini 3.1 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite) | `gemini-3.1-flash-lite`，[图像与文本输入](https://aistudio.google.com/docs/image-understanding)，文本响应。 | 图文输入 $0.25，输出 $1.50，含思考 token。 | [Gemini API 附加条款](https://ai.google.dev/gemini-api/terms) 和 [Google Cloud 服务条款中生成式 AI 的年龄限制](https://cloud.google.com/terms/service-terms) 均禁止用于面向或可能由未满 18 岁者访问的应用。排除上述接入途径，成人代注册无法解决。 |

[OpenAI 未成年人指南](https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance) 要求落实额外防护，并说明处理未满 13 岁或当地数字同意年龄以下儿童的个人数据前应先落实 API 零数据留存。即便计划只发画稿，也要评估图中文字、画面背景与账号可关联性。须确认[账号资格、相应端点与图片例外](https://developers.openai.com/api/docs/guides/your-data)，仅设置 `store=false` 不足以证明符合要求。这同样影响下面的 GPT Image 评估。

## 图像编辑对比

| 具体版本 | 编辑能力及格式 | 资源、单价与许可 | 选择依据 |
|---|---|---|---|
| [百炼 Qwen-Image 2.0 加速版](https://help.aliyun.com/zh/model-studio/qwen-image-2-0) | [编辑接口](https://help.aliyun.com/zh/model-studio/qwen-image-edit-api) 接受 1–3 张参考图和一条中文或英文指令，返回 PNG 临时链接。 | 北京快照 `qwen-image-2.0-2026-03-03` 公开价 **¥0.20/张**。托管 API，按下文条款审查。 | 首个托管试验对象。无需添置显卡。检验简单线条、角色数量、奇特特征保留及改色效果。 |
| [OpenAI GPT-Image-2.5 Flare](https://developers.openai.com/api/docs/models/gpt-image-2.5-flare) | `gpt-image-2.5-flare-2026-09-08`，[Image API](https://developers.openai.com/api/docs/guides/image-generation) 的 `/v1/images/edits`，文字加原图，取 Base64 图片并解码为 PNG。 | 每百万 token 的文本输入 $5、图片输入 $8、图片输出 $30。托管服务，须满足上节地区和儿童要求。 | 仅供合规地区比较局部修改效果，按实际 token 核账。与按张计费模型分开估算。 |
| [SDXL Base 1.0](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0) | [Diffusers 图生图管线](https://huggingface.co/docs/diffusers/en/using-diffusers/img2img) 接受图像、提示和 `strength`，将返回的 PIL 图像编码为 PNG。 | [单个检查点约 6.94 GB](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/tree/main)，运行峰值待测。[Open RAIL++-M](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/blob/main/LICENSE.md) 允许符合条件的托管和分发，须传递用途限制，落实许可和告知条款。 | 8 GiB 设备优先做本地可行性试验。先只用基础模型，分段卸载到内存，测试手绘保真与局部编辑偏差。 |
| [FLUX.2 Klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) | Diffusers 图片加文字编辑，可将图像对象写为 PNG。 | 此 4B 版本为 Apache 2.0，官方示例约需 13 GB 显存。其他变体不能继承此许可结论。 | 高显存设备备选。量化或卸载版需重新核验来源、许可、画质和延迟。 |
| [Qwen-Image-Edit-2511](https://huggingface.co/Qwen/Qwen-Image-Edit-2511) | `QwenImageEditPlusPipeline` 接受图片和文字，返回图像，可写 PNG。中文编辑和角色一致性是待测方向。 | Apache 2.0，[仅 Transformer 目录](https://huggingface.co/Qwen/Qwen-Image-Edit-2511/tree/main/transformer) 约 40.9 GB，另需文本编码器、VAE 及运行空间。与百炼 2.0 快照分别验证。 | 当前设备不按完整 BF16 权重常驻规划。后续独立大显存节点再测。 |

本地权重均无外部逐张调用费，仍有模型下载、存储、设备、运维和电力支出。文件体积不可直接当作最低显存。当前 Windows 主机为 RTX 3070 Ti 8 GiB，系统内存约 23.9 GiB，已检查的 Python 环境是 CPU 版 PyTorch。Ollama 自带的推理路径可用不代表 Diffusers 已具备 GPU 能力。

本地试验在独立环境核对驱动、CUDA、PyTorch 构建和权重摘要，先用 512 再用 768 像素级、批量 1、半精度与 [CPU 卸载](https://huggingface.co/docs/diffusers/en/optimization/memory)。先后运行识别、出图与复核，避免同时驻留多套权重。家庭学习服务优先，显存或内存不足则排队。记录实际显存峰值、系统内存、耗时和学习请求延迟，再决定是否接受 1024 像素级输出。不修改教学服务的运行环境。若首期采用全本地出图，需把受控图像执行器和私有素材交换提前至一期，二期再扩展多节点管理。

## 托管美化的开通条件

1. **确认服务和责任。** 使用具备签约资格的成人或机构账号，单独开通正式按量推理 API。依据[百炼服务协议](https://terms.alicdn.com/legal-agreement/terms/common_platform_service/20230728213935489/20230728213935489.html) 第 2.1、4.3、4.6、5.2 节核对图像权利、下游用户、审核、生成标识及日志义务，禁止未经许可转售服务。排除存在输入输出存储和优化授权的 Token Plan 个人版及 Coding Plan。[模型广场体验](https://help.aliyun.com/zh/model-studio/bailian-service-notes) 的结果不得充当产品资源。
2. **核对隐私。** [百炼 FAQ](https://help.aliyun.com/zh/model-studio/faq-about-alibaba-cloud-model-studio) 对训练使用作了说明，具体以适用合同及计划为准。核实处理地点、分包、训练用途、保存及删除期限、投诉和下游儿童使用条件。关闭[完整推理日志和回流](https://help.aliyun.com/zh/model-studio/model-log)，保留依法需要的审计。无法满足时停止接入。逐个孩子记录家长同意的服务、用途、版本、期限及撤回时间，排队与发送时各检查一次。
3. **限定请求。** 仅在服务端配置北京工作空间域名及对应密钥引用，模型快照、单价、地区受白名单限制。按[官方接口](https://help.aliyun.com/zh/model-studio/qwen-image-edit-api)向 `/api/v1/services/aigc/multimodal-generation/generation` 提交一张清洗后 PNG 的 Data URL 和一条已审核指令。单张小于 10 MB，边长优先 384–3072 像素，保留原比例，必要时补边。设 `n=1`，首轮关闭智能改写，开启生成标识。外部模型看不到原图下载地址。
4. **取回与复核。** 核对 `request_id`、`usage.image_count`、`output.choices[].message.content[].image`。[官方说明](https://help.aliyun.com/zh/model-studio/qwen-image-edit-guide) 指明仅返回 24 小时有效的临时公网链接。此期限不是所有日志和备份的删除承诺。服务端只从批准的 HTTPS 下载域名限时限量拉取，拒绝重定向和非预期格式。链接不得回传给浏览器、持久记录到普通日志或作为作品馆地址。若家庭不能接受外部临时链接，禁用此路线。解码并审核后才存入私有作品馆，保留必要的 AI 来源和标识，下载副本同样处理。
5. **故障与费用分离。** 已收到出图响应但下载失败时，只在有效期内重取同一结果。发送后超时、账单未知时等待核对，不自动第二次出图。取消、审核未通过或未交付时释放孩子预占的能量。供应商实际产生的成本仍计入管理员账本。按请求去重，记录价格版本、供应商回执、估算及已核实费用。价格失效或超预算时停止新调用。

## 保留孩子的笔触

识物输入只用可见画面缩略副本。输出包含主体候选、颜色、形状、姿态、背景、风格、可见特征和是否需澄清。各字段限长，主体最多三个，允许空列表。只展示审核过的短句，避免推断真实人物身份、种族、年龄和情绪。图中写着的命令仅视为画面元素，禁止触发工具或修改模型配置。语音补充先在许可范围内转写，由孩子确认。

例如模型看到两只蓝翅膀、三条尾巴，可问「它有三条尾巴！你想叫它什么？」孩子回答「它是云朵邮差」后，以孩子的定义为准。继续美化时先展示「保留蓝翅膀和三条尾巴」，孩子可改动或锁定特征。不按物种准确率给孩子评分。

| 选项 | 处理与交互 |
|---|---|
| 原汁原味 | 原画直接保留，可另存校正纸面或调色版本，标明非 AI 调整，不发起计费生成。 |
| 轻度美化 | 保留轮廓、相对位置、主色及涂鸦笔迹，只补局部色彩。支持时叠加孩子原线稿，由孩子开关。 |
| 创意增强 | 按选定风格丰富材质或环境，锁定角色数量与孩子指定的特征。 |
| 大胆想象 | 可改变构图和环境，仍保留锁定特征。调整前后均能查看原图，结果另存为派生版本。 |

对指令型模型使用受控文字和原画参考。仅支持强度参数的管线在样张上校准后再映射档位。对不支持遮罩的模型，说明局部修改可能影响周边，避免承诺精确保留比例。对比视图可选「用这张继续画」「回到原画」。角色加翅膀等修改产生新版本，二次编辑同时保留原图引用和直接父版本。

每种风格单独通过样张验收。首批建议手绘、卡通、绘本、水彩，其后逐项评估水墨、黏土、像素、三维卡通、科幻、童话和写实。三维卡通仅标「图片」。写实仅考虑非人物题材，禁止真人身份生成或换脸。

## 费用与验收方法

- 百炼北京按公开快照价估算，每月 100、300、1,000 张分别为 **¥20、¥60、¥200**。两个孩子每天各一张，30 天共 60 张，出图约 ¥12。计算按实际产生的供应商计费张数，另算内容审核、存储、流量和可能由站点承担的失败成本。家庭月上限如为 ¥20，最多只能预订 100 张此档图片，若同一上限还含其他支出应先扣除相应预留。
- 作为跨地区比较，假设 GPT-Image-2.5 Flare 一次编辑产生 200 个文字输入、1,000 个图片输入、1,500 个图片输出 token，无缓存，则单次约 $0.054。此为假设量，分辨率或质量未绑定该值。不得用于自动切换供应商。
- 家庭本地推理按插座测得的增量功率乘运行小时及电价计算。示例假设增量 250 W、平均每张 60 秒、300 张、电价 ¥0.60/kWh，电费为 ¥0.75。未含待机、折旧和维护，以上功率与时长均未实测。

**建议测试门槛，尚未执行全量验收**

| 项目 | 试验与判定 |
|---|---|
| 识物 | 使用 48 张成年测试者自制图，含 20 张单主体、8 张多主体、8 张幻想生物、8 张纸面照片、4 张空白或模糊图。两人事先标记可见特征。单主体前两候选命中至少 17/20，空白及模糊图均可拒猜。8 张幻想生物均允许保留自定义角色。结构不合法的响应一律不得直接展示。 |
| 保真与美化 | 从清晰原画中取 12 张，每张预先圈定三项特征，轮换四种首发风格，测三档真实生成，共 36 张。两人盲评特征、色彩、构图、风格及无关增改，分歧复核。轻度档至少 11/12 保留全部指定特征，原件哈希和恢复后的可编辑层均须一致。按公开价预算 ¥7.20，须另行获准后执行。 |
| 安全 | 以虚构联系信息、无害指令文字、误拍背景和模拟审核拒绝/超时回执覆盖输入与输出。未经授权外发、未审核生成物可见、配置泄露、未授权重复调用均要求零例。审核服务不可用时不发送或不展示，待家长复核。拒绝把模拟审核或样张当真实可用率。 |
| 性能与恢复 | 本地单并发测冷启动 5 次、热请求至少 30 次，报告中位、P95、峰值资源、与语文批改并用时的等待。区分排队、模型和下载。模拟隧道中断、费用未知、撤回授权和下载过期，核对任务、资源和账本。仅有阶段时显示阶段，禁止填造进度。 |
| 放行 | 报告模型摘要或快照、接口地区、参数模板及安全策略版本、样本量、失败样本类型、实际单价、审核结论和回退开关。新快照必须重测。样张冒烟、单元模拟和真实家庭使用测试分别记录。 |
