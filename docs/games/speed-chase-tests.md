# 生死时速 · 本地验收记录

首次验收日期为 2026 年 12 月 12 日，移动端补测为 12 月 13 日。开发和运行环境为 Windows、Python 3.14、Node 24 与家庭版 SQLite。学生预览和自动化各用独立测试库，预览只绑定本机回环地址。随后按授权单独发布至云端家庭版。

## 发布复核

12 月 13 日发布前发现伙伴群岛已更新正式站，初版清单与站点不一致，停止切换。重新基于该站点合并，保留三份已有共享资源。部署包包含 28 个文件，见[发布与回退记录](../CLOUD_DEPLOYMENT.md)。

- 独立仓库候选通过本游戏 34 项 Node 测试与 96 项 Python 相关测试。站点副本使用本机临时库复测键盘与触屏。初次直载旧站的全套脚本时出现超时，复测使用 HTTP 持久连接和更大的请求队列，延长初次导航等待。最终 Chrome 完成 10 个视口的触控流程、实体键盘抓捕和逃脱、档案与反复进出。键盘抽样 1,577 个帧间隔，中位数 16.7 毫秒，P95 为 16.8 毫秒，14 个 WebGL 上下文均调用释放。
- 云端临时库通过 14 项 Python 测试。服务器没有 Node，跳过 1 项跨语言模拟，该项已在本地通过。正式账号未用于自动打字或结算。上线后检查 HTTPS 登录页、未登录接口响应、静态资源摘要、服务状态、数据库表数、记录数、完整性和外键。

## 12 月 13 日移动端补测

所有移动画面均为真实网页运行时的浏览器触控模拟截图。测试开启 is_mobile、has_touch 和 2 倍像素密度，按 CSS 像素保存。使用临时家庭库并实际点击键盘按钮。没有在 iPhone、iPad 或安卓真机上测试。

- `node --test (Get-ChildItem test_speed_chase*.cjs | Select-Object -ExpandProperty Name)` 通过本游戏 34 项。检查四种键盘状态到 95 个可打印字符的输入路径、重复点击抑制、盲拼隐藏、单词挑战胜负、场景取景、像素预算与报告。
- `python -B -X utf8 -m unittest test_speed_chase test_game_time test_games test_growth_awards test_english_engine` 通过 96 项，其中 15 项是本游戏后端测试。包括 52 局客户端引擎到 SQLite 的结算，以及按输入方式分组的跨月汇总、旧记录兼容、重复请求与共享教材额度。
- `python -B -X utf8 tools/check_speed_chase.py --touch --channel webkit --output <截图目录>` 在 Playwright WebKit 27.2 通过。触摸和实体按键不能在同一局混用。覆盖误击重试、提示开关、暂停恢复、中途旋转、单词挑战胜利、两种输入的报告切换、退出重进与课程进度。自动化逐键点按 `Hello 3#^a!` 的 11 次有效触键均正确，切换键盘层没有计入字符。中文盲拼首题在提示后完成并由教材模块核验，下一题恢复遮蔽。没有控制台、脚本或 HTTP 报错。
- 使用 `--touch --channel chrome` 在 Chrome 158.0.8127.108 重跑同组操作和 10 种视口，最终通过，未发现脚本、控制台或 HTTP 错误。首课输入 20 键后，触屏进度为 1/3，实体键盘为 0/3。中间一次重跑保存菜单截图超过 10 秒，单独给截图留出 30 秒后重测通过，游戏断言保持不变。
- `python -B -X utf8 tools/check_speed_chase.py --smoke` 完成 Chrome 158 实体键盘追捕、逃脱、剧情入口、窄屏和重复进出回归。1,821 个帧间隔中位数 16.7 毫秒，P95 为 16.9 毫秒，14 个 WebGL 上下文全部调用释放。此前一次并行运行时加载资源遇到连接拒绝，单独复测通过。

| 视口（CSS 像素） | 键盘 | 单键高度 | 三维赛道高度 |
| --- | --- | ---: | ---: |
| 390 × 844 | 手机自动 | 49 | 537 |
| 844 × 390 | 手机横屏 | 32 | 211 |
| 768 × 1024 | 平板自动 | 72 | 607 |
| 1024 × 768 | 平板自动 | 54 | 416 |
| 1024 × 768 | 手选紧凑 | 45 | 462 |

另测 320 × 568、568 × 320、667 × 375、740 × 360、915 × 412、1180 × 820，键盘没有超出屏幕。小尺寸横屏的键高最低约 27 像素，手指误触时推荐旋转至竖屏。验收时发现横屏开局提示盖住中文题目，已将提示移到赛道下沿，并增加位置检查。小屏竖向压缩顶部读数以避开角色。

[触屏菜单](screenshots/touch-home.png) · [主题选择](screenshots/touch-topics.png) · [手机追捕](screenshots/touch-chase.png) · [横向赛道](screenshots/touch-wide.png) · [五词挑战结算](screenshots/touch-result.png) · [小屏](screenshots/touch-320.png)

[平板大键](screenshots/touch-tablet.png) · [平板横屏](screenshots/touch-tablet-wide.png) · [数字键盘](screenshots/touch-numbers.png) · [中文盲拼](screenshots/touch-quiz.png) · [双输入报告](screenshots/touch-report.png)

## 范围与完成情况

| 阶段 | 实际交付 | 验收依据 |
| --- | --- | --- |
| 核心追逐 | 懒加载乐园卡片、城市、关节角色、警察追捕和小偷逃跑、计时、暂停、恢复、重试、退出 | 实际键盘驱动 Chrome 完成抓捕、逃脱，零错误挑战中误击失败，另有两侧胜负的引擎测试 |
| 课程与能力 | 9 阶段 27 课、测级、键盘与指法、升段、弱键和智能匹配 | 训练首课实际保存星级，Node 检查题库、输入过滤和帧率无关性，JS 和 Python 联合跑完整课表 |
| 玩法 | 9 章 18 关、6 地图、3 视角、3 组装扮、天气、冲刺、道具、障碍、竞速和幽灵 | 六张地图实拍。100 米完赛后重新开赛验证第五位幽灵选手。三档距离、道具状态、动作、词句条件以自动测试验证 |
| 家庭联动 | 已发布教材、盲拼、家庭游戏时间、个人报告、13 个成就、账号历史 | 临时教材中文盲拼实际保存，提示后的首答由英语模块核验。另测重复结算、并发、跨日、家长限制和账号隔离 |
| 体验与性能 | 声音、动态画质、减少动效、窄屏布局、资源释放、异常提示 | 测试多个视口、脚本错误、渲染取样与反复进入退出。听音、低端设备、浏览器兼容仍需更多真机覆盖 |

项目直接提供静态 JS 和 CSS，无前端打包步骤。模块并行开发，按功能做单测和整合验收，没有保存五个分别可部署的中间版本。独立三维页面用于检查关节、画质、镜头和场景，以下截图均来自完整家庭版游戏界面。

## 12 月 12 日执行记录

- `python -m compileall -q -x "[.]venv" .` 和 `python -X utf8 -m unittest discover` 通过，首轮全量为 582 项。增加超 200 局的自然周及月汇总后，`python -X utf8 -m unittest test_speed_chase test_game_time test_games test_growth_awards test_english_engine` 通过 91 项，包含新汇总测试及 50 局跨语言结算。两组测试有重叠。
- `node --test (Get-ChildItem test_*.cjs | Select-Object -ExpandProperty Name)` 最终全量通过 135 项，未跳过。为运行原有托管浏览器测试，临时安装 Playwright 到系统临时目录，用 NODE_PATH 指向该目录的 node_modules，并设置 IMO_WALLET_BROWSER 为 chrome。仓库无需安装新的 Node 运行依赖。
- 补充章节路线、报告周期和教材筛选测试后，`node --test test_speed_chase_ui.cjs test_speed_chase.cjs test_speed_chase_world.cjs` 通过 23 项，包含在上述 135 项中。Python 变更文件的编译检查与 `git diff --check` 通过。
- `python -X utf8 tools/check_speed_chase.py --output <截图目录>` 通过。Chrome 158.0.8127.108 使用 1366×820、1280×720、768×1024、390×844 视口。模拟失焦、长按和粘贴，检查跨标签页缓存事件及同步后局面保留，测试低画质和减少动效。完成多次重开、换图、退出、从个人档案查看报告和三次重新入园。未发生页面脚本、控制台或 HTTP 错误。
- Chrome 实测 4,201 个有 WebGL 绘制的动画帧间隔，中位数 16.7 毫秒，P95 为 16.8 毫秒。统计来自 Playwright 的动画帧回调与 WebGL 绘制计数，包含截图操作。创建并绘制过的 44 个上下文均收到释放调用。渲染单测也检查几何缓冲、路线分段、动作与道具池复用。这里未做长时间 GPU 内存曲线测试。测试机使用 RTX 3070 Ti，不能据此承诺低端机帧率。
- 调整窄屏取景并增加章节路线后，`python -X utf8 tools/check_speed_chase.py --channel msedge --smoke --output <截图目录>` 通过。Edge 158.0.4370.61 实测抓捕和逃脱都取得三星，检查章节路线和窄屏显示。1,604 个帧间隔的中位数为 16.7 毫秒，P95 为 16.8 毫秒，14 个 WebGL 上下文全部调用释放，没有脚本、控制台或 HTTP 错误。两个浏览器均基于 Chromium。
- `python tools/check_park_ui.py` 通过纸翼恢复和乐园入口，`python tools/check_park_ui.py --loading` 通过。三次冷启动乐园中位数 146 毫秒，乐园公共资源两项，未预加载 Three.js。另通过 `tools/check_math_center.py`、`tools/check_english_ui.py` 和 `tools/check_profile_collection.py`。
- `python -B -X utf8 tools/check_navigation.py` 最后单独运行时使用原脚本和默认超时通过，涵盖导航、个人档案、多尺寸和离线。此前有注册后的首页超过 5 秒、档案重新加载超过 12 秒的情况。诊断时将 Playwright expect 等待调至 45 秒的一轮也通过。未修改原脚本，需继续关注启动时间的波动。
- `python tools/check_magic_baseline.py` 对比的是原画室功能开关。并发测试首轮各 20 次，打开画室后乐园加载中位数高 19.9%，空闲同步 P95 高 76.0%，超过该脚本 15% 阈值。两组都含新游戏卡片，均未加载三维模块，这项对比无法单独量出本游戏增量。
- 单独运行上述画室基准复测通过。关闭和开启各 20 次，乐园耗时中位数分别为 560.95 和 567.55 毫秒，变化 +1.2%。空闲同步 P95 分别为 196.5 和 134.1 毫秒，变化 −31.8%。测试并发度对结果有影响。

### 验收中修复

- 初级追捕用时过短。调整起始间距和初级速度曲线，并将第一课目标调整为 20 个正确字符。
- 跑动时距离牌会遮挡靠近的角色。宽屏将距离牌移动至左侧，结局暂时隐藏，并调整双人镜头、障碍跳跃和菜单取景。
- 家庭同步和另一标签页写缓存可能重绘整个游戏。复用乐园已有的画面保护逻辑，补充运行中同步、档案直达和跨标签页事件回归。
- 失焦后控件已经暂停，测试再次点击后台按钮会等到超时。保留失焦暂停，把长帧保护调到 2.5 秒，并由测试检查当前阶段后操作。
- 反复短局会使近 200 局无法覆盖完整统计月。汇总采用家庭主机的北京时间日历并查询所有当期收据，单局明细仍限制为最近 200 局。

## 运行截图

[主菜单](screenshots/menu.png) · [追逐与键盘](screenshots/chase.png) · [结算](screenshots/chase-result.png) · [逃脱](screenshots/escape.png) · [四人竞速](screenshots/race.png) · [幽灵同场](screenshots/ghost.png)

[公园](screenshots/park.png) · [森林](screenshots/forest.png) · [雪地](screenshots/snow.png) · [沙漠](screenshots/desert.png) · [未来城市](screenshots/future.png)

[课程](screenshots/training.png) · [教材选择](screenshots/textbook.png) · [看中文拼写](screenshots/spelling.png) · [打字报告](screenshots/report.png)

[九章路线](screenshots/story.png) · [窄屏菜单](screenshots/menu-390.png) · [窄屏追捕](screenshots/play-390.png)

## 2026 年 12 月 13 日联机与语文验收

- `python -B -X utf8 -m unittest test_chase_match test_speed_chase test_game_time test_games test_growth_awards test_chinese_workshop test_partner_live` 通过 93 项。修改教材排序和输入校验后，复测 test_chase_match、test_speed_chase、test_chinese_units、test_chinese_workshop 共 39 项通过。两组有重叠。原有打字游戏 Node 测试 34 项通过。
- `python -B -X utf8 tools/check_chase_match.py <截图目录>` 使用临时库、三个独立 Chrome 会话及家庭原创样书。电脑、模拟手机和平板共同完成三人竞速，暂停再准备后手机点按实体画面中的 F 键。另测双人抓捕、房主选小偷、刷新后恢复、中文联机选词与双方胜负。四人同场和小偷逃脱另有服务端测试。
- 电脑和模拟手机均使用 Chrome 输入法组合事件验证拼音预编辑、整词确认、错误重试和历史查询。首轮发现组合输入确认后光标未推进，改用 compositionend 监听器读取确认内容。恢复场景测试等待每个窗口离开暂停面板后检查倒计时。部署候选文件在独立临时站复测通过，未记录脚本、控制台或 HTTP 错误。
- `python -B -X utf8 tools/check_speed_chase.py --smoke` 通过原有单人追捕与逃脱。Chrome 158 采集 1702 个样本，帧间隔中位数 16.7 毫秒，P95 为 16.9 毫秒，14 个 WebGL 上下文均释放。该数据只对应单人冒烟测试。
- 实机 iPad、第三方手机输入法和跨网络高延迟对局尚待验证。此次线上验证只读检查教材可用性，不向正式账号写入测试成绩。

## 2026 年 12 月 13 日角色装扮验收

- `node --test test_speed_chase*.cjs` 对应的 35 项测试通过。覆盖九种形象分别担任警察和小偷，检查运动姿势、冲刺残影、跳跃、滑行、三维坐标和资源释放，也检查真人形象优先于本地对手的分配。
- `python -B -X utf8 -m unittest test_chase_match test_speed_chase test_game_time test_games` 共 74 项通过。包括外观编号校验、旧金币门槛、重连时保留形象和不扣金币。
- `python -B -X utf8 tools/check_chase_match.py <截图目录>` 分别在本地与正式候选文件上通过。三个独立 Chrome 会话使用 1280 × 800、390 × 844 和 1024 × 768 视口。验证未解锁形象仅供预览、两种制服、转身、穿戴、刷新保留和联机共用房间名单。赤焰狐、云朵兔和薄荷龙同场完成竞速，另测警匪对战、中文选词和断线恢复。手机和平板采用浏览器模拟。
- 检查截图时发现制服切换后透明背景残留帽檐，已改为每次重绘前清空头像画布。复测未见残影。新增[装扮截图](screenshots/chase-cast.png)和[多人实跑截图](screenshots/chase-cast-race.png)。

## 边界与后续建议

1. 原有拼音课程继续练习拼音字母，新入口「中文打字」统计确认的实际字符。暂未拆分选词与按键耗时。
2. 原有「竞速挑战」使用本机 AI 和历史轨迹。「好友联机」使用服务端裁定的真人赛局，成绩独立，尚无跨房排行榜。
3. 原有单机结算收据支持页面内重发。新房间可在有效期内接管并恢复，尚未被主机确认的输入可能需要重打。
4. 建议补充高分辨率集显、真实平板外接键盘、Safari 和不同系统英语音色的实测。音频为程序合成，未进行跨设备主观听感评测。已有减动设置和低画质选项。正式部署前需先单独确认并按项目规范执行备份和回退检查。
