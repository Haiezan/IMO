# 奥数练习开发指南

维护本模块时，以原题 ID 关联题库、题单和作答。题单保存学生练到哪里，作答记录决定错题、掌握度和积分。普通练习逐次提交，整卷和挑战在交卷时一次提交。两条路径最终使用同一套作答和奖励规则。

[页面和使用说明](../README.md#奥数练习) · [测试与验收](TEST_REPORT.md) · [性能实测](PERFORMANCE_REPORT.md) · [云端发布](CLOUD_DEPLOYMENT.md) · [数据回退](FAMILY_MIGRATION.md)

## 选择预览环境

| 要验证的功能 | 运行环境 | 数据位置 |
| --- | --- | --- |
| 快速看布局、切年级、单人练习 | 仓库根目录运行 `python serve.py`，打开 `http://127.0.0.1:8765/#math`。英语入口为「英语口语」。 | 当前浏览器、当前站点 |
| 验证账号、同步、完整英语练习和家长报告 | 运行下面的家庭版测试实例。学生访问 `/#math` 或 `/english`，家长访问 `/admin`。 | 实例指定的 SQLite 文件和按账号区分的浏览器缓存 |
| 验证托管版同步 | 运行 `node --test test_hosted_worker.cjs`。该测试用 SQLite 模拟 Worker 的 D1 接口。 | 测试数据库 |

在仓库根目录的 Python 环境中运行以下 PowerShell 命令。示例使用独立回环地址和新数据库，避免与已运行的家庭版共用登录 Cookie。记下输出的库路径，后续复测用同一路径启动 `lan.py`。

```powershell
$testDb = Join-Path $env:TEMP ("imo-dev-" + [guid]::NewGuid() + ".sqlite3")
Write-Output $testDb
python admin_setup.py --database $testDb
python lan.py --bind 127.0.0.3 --port 8877 --database $testDb
```

打开 `http://127.0.0.3:8877/#math`，注册测试学生。新库中的英语教材待家长审核。家长账号设置只需运行一次，再次运行 `admin_setup.py` 会重设该库的管理员密码。[环境依赖](../README.md#从零启动家庭版) · [英语教材审核](ENGLISH.md)

## 从页面找到代码

前端直接编辑 `dist/client`。学生页按 `defer` 顺序加载共享脚本，最后由 `app.js` 调用 `launch()`。家庭版在返回 HTML 时加入 `data-lan="1"`。脚本中的 `cloud` 表示启用账号同步，家庭版也满足该条件。[学生页](../dist/client/index.html) · [家庭版入口](../lan.py)

| 修改点 | 调用关系与约束 | 源码 |
| --- | --- | --- |
| 路由、导航和恢复 | `startApp()` 读取地址和续练状态，`go()` 切页，`navSection()` 标识主导航，`render()` 分派页面。桌面导航与手机「更多」共用主入口列表。 | [app.js](../dist/client/app.js)、[family-center.js](../dist/client/family-center.js) |
| 首选任务和每日练习 | `mathHome()` 选择主要行动，`daily()` 保存当日题单，`mathDailySession()` 按题号恢复位置。补做沿用原题单的 key。 | [math-center.js](../dist/client/math-center.js)、[app.js](../dist/client/app.js) |
| 组题和原卷 | 专项、单题、随机、整卷和挑战都经 `mathStart(page, session)` 进入答题页。 | [math-selection.js](../dist/client/math-selection.js) |
| 答题与计时 | `practice()` 绘制题目，`mountMathQuestion()` 绑定跳题和草稿。普通提交走 `submit()`，交卷走 `handInMath()`，共用 `buildAttempt()`。 | [app.js](../dist/client/app.js)、[math-center.js](../dist/client/math-center.js)、[timer.js](../dist/client/timer.js) |
| 错题、奖励、报告 | `answered()` 找完成记录，`replayPractice()` 按时间顺序重建复习和奖励。学生和家长共用 `mathAnalysis.analyze()`、`mathPanels()`。 | [review.js](../dist/client/review.js)、[practice-rewards.js](../dist/client/practice-rewards.js)、[math-analysis.js](../dist/client/math-analysis.js)、[admin-account.js](../dist/client/admin-account.js) |
| 本地持久化与同步 | `saveMathSession()` 保存单组数据，`queueRow()` 排队，`synchronize()` 上传并读取快照，`applyRows()` 重建状态。 | [math-storage.js](../dist/client/math-storage.js)、[sync.js](../dist/client/sync.js) |

家长页单独加载统计脚本。新增共享统计函数时，传入题库、日期和作答数据，避免依赖学生页的 DOM 或账号缓存。基础练习和全科错题也使用 `practice()`，改动答题页要同时验证这两个入口。[家长页](../admin.html) · [设计规范](DESIGN_SYSTEM.md)

## 题目和题单

`window.BANK` 由原卷生成。每题用 `id` 标识，保留 `source`、`paper`、`page`、`num` 和 `images`。筛选从 `source` 提取年份和竞赛，按 `paper` 查整卷、`num` 排序。新增试卷时核对同年级的来源与卷名映射。公式和图形以题图为准，`text` 用于摘要、提示和朗读。只有 `answer != null` 的题进入计分题单。整卷练习也展示自查题，交卷后可对照 `answerImage` 核对。[题库维护](../README.md#竞赛原题)

从 `/#papers` 或原题题库开始整卷，作答和报告继续复用 `library` 会话。含自查题的新卷用可选字段 `session.selfCheck` 保存自查题的 `drafts`、`times` 和正在作答的自查题 ID `current`。切回计分题时清除 `current`，恢复使用计分题索引 `session.index`。`mathSheetIds()` 按原题号合并显示，答题卡包含自查题。服务端仍只展开 `session.ids` 中的计分题，错题、成绩、历史完成数和奖励均沿用原口径。旧卷保留原题序和进度，可从历史练习继续。

| 学生页 `page` | `session.key` | 组题规则 |
| --- | --- | --- |
| `daily` | `daily-<grade>-<YYYY-MM-DD>` | 保留已安排的题，补位先选到期错题、最弱知识点的一题，再优先选新题。近 20 次首答中，样本少于 5 次时目标为 2 星，否则按正确率低于 60%、60% 至不足 85%、85% 及以上依次选 2、3、4 星附近的题。 |
| `topics` | `topic-<唯一值>` | 复用现有六类知识点。多选时尽量覆盖各项，再补足题量。关闭「包含错题」会排除所有曾答错的题，包括已掌握的题。 |
| `mistakes` | `review-<grade>-<日期>`、`retry-<唯一值>` | 当日到期复习使用固定 key，主动重练另建一组。 |
| `library` | `single-`、`random-`、`paper-`、`challenge-` 加唯一值 | 单题和随机即时判题。整卷取整份试卷的可判题，挑战从筛选结果选 3–5 星题。首页挑战按已评估知识点的练习量和掌握度推荐难度。 |

原题终态由 `practiceFinished()` 判断。普通题答对或达到第 3 次即完成，旧版缺少 `tryNo` 的作答按一次完成处理。整卷和挑战每道已填题只判一次。空题计入卷面分母，不生成作答。浏览器支持精确有理数比较和部分文字多答案匹配。复杂公式保留原图，判题暂不支持通用符号代数运算。

## 同步协议

家庭版和托管版沿用 `progress(owner, name, stamp, value)`，主键为 `(owner, name)`。网络传输的 `value` 是 JSON 值，数据库内是序列化的文本。奥数没有单独的积分表或错题表。[SQLite 入口](../lan.py) · [Python 校验](../progress_validation.py) · [Worker](../dist/server/index.js) · [Worker 校验](../dist/server/progress-validation.js) · [D1 表结构](../drizzle/0000_progress.sql)

| 请求 | 返回与约束 |
| --- | --- |
| `GET /api/progress` | 当前账号的 `{owner, rows}`，家庭版另返回 `grade`、`username` 和其他学习汇总。行按 `stamp, name` 升序排列，照片通过 `/api/draft` 单独读取。 |
| `POST /api/progress` | 同源提交 `{owner, rows}`，每批最多 50 行。服务端核对身份并校验整批，成功返回 `{owner}`。**重复或冲突写入也可能返回 200，应重新 GET 确认最终状态。** |
| `GET /api/admin/history?id=<学生ID>` | 家庭版管理员读取指定学生的作答数组，按时间倒序。家长页按年级筛选并反转顺序后计算报告。 |

### 行名与字段

每一行包含 `name`、`stamp`、`value`。新记录的 `stamp` 由设备 UTC 时间与唯一值组成，用于排序。作答日 `day` 使用设备当地日期，补做时可以晚于题单日期。

| `name` | `value` |
| --- | --- |
| `plan:<grade>-<日期>`、`target:<grade>` | 分别是每日题号数组和当前年级的目标题数。 |
| `math-session:<grade>:<key>` | `{grade,page,session}`。会话必填 `key,title,ids`。题目必须同年级、可判且不重复。可选 `index` 从 0 起，`-1` 或题数可作为结束位置。 |
| `math-favorite:<id>` | 布尔值，取消收藏写入 `false`。 |
| `math-reason:<id>` | 概念理解错误、计算错误、审题错误、解题方法错误、粗心失误、不会解答，或以空字符串清除。 |
| `attempt:<key>:<id>` | 原题首答，重试追加 `:try2` 或 `:try3`。新作答含 `grade,key,id,day,at,tryNo,input,ok,durationMs`。服务端根据题库复核 `ok`。 |

`session.drafts` 和 `session.times` 按题号保存最多 150 个字符的答案和非负整数毫秒数。整卷和挑战会话的 `page` 为 `library`，`mode` 与 key 前缀匹配。挑战另需 `limitMs` 和 Unix 毫秒时间戳 `deadline`。交卷置 `submitted=true`，填入实际作答日和 UTC 时间 `at`。旧版 `resume` 可作为题单恢复来源。

### 并发与断网

1. 编辑时即时写入浏览器。单机前缀为 `atlas-v1`，账号前缀为 `atlas-account:<owner>`。未交卷会话通常在停止输入 650 毫秒后同步。待发送行按名称合并，再按条数和 UTF-8 大小拆批。
2. 普通作答同名只写一次。题目已结束后，同组的迟到重试会被忽略。草稿、收藏和错因取较新的 `stamp`，草稿按整组覆盖，多设备同时修改不同题也可能互相覆盖。
3. 整卷和挑战会话建好后固定题序、时限和截止时间。客户端只提交会话，服务端在一个事务内锁定首次成功提交的答卷并生成非空题的 `attempt` 行。空题也随整卷锁定。直接上传 `attempt:paper-…` 或 `attempt:challenge-…` 会被拒绝。
4. 同步成功后读取账号快照，清除与本次发送内容一致的待发送行。请求期间产生的新编辑继续排队。断网时保留草稿和队列，恢复连接或点击「待同步」可重试。设备时间影响草稿排序和挑战倒计时。

### 交卷样例

在独立测试库核对下列 JSON。示例模拟三年级挑战，第一题答对，第二题留空。`owner` 是占位值，实际请求使用当前测试账号 GET 返回的 ID。每次新练习生成新的 key，重发同一份答卷沿用原 key。

```json
{
  "owner": "example-student",
  "rows": [
    {
      "name": "math-session:3:challenge-example",
      "stamp": "2026-12-03T01:01:00.000Z:example",
      "value": {
        "grade": 3,
        "page": "library",
        "session": {
          "key": "challenge-example",
          "title": "限时挑战",
          "mode": "challenge",
          "ids": ["2025-ihc-3-3", "2025-ihc-3-9"],
          "index": -1,
          "limitMs": 360000,
          "deadline": 1796259960000,
          "submitted": true,
          "day": "2026-12-03",
          "at": "2026-12-03T01:01:00.000Z",
          "drafts": {"2025-ihc-3-3": "66"},
          "times": {"2025-ihc-3-3": 60000}
        }
      }
    }
  ]
}
```

重发后，快照里仍只有一份已交会话和一条对应的 `attempt:challenge-example:2025-ihc-3-3`。卷面得分 50，完成题数 1，首答正确率 100%。首次答对这道原题可得 10 分和 3 星。在全新账号中，还会解锁里程碑「第一束星光」和称号「初探者」，各得 5 星，因此账号钱包显示 10 分和 13 星，此笔作答的来源为三年级。

## 维护统计与奖励

- **复习与计奖。** 答错后次日复习，到期首答正确后分别间隔 3、7 天，连续通过三轮进入已掌握。任何模式在到期日或之后首答正确都可推进轮次。额外的到期复习奖励只适用于 `daily-` 和 `review-`，本轮重试答对仍可获奖，但复习轮次从头计算。重复答对同一道题当天最多计奖一次。[浏览器重放](../dist/client/practice-rewards.js) · [Python 重放](../practice_rewards.py) · [钱包](../reward_wallet.py)
- **统计。** 完成题数按组和题号去重，首答正确率以有首答的题次为分母。到期复习完成率为累积已练轮数除以已练和当前到期轮数之和。作答用时只汇总有计时的记录。缺少题单的旧记录可回看已有作答。
- **掌握度。** 至少 3 道不同题才显示评估。逐题按最近首答 60%、历次首答均值 40% 合成，未掌握错题按已通过轮次封顶为 50%、65% 或 80%。各题权重为 `1 + 0.1 × (星级 − 1)`，近 30 天内首答的题再乘 1.5。加权平均低于 70% 时推荐强化。
- **荣誉。** `mathHonours` 和 `mathAchievementCounts()` 计算显示条件。学习报告展示账号跨年级的荣誉，并保留历史年级已证实的知识点达成。钱包赠星按 `growthRules` 的账号条件和历史已计入的份数核算。[统计与荣誉](../dist/client/math-analysis.js) · [成长规则](../dist/client/growth-data.js)

## 家庭 AI 错题讲解

在「全科错题集」或「回看作答」展开 AI 讲解，选择模型并点「生成讲解」。对解法有疑问时，在原题下方选择其他模型，再点「重新讲解」。用「讲解版本」切换已保存的解法。每版的追问独立保留。

家庭多机版自动推荐对四、五星原题使用支持思考的 9B。手选 4B 会关闭思考。指定模型不可用时可手动改选。家庭讲解的追问使用该版家庭模型。读取已保存版本无需重新推理。

也可手选本地 DeepSeek R1 8B。它只接收文字。原卷有题图时，家庭电脑先用 Qwen3 VL 4B 转写图片，DeepSeek 根据题干和转写内容生成讲解。重试和追问沿用同一份转写。复杂图形可能转写不准，建议对照原图核对条件。自动推荐仍使用 Qwen 系列。

家长开放订阅后，已登录学生可为题库原题选择 Codex 的 GPT-6.2 Sol 或 GPT-6.3 Astra。追问跟随当前查阅的版本，切换版本后，提问框会显示对应模型。仅改变「讲解模型」选择框不会改变已保存版本的回答者。订阅服务不可用时页面提示错误，保留原讲解与未发出的文字。

新讲解和每次订阅追问都需要单独确认使用订阅额度，不会自动重试。订阅电脑从本机题库读取原题和题图。追问还会附带本版讲解、所问步骤、本次问题和该步骤最近四轮同一订阅模型的问答。不会附带答题记录，也不会转发旧版家庭模型的问答。请勿在问题中填写个人信息。自动推荐和动态生成的基础题均不使用订阅。

有参考答案的竞赛题会隐藏答案、原解析和上次作答，让模型根据题干与原图独立求解。服务端按题库答案核对结论，复用原卷的分数、百分数和多答案判定。若答案不符、无法提取结论或生成被截断，家庭模型会重新推理一次。未通过核对的版本不会写入，旧版不符时只隐藏，保留原始记录。「答案与参考答案一致」只表示最终结果匹配，推导步骤和自由追问仍需读者判断。

## 改动后的自检

新增模式时先确定每题即时判分还是整组交卷，再核对路由、key 前缀、两套后端校验和历史报告分类。调整答案匹配时同步检查浏览器、Python 和 Worker。升级题库时保持历史 ID 可解析，检查原卷、题图与答案图是否齐全。

```powershell
python -m unittest test_progress_validation test_review_cards test_ai_nodes test_model_usage
node --test test_math_selection.cjs test_math_storage.cjs test_math_analysis.cjs test_hosted_worker.cjs test_foundation.cjs
python tools/check_math_center.py
```

遇到同步失败时先查看 HTTP 状态和行名。400 检查题号、年级、key 和草稿字段，401 检查登录状态，403 检查来源和角色，409 检查页面账号是否切换。200 后草稿与预期不同时，核对服务器快照中的 `stamp`、题序和 `submitted`。核对期间保留浏览器待发送队列。排查正式站缺入口时，先确认运行环境，再核对入口页与资源版本。[云端发布与缓存验证](CLOUD_DEPLOYMENT.md)
