# 测试与验收记录

## 2026-12-02 至 12-03 奥数练习验收

### 版本与结果

| 验证范围 | 实测结果 |
| --- | --- |
| 仓库完整版本 · 12 月 3 日上线前 | Windows 本地 Python 300 项、Node 80 项全部通过，跳过 0 项。106 个 Python 文件编译通过，81 个 JS/CJS 文件语法检查通过。视频用例启用了 FFmpeg 和 FFprobe。 |
| 家庭版 · 临时 SQLite | Chrome 158 与 WebKit 27.2 通过奥数端到端测试。六个页面在 360 × 780、768 × 1024、1024 × 768、1366 × 900 视口均无水平溢出。另用 18 个旧版会话核对学生报告与家长学习概况，完成数、首答正确率、用时和积分一致。 |
| 单机版与资源 | Edge 158 完成一份 25 题试卷，刷新后成绩与积分一致。全库 1,360 个题号唯一，引用的 1,507 个图片及原卷文件均存在。 |
| 云端家庭版 · 发布前 | 使用云端程序和独立测试库，在 Chrome 与 WebKit 验证奥数、英语和导航。服务端通过 5 项原题校验与并发交卷测试。 |
| 正式站 · 12 月 3 日切换后 | 发布 19 个文件，资源版本为 `20261203-math1`。61 张表的行数与内容摘要和停服快照一致，SQLite 完整性、外键检查通过。公网核对登录入口、接口访问限制和 18 个脚本及样式的校验值，其中包含 3 个已有英语脚本。 |

正式站的基础题库、判题与钱包使用该站已有版本。上表的 380 项测试对应完整仓库。托管 Worker 的验证使用本地 SQLite 模拟 D1 事务。浏览器视口测试覆盖布局和交互，实机触控、弱网长会话与 AI 解题质量仍需单独验证。[奥数开发指南](OLYMPIAD.md) · [云端发布说明](CLOUD_DEPLOYMENT.md)

### 验收用例与判定

| 验收点 | 测试入口 | 关键断言 |
| --- | --- | --- |
| 入口与每日练习 | [导航](../tools/check_navigation.py)、[奥数流程](../tools/check_math_center.py) | 主导航与内部入口可达。昨天的旧题单可补做，刷新恢复位置。缩减今日题量保留已答题和已填草稿。 |
| 专项与原题 | [选题](../test_math_selection.cjs)、[奥数流程](../tools/check_math_center.py) | 多知识点覆盖、难度、未做优先、错题开关和组合筛选生效。整卷区分可判题与自查题，交卷后可看成绩和解析，限时挑战到时交卷。 |
| 判题与奖励 | [服务端校验](../test_progress_validation.py)、[复习计奖](../test_foundation.cjs)、[奥数流程](../tools/check_math_center.py) | 全角分数、小数和百分数按值判题，分母为零判错。验证分数显示、题图放大、到期重试及同题同日计奖上限。 |
| 错题与报告 | [统计](../test_math_analysis.cjs) | 首答和完成可跨日。按题号合并错题，按 1、3、7 天间隔通过三轮后掌握，再错重排。未答完或空白卷不计完整交卷荣誉。 |
| 恢复与隔离 | [本地存储](../test_math_storage.cjs)、[奥数流程](../tools/check_math_center.py) | 离线双击只记一次，联网后换浏览器上下文可续练。另一账号的会话、收藏和错因独立。旧作答原值、时间戳与数据库完整性可核对。 |
| 并发与重试 | [家庭服务端](../test_progress_validation.py)、[托管 Worker](../test_hosted_worker.cjs) | 非法批次整体拒绝。双设备同时交卷只接收一份，重传、晚到答案与草稿不能补填空题或重复计奖。 |

### 本地复测

在仓库根目录使用 README 中的 Python、Node 和 Playwright 环境。Chrome 需已安装，WebKit 可通过 `python -m playwright install webkit` 安装。以下业务测试属于全量测试的子集，12 月 3 日复跑通过 Python 7 项、Node 23 项。奥数浏览器脚本自行启动回环服务、创建临时库和两名学生，结束后清理。

~~~powershell
python -m unittest test_progress_validation
node --test test_math_analysis.cjs test_math_selection.cjs test_math_storage.cjs test_foundation.cjs test_hosted_worker.cjs
python tools/check_math_center.py
python tools/check_math_center.py --channel webkit
python tools/check_navigation.py
~~~

奥数脚本通过时输出 `Math learning, sync, exam and account checks passed` 和浏览器版本。需要留图时追加 `--snapshots <输出目录>`。全量回归按根目录 README 执行，将 `ffmpeg` 和 `ffprobe` 所在目录加入测试进程的 PATH，核对失败数和跳过数。[全量命令](../README.md#开发与验收) · [性能测量](PERFORMANCE_REPORT.md)

## 2026-11-30 家庭版历史验收

日期为 2026-11-30。测试使用 Windows 上的 Python 3.14.0、Node 24.14.0，以及 Playwright 驱动的本机 Chrome。所有写入落在测试临时目录、内存 SQLite 或一次性浏览器上下文；测试未连接实际家庭账号、主机默认数据库或生产站点。

### 修改前的参照

先检查测试中的 `TemporaryDirectory`、内存库和模型替身，再从当时的完整工作树快照执行。Python 发现并通过 90 个测试，Node 的 5 个测试文件通过 22 个测试。浏览器基线使用 240 条合成作答、真实静态题库，成功完成首页、基础练习、返回首页、进入游戏乐园和纸翼起飞。详情见 [实测方法与数据](PERFORMANCE_REPORT.md)。

### 自动化覆盖

| 检查 | 结果 |
| --- | --- |
| Python 全量发现 | 117 个测试通过，54.933 秒 |
| Node 全量发现 | 7 个测试文件、26 个测试通过，2.447 秒 |
| Python 编译和 JS 语法 | `compileall` 通过，客户端与托管入口的 `node --check` 全部通过 |
| 学生前端 | `tools/check_navigation.py` 在 Windows Chrome 158.0.8127.38 和 Playwright WebKit 27.2 通过，包含移动端全部功能、深浅主题、减弱动画、历史返回、游戏按需加载、断网后重新导航 |
| 家长与学生端到端 | `tools/check_family_ui.py` 在 Windows Chrome 158.0.8127.38 和 Playwright WebKit 27.2 通过 |

| 路径 | 检查内容 |
| --- | --- |
| 旧有练习与模型 | 不同年级基础题可解析、同科额度、到期复习补发、手写笔迹、朗读停顿、讲解用量、作业照片去重与每日配额、口语记奖。模型测试使用可控返回值。 |
| 旧有游戏 | 收费和重试、多人房间、远征行动与配合、摩天之城存档和景观、纸翼轨迹复算、键鼠输入效果及音频/美术回归。 |
| 新家庭业务 | 14 个专项用例覆盖学生与管理员权限、积分规则、任务审批/撤销、跨日审核、并发双击和双设备兑换、数据库锁超时重试、经验/等级阈值、归档与流水、重复初始化、在线备份恢复与规划草案确认。 |
| 健康娱乐 | 家长每人设置、多设备时段去重、午夜拆分、计时中断、新局上限和旧局结算、浏览大厅不计入游戏时长、历史成绩匿名显示。 |
| 家长汇总查询 | 8 名跨年级学生、1 名零作答学生、1 名管理员的夹具。逐人逐年算法与批量汇总输出逐字段相同，SELECT 数从 434 降至 5。`python -m unittest test_admin_overview` 通过。 |
| 托管同步契约 | `node --test test_hosted_worker.cjs` 使用 Node 本地 SQLite、D1 事务适配器和实际静态题库，3 个用例通过。覆盖原题重判、基础题旧键、非法批次/权限拒绝、确定性贴图兑换与重试。未连接生产 D1。 |
| 练习同步防御 | 原题分数/百分数/多答案复核，旧版基础题行名、输入类型与日期，错误批次整体拒绝、同一作答重传仍保留首次记录。 |
| 单机服务 | `/api/report` 接受 JSON 对象，执行字节/题量/范围校验。单独用常规解释器和 `python -O` 运行，4 个防御回归在两种配置均通过。 |
| 浏览器页面与帧率 | 桌面、平板、手机尺寸正常打开首页并加载游戏，三个视口完成基线/修改后测量。实际纸翼 Canvas 渲染和首页横向宽度均有采样。 |

在一次性家庭浏览器会话中，家长从管理页分配任务，学生填写备注并打卡，家长审核。之后学生申请兑换，家长兑现，前后台对账一致。`tools/check_family_ui.py` 使用真实登录流程，检查了 1366、768、390、320 像素宽度，页面水平溢出均为零。期间修改积分档位，已分配任务仍按原价结算。人为中断一次家庭记录请求后，通过页面「重试」恢复。

规划功能另以虚构的三年级学生、积木兴趣和已有乘法作业实际调用本地 Ollama 的 `qwen3-vl:4b-instruct`。该次用了 16.51 秒，模型调用记录为成功，耗时 16,500 ms。生成的草案包含用积木排列核对乘法算式、10 分钟、当天和家长审核条件。数据库中草案阶段的分配数为 0，家长确认后为 1。这是单次功能验收，不能推断所有年级的教学质量或响应时间。

健康娱乐另以 `tools/check_park_ui.py` 在 Chrome 与 WebKit 验证了三种视口、筛选、音量和纸翼同标签页刷新恢复到服务端结算。家长实测将每日时长设置为 12 分钟并刷新，学生大厅显示同一额度。

在家庭版的深色主题下检查成长中心、基础、每日、题库、报告、奖励、档案、专项、错题、口语、游戏和徽章。对可见文本及其实体背景做对比度抽查后，调整了题卷链接、计时、统计小字及贴图背景。此项抽查未包含 Canvas、渐变插画及禁用控件，也未进行无障碍认证。

### 复现命令

在 Git 根目录执行。原生前端直接使用维护的 HTML、CSS 和 JS，构建检查对应 Python 编译、JS 语法、真实 HTTP 入口与浏览器运行。

~~~powershell
python -m compileall -q .
python -m unittest discover -q
python -O -m unittest -q test_progress_validation
$tests = @(Get-ChildItem -Filter test_*.cjs | ForEach-Object FullName)
node --test @tests
Get-ChildItem -LiteralPath dist/client,dist/server -File -Filter *.js | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE) { throw $_.Name } }
python tools/check_navigation.py
python tools/check_family_ui.py
python tools/check_park_ui.py
# 已安装 Playwright WebKit 时也可为以上三个 UI 脚本追加 --channel webkit
python tools/measure_studio.py --channel chrome --runs 3
~~~

### 覆盖边界

Windows 上的 Chrome 与 WebKit 视口和触控模拟覆盖布局与浏览器交互。物理 iPhone、iPad、Android、macOS Safari、移动系统安装弹窗、真实家庭跨 Wi-Fi 弱网、麦克风授权、Windows 离线语音以及外部云端托管部署仍需在对应设备或环境内验证。没有采集真实儿童成就、成绩、截图或行为数据。
