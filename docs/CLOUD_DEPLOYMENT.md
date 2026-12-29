# 云端网站与家庭 Ollama

## 2026 年 12 月 29 日 · 地铁接驳与改乘

家庭站 `/#metro` 版本 `20261229-walk1` 更新四个后端模块和四个地图界面文件，兼容旧团体票。步行和改乘随正常游戏进度保存，无需改表或批量改写存档。[验收记录](games/metro-city-tests.md)

发布目录为 `/opt/mathatlas/releases/metro-walk-20261229-01`，保留文件清单、程序备份和数据快照。在该目录运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对当前版本。确认仍是本版且游戏及后台任务空闲后，将 `verify` 换成 `rollback` 可重新备份并恢复上一版八个程序文件，保留最新用户数据。旧程序不展示步行进度和改乘人数。

## 2026 年 12 月 29 日 · 大学城混合学区

家庭站 `/#metro` 版本 `20261229-school2` 只更新 `metro_life.py`，将“大学城”识别为同时服务多个学段的街区。前端与语音沿用 `20261229-school1`。在 `/opt/mathatlas/releases/metro-school-20261229-02` 运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 可核验当前程序。确认仍为本版且无进行中的游戏和后台任务后，将 `verify` 替换为 `rollback` 可备份并恢复上一版程序，保留最新数据。若要撤回整项学段功能，须先完成此次回退，再执行下方上一版的回退流程。

## 2026 年 12 月 29 日 · 地铁大亨上下学行程

家庭站 `/#metro` 版本 `20261229-school1` 发布 2 个后端模块、8 个前端模块和 `school-zh.mp3`。学段和上下学台词从已有客票推导，不批量更新存档、数据库或奖励规则。[验收记录](games/metro-city-tests.md)

发布目录 `/opt/mathatlas/releases/metro-school-20261229-01` 保存新旧文件、备份、清单和提交记录。进入目录后运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验程序与资源。确认仍为此版且游戏及后台任务空闲后，把 `verify` 换成 `rollback` 可停服备份、恢复 9 个旧文件并撤下新增的 `students.js` 和 `school-zh.mp3`，保留最新数据。

## 2026 年 12 月 28 日 · 地铁大亨乘客身份语音

家庭站 `/#metro` 版本 `20261228-roles1` 发布 4 个后端模块、5 个前端模块及 `roles-zh.mp3`，原版通用对白继续使用。新增候车、车内和到站身份提示，不改存档格式、数据库或奖励规则。[验收记录](games/metro-city-tests.md)

发布目录 `/opt/mathatlas/releases/metro-roles-20261228-01` 保存文件清单、程序备份、数据快照和提交记录。在目录内运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验资源、接口和地铁测试。确认仍为本版且游戏、后台任务空闲后，将 `verify` 替换为 `rollback` 可停服备份、恢复 9 个原文件并撤下新增的 `dist/client/metro/roles-zh.mp3`，保留最新用户数据。

## 2026 年 12 月 28 日 · 地铁大亨乘客与街区

家庭站 `/#metro` 版本 `20261228-life1` 更新 4 个模拟模块和 6 个前端文件。新增客票身份和街区观察字段，原档在正常续玩时开始记录，无需批量改档或数据库变更。候选和发布核验均通过只读连接取出既有存档，仅在内存中模拟续玩。[验收记录](games/metro-city-tests.md)

发布目录 `/opt/mathatlas/releases/metro-life-20261228-01` 保存新旧文件、清单、备份和提交记录。在该目录用 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验资源、接口和地铁测试。确认仍为该版本且游戏与后台任务空闲后，将 `verify` 换成 `rollback` 可停服备份、恢复 8 个原文件并撤下新增的 `metro_life.py` 和 `dist/client/metro/life.js`。保留最新用户数据，旧程序会忽略新增字段。

## 2026 年 12 月 27 日 · 地铁大亨语音气泡

家庭站 `/#metro` 版本 `20261227-bubbles1` 更新地铁地图、声音、3D 场景、样式及客运事件，在车站和列车旁同步显示正在播放的对白。时钟响应中换乘、到站事件末尾追加站点编号，旧客户端可忽略该字段，无存档迁移。[验收记录](games/metro-city-tests.md)

发布目录 `/opt/mathatlas/releases/metro-bubbles-20261227-01` 保存新旧文件、清单、备份和提交记录。在该目录运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验程序、资源、接口和地铁测试。确认仍为此版且游戏与后台任务空闲后，将 `verify` 替换为 `rollback` 可停服备份、恢复 7 份原文件、撤下 `bubbles.js` 并重启服务，保留最新数据。

## 2026 年 12 月 26 日 · 地铁大亨按运营场景播放乘客语音

家庭站 `/#metro` 版本 `20261226-journeys1` 更新地铁的 3 个后端模块、3 个脚本及新增的 `journeys-zh.mp3`。换乘与到站事件只随当次请求返回，无存档迁移。进入「更多 → 声音设置」选择运营场景试听。[验收记录](games/metro-city-tests.md)

发布目录 `/opt/mathatlas/releases/metro-journeys-20261226-01` 保存差异、清单、旧程序、备份和提交记录。在该目录运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 验证程序、资源、接口与地铁测试。回退时确认仍为此版，等游戏与后台任务空闲，将 `verify` 换成 `rollback`。脚本停服备份、恢复 6 份原文件、撤下新录音、重启并核验，保留最新数据。旧版乘客录音仍可用。

## 2026 年 12 月 26 日 · 地铁大亨乘客台词与旧档地名

家庭站 `/#metro` 版本 `20261226-passengers1` 更新 3 个后端模块和 5 份前端资源。打开旧名城时按新地名表显示，不批量写入存档。进入「更多 → 声音设置」试听「满意」或「不满」。[验收记录](games/metro-city-tests.md)

发布目录 `/opt/mathatlas/releases/metro-passengers-20261226-01` 保存文件清单、差异、备份、快照与提交记录。进入该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核查线上文件、入口、接口及地铁测试。回退前确认仍为本版并等待游戏及后台任务空闲，将 `verify` 换为 `rollback`。脚本停服备份，恢复 6 份原文件、撤下新增的乘客索引和录音，再启动并核验服务。保留最新数据库和作品。

## 2026 年 12 月 26 日 · 地铁大亨站台声音

家庭站 `/#metro` 版本 `20261226-voice1` 新增 `metro/reactions-zh.mp3`，更新地铁的 `score.js`、`audio.js` 和 `main.js`。刷新后进入「更多 → 声音设置」试听「不满」及「地铁环境」。[验收记录](games/metro-city-tests.md)

静态发布目录 `/opt/mathatlas/releases/metro-voice-20261226-01` 保存候选文件、旧文件、差异、清单与对应提交。进入该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核查 HTTPS 入口、四份资源及接口鉴权。如需回退，确认这四份文件仍为本版后将 `verify` 换为 `rollback`，恢复三个脚本并撤下新增录音。无需重启服务或恢复数据库。

## 2026 年 12 月 26 日 · 地铁大亨名城地图

家庭版 `/#metro` 的 `20261226-atlas1` 新增 `metro_atlas.json`，更新地铁的五个 Python 模块和四个前端脚本。新开的名城规划和城市经营使用第二版地图，旧档沿用开局时的地形。刷新即可使用新版查找与命名功能。无迁表、存档批量改写、权限或积分调整。[地名与资料许可](games/metro-places.md) · [验收](games/metro-city-tests.md)

发布目录 `/opt/mathatlas/releases/metro-atlas-20261226-02` 保存候选文件、原程序、版本差异、清单、提交对应关系及停服后校验的家庭库与画室备份。进入目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对服务、HTTPS 入口、资源、受保护接口和临时库测试。如需撤回，先确认仍运行本版本且没有活跃游戏与绘图任务，再将 `verify` 换成 `rollback`。脚本重新备份后恢复原有九个程序文件并撤下地图数据，保留最新家庭库。回退期间暂停扩建第二版地图，以免旧程序按第一版地形扩张。

## 2026 年 12 月 24 日 · Jingle Bells 分区配乐

家庭站 `20261224-3` 使用 [《Songs of Service》1918 年版第 139 首](https://hymnary.org/hymn/SoS1918/139)的公版乐谱（J. Pierpont 作曲，Henry S. Sawyer 编配）。登录页、家长后台和学生端默认循环播放 A 版八音盒（40 秒），进入游戏乐园后同一播放器切到 C 版拨弦（30 秒）。乐园内换场景不重新起播。静音偏好、朗读与游戏配乐避让、北京时间 2027 年 1 月 1 日零点自动结束的规则不变。

运行 `python tools/check_christmas.py` 和 `python tools/check_christmas.py --channel webkit` 验证两首曲目的切换、时长、静音和到期清理。发布目录 `/opt/mathatlas/releases/jingle-bells-20261224-03` 保存原文件、候选文件、清单和对应提交。在该目录运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对部署。确认仍运行本版后，可将 `verify` 换为 `rollback` 恢复原三个入口、脚本和配乐并撤下新增音频。静态发布无需重启服务或恢复数据库。

## 2026 年 12 月 24 日 · 乐园圣诞场景与背景音乐

家庭站 `20261224-2` 为乐园大厅与各游戏场景加入节日装饰。画板装饰不写入作品，游戏碰撞、得分和存档不变。登录页、学生端和后台使用 Sound 生成的原创器乐，经剪辑、交叉淡化及调低音量后循环播放 40 秒乐段。浏览器限制自动播放时，首次点击或按键后开始。点 ♫ 可切换播放偏好，选择保存在当前浏览器。切到后台、语文、英语、带朗读的练习或自带配乐的游戏时暂停。北京时间 2027 年 1 月 1 日 00:00，音乐和装扮一起结束。

在临时库运行 `python tools/check_christmas.py` 检查播放、静音记忆、切页、深色模式与跨年清理。使用 `--channel webkit` 复测 WebKit。乐园与伙伴群岛验收沿用家庭版服务的请求队列，避免并行加载资源时连接被拒。

目录 `/opt/mathatlas/releases/christmas-park-20261224-02` 保存原文件、候选文件、清单、入口差异与对应提交。在该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验站点。确认仍在运行本版后，可将 `verify` 换为 `rollback` 恢复三个入口及原版节日脚本与样式，撤下四幅新插画和音乐。本次为静态发布，无需重启或还原数据。

## 2026 年 12 月 24 日 · 圣诞装扮

家庭站版本 `20261224-1` 在登录页、学生端和家长后台加载节日样式。已打开的页面刷新后生效。装扮按设备时钟换算到北京时间，于 2027 年 1 月 1 日 00:00 自动撤下，后台挂起的页面在恢复时复核。打印不加载装扮，开启「减少动效」时雪景保持静止。运行 `python tools/check_christmas.py` 可在临时家庭库检查三种屏宽、动效、打印与跨年切换，增加 `--channel webkit` 可复测 WebKit。

本次只在正式站原有三个 HTML 入口加入脚本，新增六个静态资源，保留站点题库和模块加载方式。发布目录 `/opt/mathatlas/releases/christmas-20261224-01` 保存原入口、候选版、变更清单及对应 Git 提交。在该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对文件、HTTPS 入口、资源和接口访问限制。仅当仍运行该版时，将 `verify` 换成 `rollback` 可恢复三个原入口并撤下新增资源。无需重启服务或恢复数据库。

## 2026 年 12 月 20 日 · 地铁大亨多级研发

家庭站 `/#metro` 版本 `20261220-tiers1` 增加 8 项技术，28 项均可升到 3 级。新增 `metro_research.py`，更新地铁服务、模拟、城市、路网、操作和七个地铁前端文件。已打开的页面刷新后生效。旧档已学技术视为 1 级，首次升级后按城市存储等级。无批量存档改写、迁表或学习积分变更。[玩法](games/metro-city.md#技术研发) · [验收](games/metro-city-tests.md)

发布目录 `/opt/mathatlas/releases/metro-tiers-20261220-01` 保存 `git-commit`、`git-files.json`、`manifest.json`、`site-change.diff`、候选程序、原文件和停服后的数据库与画室联合快照。在该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对服务、资源摘要、接口访问限制、隔离库测试和主库完整性。如需回退，先确认本版仍在线，再将 `verify` 换成 `rollback`。程序检查空闲并再次备份，恢复原有 12 个文件、撤下新模块，保留最新数据。上版只识别前 20 项技术的 1 级规则。

## 2026 年 12 月 20 日 · 地铁大亨技术研发

家庭版 `/#metro` 版本 `20261220-lab1` 更新 `metro.py`、`metro_city.py`、`metro_network.py`、`metro_ops.py`、地铁入口和样式，新增 `dist/client/metro/research.js`。刷新页面即可查看四类研发路线和城市建议。旧档保留技术编号，换乘优先上车和新建站台加成随模拟生效，不迁表、不批量改写城市，不调整学习积分。[研发操作](games/metro-city.md#技术研发) · [验收记录](games/metro-city-tests.md)

发布目录 `/opt/mathatlas/releases/metro-lab-20261220-01` 保存 `git-commit`、`git-files.json`、`manifest.json`、`site-change.diff`、候选文件、原程序和停服后的数据库与画室联合快照。在此目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对服务、接口、资源摘要、隔离库测试和数据库完整性。确认仍运行本版后，将 `verify` 换为 `rollback`，通过空闲检查并再次备份后恢复 6 个原文件、移除新增模块，保留最新数据。

## 2026 年 12 月 20 日 · 小镇大亨主题地图与道具卡

家庭版 `/#flag-race` 版本 `20261220-maps1` 为[小镇大亨](games/flag-race.md#小镇大亨)增加四张主题地图、五种主动卡和主题奇遇。支持同屏与联网的轮答和抢答。房主选图，服务器统一结算抽卡、出牌、步数与交易。重新启动服务会关闭内存中的游戏房间，不涉及数据库迁移、权限或学习积分变更。

以 `20261220-town1` 为基线，更新 `flag_race.py`、`flag_town.py`、`dist/client/flag-race/` 中的 `main.js`、`town.js`、`style.css`，以及首页和游戏加载脚本的资源版本。保留正式站专有内容。运行 `python -B tools/check_flag_race.py --themes` 用临时家庭库验证地图和道具，增加 `--channel webkit` 可复测 WebKit。

发布目录 `/opt/mathatlas/releases/flag-maps-20261220-01` 保存 `git-commit`、`git-files.json`、`manifest.json`、`site-change.diff`、候选程序、原程序和停服时的数据库与画室联合快照。在该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对服务、HTTPS、资源、接口访问限制、题库、隔离库测试与主库完整性。确认仍在运行本版后，将 `verify` 改为 `rollback`，通过空闲检查和重新备份后恢复原有 7 个文件，保留最新用户数据。

## 2026 年 12 月 20 日 · 知识夺旗赛「小镇大亨」

家庭版 `/#flag-race` 版本 `20261220-town1`。[小镇大亨](games/flag-race.md#小镇大亨)支持 2–4 人同屏或联网。答对后掷骰前进，可以买地、建房、收过路费或触发奇遇。主机统一结算，房间和小镇币只保留到本局结束或服务重启，不改变学习积分、教材权限及数据库结构。

在学习管家 V1.1 的正式站基础上更新 7 个文件，新增 `flag_town.py` 和 `dist/client/flag-race/town.js`。保留正式站首页及游戏加载脚本的专有内容，只更新夺旗赛资源版本。沿用已核验的 1–8 年级题库。浏览器验收使用临时家庭库，运行 `python -B tools/check_flag_race.py --town`，另加 `--channel webkit` 可在 WebKit 复测。

发布目录 `/opt/mathatlas/releases/flag-town-20261220-01` 保存 `git-commit`、`git-files.json`、`manifest.json`、`site-change.diff`、原程序、候选程序和停服后的数据库、画室快照。进入该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify`，复核程序、HTTPS、资源摘要、接口访问限制、题库、隔离库对战测试及主库完整性。确认仍运行本版后，将 `verify` 换成 `rollback` 可在空闲检查和重新备份后恢复 7 个原文件、移除 2 个新增文件，保留最新数据。

## 2026 年 12 月 20 日 · AI 私人学习管家 V1.1

家庭版 `/#overview` 版本 `20261220-planner1` 支持按可用时间组题、换科、暂停和本机续练。家长原有任务、审核和奖励设置继续生效。[使用和测试说明](DAILY_LEARNING.md#ai-私人学习管家-v11)

正式站沿用完整题库、原页面脚本加载方式和原进度同步协议。相对上次正式版，补入学习计划摘要、学习教练学生入口、语文题单和复习依赖。站点版 `lan.py`、`dist/client/index.html`、`app.js` 和 `sync.js` 保留线上差异。重复部署时按 `site-change.diff` 核对差异，避免整份替换。程序切换涉及 18 个原文件和 7 个新增文件，不需要数据库迁移。

正式机发布目录 `/opt/mathatlas/releases/study-planner-20261220-01` 保存 `git-commit`、`git-files.json`、`manifest.json`、`site-change.diff`、候选文件、原程序备份和数据库与画室的联合快照。进入发布目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 复核服务、资源摘要、HTTPS、受保护接口、隔离库学习计划与主库完整性。仅当站点仍为该版本时，将 `verify` 换成 `rollback`，在空闲检查和重新备份后恢复原文件并撤回新增文件，保留最新业务数据。

## 2026 年 12 月 20 日 · 知识夺旗赛四种玩法

家庭版 `/#flag-race` 版本 `20261220-flag2` 新增宝箱探险、连线占旗和风暴救援，默认仍是登顶夺旗。四种玩法都支持同屏、联网和两种答题方式。[玩法和验收方法](games/flag-race.md#选一种玩法)

本次更新 `flag_race.py`、`dist/client/index.html`、`dist/client/park-loader.js` 以及 `dist/client/flag-race/` 下的主模块、三维场景和样式。保留家庭站的入口差异，复用已经核验的 1–8 年级题库，不改数据库结构、教材权限或积分规则。游戏房间在服务重启后关闭。

发布目录 `/opt/mathatlas/releases/flag-modes-20261220-01` 保存 `git-commit`、`git-files.json`、`manifest.json`、`site-change.diff`、`candidate`、`app.before` 及停服后的数据库和画室快照。进入该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify`，校验程序、HTTPS、资源、题库、受保护接口、隔离库对战测试及主库完整性。确认仍在运行该版本后，将 `verify` 换为 `rollback` 可在空闲检查和重新备份后恢复全部 6 个原文件，保留最新数据。

## 2026 年 12 月 20 日 · 知识夺旗赛

家庭版 `/#flag-race` 版本 `20261220-flag1`，支持 2–4 人同屏或联网轮答、抢答。更新 5 个共享文件，新增 7 个程序及资源文件，保留家庭站原有入口和资源版本。沿用入园、游戏时长和教材权限，比赛不计学习积分。房间保存在单进程内存中，重启会关闭房间。见[玩法和验收方法](games/flag-race.md)。

云端使用预生成的 1–8 年级题库。更新题源时，用与目标站逐字节一致的题源在有 Node 的机器上运行 `python -B flag_questions.py`，将 `flag-v1/<题源摘要>` 放入服务账号的私有基础题缓存。核对 `basic_grading.signature()`、八个文件摘要及服务账号的读取权限。教材范围仍按参与者实时校验。

发布目录 `/opt/mathatlas/releases/flag-race-20261219-01` 保存 `git-commit`、`manifest.json`、`site-change.diff`、`candidate`、`app.before`、题库摘要和停服后的私有数据库、画室快照。`git-files.json` 逐项记录 Git 与线上文件的摘要差异，包括站点专有内容和文件末尾换行。

切换前已演练回退。进入该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify`，核验服务、程序与资源摘要、HTTPS、接口访问限制、题库、隔离库对战测试及主库完整性。仅在本站仍运行该版且校验通过时，将 `verify` 换为 `rollback`，待空闲并重新备份后还原 5 个原文件，移除 7 个新增文件，保留最新数据。

## 2026 年 12 月 19 日 · 地铁大亨线路图例开关

家庭站 `/#metro` 版本 `20261219-legend1` 仅替换 `dist/client/metro/main.js` 和 `style.css`。底部「线路」可以展开或收起图例，收起后在地图左侧保留展开按钮。无需重启服务或改写存档，已打开的页面刷新后生效。[操作说明](games/metro-city.md#线路图例与免费换乘) · [验收记录](games/metro-city-tests.md)

目录 `/opt/mathatlas/releases/metro-legend-20261219-01` 保存候选文件、原文件、摘要、差异和对应 Git 提交号。在该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 检查文件、HTTPS 资源、登录页和受保护接口。确认本版仍在线后，可将 `verify` 换成 `rollback` 恢复两个原文件。

## 2026 年 12 月 19 日 · 地铁大亨免费换乘与线路图例

家庭站 `/#metro` 版本 `20261219-hub1` 更新 `metro.py`、`metro_network.py`、`metro_ops.py` 及地铁前端，新增 `dist/client/metro/routes.js`。未结束的城市在正常读档时识别共用站。发布期间不批量改写存档，不迁表，不调整学习积分。已打开的页面刷新后生效。[图例和换乘规则](games/metro-city.md#线路图例与免费换乘) · [验收记录](games/metro-city-tests.md)

目录 `/opt/mathatlas/releases/metro-hub-20261219-01` 保存 `git-commit`、`manifest.json`、`site-change.diff`、`candidate`、`app.before` 和停服后的数据库、画室快照。在该目录运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对资源、接口、隔离测试及数据库。若需回退，确认本版仍在线后把 `verify` 换成 `rollback`。程序检查空闲并备份后，恢复 11 个原文件、撤下图例模块，保留最新用户数据。

## 2026 年 12 月 19 日 · 地铁大亨服务预警

家庭站 `/#metro` 版本 `20261219-alert1` 更新 `metro.py`、`metro_sim.py`、`dist/client/metro/main.js` 和 `style.css`，新增同目录的 `service.js`。经营模式由服务端按模拟秒暂停，最近扣分明细和预警状态随原有存档保存。无批量存档改写、迁表或积分规则变更。已打开的页面刷新后可看到新提示。[预警与处理](games/metro-city.md#服务预警与自动暂停) · [验收记录](games/metro-city-tests.md)

目录 `/opt/mathatlas/releases/metro-alert-20261219-01` 保存 `git-commit`、`manifest.json`、`site-change.diff`、`candidate`、`app.before` 及停服后的数据库和画室快照。在目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对程序、资源、登录、受保护接口、隔离库测试及数据库。仅在此版仍在线且核验通过时，将 `verify` 换为 `rollback`，空闲检查并备份后恢复四个文件、撤下预警模块，保留最新用户数据。

## 2026 年 12 月 19 日 · 地铁大亨服务恢复

家庭站 `/#metro` 服务端版本 `20261219-service1` 更新 `metro.py` 和 `metro_sim.py`。站台疏通后立即清除本次拥堵计时，经营模式在符合条件时加快服务恢复。沿用地图资源 `20261219-geo1`，无表结构、权限或学习积分规则变更。见[经营说明](games/metro-city.md#无尽经营)与[验收记录](games/metro-city-tests.md)。

发布目录 `/opt/mathatlas/releases/metro-service-20261219-01` 保存 `manifest.json`、`site-change.diff`、`candidate`、`app.before`、`git-commit` 和停服后的数据库与画室快照。在目录内执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验线上程序、入口、受保护接口、地图资源、数据库和隔离库测试。仅在仍运行该版且核验通过时，将 `verify` 换为 `rollback`，空闲检查和备份后恢复两个程序文件，保留最新存档。

## 2026 年 12 月 19 日 · 极限滑雪联网对战

家庭版 `/#extreme-skiing` 版本 `20261219-net1`。新增 `ski_rooms.py` 和 `extreme-skiing/online.js`，更新 `extreme_skiing.py`、滑雪主模块、赛局、渲染、样式和两个入口版本号。沿用家庭服单进程内存房间及现有游戏计时接口，服务重启会关闭房间。未新增数据库表、账号权限或学习积分规则。见[联网对战](games/extreme-skiing.md#联网对战)和[联网验收](games/extreme-skiing.md#2026-年-12-月-19-日联网验收)。

目录 `/opt/mathatlas/releases/ski-online-20261219-01` 保存 `git-commit`、`manifest.json`、`site-change.diff`、`candidate`、`app.before` 和停服后的私有数据库与画室快照。发布前确认空闲，按数据库、附属文件和画室目录体积预留两份备份与 300 MiB 余量。在目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验正式程序、HTTPS、接口、隔离库测试和主库完整性。仅在该版仍在线且核验通过时，将 `verify` 换为 `rollback` 可空闲检查、停服备份、恢复七个文件并移除新增两项，保留最新数据。

## 2026 年 12 月 19 日 · 极限滑雪翻滚与对战

家庭站 `/#extreme-skiing` 版本 `20261219-vs1` 新增 `fall.js`、`duel.js`，更新滑雪的九个静态文件和加载器、学生入口版本号。保留正式站专有脚本。沿用速降接口、时限和结算规则，无数据库或权限改动，服务无需重启。[对战规则](games/extreme-skiing.md#玩法与记录)及[验收](games/extreme-skiing.md#2026-年-12-月-19-日摔倒动作和对战)。

目录 `/opt/mathatlas/releases/ski-duel-20261219-01` 保存 `manifest.json`、`candidate`、`app.before` 和 `git-commit`。在该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验文件摘要、HTTPS 资源、登录和受保护接口。仅在此版仍在线且核验通过时，将 `verify` 换为 `rollback` 可恢复原 11 个文件并移除两项新增资源，保留用户数据。

## 2026 年 12 月 19 日 · 极限滑雪障碍碰撞

家庭站 `/#extreme-skiing` 版本 `20261219-hit1` 新增 `collision.js`，更新滑雪目录的十个静态文件和加载器、学生入口的版本号。保留站点专有脚本。未改动数据库、权限或学习积分，服务无需重启。见[碰撞规则与测试](games/extreme-skiing.md#2026-年-12-月-19-日障碍碰撞)。

目录 `/opt/mathatlas/releases/ski-impact-20261219-01` 保存 `manifest.json`、`app.before`、`candidate` 和 `git-commit`。在目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 检查文件摘要、HTTPS 资源、登录和受保护接口。仅当此版仍在线且核验通过时，将 `verify` 换为 `rollback` 可恢复原 12 个文件并移除新增模块，保留用户数据。

## 2026 年 12 月 19 日 · 地铁大亨应急调度

家庭站 `/#metro` 版本 `20261219-response1`。更新 `metro.py`、`metro_city.py`、`metro_network.py`、`metro_ops.py`、`metro_sim.py`，以及 `dist/client/metro/` 内的 `main.js`、`style.css`、`map.js`、`scene.js`、`audio.js`、`announcements.js`、`panels.js`。新增 `incidents.js` 与 `closure-zh.mp3`。事件随原存档保存，无需迁表或更改积分。主入口和样式沿用原地址重新验证。[操作方式](games/metro-city.md)与[测试记录](games/metro-city-tests.md)。

目录 `/opt/mathatlas/releases/metro-incident-20261219-01` 保留 `git-commit`、`manifest.json`、`site-change.diff`、`app.before`、`candidate` 及停服后的数据库和画室备份。目录内运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 检查程序摘要、服务、接口、数据库与隔离库测试。仅当仍在运行此版且核验通过时，将 `verify` 换成 `rollback`，空闲检查并备份后恢复原 12 个文件、移除两项新增资源，保留最新用户数据。旧版不提供应急操作，故障按已保存的到期时刻解除。

## 2026 年 12 月 19 日 · 地铁大亨列车尺寸

家庭站 `/#metro` 版本 `20261219-size1` 只更新 `dist/client/metro/` 下的 `atlas.js`、`coaches.js`、`main.js`、`map.js`、`plan.js`、`scene.js`、`touch.js` 和 `style.css`。入口与样式沿用原地址重新验证。列车尺寸放在本地显示偏好中，不涉及数据库、积分、存档格式或服务重启。见[操作手册](games/metro-city.md)与[验收记录](games/metro-city-tests.md)。

目录 `/opt/mathatlas/releases/metro-size-20261219-01` 保存 `git-commit`、`manifest.json`、`site-change.diff`、`candidate`、`app.before`。在目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 验证静态资源及登录、受保护接口。仅在该版仍在线且核验通过时，将 `verify` 换为 `rollback` 可恢复八个文件，保留用户数据。

## 2026 年 12 月 19 日 · 地铁大亨新区接入与线路重组

家庭站 `/#metro` 版本 `20261219-corridor1` 更新 `metro_city.py`、`metro_network.py`、`metro_sim.py` 及 `dist/client/metro/` 下的 `direct.js`、`touch.js`、`main.js`、`panels.js`、`style.css`，新增 `reshape.js`。主入口和样式沿用原地址。无表结构、存档格式和积分变更。旧城的下一次开发按新规则选址，已建线路由玩家自行调整。[操作手册](games/metro-city.md)和[验收与长局记录](games/metro-city-tests.md)。

发布目录 `/opt/mathatlas/releases/metro-corridor-20261219-01` 记录 `git-commit`、`manifest.json`、`site-change.diff`、`candidate`、`app.before` 及停服后的数据库和画室备份。在目录内运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 校验资源、服务、受保护接口、数据库和隔离库测试。仅在该版本仍在线且核验通过时，将 `verify` 换为 `rollback`，空闲检查并备份后恢复原八个程序文件、移除新增模块，保留最新数据。

## 2026 年 12 月 19 日 · 地铁大亨大城市导航与双向分轨

家庭站 `/#metro` 版本 `20261219-atlas1` 在 `dist/client/metro/` 新增 `atlas.js`，更新 `map.js`、`coaches.js`、`icons.js`、`touch.js`、`main.js` 和 `style.css`。主入口与样式在原地址重新验证。只替换静态文件，无需重启、迁移数据或修改积分规则。见[地图操作说明](games/metro-city.md)和[浏览器验收记录](games/metro-city-tests.md)。

发布目录 `/opt/mathatlas/releases/metro-atlas-20261219-01` 保存 `git-commit`、`manifest.json`、`site-change.diff`、`candidate` 和 `app.before`。在此目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对线上文件、登录入口与受保护接口。仅在该版仍在线且核验通过时，将 `verify` 换为 `rollback` 可恢复原来的六个文件并移除本次新增模块。用户数据保持不变。

## 2026 年 12 月 18 日 · 地铁大亨无尽经营

家庭站 `/#metro` 版本 `20261218-town1` 更新 `metro.py`、`metro_city.py`、`metro_network.py`、`metro_sim.py` 和 `dist/client/metro/` 中的 `main.js`、`map.js`、`panels.js`、`coaches.js`、`scene.js`、`plan.js`、`style.css`。主模块与样式沿用原地址重新验证。经营档在现有 JSON 中追加发展进度和地图范围，无表结构或积分规则变更，无需批量转换旧档。[操作与数值说明](games/metro-city.md)和[长局验收记录](games/metro-city-tests.md)。

发布目录 `/opt/mathatlas/releases/metro-town-20261218-01` 保留 `git-commit`、`manifest.json`、`site-change.diff`、`candidate`、`app.before` 和数据库与画室快照。在目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 检查线上文件、服务状态、登录与受保护接口、独立库测试。仅在该版本仍在线且核验通过时，将 `verify` 换为 `rollback`，等待空闲、备份并恢复上版 11 个程序文件。保留最新数据。上版无法显示完整的新增外围区域，回退后应先修复新版再继续经营扩张档。

## 2026 年 12 月 18 日 · 地铁大亨同向间距和连续行驶

家庭站 `/#metro` 版本 `20261218-spacing1` 更新 `metro_network.py` 与 `dist/client/metro/` 中的 `main.js`、`coaches.js`、`map.js`、`touch.js`。主模块沿用原地址重新验证。服务重启生效，无数据库迁移和积分变更。[操作说明](games/metro-city.md)和[验收记录](games/metro-city-tests.md)。

发布目录 `/opt/mathatlas/releases/metro-spacing-20261218-01` 保存 `git-commit`、`manifest.json`、`site-change.diff`、`candidate`、`app.before` 及数据库与画室快照。进入该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 可核对线上程序、接口、资源及隔离库测试。本版仍在线且核验通过时，将 `verify` 换为 `rollback`，空闲检查和备份后恢复上版五个文件，保留最新用户数据。

## 2026 年 12 月 18 日 · 地铁大亨方向箭头和会车显示

家庭站 `/#metro` 的 `20261218-lanes1` 仅发布 `dist/client/metro/` 中的 `coaches.js`、`map.js`、`scene.js` 和 `main.js`。主模块沿用原地址重新验证。无数据库迁移、积分变更或服务重启。[操作说明](games/metro-city.md)和[验收记录](games/metro-city-tests.md)。

在 `/opt/mathatlas/releases/metro-lanes-20261218-01` 查看 `git-commit`、`manifest.json`、`site-change.diff`、`app.before` 和 `candidate`。执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对线上程序、登录、接口及静态资源。已备份并演练切换与回退。本版仍在线且核验通过时，将命令中的 `verify` 换为 `rollback` 即可恢复此前四个文件，保留用户数据。

## 2026 年 12 月 18 日 · 极限滑雪体感操控

家庭站 `/#extreme-skiing` 的 `20261218-tilt1` 更新滑雪主模块、输入、设置、样式、加载器和学生入口，新增 `tilt.js`、`tilt-panel.js`。仅更新静态文件，保留正式站脚本与加载配置。沿用原设置接口，不涉及数据库、积分、权限规则或服务重启。[体感操作和模拟验收](games/extreme-skiing.md#手机和-ipad-的重力感应)。

在 `/opt/mathatlas/releases/ski-tilt-20261218-01` 查看 `git-commit`、`manifest.json`、`site-change.diff`、`app.before` 和 `candidate`。执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 检查程序、登录入口、受保护接口和资源摘要。已备份并演练切换和回退。仍为本版且核验通过时，将 `verify` 换成 `rollback` 可恢复前版六个文件并撤下两个新模块，保留用户数据。

## 2026 年 12 月 18 日 · 地铁大亨列车方向和完整乘车提醒

家庭站 `/#metro` 的 `20261218-turn1` 更新 `metro_network.py`、`metro_sim.py` 和地铁模块的 `audio.js`、`main.js`、`panels.js`。沿用原有存档表和积分规则。旧档按站序发车，无需迁移。见[操作说明](games/metro-city.md)与[验收记录](games/metro-city-tests.md)。

发布目录为 `/opt/mathatlas/releases/metro-turn-20261218-02`，含 `git-commit`、`manifest.json`、`site-change.diff`、`app.before`、`candidate` 和私有备份。演练切换和回退后，空闲时停服联合备份 SQLite 与画室，核验原对局快照及 167 张表行数未变。执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对当前程序。仍为本版且核验通过时，可在空闲时将 `verify` 换成 `rollback`，重新备份并恢复程序，保留新数据。回退后的旧程序仅支持原有单向环线。

## 2026 年 12 月 18 日 · 极限滑雪

家庭站 `20261218-ski1` 由 `/#extreme-skiing` 进入。按正式站原文件合入入口和服务逻辑，保留站点脚本、语文练习保护与画室版本。新增 `ski_profiles`、`ski_runs` 和 `ski_history` 索引。沿用既有入园与限时规则，滑雪奖励只计入游戏内档案。[玩法、配置与验收记录](games/extreme-skiing.md)。

在 `/opt/mathatlas/releases/ski-20261218-02` 查看 `git-commit`、`manifest.json`、`site-change.diff`、`app.before` 和 `candidate`。运行 `/opt/mathatlas/venv/bin/python -B release_ski.py verify` 核验。切换前已演练回退，空闲时停服联合备份并校验 SQLite 和画室。上线后检查通过，原 165 张表行数和已有游戏快照未变。回退前先确认仍为此版、核验通过且服务空闲，再将 `verify` 换成 `rollback`。脚本重新备份并恢复上版程序，保留最新数据和新增表。后续版本已更新共享文件时需要先合并回退差异。

## 2026 年 12 月 18 日 · 地铁大亨报站与换乘提醒

家庭站 `/#metro` 的 `20261218-pa1` 仅更新 `dist/client/metro/`。主模块沿用加载器地址并重新验证，更新 `audio.js`、`panels.js`，新增 `announcements.js`、`pa-clips.js`、`pa-zh.mp3` 和 `city-zh.mp3`。无需迁移数据库或重启，不改游戏奖励和存档。[使用说明](games/metro-city.md)与[验收记录](games/metro-city-tests.md)。

在 `/opt/mathatlas/releases/metro-pa-20261218-01` 查看 `git-commit`、`manifest.json`、`site-change.diff`、`app.before` 和 `candidate`。执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验。已完成备份和切换回退演练。本版仍在线且核验通过时将命令中的 `verify` 换为 `rollback`，可恢复前版三个脚本、撤下四个新文件并保留最新数据。

## 2026 年 12 月 18 日 · 地铁大亨声音与教学语音

家庭站 `20261218-sound1` 由 `/#metro` 进入。更新主模块和样式，新增 `audio.js`、`score.js`、`guide-zh.mp3`、`platform.mp3`。加载器继续使用原地址重新验证主模块和样式。游戏音量和开关只保存在本设备当前账号下，无数据库迁移或重启。[操作说明](games/metro-city.md)与[验收记录](games/metro-city-tests.md)。

在 `/opt/mathatlas/releases/metro-sound-20261218-01` 查看 `git-commit`、`manifest.json`、`site-change.diff`、`app.before` 和 `candidate`。用 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验，已备份程序并演练回退。确认本版仍在线且核验通过后，将 `verify` 改为 `rollback` 可恢复前版主模块和样式、撤下四个新增文件，保留用户数据。

## 2026 年 12 月 18 日 · 地铁大亨 iPad 绘图兼容

家庭站 `20261218-ipad1` 更新 `dist/client/metro/` 内六个静态文件。主入口与样式沿用加载器现有地址并由服务器重新验证，`main.js` 引入带新版标识的绘图和触摸模块。未修改共享入口、数据库、存档或奖励，无需重启服务。[验收记录](games/metro-city-tests.md)。

在 `/opt/mathatlas/releases/metro-ipad-20261218-01` 查看 `git-commit`、`manifest.json`、`site-change.diff`、`app.before` 和 `candidate`。执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验。已备份并演练回退。确认本版仍在线且核验通过后，将 `verify` 换成 `rollback` 可恢复前版并移除新增的 `metro/canvas.js`，保留用户数据。

## 2026 年 12 月 18 日 · 地铁大亨车内座位

家庭站 `20261218-seat1` 由 `/#metro` 进入。更新二维车辆、目的地座位图、车辆详情及点击拖动。13 个静态文件保留正式站其他配置，入口和加载器仅修改地铁版本。无需重启或迁移数据。参见[操作说明](games/metro-city.md)与[验收记录](games/metro-city-tests.md)。

在 `/opt/mathatlas/releases/metro-seats-20261218-01` 查看 `git-commit`、`manifest.json`、`site-change.diff`、`app.before` 和 `candidate`。用 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验。已备份程序并演练回退。确认本版仍在线且核验通过后，将 `verify` 改为 `rollback` 可恢复上一版静态文件并移除新增的 `metro/coaches.js`，保留全部用户数据。

## 2026 年 12 月 18 日 · 地铁大亨乘客去向

家庭站 `20261218-trip1` 由 `/#metro` 进入。服务端返回每个站台和每列车的最终目的站分组，平面地图用对应站点图形显示人数。更新 `metro_sim.py` 和 12 个前端文件，保留正式站专有入口和加载器设置。存档、积分和数据库结构沿用原版，无需迁移。参见[操作说明](games/metro-city.md)与[验收记录](games/metro-city-tests.md)。

在 `/opt/mathatlas/releases/metro-trips-20261218-01` 查看 `git-commit`、`manifest.json`、`site-change.diff`、`app.before` 和 `candidate`。用 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验程序、入口、权限、资源及数据库。发布前已演练回退，停服后备份并校验 SQLite 和画室。回退时先确认本版仍在线、服务空闲且核验通过，将 `verify` 换成 `rollback`。脚本再次备份，恢复上版程序并移除新增的 `metro/riders.js`，保留最新数据。

## 2026 年 12 月 18 日 · 地铁大亨站点标识

家庭站 `20261218-sign1` 由 `/#metro` 进入。更新 12 个前端文件，入口和加载器沿用正式站其他配置，仅修改地铁版本。已按正式站依赖在独立库通过 Chrome 四种尺寸验收、备份旧文件并演练回退。发布后确认登录、接口权限及 11 个公开资源摘要。无需重启服务或迁移数据库。[操作说明](games/metro-city.md)与[验收记录](games/metro-city-tests.md)。

在 `/opt/mathatlas/releases/metro-signs-20261218-01` 查看 `git-commit`、`manifest.json`、`site-change.diff`、`app.before` 和 `candidate`。执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验。确认本版仍在线且核验通过后，可将 `verify` 换成 `rollback` 恢复上一版静态资源并撤下新增的 `metro/icons.js`，保留全部用户数据。

## 2026 年 12 月 18 日 · 地铁大亨车辆调度

家庭站 `20261218-rail1` 从 `/#metro` 进入。[拖动分配、回收和曲线说明](games/metro-city.md)及[验收记录](games/metro-city-tests.md)。本次更新 11 个前端文件和 `metro_network.py`，入口和加载器在原站版本上合并，未修改积分、权限、存档格式或表结构。

发布目录为 `/opt/mathatlas/releases/metro-rail-20261218-01`，含 `git-commit`、`manifest.json`、`site-change.diff`、`app.before`、`candidate` 和私有快照。完成切换与回退演练，停服后备份并校验 SQLite 和画室。部署后 165 张表行数无变化，完整性、外键、服务、登录、接口权限和 10 个公开资源摘要通过核验。线上程序用临时测试库通过 22 项测试。

进入该目录运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验。确认仍为本版且没有活跃对局、画室任务或待识别中的答卷时，将 `verify` 换成 `rollback`。脚本会先备份当前数据，再恢复程序，保留最新学习记录和存档。

## 2026 年 12 月 18 日 · 地铁大亨地图操作

家庭站 `20261218-direct1` 可从 `/#metro` 进入。支持直接拖动建线、延长、插站、缩短、闭环和点线加车。[使用说明](games/metro-city.md)和[测试记录](games/metro-city-tests.md)已更新。只更新 8 个前端文件，入口模板与加载器按正式站原文件合并版本号。无服务重启、数据库迁移和奖励变更。

发布目录为 `/opt/mathatlas/releases/metro-direct-20261218-01`，含 `git-commit`、`manifest.json`、`site-change.diff`、`app.before` 和 `candidate`。已演练切换和回退。核对线上入口、未登录接口保护及 7 个公开资源的 SHA-256。进入发布目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验。确认没有后续版本且核验通过后，可改用 `rollback` 恢复此前的 7 个文件并撤下新增的 `metro/direct.js`，保留最新用户数据。切换版本后重新加载游戏页面。

## 2026 年 12 月 17 日 · 地铁大亨

家庭站版本 `20261217-city2`，从游戏乐园或 `/#metro` 进入。见[玩法与迁移](games/metro-city.md)和[测试记录](games/metro-city-tests.md)。按正式站已有文件合并 23 个程序和资源文件，保留原有学科、同步与画室加载方式。挑战关首通每关 1 积分和 1 经验，每账号每天最多两关，其余模式不新增学习积分。

发布前核对在线程序、演练程序切换与回退，停服后联合备份 SQLite 和画室并校验。新建 metro_cities、metro_runs、metro_honors 与 metro_owner 索引。表数由 162 增至 165，原表行数无变化，完整性、外键、服务状态、登录入口、接口权限及 14 个公网资源摘要验证通过。候选和发布后的程序各用临时库通过地铁专项测试。旧发布备份独立保留，未导入已撤回的旧档。

发布目录为 `/opt/mathatlas/releases/metro-city-20261217-02`，含 git-commit、manifest.json、site-change.diff、app.before、candidate 和私有快照。在该目录运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验。仅当本版仍在线且没有活跃游戏、画室任务或识别中的答卷时，以 rollback 替换 verify 回退。回退将先备份最新数据，再恢复程序，保留新表、游戏进度、荣誉和学习账本。后续版本修改相同文件时须另行合并验收。

## 2026 年 12 月 16 日 · 英语纸笔整卷听写

家庭站版本 `20261216-paper1`。见[整卷听写与批改](ENGLISH.md#听写拍照与-ai-批改)。本次按站点原有入口合入 10 个文件。上线前用独立测试库验证整卷出题、照片上传、后台识别和家长批改，备份程序、数据库及画室文件，演练文件切换与回退。上线后核对学生和家长入口、英语接口访问限制、资源摘要、数据库完整性及外键，162 张表的行数未变。

发布目录为 `/opt/mathatlas/releases/paper-english-20261216-01`。其中 `git-commit` 记录提交，`site-change.diff` 和 `manifest.json` 记录站点差异与摘要。进入目录运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验。确认没有后续发布、活动对局、画室任务或正在识别的答卷后，将 `verify` 改为 `rollback` 可恢复旧程序，保留最新数据。旧版新建纸笔听写仍按 20 题分组，上传上限恢复为 3 张。重启会中断运行中的识别，已提交的答卷可由家长继续处理。

## 2026 年 12 月 16 日 · 英语听写自选词句与全部题量

家庭版资源版本为 `20261216-endict1`。见[听写操作说明](ENGLISH.md#听写拍照与-ai-批改)。站点沿用直接加载脚本的方式，在原文件上更新学生入口、英语样式、`english.js`、`english-dictation.js` 和 `english-study.js`。仓库版由 `study-loader.js` 加载。两版都用临时家庭库在 Chrome 和 WebKit 验证自选、整册分组和纸笔交卷。上线后已核对入口、英语接口的未登录访问限制和公网资源摘要。未重启服务或修改数据库。

发布目录为 `/opt/mathatlas/releases/endict-20261216-01`。目录内的 `git-commit` 记录对应提交，`site-change.diff` 记录站点差异，`manifest.json` 记录新旧摘要。进入该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验。确认没有后续发布且核验通过后，可将 `verify` 改为 `rollback`，从 `app.before` 恢复 5 个静态文件，保留最新学习记录。

## 2026 年 12 月 14 日 · IMO AI Node 静默启动与掉线恢复

Windows 用户登录后，启动文件夹中的「IMO AI Node」通过 `pythonw.exe` 运行 [无窗口启动器](../deploy/launch-ai-node.pyw)。启动器在后台运行 PowerShell，脚本异常退出时等 15 秒再启动。未装 Python 的纯 Ollama 主机沿用隐藏的 PowerShell 入口。使用 [安装脚本](../deploy/install-ai-node.ps1) 更新快捷方式时，沿用本机服务器别名、分配的端口和原有的 `-WithOwner` 选择。启动器不在登录前或注销后运行。

[节点脚本](../deploy/start-ai-node.ps1) 每 10 秒检查转发与订阅进程。重复运行时已有实例继续工作。Ollama 通常由自己的登录启动项启动。若本机服务端口连续约 30 秒未监听，脚本会尝试运行已安装的 `ollama serve`。检查本机的 `%LOCALAPPDATA%\IMO\AI` 目录下的 `node.err`、`ollama-link.err`、`owner-link.err` 和 `owner.err` 可定位启动及连接异常。在家长后台「系统设置 → AI 服务机器」刷新并核对状态。

本次两条旧转发失联后仍占用端口。原有云端保活配置仅匹配专用转发账号，未匹配这台电脑实际使用的连接账号。云端新增 `/etc/ssh/sshd_config.d/83-imo-ai-keepalive.conf`，对该账号的新 SSH 连接设置 `ClientAliveInterval 30` 和 `ClientAliveCountMax 3`。同账号的其他连接也适用。无响应时约 90 秒后回收连接，正常空闲时可保持在线。未更改认证方式和转发权限。其他部署仍建议使用下文的专用转发账号。

云端记录位于 `/opt/mathatlas/releases/ai-reconnect-20261214-01`，提交号在 `git-commit`。在目录内运行 `python3 -B heartbeat.py verify` 核对生效配置。确认没有后续修改时，可用 `rollback` 替换 `verify` 撤回此次新增的配置并重新加载 SSH。Windows 旧快捷方式和启动脚本保存在 `%LOCALAPPDATA%\IMO\AI\before-reconnect-20261214`。如需恢复，将旧脚本复制回上级目录，旧快捷方式复制回当前用户的启动文件夹，再注销并重新登录。无需回退站点程序或学习数据。

## 2026 年 12 月 14 日 · 家庭服务机器名称

正式站「AI 服务机器」按 Windows 设备名称显示原家庭电脑的 Ollama 和语音合成。两行名称均取自 `ai-nodes.json` 的同一条 `nodes[].name`。可在对应 Windows 主机运行 `hostname` 核对名称，按 Ollama 和语音转发端口定位配置。历史模型调用明细保留调用时记录的机器名称。

本次配置备份与校验清单在 `/opt/mathatlas/releases/ai-node-name-20261214-02`，程序沿用 `20261213-review2`。如需回退，先对照 `manifest.json` 核对当前配置及备份的 SHA-256。确认配置仍是本次版本后，将 `ai-nodes.json.before` 恢复到清单记录的路径，保持文件权限并重启 `mathatlas`，再检查家长入口和两项服务状态。

## 2026 年 12 月 13 日 · 订阅追问与本地 DeepSeek

家庭站版本 `20261213-review2`。学生选择 Sol 或 Astra 后，整题及分步追问均通过已授权的订阅主机使用当前讲解版本的模型。订阅请求由学生逐次确认，服务端从已保存版本取模型和相关上下文。调用失败时不自动切换或重试。沿用 `owner.studentLessons` 开关。见[错题讲解](OLYMPIAD.md#家庭-ai-错题讲解)。

在订阅电脑更新 `ai_owner.py`、`explanation.py` 后重启订阅进程，状态响应应包含 `followups: true`。在选定的家庭 Ollama 电脑执行 `ollama pull deepseek-r1:8b`，通过 `ollama show deepseek-r1:8b` 检查型号。模型文件仅保存在家庭电脑。服务端按模型名称选择在线节点。原卷题图由安装了 `qwen3-vl:4b-instruct` 的家庭节点转写，转写结果随该版讲解保存，追问直接复用。

发布目录为 `/opt/mathatlas/releases/followups-20261213-01`，对应提交写在 `git-commit`。执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验程序和站点。需回退时，确认没有后续发布、活动对局或画室任务，将 `verify` 改为 `rollback`，保留最新数据。订阅电脑的原程序备份在 IMO AI 目录的 `before-followups-20261213` 中。回退前应告知用户旧版追问使用家庭 9B，旧版不支持 DeepSeek。无需删除本地模型。

## 2026 年 12 月 13 日 · 错题讲解模型选择

家庭站版本 `20261213-review1`。见[讲解模型、核对与追问](OLYMPIAD.md#家庭-ai-错题讲解)。订阅主机需要同时更新 `ai_owner.py` 和 `explanation.py`，重启订阅服务。新配置默认关闭学生订阅。本站已获家长授权，将 `ai-nodes.json` 的 `owner.studentLessons` 设为 `true`，允许所有已登录学生在题库原题上手动确认使用 Sol 或 Astra。要关闭该入口，将该项改为 `false` 并重启家庭服务。已保存的讲解继续可读。

发布目录为 `/opt/mathatlas/releases/review-20261213-03`。目录下的 `git-commit` 记录对应提交。执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对。需回退时，确认没有新版覆盖、活动对局或画室任务后，改用 `rollback` 恢复程序和站点配置，保留最新数据。订阅电脑升级前的两份程序保存在其 IMO AI 目录的 `before-review-20261213` 文件夹内，旧版家长请求仍兼容。

## 2026 年 12 月 13 日 · 家庭朗读多机切换

家庭站版本 `20261213-voice1`。已有电脑重新开机时，先按[原家庭电脑重新接入语音服务](#原家庭电脑重新接入语音服务)确认状态。

### 多台语音主机的配置与切换

- 在 [机器配置](../deploy/ai-nodes.example.json) 中为提供朗读的每台电脑增加独立的 `speechPort`。正式站新电脑使用 18780，原电脑沿用 18779。都转到各自 Windows 的 127.0.0.1:18779。保留原有 `MATHATLAS_HOME_VOICES`。未指定任何语音端口时，兼容旧版单机转发。
- 安装下文的语音依赖，确认该电脑的 SSH 别名已获分配对应的回环端口。在新电脑上可运行 `.\deploy\install-home-speech.ps1 -ServerAlias mathatlas-model -RemotePort 18780`，用本机已配置的别名替换示例。脚本将服务复制到当前用户的 `%LOCALAPPDATA%\IMO\Speech`，创建「IMO Speech」登录启动项。首次可双击启动，后续登录自动运行。该脚本会启用晓晓及三种英文在线音色。原电脑已有语音启动任务时沿用原任务，避免重复启动。
- 朗读优先选空闲电脑，同等条件按配置顺序。发生连接失败、超时、服务繁忙或音频无效时尝试其他电脑，连接中断时该节点暂缓 10 秒。单个音色超时或合成失败时只暂缓本次使用的音色，其他声音仍可使用。全部不可用时由云端 eSpeak NG 朗读对应语种，试听及英语播放会显示离线提示，保留音色选择。家庭电脑恢复后，新请求重新尝试。英语教材仍按原有授权和范围处理。

### 语音服务验证与回退

验证覆盖六种家庭音色、语文和英语接口、模拟双机离线、首台失败后由在线电脑合成、半秒停顿与语速、浏览器恢复原选择。测试时原家庭电脑离线，未做两台实体机同时在线的断电演练。Chrome 使用模拟手机、平板和桌面宽度，未在手机或 iPad 实机验收外放。

首次发布目录为 `/opt/mathatlas/releases/speech-20261213-01`，音色独立重试更新在 `/opt/mathatlas/releases/speech-20261213-02`。两个目录均有清单、程序和配置备份、停服时的数据库和画室快照。最终提交号记录在第二个目录的 git-commit 文件中。执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 校验。需回退时先确认没有后续版本覆盖、进行中的对局或画室任务，再用 `rollback` 替换 `verify`。仅回退 02 会保留多机和离线朗读。若要恢复原来的语音配置，再回退 01。两次回退均保留最新数据。若同时停用新电脑语音，移除本用户的「IMO Speech」启动项并退出该服务。

## 2026 年 12 月 13 日 · 生死时速角色装扮

家庭站 `/#chase` 已发布 `20261213-cast1`。11 个程序及资源文件包含角色、装扮界面、赛道和房间外观同步。保留线上学生页、奥数整卷练习和其他模块的原有加载方式。没有修改数据库结构、积分规则或历史档案。部署前已备份程序、SQLite 与画室作品，并演练文件切换与恢复。部署后 162 张表记录数不变，服务状态、外键、数据库完整性及公网资源校验均通过。

发布目录为 `/opt/mathatlas/releases/chase-cast-20261213-01`，对应提交记录在 git-commit 文件。可在该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify`。若需回退，先核实没有后续版本覆盖、活动对局或画室任务，再将 verify 改为 rollback。回退保留最新数据，旧客户端会忽略房间中的外观字段。

## 2026 年 12 月 13 日 · 奥数整卷练习

学生从 `/#papers` 选卷。静态资源版本 `20261213-paper1` 更新学生入口、主脚本、奥数首页脚本与样式、选题脚本，共 5 个文件。保留家庭站原有的教材和脚本加载方式，无需迁表或重启服务。旧版交卷与新卷共用计分题协议。[整卷作答与自查](OLYMPIAD.md#题目和题单)

发布目录 `/opt/mathatlas/releases/papers-20261213-01` 保存更新前的文件、候选文件、SHA-256 清单和对应提交号。在该目录执行 `python3 release.py verify` 核验文件。如需回退，在确认没有后续发布覆盖这些文件后执行 `python3 release.py rollback`。仅恢复这 5 个前端文件，保留学生最新数据。回退后旧版页面不展示自查题草稿。

## 2026 年 12 月 13 日 · 生死时速联机与课文输入

学生从 `/#chase` 打开「好友联机」或「中文打字」。版本 `20261213-live1` 共发布 9 个程序和资源文件，保留线上首页、画室和其他学科的加载方式。仅复用语文模块已发布且授权的教材，未上传私有课文。游戏继续执行家庭时限，不新增积分。

发布目录为 `/opt/mathatlas/releases/chase-live-20261213-01`。已校验程序备份、停写时的 SQLite 与画室联合备份、文件切换与回退演练。生产库由 160 张表增至 162 张，原有表记录数没有变化。部署后已核对完整性、外键、服务状态、未登录接口及公网脚本摘要。

在发布目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验当前版本。确认没有后续程序改动、活动房间和画室任务后，才可将 verify 改为 rollback。回退时重新备份最新数据，恢复程序并保留 chase_matches、chase_scores 和已有学生记录。对应提交记在该目录 git-commit 文件中。

## 2026 年 12 月 13 日 · 家庭 AI 多机调度

在家长后台「系统设置 → AI 服务机器」刷新节点状态、查看最近响应、查询个人订阅额度。浏览器刷新会重新读取状态。「模型用量 → 调用明细」和 CSV 记录实际服务机器，旧记录没有机器信息。学生端仅调用家庭 Ollama。家长本人可从系统设置选择题库原题，确认使用个人订阅后生成讲解。只把题号传给个人电脑，由本机根据已有题库组装输入。该操作不会读取学生作答，也不会在失败时自动重试订阅。未配置多机模式的单机版继续原有逻辑。

- 正式站保留旧电脑的 11434 回环转发，新增电脑通过 11435 转发至自己的 11434。原电脑恢复原有 Ollama 和隧道后自动进入候选列表。无需变更浏览器地址。后台显示部署时填入的 Windows 设备名称。
- 复制 [配置示例](../deploy/ai-nodes.example.json) 为后端程序旁的 `ai-nodes.json`，或通过 `MATHATLAS_AI_CONFIG` 指定路径。按优先顺序填写不同名称与不同云端端口。没有个人订阅时删除整个 `owner` 字段。调整配置后重启家庭服务。实际配置和独立通信密钥不入库。
- 后续每台电脑先建立专用回环 SSH 转发授权，限制到分配的端口。以 11436 为例，安装 Ollama 和 `qwen3-vl:4b-instruct` 后，运行 `.\deploy\install-ai-node.ps1 -ServerAlias mathatlas-model -RemotePort 11436`。登录启动项为「IMO AI Node」，首次可双击该快捷方式启动。运行期间保持登录，Ollama 也应设置为登录启动。退出后可从同一快捷方式重新启动。
- 仅指定的个人电脑安装订阅服务。提前为云端服务账号和该用户的 `%LOCALAPPDATA%\IMO\AI\bridge.key` 单独配置同一份随机 32 字节通信密钥，限制文件权限，另授权云端 19435 回环转发。Python 3.11+、Codex CLI 和 ChatGPT 登录在该用户下可用后，安装命令追加 `-WithOwner`。更新本机题库或服务代码时重新安装并重新登录。仅接受带签名、时间戳和一次性随机数的状态、额度和题库讲解请求。Codex 的登录资料始终留在本人设备，使用同一账户的额度共享。
- 后台每 15 秒探测一次已配置节点，启动时立即探测。连续两次失败标记离线，恢复连续两次成功重新加入。优先空闲且有目标模型的节点，失败后对该机该模型暂停 30 秒，有可用备机时为切换保留时间。每个服务进程内每台机器一次只分配一个 Ollama 请求。高难度讲解优先 9B，普通讲解优先 4B，二者可互为备用。判卷等业务沿用经过验证的 4B 型号。专用的画室 GPU 重绘和语音隧道保持独立。
- 本次发布目录为 `/opt/mathatlas/releases/ai-20261213-01`。在目录中使用 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对，保留站点原有教材、游戏及脚本加载差异。回退前核实文件未被后续版本修改，确认无活动游戏或画室任务，将 verify 改为 rollback。脚本联合备份最新数据库与画室文件，恢复程序，保留新增的 model_machines 调用关联表和新数据。若停用本机节点，移除本用户的 IMO AI Node 启动项并退出该节点进程。

## 2026 年 12 月 13 日 · 生死时速

家庭版「游戏乐园」与 `/#chase` 新增[生死时速](games/speed-chase.md)。学生端资源版本为 `20261213-touch1`。以已发布的伙伴群岛版本为基础更新 28 个文件，保留共用的 Three.js、许可文件和建模工具。线上继续直接载入英语媒体，仓库版通过 StudyLoader 按需载入。普通追逐不发放成长积分，教材盲拼沿用英语模块判题与额度。

在隔离库验证键盘、触屏和成绩分别保存，演练切换和回退。确认无活跃对局、无排队或运行中的画室任务后，停服联合备份家庭库与画室文件并校验。首次启动增加 `chase_runs`、`chase_profiles`、`chase_badges` 三张表及 `chase_history` 索引。启动前后表数由 155 增至 158，原表记录数一致，完整性与外键检查通过。

发布目录 `/opt/mathatlas/releases/chase-20261213-03` 留存文件摘要、站点差异、程序副本、数据快照及对应提交号。在该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 可核对服务、文件、HTTPS 入口与接口。仅当本版仍在线且没有活跃游戏或绘画任务时，才可按需用 `rollback` 替换 `verify`。回退先备份最新数据，恢复该版变更前的程序，保留三张记录表、学习进度和已入账的奖励。若其他版本已修改同一文件，应先合并回退内容并验证。

## 2026 年 12 月 12 日 · 家庭管理工作台

家庭版 `/admin` 的资源版本为 `20261212-admin1`。工作台增加全家待办和按学生查看的七日周报，账号管理支持累计总览。按站点现有版本合入 13 个文件，其中 `lan.py` 只接入仓库已有的管理员周报和周报建议接口。保留原有学生端同步、题库和画室资源版本。没有调整账号权限、数据表或奖励规则。

上线前在独立家庭库验证管理员操作、周报与待办筛选，演练程序切换和回退。确认没有活跃游戏或排队、运行中的画室任务后，停服联合备份家庭库和画室文件。启动后 152 张表记录数一致，SQLite 完整性、外键、登录入口、未登录接口响应和静态资源摘要均通过核验。

发布目录 `/opt/mathatlas/releases/admin-20261212-01` 保存文件清单、站点差异、程序备份、候选文件和版本记录。在目录内运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验本版。仅当线上文件仍与本版一致且没有活动游戏或绘画任务时，才可按需将最后一个参数改为 `rollback`。回退时先备份最新数据，再恢复原程序和重启服务，保留上线后的学习和审核记录。

## 2026 年 12 月 12 日 · 语文听写全部题目与进度恢复

家庭版语文听写已更新到 `20261212-zhdict2`。勾选「全部」后按选中的字词分组交卷，未完成的听写可在同一浏览器用原账号继续。进度按教材版本保存在浏览器，未交卷的答卷照片需要重新选择。详见[语文练习说明](CHINESE_WORKSHOP.md)。

按正式站当前版本合入 7 个静态文件，保留直接加载脚本的方式和摩天之城的 `20261212-sky3` 入口。仓库版沿用 `study-loader.js` 和原有的生字词本。两版都用临时家庭库验证过分组与续写。发布前备份原文件并演练切换和回退，发布后核对登录页、受保护接口和公网资源摘要。没有重启服务或改动数据库。

发布目录 `/opt/mathatlas/releases/zhdict-20261212-02` 含新旧文件摘要、站点差异、`app.before` 备份、候选文件和 `git-commit` 版本记录。在目录内运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验本版。需要撤回且线上文件仍与本版一致时，运行 `/opt/mathatlas/venv/bin/python -B release.py rollback` 恢复原静态文件。已交卷的听写记录保留，旧版无法读取本地续写进度。

## 2026 年 12 月 12 日 · 摩天之城

家庭版入口为 `/#skyline`。学生页加载 `park-loader.js?v=20261212-sky3`，六个摩天之城资源使用 `20261212-skyline2`。云端按实际站点版本合并入口和加载器，保留其他学科、画室和游戏的版本。游戏逻辑只更新 `skyline.py`，不迁移数据库。现有工地按原规则继续，新开工地默认进阶，星级不参与奖励结算。详见[街区与大楼玩法](SKYLINE_DISTRICT.md)。

发布目录为 `/opt/mathatlas/releases/skyline-20261212-02`，内含新旧程序清单、差异、备份与发布脚本。在目录内执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核验线上文件、家庭版服务、HTTPS 登录页、静态资源和未登录接口，并用临时库检查两种玩法的开工、专注松钩与续建。正式库不建立测试账号。发布版本对应的 Git 提交号记在该目录的 `revision.txt`。

回退前核对后续版本有无改动同一文件。若仍有进阶或大师工地，应先保留兼容服务端，等工地结束后再回退，避免旧程序按经典参数结算。仅在本版仍在线、没有活动对局或绘画任务且挑战工地已结束时，在上述目录执行 `/opt/mathatlas/venv/bin/python -B release.py rollback`。脚本先备份最新数据，再还原程序，保留上线后的学习记录。

## 2026 年 12 月 12 日 · 语文听写

家庭版语文首页新增「听写」，支持跨课选择、三种作答方式、提前拍照交卷和按册查看结果。资源版本为 `20261212-zhdict1`。在当时的正式站上合入 8 个程序文件，保留其直接引用脚本的入口和既有作品集。仓库版用 `study-loader.js` 加载，并接入已有的生字词本和错词复习。此次没有向正式站发布独立的生字词本、成长中心等改动。

使用临时家庭库验收候选文件，核对 12 册教材索引。发布前演练切换和回退，停服后联合备份家庭库与画室文件。启动后 152 张表记录数一致，SQLite 完整性、外键、登录页、受保护接口和公网资源摘要通过核验。

发布目录为 `/opt/mathatlas/releases/zhdict-20261212-01`，包含文件清单、站点差异、原程序、候选文件和私有备份。在该目录运行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对当前版本。确需撤回且在线文件仍与清单一致时，确认没有活跃游戏和画室任务，将最后一个参数改为 `rollback`。脚本会重新备份、恢复程序并重启服务，保留最新学习记录。

## 2026 年 12 月 12 日 · 纸翼穿风

[折纸山谷](PAPER_FLIGHT.md) 已按 `20261212-flight1` 更新。只发布纸翼的 4 个静态资源及 `park-loader.js`、`index.html` 中对应的加载与版本改动，沿用当时已在线的 `20261212-magic4` 画室和猜画配置。没有重启服务或改动数据库。已校验学生和家长登录页、未登录接口状态、版本文件及公网资源摘要。

发布目录为 `/opt/mathatlas/releases/flight-20261212-01`。在该目录执行 `/opt/mathatlas/venv/bin/python -B static_release.py verify` 可核对本版文件及备份。仅当这 6 个文件仍是本次版本且需要撤回本次更新时，将最后一个参数改为 `rollback`。脚本会还原 4 个原文件并移除 2 个新增模块。后续版本已改动同一文件时需按差异单独回退。

## 2026 年 12 月 12 日 18 时 08 分 · 神笔马良

已在下方「你画我猜」版本之上启用学生画室、私人作品馆、家长管理与重绘审核、生命魔法和家庭 GPU 队列。正式站点缓存版本为 `20261212-magic4`，代码对应 [e1000a5](https://github.com/Haiezan/IMO/commit/e1000a56882848f7c37337179ab7a5d144105d04)。保留站点已有教材、家庭成长和猜画配置。当前步骤见[云端画室部署、验证和回退](magic-paintbrush/FAMILY_GPU.md)。下方早先的发布记录仅用于追溯，回退要按当前版本操作。

## 2026 年 12 月 12 日 · 你画我猜

北京时间 15 时 27 分，云端家庭版已开启 `MATHATLAS_GUESS=1`。学生可从游戏乐园或 `/#guess` 进入[你画我猜](magic-paintbrush/DRAW_GUESS.md)。本次启用真人多人、混合房间、AI 简笔画和离线图形匹配。`MATHATLAS_GUESS_VISION=0`，该时点尚未开启画室。

使用[游戏版本 cf4a109](https://github.com/Haiezan/IMO/commit/cf4a10971eb1e7b48062e979b180489a6a748fcb)及[独立运行适配 25ad0d0](https://github.com/Haiezan/IMO/commit/25ad0d01bda592eed4b03707f220f2aec5c30864)在站点现有程序上合并。新增 8 个文件，只对 `lan.py` 和 5 个学生端文件应用游戏接入改动。保留现有教材、题库及家庭成长设置。缓存版本为 `20261212-guess1`。此站尚未合并仓库其他独立开发内容，后续发布应以实际文件清单为基线，不能用整仓直接覆盖。

上线前在站点副本演练文件切换和恢复。用独立库验证多账号、AI 画友、计分与回合转换，用正式库副本检查启动兼容性。停服备份后切换，启动前后 131 张表记录数一致，SQLite 完整性和外键检查通过。对公网学生和家长登录页、9 个静态资源摘要和未登录接口权限进行复核。使用部署后的程序和临时库再次跑通双人加 AI 对局，没有在正式库创建测试账号。

本次受限发布目录为 `/opt/mathatlas/releases/guess-20261212-cf4a109`，保留 `manifest.json`、`site-change.diff`、`app.before`、`candidate`、`before.sqlite3` 及校验值。仅当此版本仍在线时，从该目录执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 核对文件、开关、数据库和 HTTPS 入口。需要撤回本次发布时，确认没有活跃对局后在同目录执行 `/opt/mathatlas/venv/bin/python -B release.py rollback`。脚本会核对版本并备份最新数据库，恢复旧程序、移除本次新增的服务开关，保留上线后的学习数据。服务重启会清空临时房间。

## 可选的神笔马良试用

其他环境可按[本机 GPU 配置](magic-paintbrush/GPU_TRIAL.md)运行隔离的图生图执行器。切勿把权重、Python 环境、合成测试库、评审材料或私有资产目录打入发布包。角色卡的两张增量表由独立开关 `MATHATLAS_MAGIC_LIFE=1` 控制，[启用、测试和回退](magic-paintbrush/CHARACTERS.md)与模型配置分开。

默认不设置 `MATHATLAS_MAGIC`，正常家庭服务不会添加画室表。仅在独立测试环境验证时设为 `1`，主机和单独的任务进程指向同一数据库。画室只连接本机回环服务。正式库启用前必须另行核实家庭隧道可用性、儿童作品处理范围、存储配额、备份和机型验收。停止任务进程并将主机设为 `archive` 可保留私有导出和删除入口。[本机配置和执行器](magic-paintbrush/AI_OPERATIONS.md) · [联合备份与验收](magic-paintbrush/PHASE_ONE.md)

## 单机隧道基础拓扑（多机部署见上文）

本方案供同一家庭从普通浏览器访问。云端运行完整家庭版和唯一一份可写的 SQLite，学生与家长在家和外出时都打开同一个 HTTPS 地址。可以使用域名，也可以使用可从公网直达的固定 IP。家庭 Windows 电脑运行 Ollama，并主动连接云服务器。家庭网络可以使用动态 IP 和运营商 NAT。

```text
手机、平板、电脑 → HTTPS 地址 → 云端 Caddy → 127.0.0.1:8766 家庭版 → 云端 SQLite
                                                 ↓ 调用模型
                                      云端 127.0.0.1:11434
                                                 ↓ SSH 隧道
                                      家庭 127.0.0.1:11434 Ollama
```

学生资料、作答笔迹、打卡附件、评分和模型调用记录保存在云端。需要家庭模型的请求通过隧道发送相应的题目、打卡文字、图像、笔画信息或语音转写文本。视频评分只传截图，原视频保存在云端。请在上传前检查画面和文字，避免附带无关的个人信息。

家庭电脑关机时，云端仍可登录、答题、同步和管理家庭任务。已提交的家庭打卡、作业和田字格书写可由管理员复核评分。依赖家庭模型的口语对话与部分讲解需等电脑上线。

## 1. 准备云主机和访问地址

以下命令面向使用 systemd 的 Debian/Ubuntu，要求 Python 3.11 或以上。使用域名时，在 DNS 中把 A 记录指向云服务器，启用 IPv6 时同时核对 AAAA。使用公信证书的常规配置在 TCP 443 提供 HTTPS，TCP 80 用于跳转或证书验证。若云商只分配高位 TCP 端口，可按下文的「家庭证书与高位端口」配置。管理员和家庭隧道使用云商分配的 SSH 端口；Python 和 Ollama 仅在回环接口监听。[Caddy 自动 HTTPS](https://caddyserver.com/docs/automatic-https)

在云端安装 Git、Python venv、OpenSSH Server 和 Caddy 2，将**包含本指南与部署文件的项目版本**完整放在 `/opt/mathatlas`，包括 `dist/client` 内的题图、脚本与资源。可以检出对应的 Git 版本，或上传已核对的程序文件。下列命令从该目录执行，程序和虚拟环境由系统管理员维护。[Caddy 官方安装说明](https://caddyserver.com/docs/install)

```sh
cd /opt/mathatlas
python3 --version
sudo python3 -m venv .venv
sudo .venv/bin/python -m pip install Pillow
sudo useradd --system --user-group --home-dir /var/lib/mathatlas --shell /usr/sbin/nologin mathatlas
sudo install -d -m 0700 -o mathatlas -g mathatlas /var/lib/mathatlas
sudo install -d -m 0755 /etc/mathatlas
```

账号和目录的创建只需执行一次。作业视频会占用临时目录与数据库所在磁盘，预留足以容纳上传、持久化和备份的空间。按家庭网络上传速度检验大视频，如需约束大小，应同步告知学生具体限额。

## 2. 初始化云端主库

**新家庭**运行以下命令，交互设置管理员密码，记下输出的管理员用户名。**已有家庭**先按文末的切换步骤恢复备份，使用原管理员账号。再次运行设置工具会更新管理员密码。

```sh
sudo -u mathatlas -H .venv/bin/python admin_setup.py --database /var/lib/mathatlas/lan.sqlite3
```

网站启动后，家长用管理员账号登录 `/admin`，选择「账号管理 → 新增学生」，填写用户名，选择年级，输入并确认密码后提交。新学生即可在站点首页登录，已有学生继续使用原账号。

公网模式默认关闭学生自助注册。管理员在后台新增学生无需开启自助注册。若在启动命令中添加 `--allow-registration`，所有能访问该站点的人均可自行注册。

如果网站尚未启动或无法使用后台，运维人员也可以登录云主机，在项目目录运行以下命令。每名学生执行一次，按提示输入用户名、年级和密码，再确认密码。终端不会显示输入的密码。网站运行期间也可以使用此命令。

```sh
sudo -u mathatlas -H .venv/bin/python student_setup.py --database /var/lib/mathatlas/lan.sqlite3
```

## 3. 启用网站服务和 HTTPS

在云端将第一行改为实际域名或公网 IPv4。服务进程使用北京时间，保持每日打卡和挑战的换日时间与家庭版一致。Caddy 逐请求重设上游 Host、HTTPS 标记与单个对端 IP，保留浏览器的 Origin。应用据此签发 Secure Cookie，并按客户端 IP 限制登录尝试。有其他 CDN 或负载均衡器时，应另行设计可信代理边界。[Caddy 反向代理](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

```sh
atlas_site=learn.example.org
printf 'PUBLIC_ORIGIN=https://%s\n' "$atlas_site" | sudo tee /etc/mathatlas/site.env > /dev/null
sudo install -m 0644 deploy/mathatlas.service /etc/systemd/system/mathatlas.service
sudo systemctl daemon-reload
sudo systemctl enable --now mathatlas
sudo systemctl status mathatlas --no-pager
```

从域名切换到 IP 或更换访问地址时，更新同一份 `site.env` 后执行 `sudo systemctl restart mathatlas`，让已运行的服务读入新来源。

**域名入口**使用常规站点模板。

```sh
sed "s/learn\.example\.org/$atlas_site/g" deploy/Caddyfile | sudo tee /etc/caddy/mathatlas.caddy > /dev/null
```

**IP 入口**使用 Caddy 2.11.9 验证过的 IP 站点模板。确认 `atlas_site` 已设为云服务器实际公网 IPv4，再生成配置。文件中的 `203.0.113.25` 为文档保留地址。模板显式选择 Let’s Encrypt 的生产 ACME 接口与 `shortlived` 配置，由 Caddy 管理续期。证书覆盖指定 IP，有效期 160 小时。[Let’s Encrypt IP 证书](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability) [Caddy ACME 配置](https://caddyserver.com/docs/caddyfile/directives/tls#acme)

```sh
sed "s/203\.0\.113\.25/$atlas_site/g" deploy/Caddyfile.ip | sudo tee /etc/caddy/mathatlas.caddy > /dev/null
```

用 `sudoedit /etc/caddy/Caddyfile` 在站点块外增加一行 `import /etc/caddy/mathatlas.caddy`，保留已有站点。**IP 入口还需**在文件开头的全局 `{ ... }` 块中加入 `default_sni 你的实际公网IPv4`。若无全局块，在文件最前面建立一个。浏览器直接访问 IP 时常会省略 TLS 服务器名称。有些 VPS 通过一对一 NAT 接收流量，这个设置让 Caddy 仍能选择公网 IP 对应的证书。与其他业务共用同一个 Caddy 时，先确认它们对无 SNI 客户端的默认证书要求。[Caddy default_sni](https://caddyserver.com/docs/caddyfile/options#default-sni)

从外部验证点访问该 IP 时，HTTP-01 需要公网 TCP 80 的 `/.well-known/acme-challenge/` 到达 Caddy，TLS-ALPN-01 需要公网 TCP 443 的验证握手到达 Caddy。IP 证书至少需要其中一条验证路径，并需要 Caddy 能经出站 TCP 443 联系证书服务。确认云安全组、主机防火墙以及提供商 NAT 映射覆盖所用入口。只分配随机高端口的共享公网 IP，如果两条标准验证路径都由其他租户或提供商控制，就无法凭高端口为这个 IP 验权。同样的条件也适用于托管在家庭 NAS 的公网入口。本方案的家庭模型端只发起出站 SSH，家庭侧的 NAT 不影响云端证书。[Let’s Encrypt 验证类型](https://letsencrypt.org/docs/challenge-types/) [ACME 防火墙说明](https://letsencrypt.org/docs/integration-guide/#firewall-configuration)

验证配置后加载站点。从外网使用系统信任库检查 HTTPS 响应。

```sh
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
curl --fail --show-error --silent --head "https://$atlas_site/"
```

用浏览器打开相同地址的 `/` 和 `/admin`。手机可以直接请求麦克风权限。使用 IP 证书时，让 Caddy 持续运行并保留其可写数据目录和验证端口。在第一轮续期后检查证书到期日已延后，并持续监测剩余有效期与续期错误。公网 IP 变更时要更新网站来源、Caddy 站点与默认服务器名、SSH 目标地址，再为新 IP 申请证书。错误排查可查看 `sudo journalctl -u mathatlas -u caddy -n 80 --no-pager`。502 时核对 Python 服务及监听端口。首页或提交返回 403 时检查访问地址、代理头和浏览器实际来源。

### 家庭证书与高位端口

对只能使用指定公网端口的家庭设备，可使用[独立 Caddy 配置](../deploy/Caddyfile.family-ip)。示例把公网 TCP 35443 映射到云主机 TCP 35443，Python 服务的 `PUBLIC_ORIGIN` 为 `https://203.0.113.25:35443`。将模板里的示例 IP、端口和 Python 上游地址换成实际值。若内外端口不同，Caddy 站点地址写内侧监听端口，`header_up Host` 和 `PUBLIC_ORIGIN` 都写浏览器访问的公网地址与端口。

给该 Caddy 进程分配独立、持久的可写数据目录，限制为服务账户可读写。用 `caddy validate --config 路径 --adapter caddyfile` 校验后启动。该模板关闭管理接口，更改配置后重启对应的 Caddy 服务。更换机器时保留同一份 CA 数据，以便已配置的设备继续信任续签的网站证书。

在已验证服务器身份的 SSH 会话中，从 Caddy 数据目录的 `pki/authorities/mathatlas-family/root.crt` 导出根证书公钥。以下命令将证书转换成便于安装的 DER 文件。安装前核对其 SHA-256 指纹，CA 私钥留在服务的受限目录。

```sh
openssl x509 -in root.crt -outform DER -out MathAtlas-Family-Root.cer
openssl x509 -in root.crt -noout -fingerprint -sha256
```

Windows 可将 `.cer` 导入「当前用户 → 受信任的根证书颁发机构」。iPhone 和 iPad 安装描述文件后，在「设置 → 通用 → 关于本机 → 证书信任设置」打开该家庭根证书的完全信任。从家庭成员的另一网络访问带端口的 HTTPS 地址，验证学生登录、提交作业和家长后台。新设备需要先安装同一份家庭根证书。[Apple 证书信任说明](https://support.apple.com/zh-cn/102390)

### 域名使用公网高位端口

云商只开放高位端口时，可以给域名申请公信证书，家庭成员用同一个带端口的 HTTPS 域名登录。DNS-01 通过 DNS 的 TXT 记录验证域名控制权。家庭设备仍须能访问该公网端口。[Let's Encrypt 验证方式](https://letsencrypt.org/docs/challenge-types/)

1. 将域名的 A 记录设为云商分配的公网 IP，从公共 DNS 和云服务器核对。只有在已配置可用的公网 IPv6 入口时才设置 AAAA。
2. 在服务器通过 DNS 插件申请证书，给续期任务配置同一份受保护的 DNS 凭据。家庭站使用 Duck DNS 时可用 Certbot 的 `dns-duckdns` 插件。以不回显的方式录入 token，保存在仅运维账户可读的文件中。[插件说明](https://github.com/infinityofspace/certbot_dns_duckdns)
3. 将证书完整链和匹配的私钥交给 Caddy，限制私钥读取权限。代理的上游 Host 和家庭版的 `PUBLIC_ORIGIN` 都要使用新域名和公网端口，原样传递浏览器的 Origin。先在独立测试库用测试账号验证登录、刷新后读取进度、家长入口和跨来源拒绝。
4. 切换前等已打开的学习页面完成同步，备份正在使用的 Caddy 配置、站点环境文件和一致的 SQLite 快照。旧 IP 的 GET、HEAD 请求可以临时跳转到新域名，旧页面的写入请求应提示重新打开。新域名需要重新登录。新设备直接打开新域名，旧 IP 的 HTTPS 跳转仍须先通过旧证书验证。
5. 从公网按域名检查证书链、登录页和未登录接口。用 Certbot 的 `renew --dry-run` 验证续期，配置定时任务，在续期后重新加载证书并验证入口。若切换核验失败，恢复原 Caddy 配置和站点环境文件，重启服务并核验原入口，保留当前学习数据。

现有云端家庭版使用带端口的 HTTPS IP 入口。此前验证的域名不再作为登录入口。家庭成员请使用家长提供的完整 IP 地址，并按上文安装和信任家庭根证书。

## 4. 从家庭 Windows 接入 Ollama

家庭电脑安装并启动 Ollama，保持模型服务只监听 `127.0.0.1:11434`。在 Windows PowerShell 下载模型并创建隧道密钥。

```powershell
ollama pull qwen3-vl:4b-instruct
ollama list
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\mathatlas_ollama"
```

生成密钥时使用新的文件名，保留私钥在家庭电脑。将 `mathatlas_ollama.pub` **公钥**交给云主机管理员。云端为隧道设置单独的账户，假设公钥上传到了当前运维账号的 `~/mathatlas_ollama.pub`。

```sh
sudo useradd --create-home --user-group --shell /usr/sbin/nologin atlas-tunnel
sudo install -d -m 0700 -o atlas-tunnel -g atlas-tunnel /home/atlas-tunnel/.ssh
sudo install -m 0600 -o atlas-tunnel -g atlas-tunnel ~/mathatlas_ollama.pub /home/atlas-tunnel/.ssh/authorized_keys
```

保留当前运维 SSH 连接，在 `/etc/ssh/sshd_config` **末尾**加入以下块，仅对隧道用户生效。若主机已在 `/etc/ssh/sshd_config.d/` 中配置 `Match User atlas-tunnel`，直接更新已有的专用块。SSH 管理端口以服务器实际配置为准。[OpenSSH 转发权限](https://man.openbsd.org/sshd_config)

```text
Match User atlas-tunnel
    AuthenticationMethods publickey
    MaxSessions 0
    AllowTcpForwarding remote
    AllowStreamLocalForwarding no
    PermitListen 127.0.0.1:11434
    GatewayPorts no
    ClientAliveInterval 30
    ClientAliveCountMax 3
```

运行 `sudo sshd -t`。在当前 SSH 会话中执行以下命令，核对专用账户的生效配置显示 `clientaliveinterval 30` 与 `clientalivecountmax 3`。这让云主机在家庭电脑睡眠或网络突然中断时，约 90 秒后回收失去响应的连接，并释放模型转发端口。

```sh
atlas_client_ip=${SSH_CONNECTION%% *}
sudo sshd -T -C "user=atlas-tunnel,host=$atlas_client_ip,addr=$atlas_client_ip" | grep '^clientalive'
```

通过后用 `sudo systemctl reload ssh` 重载，并另开会话确认运维账号仍可连接。新设置随下一条隧道连接生效。从可信云控制台记录 `sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` 显示的主机指纹。在家庭 Windows 用户的 `%USERPROFILE%\.ssh\config` 加入以下条目，将 `HostName` 换成实际域名或公网 IP，将 `Port` 换成实际 SSH 端口。

```text
Host mathatlas-model
    HostName learn.example.org
    Port 22
    User atlas-tunnel
    IdentityFile ~/.ssh/mathatlas_ollama
    IdentitiesOnly yes
```

家庭电脑先运行 `ssh -o HostKeyAlgorithms=ssh-ed25519 -N -T mathatlas-model`，核对主机指纹后接受并按 Ctrl+C 结束。加密私钥可用已启用的 Windows `ssh-agent` 和 `ssh-add "$env:USERPROFILE\.ssh\mathatlas_ollama"` 解锁，确认该用户在新登录后也能非交互认证。从项目目录启动隧道。

```powershell
.\deploy\start-ollama-tunnel.ps1
```

脚本在云端的 `127.0.0.1:11434` 监听，每条连接都经 SSH 送到家庭端的 `127.0.0.1:11434`，掉线后每 10 秒重试。在云服务器运行 `curl -fsS --max-time 6 http://127.0.0.1:11434/api/version` 和 `curl -fsS --max-time 6 http://127.0.0.1:11434/api/tags`，应看到 Ollama 版本和 `qwen3-vl:4b-instruct`。若家庭端能返回版本、云端已有监听却持续超时，用 `sudo ss -ltnp 'sport = :11434'` 查看监听者，核对该 PID 的用户与启动时间。若确认为启用保活前遗留的失联 `atlas-tunnel` 会话，可结束该专用 SSH 子进程，等计划任务重连后重新请求版本和模型列表。路由器无需映射任何家庭端口。[OpenSSH 远程转发](https://man.openbsd.org/ssh)

**登录后自动恢复。** 先用 Ctrl+C 关闭手动脚本，在同一 Windows 用户的 PowerShell 从项目目录创建计划任务。Ollama 也需要在该账号登录后启动。家庭电脑睡眠期间模型暂停，唤醒后隧道会重连。

```powershell
$tunnel = (Resolve-Path .\deploy\start-ollama-tunnel.ps1).Path
$identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "{0}"' -f $tunnel
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity
$principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'MathAtlas-Ollama' -Action $action -Trigger $trigger -Principal $principal -Settings $settings
Start-ScheduledTask -TaskName 'MathAtlas-Ollama'
```

## 5. 按功能安装依赖

| 功能 | 运行位置与准备 |
| --- | --- |
| 题库、同步、家庭任务、奖励及游戏 | 云端 Python、静态目录、SQLite。批量生成家庭任务时，提示词和孩子的年级会发送至家庭 Ollama。请勿在提示词中填写孩子姓名等个人信息。模型离线时可用模板草稿或手动添加任务，均需家长确认后才分配。 |
| 家庭任务打卡 | 云端 SQLite 保存附件，学生本人和管理员可查看。照片经 Pillow 处理，上传上限 2 MB。视频上限 50 MB，需 FFmpeg 和 ffprobe。代理需额外容纳 4 KB 打卡信息。任务名称、类别、完成条件、文字和照片或最多三帧视频截图发送至家庭 Ollama。模型无法据此核实声音、持续时长或笔顺。 |
| 作业打卡 | 云端用 Pillow 处理照片，用 FFmpeg 和 ffprobe 提取视频中段画面，交给家庭 Ollama 评分。作业视频没有单文件大小限制，请为临时目录、数据库和备份预留空间。 |
| 田字格书写 | 云端用 Pillow 绘制笔迹图和范字图，连同目标字、笔顺及每笔的起点、中点和终点交给家庭 Ollama。学生点「检查书写」预览，点「提交书写」才记录作答。 |
| 英语口语 | 云端安装 FFmpeg 和 `openai-whisper`，用服务账号下载 `base` 模型并预留 CPU、内存及磁盘。云端转写，家庭 Ollama 生成对话与反馈。 |
| 朗读 | 浏览器可用自身音色朗读。Debian/Ubuntu 主机运行 `sudo apt install espeak-ng` 并重启网站服务，即可为手机和平板提供普通话和美式英语离线朗读。在线中文音色的配置见 README。Windows 主机可使用系统语音。 |
| 订阅讲解与额度 | 多机模式由个人电脑独立提供。旧版单机模式依赖后端所在主机的 Codex CLI。 |

家庭局域网版和自建公网版均支持管理员复核。模型不可用或无法判定时，以下记录会保留给家长处理。家长修正后保留 AI 原评。

- **家庭任务**在「家庭任务 → 孩子姓名 → 打卡审核」处理，已确认或退回的打卡可在「家庭成长记录 → 打卡记录」修正。选择自动确认时，仅 AI 判定达标的任务会自动发放积分和经验。家长修正任务评分后，60 分及以上确认完成，低于 60 分退回。可另填书写评分。
- **作业打卡**在「账号管理 → 学生姓名 → 作业打卡 → 查看与修正」评分。待评分的作业计入每天 10 份的上限，暂不发星。保存评分会重算星数，60–89 分得 1 星，90–100 分得 2 星。
- **田字格书写**在「账号管理 → 学生姓名 → 作答记录」展开该条作答，点「修正手写评分」。60 分达标，保存后重新计算练习奖励和错题记录。待复核的书写暂不计奖励或错题。

云端需要视频和口语时可执行以下命令，最后一条预热模型，以便在开放口语前发现依赖或资源问题。

```sh
sudo apt install ffmpeg
sudo /opt/mathatlas/.venv/bin/python -m pip install openai-whisper
sudo -u mathatlas -H /opt/mathatlas/.venv/bin/python -c 'import whisper; whisper.load_model("base")'
```

### 原家庭电脑重新接入语音服务

**已有语音启动任务且原配置仍然有效时，只需登录 Windows 并联网。** 正式站保留了原电脑的语音通道，兼容旧版服务。无需更新原电脑程序、重新配置云端或修改手机和平板上的网址。按用户登录触发的任务要等原用户登录后才会运行。

| 正式站电脑 | 云端语音端口 | Windows 本机端口 | 登录后由谁启动 |
| --- | --- | --- | --- |
| 原家庭电脑 | 18779 | 18779 | 沿用原启动方式，按旧指南设置的计划任务名为 `MathAtlas-HomeSpeech` |
| 新电脑 | 18780 | 18779 | 当前 Windows 用户的「IMO Speech」启动项 |

两台电脑各自在本机监听 `127.0.0.1:18779`。云端用不同端口区分它们。不要把新电脑的 `-RemotePort 18780` 复制到原电脑，也不要在同一台电脑上重复设置两种启动方式。

#### 确认已经接入

1. 用设置启动任务的 Windows 账号登录，保持电脑唤醒并联网。等待约一分钟，让语音服务和连接启动。
2. 家长进入 `/admin#settings`，在「AI 服务机器」点「刷新服务机器」。按 Windows 设备名称找到该电脑的「语音合成」行。显示「在线」或「工作中」就表示语音服务已连接。Ollama 和语音服务分别显示连接状态。
3. 在学生页「音色设置」里试听中文和英文，再刷新后台。新版服务会列出支持的音色，旧版可能只显示「旧版语音服务」。要确认哪台电脑实际合成了声音，可查看「最近连接或合成」中的时间。另一台电脑接单或命中音频缓存时，本机时间可能不变。

#### 仍然离线时

| 看到的情况 | 检查方法 |
| --- | --- |
| 原电脑的语音行显示「离线」 | 打开原电脑的「任务计划程序 → 任务计划程序库」，找到 `MathAtlas-HomeSpeech`，检查是否已启用、登录触发用户和脚本路径是否正确。若任务已就绪但尚未运行，可右键选「运行」，稍后刷新后台。 |
| 没找到计划任务 | 按 `Win + R`，输入 `shell:startup`，查看是否已有「IMO Speech」或原来的语音快捷方式。两处都没有且未采用其他启动方式时，再按[下方说明](#使用家庭-windows-电脑的中英文音色)恢复登录启动，原电脑沿用 18779。 |
| 启动任务正在运行，后台仍显示离线 | 核对原任务使用的 Python 和脚本路径、网络连接及原语音隧道配置。启动脚本会定期重试已退出的服务或连接，无需反复启动。 |
| 后台在线，试听却提示使用离线音色 | 连接正常时，特定音色仍可能暂时无法合成。先试听慧慧或瑶瑶，再试听晓晓和 Jenny。若只有在线声音失败，检查启动参数是否包含 `-OnlineXiaoxiao`、`-OnlineEnglish`，以及微软语音服务连接和依赖。等待 10 秒后重试。 |

原电脑保持离线时，其他可用电脑仍可接单。如果所有家庭电脑都无法提供所选音色，正式站会使用云端普通话或美式英语离线朗读。自建 Linux 站点需要安装 `espeak-ng` 并重启网站服务，才能提供这两种离线音色。

### 使用家庭 Windows 电脑的中英文音色

以下是首次安装或恢复旧版单机配置的步骤。多机站点请按[多台语音主机的配置与切换](#多台语音主机的配置与切换)中分配的端口配置，保留其他电脑已有的转发和音色设置。正式站原电脑仅需恢复启动任务时，可直接看第 4 步，并核对第 5、6 步的在线音色参数。

学生从原来的 HTTPS 网站打开「音色 → 中文音色」，可试听「晓晓」「慧慧」和「瑶瑶」。启用晓晓后，尚未手动选择音色的学生默认使用晓晓。云服务器经 SSH 把中文片段交给 Windows 电脑。晓晓通过微软的在线朗读服务合成，慧慧和瑶瑶在 Windows 本机合成。电脑需要开机并联网。

1. 在 Windows 项目目录运行 `python -c "import host_speech; print(list(host_speech.installed_voices()))"` 查看本机音色。下面的配置使用 `Microsoft Huihui` 和 `Microsoft Yaoyao`，请只填写本机确有的中文音色名称。
2. 在第 4 节的 SSH 隧道账户上，把 `PermitListen` 更新为 `127.0.0.1:11434 127.0.0.1:18779`。如果该公钥在 `authorized_keys` 中也限制监听地址，在同一把公钥的现有选项中追加 `permitlisten="127.0.0.1:18779"`。检查 `sshd -t` 并重载 SSH。语音单独建立 SSH 连接，两端均监听回环地址。
3. 在云端运行 `sudo systemctl edit mathatlas`，写入下列设置，保存后重启 mathatlas：

```ini
[Service]
Environment="MATHATLAS_HOME_VOICES=Microsoft Huihui,Microsoft Yaoyao"
```

4. Windows 用户可运行 `.\deploy\start-home-speech.ps1` 启动语音和隧道。需要登录后自动启动时，沿用第 4 节的登录任务设置，任务名用 `MathAtlas-HomeSpeech`、脚本用 `deploy\start-home-speech.ps1`。可传 `-Python` 指定已安装的 Python 可执行文件。将 `home_speech.py`、`host_speech.py`、`host-speech.ps1` 和 `deploy\start-home-speech.ps1` 放在固定目录，保留此目录结构。刷新学生页面即可试听。

5. 要启用晓晓，在 Windows 语音服务使用的 Python 环境中安装 `edge-tts==7.3.1` 和 `imageio-ffmpeg==0.8.1`。用这个 Python 运行服务，在启动脚本或登录任务的参数中加入 `-OnlineXiaoxiao`。云端的 `MATHATLAS_HOME_VOICES` 使用 `zh-CN-XiaoxiaoNeural,Microsoft Huihui,Microsoft Yaoyao`，重启网站后刷新练习页即可试听。晓晓需要电脑能连接微软的在线服务。

6. 英文在线音色与晓晓共用同一套依赖和 SSH 连接。在 Windows 启动参数中加入 `-OnlineEnglish`，并将 `en-US-JennyNeural,en-US-GuyNeural,en-GB-SoniaNeural` 追加到云端的 `MATHATLAS_HOME_VOICES`。重启 Windows 朗读任务和网站服务后，可在英语题的「音色 → 英文音色」中试听 Jenny（美式女声）、Guy（美式男声）和 Sonia（英式女声）。

### 在公网网站启用微软晓晓

1. 登录 Azure 全球门户，选择订阅，创建「语音服务」资源，选择资源组、区域和定价层。想先免费试用时可选 Free F0，神经网络语音合成每月有 50 万个免费计费字符。创建后进入资源的「密钥和终结点」，查看「密钥 1」和区域代码（例如 East Asia 为 `eastasia`）。[Azure 门户](https://portal.azure.com/) · [语音服务快速入门](https://learn.microsoft.com/zh-cn/azure/ai-services/speech-service/get-started-text-to-speech) · [官方定价](https://azure.microsoft.com/zh-cn/pricing/details/speech/)
2. 在云主机的项目目录安装配置命令。密钥只在交互式终端的隐藏提示中输入。

```sh
sudo install -m 0755 deploy/configure-azure-speech.py /usr/local/sbin/mathatlas-configure-speech
sudo /usr/local/sbin/mathatlas-configure-speech
```

3. 命令用“欢迎试听晓晓。”验证实际合成。验证通过后，它把凭据写入仅 root 可读的 `/etc/mathatlas/azure-speech.json`，由 systemd 在 mathatlas 启动时提供给服务。轮换密钥时再次运行同一命令。已有部署也可通过 `SPEECH_REGION` 和 `SPEECH_KEY` 提供凭据。
4. 刷新学生页面，打开「音色 → 中文音色」，选择「晓晓（微软 Azure）」并试听。网站将要朗读的中文片段发送给微软，手机从网站接收音频。Azure 暂时不可用时，有离线中文音色的主机会自动接续朗读。

## 6. 验收、迁移与回退

### 语文学习首次上线

2026 年 12 月 9 日，家庭站在现有站点程序上合入 [语文学习版本 87f0abb](https://github.com/Haiezan/IMO/commit/87f0abbe172a1fcb9dde2c66c4b9efca63500c20)。已部署文件共 40 个，逐项核对 SHA-256，并保留正式站原有基础题库、导航差异与服务配置。学生从 `/login#chinese` 登录，家长从 `/admin#chinese` 进入管理。

首批书架包括《窗边的小发现》《小小语文工坊 · 专项与拓展》《桥边的小书架 · 一年级分级阅读》《观察与表达 · 四年级阅读写作》和《小学必背诗文》。必背选编收录 75 篇古诗词及 4 篇文言文。本地教材 PDF、预览账号和预览学习记录保存在本地。云端具备普通话合成、离线语音识别、OCR、笔顺数据，以及通过现有家庭隧道使用的 AI 模型。

在正式库副本上两次执行迁移与教材发布，核对完整性、外键及书架。候选版本在独立家庭库验证了登录、选课、语音读题、草稿恢复、判题、积分、报告、AI 评语，以及合成录音和测试图片的识读。候选学生页面通过 Chrome 的语文、英语、奥数、家庭功能和导航回归。此次家庭界面回归跳过依赖本地 FFmpeg 的视频播放子项。

正式库新增 27 张语文表。切换流量前逐表比对原有业务数据，账号、历史作答和积分账本均一致。首次健康检查误用了回环地址，程序按预案回退并保留数据库。更正为 Caddy 实际监听地址后重新切换成功。上线后从公网验证学生和家长入口、连读选项的脚本及未登录接口的访问限制，并在生产库以只读方式验证书架、课文与报告。

该次发布的受限目录是 `/opt/mathatlas/releases/chinese-20261209-87f0abb`。其中 `before.sqlite3` 为首次切换前的一致性备份，`manifest.json`、`app.before` 和 `candidate` 保存文件校验和与版本。需要回退本次发布时，先核对在线文件仍与清单匹配，再从该目录执行 `bash rollback.sh`。脚本先备份最新数据库，再恢复对应旧程序和服务配置，保留上线后的学习记录。后续版本上线后应使用对应版本的回退清单。

### 正式家庭书架导入十二册语文课本

2026 年 12 月 9 日，家长确认后将一至六年级上下册共 12 册教材加入正式家庭书架。学生登录后在「语文练习 → 我的教材」依次选「筛选年级」「筛选册别」「选择教材」。一年级上册可展开单元读课文、练习；其余 11 册点「打开原书」翻页。正式书架现有 17 套内容，四上、五上标有「2026 秋预览版」。

导入前完成 SQLite 一致性备份、完整性和外键检查，当时正式库没有教材私有目录。在备份副本上两次导入并验证去重。正式发布使用单个数据库事务，保留原有 5 套的发布版本。12 份 PDF 的 SHA-256 均与本地核对件一致。学生权限下抽查每册首页、中间页和末页，共 36 页；Chrome 在独立测试库逐一选择全部年级与册别并打开对应原页。公网未登录访问原页返回 401。

受限批次目录为 `/opt/mathatlas/releases/textbooks-20261209-mxg3thcv`，包含上线前快照、校验值和本批清单。仅需撤回本次上架时，可在该目录执行 `bash withdraw.sh`。脚本会先备份当前数据库，再按发布修订号撤下本批教材；如家长已编辑则中止。已在独立副本核对撤回后仍可见此前的 5 套，所有学习记录和原书文件继续保留。

### 迁移整个家庭站点

先用测试入口、独立数据目录与测试账号排练。要迁移现有家庭，按以下顺序保留一次明确的切换点。

1. 使用项目的 SQLite 在线备份工具对本地数据库生成一致性快照，将快照经 SSH 传送至云端的私有位置，核对两端 SHA-256。演练使用副本。如果云端已有数据，把演练库与正式库放在不同路径。[家庭备份说明](FAMILY_MIGRATION.md)
2. 正式切换时停止本地学生和管理员写入，关闭旧家庭服务，再做最后一次快照和校验。停止云端测试实例，将最终快照安装到**新建且空的正式数据目录**，文件权限为 `mathatlas:mathatlas` 和 `0600`，主库路径与 systemd 单元一致。保留旧库以及测试目录，避免与旧的 `-wal`、`-shm` 混用。启动云端服务，让家中与外出的所有设备使用同一 HTTPS 地址。
3. 手机关闭 Wi-Fi，从蜂窝网络验证学生和家长分别登录、错误密码被拒绝、答题后另一设备能读到进度、家长审批任务和积分一致。验证学生自助注册已关闭。在原站点浏览器保存的偏好或报告，需要时在旧浏览器中单独保留。
4. 用测试作业检查照片和视频评分、家长回看和视频跳播。通过 HTTPS 允许麦克风，实测口语转写、对话、练习讲解。断开家庭隧道，再做一道普通练习并核对同步。恢复隧道后重新调用模型。重启云服务与家庭登录任务，核对账号记录、模型连接和监听地址。
5. 上线后仍用 `tools/backup_family.py` 从云端主库生成新快照，按家庭可接受的丢失窗口决定频率，将副本保存于仅授权人员可读的异机位置，并实际演练恢复。回退时先停止云端写入、保存最新快照。若需保留上线后的记录，用该快照在兼容版本的本地程序和新数据库路径上验证后再开放本地服务。切回旧快照会回到其记录时刻。

### 已运行的家庭站点更新奥数练习

2026 年 12 月 3 日的云端家庭版发布了 19 个文件。该站的程序目录是 `/opt/mathatlas/app`。学生和家长页面使用资源版本 `20261203-math1`。已有站点可用 `systemctl show mathatlas -p WorkingDirectory -p ExecStart` 核对实际程序目录和主库路径。[发布与验收记录](../README.md#2026-年-12-月-3-日云端家庭版发布记录)

**以站点现有程序为基础制作候选版。** 本次正式站的 `index.html` 和 `admin.html` 沿用原有基础题库，仓库完整版另加载 `expand-*.js`。发布时保留了站点的 `subjects.js` 和 `reward_wallet.py`，在 `growth.js` 中只加了全科错题集入口，并保留 `app.js` 和 `progress_validation.py` 中的基础题判题逻辑。后续更新先比对这些文件，在独立测试库上验证基础题、奥数、英语和钱包。

**核对已发布版本。** 本次私有版本目录中的 `app.before` 是旧程序，`candidate` 是经验证的候选版。下面的只读命令按 `manifest.json` 核对发布前后的 SHA-256，新增文件的 `before` 为 `null`。在有读取权限的终端输入版本目录的绝对路径。活动目录若已有后续版本，先查阅后续发布清单，确认差异来源。

```sh
printf '私有版本目录：'
read -r atlas_release
python3 - "$atlas_release" /opt/mathatlas/app <<'PY'
import hashlib, json, sys
from pathlib import Path

release, active = map(Path, sys.argv[1:])
manifest = json.loads((release / "manifest.json").read_text(encoding="utf-8"))
if len(manifest) != 19:
    raise SystemExit("请核对 2026 年 12 月 3 日的发布清单")
for folder, version in [(release / "app.before", "before"), (release / "candidate", "after"), (active, "after")]:
    for name, hashes in manifest.items():
        path = folder / name
        actual = hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else None
        if actual != hashes[version]:
            raise SystemExit(f"{folder.name} 文件有差异：{name}")
    print(folder.name, "校验通过")
PY
```

**后续切换与回退。**

1. 请学生在各设备上等到「已同步」，暂停使用。停服后备份当前程序和主库。该次发布在私有目录保留了校验通过的 `lan.before.sqlite3`，并用 `baseline.json` 记录切换前 61 张表的行数和内容摘要。奥数更新无需迁表。[家庭备份与回退](FAMILY_MIGRATION.md#奥数练习升级与回退)
2. 按本次清单成套更新 Python、学生和家长页面及其脚本、样式。每次发布或回退都给改动的静态资源换一个新的 `?v=` 值，在两个页面同步更新共同引用的资源。将最终文件摘要记入本次清单。
3. 启动 `mathatlas`，在开放写入前核对数据库完整性、外键和各表摘要。用浏览器从公网打开 `/` 和 `/admin`，在网络面板检查资源版本和响应。未登录访问 `/api/progress` 应返回 401。用测试账号核对跨设备续练、家长统计和原有基础练习。
4. 需要回退时，先重复第 1 步保存最新数据，再按已核实的版本清单恢复旧程序，保留当前主库。完成第 2、3 步的缓存更新和验证后再开放使用。后续发布也改过同一文件时，先在副本中合并回退内容并重新验收。
