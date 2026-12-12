# 家庭版第一阶段实施记录

2026-12-12 · 首版独立测试库 · 代码基线 `1282f47` · [后续实机验收](GPU_ACCEPTANCE.md)

[学生和家长手册](GUIDE.md) · [模型与工作进程](AI_OPERATIONS.md) · [总体方案](README.md) · [六个跨期验收案例](VALIDATION.md)

## 可以试用什么

在现有家庭版中打开第七个游戏入口，绘制或导入一幅画，保存分层原稿，交给家庭电脑识别，选择配色、比较和采纳，最后从「我的档案」找到原画与衍生图。无需为画室再注册。积分、经验、入园条件和使用时长沿用家庭服务。乐园原六项游戏、单机练习和托管练习默认保持原有范围。

| 部分 | 代码与行为 |
| --- | --- |
| 画室 | [绘画引擎](../../dist/client/magic-board.js)和[画室页面](../../dist/client/magic-studio.js)由乐园按需载入，七种创作模式、六种笔、擦除、填色、吸色、图形和图章、可调整图层和画布控制。触控支持双指缩放移动和笔优先。历史内存有上限 |
| 照片 | 本地校验图片、四角定位、透视校正、减影和增强线条。原始相机文件不单独上传。服务器接收分层 PNG，重新解码并合成，生成缩略图。每幅最多 6 层，每层最多 12 MiB，保存请求含编码在内最多 36 MiB |
| 弱网与并发 | 画笔提交后短延迟写入 AES-GCM 加密的 IndexedDB，约 15 秒合并同步草稿。按学生取回密钥，页面会话只记作品和副本标识。写入含请求号及已有作品的 revision。请求回执与版本一起提交，重连先取回回执，其他设备改过则让孩子另存副本。浏览器强制终止时最后尚未落盘的动作仍可能丢失 |
| 识物和配色 | [本地模型适配](../../magic_providers.py)限制结构和返回词表。[任务执行器](../../magic_tasks.py)在 SQLite 中管理真实任务状态、授权版本、请求去重、按次预留、租约、超时重试、取消和审核。学生通过魔法消息查看最近任务。进程关闭后任务持久保留，重启才继续执行 |
| 成长与隐私 | [家长设置与成长规则](../../magic_policy.py)按账号归属，不因升年级丢失作品。已有家长身份还需分项监护授权。游戏计时按原规则合并，服务端复核权限。有效作品按可见笔迹和画面差异指纹判断，每日奖励领取与家庭流水在同一事务完成。生成请求、草稿、纯导入和重复作品不发分 |
| 管理 | [管理端](../../dist/client/admin-magic.js)按授权展示学生开关、能量、任务分类统计、空间、费用、作品和审核。当前只支持固定本地模型协议，不接受浏览器提交密钥、模型地址或任意生成指令 |

## 实际接口和增量迁移

[HTTP 入口](../../magic_api.py)嵌入 [lan.py](../../lan.py)。GET 查询和 POST JSON 都要求有效的家庭账号会话，POST 延用同源检查。学生的 `owner` 必须匹配当前账号。家长使用独立管理会话。资源经过权限检查返回，家庭目录不得作为静态站点目录提供。下表是已实现的契约，后期方案中的其他接口尚未开放。

| 路径前缀 | 读 | 写 |
| --- | --- | --- |
| `/api/magic/` | `summary`、`notice`（当前学生未读数）、`recovery`、`works` 的 list / detail / version / receipt、`asset` 的 image / thumb / bundle、`tasks` 的 list / detail、`result` | `session` 的 open / pulse / stop，`works` 的 save / rename / favorite / copy / adopt / delete，`tasks` 的 submit / cancel / retry / seen / discard |
| `/api/admin/magic/` | `students` 返回已授权对象，`settings` 返回策略和用量，`works`、`asset`、`review`、`preview` 分别按权限读取 | `settings` 要求最新 revision，`review` 提交任务号和布尔审核结果 |

启动入口执行可重复的迁移函数。未设置 `MATHATLAS_MAGIC` 时不运行画室迁移。`1` 启用，`archive` 仅保留查看、取回、删除作品以及取消任务和已读操作。现有学习数据表无需改名、删列或重建。首次启用按以下顺序增加实体。

1. [策略迁移](../../magic_policy.py)增加 `magic_guardians`、`magic_policy`、`magic_recovery`、`magic_sessions`、`magic_originals`、`magic_stamps`、`magic_badges`、`magic_claims`。奖励关联已有 `family_ledger`，保留必要去重和账务凭据。
2. [作品迁移](../../magic_works.py)增加 `magic_work_schema`、`magic_works`、`magic_work_versions`、`magic_assets`、`magic_version_assets`、`magic_work_requests`。作品索引保存标题、模式、收藏和来源版本。图层、合成图与缩略图以账号内摘要去重，文件使用随机名称。数据库同级 `<数据库文件名>.magic/objects` 为私有资产目录。每人 512 MiB，家庭 2 GiB，另留临时文件、库、日志和备份空间。
3. [任务迁移](../../magic_tasks.py)增加 `magic_tasks`、`magic_task_requests`、`magic_task_usage`、`magic_task_calls` 和 `magic_task_trash`。未采纳结果在同级私有目录的 `tasks` 下，计入用量。调用记录与作品可见数据分开，删除无引用文件和过期临时文件的工作由清理流程完成。任务进程需要持续运行。对外不开放私有目录。

## 试用、停止和回退

1. 先按[运行说明](AI_OPERATIONS.md)在独立目录启动。采用家庭服务的 Python 环境和 Pillow。只在家庭主机初始化库之后启动一个队列进程。没有 Ollama 时保持识物和美化关闭，画画和作品馆仍可用。
2. 家庭服务、执行器和主机授权工具必须指向同一文件。首次开启绘画后先保持奖励关闭，验证计时、两个学生的隔离和家长撤权，再用测试账号核对账本。不要将数据库或媒体放在 `dist/client`，不要让两台机器共享挂载写库。
3. 暂停时停止执行器并以 `MATHATLAS_MAGIC=archive` 重启兼容主机，核对导出和删除。直接移除开关将隐藏全部画室入口，不是取回作品的操作。回退仍保留新表、授权、媒体和已入账流水。不要拿旧快照覆盖当前家庭库。
4. 联合备份前停止家庭服务和执行器。使用全新私有目录，执行 `python magic_backup.py backup SOURCE_DB NEW_DIR --stopped`，再执行 `python magic_backup.py verify NEW_DIR`。备份校验 SQLite 完整性、外键和引用文件的大小及 SHA-256。`--stopped` 是操作者对停机的确认，不会代替停机。现有非画室媒体与主机配置仍须另行备份。
5. 演练恢复时把库文件及同名附加 `.magic` 的完整子目录一起复制到新私有目录，先以 archive 启动并核对各账户作品、旧版图层、预览和下载，再决定是否恢复写入。备份含儿童作品和账号信息，限主机管理者保管，不可进 Git。

## 已执行的验证

以下均使用测试账号、临时数据库、合成图或原有测试夹具。没有使用正式儿童作品。

| 检查 | 结论 |
| --- | --- |
| `python -B -m unittest discover -q` | **489 项全部通过**。首轮 Windows 有两次测试结束时临时库仍被请求线程占用。独立重跑相关模块和画室共 48 项通过。测试主机改为先等待处理线程结束再清理数据库，增加 7 项画室 HTTP 验证后全量复跑通过 |
| `node --test` 全部 `test_*.cjs`，设置 `IMO_WALLET_BROWSER=chrome` 并提供 Node Playwright | 101 项通过，无跳过。包括原托管换星流程与新增画板几何、文件校验 |
| [画板组件](../../tools/check_magic_board.py) | Chrome 158、Edge 158、WebKit 27.2 通过，七种模式，33 次编辑，笔刷、撤销、图层、导入、合成触控与笔事件 |
| [学生流程](../../tools/check_magic_ui.py) | 三个浏览器引擎配置均通过。临时家庭库登录，完成手绘、本机恢复、主机提交成功但客户端丢失响应、刷新、任务追踪、对照、采纳、收藏、ZIP 和从档案继续画。断网用丢弃真实写入回执模拟。AI 使用隔离协议夹具 |
| [后台流程](../../tools/check_magic_admin.py) | Chrome 通过。开关、配置、额度、审核、预览与下载、撤权、归档。重绘结果是接口夹具 |
| [真实模型单例](AI_OPERATIONS.md) | 本机 Qwen3-VL 识出合成小屋，配色和输出审核通过，结果可采纳。识物及配色两个执行进程各约 10.85 秒和 5.15 秒，服务商计费 0 元。单样本不代表总体效果 |
| 原有功能 | `tools/check_park_ui.py`、`check_navigation.py`、`check_math_center.py`、`check_english_ui.py`、`check_family_ui.py` 通过。首次并行检查有页面超时，按原时限串行复跑通过 |

## 尚未验收

**只提供隔离试用，暂不在正式站开启。** AI 配色由视觉模型选择配色方案，再由本地程序调整像素。新增的[本地扩散适配器](GPU_TRIAL.md)使用独立进程、固定权重和真实生成管线。未开通付费服务，未外发儿童数据。AUTOMATIC1111 路径未作实机验证。

上线前仍需双人独立盲评与合规审查、真实 iPad / Apple Pencil 与 Android 拍照及弱网测试、真实云端代理容量和恢复演练。详见[最新实机验收](GPU_ACCEPTANCE.md)、[家庭与账务测试](HOUSEHOLD_QA.md)、[平板测试](TABLET_QA.md)。跨期六个验收故事按[验收计划](VALIDATION.md)逐期执行。
