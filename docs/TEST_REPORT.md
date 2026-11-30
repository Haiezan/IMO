# 测试与验收记录

日期为 2026-11-30。测试使用 Windows 上的 Python 3.14.0、Node 24.14.0，以及 Playwright 驱动的本机 Chrome。所有写入落在测试临时目录、内存 SQLite 或一次性浏览器上下文；测试未连接实际家庭账号、主机默认数据库或生产站点。

## 修改前的参照

先检查测试中的 `TemporaryDirectory`、内存库和模型替身，再从当时的完整工作树快照执行。Python 发现并通过 90 个测试，Node 的 5 个测试文件通过 22 个测试。浏览器基线使用 240 条合成作答、真实静态题库，成功完成首页、基础练习、返回首页、进入游戏乐园和纸翼起飞。详情见 [实测方法与数据](PERFORMANCE_REPORT.md)。

## 自动化覆盖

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

## 复现命令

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

## 覆盖边界

Windows 上的 Chrome 与 WebKit 视口和触控模拟覆盖布局与浏览器交互。物理 iPhone、iPad、Android、macOS Safari、移动系统安装弹窗、真实家庭跨 Wi-Fi 弱网、麦克风授权、Windows 离线语音以及外部云端托管部署仍需在对应设备或环境内验证。没有采集真实儿童成就、成绩、截图或行为数据。
