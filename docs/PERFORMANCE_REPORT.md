# 性能实测

## 2026-12-02 至 12-03 奥数练习

### 原题题库分页前后

Windows Chrome 158，三年级，无作答、无筛选。在同一页面和 CSS 下分别运行提交 `71b6cc0` 和奥数版的 `library()`，每组预热 10 次，测量 30 次。每次更新 DOM 后读取 `main.scrollHeight` 强制布局。

| 指标 | 原版 | 奥数版 |
| --- | ---: | ---: |
| 主区域子孙元素数 | 1,774 | 259 |
| 列表渲染与布局中位数 | 16.0 ms | 3.1 ms |

分页后每页生成 12 条题目。浏览器仍加载完整静态题库，打开题目时加载题图。上述时间覆盖已加载页面的列表计算、DOM 更新和布局。

复测可从仓库根目录运行 `python -m http.server 8870 --bind 127.0.0.1 --directory dist/client`。在全新浏览器上下文打开 `http://127.0.0.1:8870/#library`，选三年级和默认筛选。在开发者工具控制台执行以下代码。

~~~javascript
function measureLibrary(renderList) {
  const times = [];
  for (let i = 0; i < 40; i++) {
    const start = performance.now();
    renderList();
    void main.scrollHeight;
    if (i >= 10) times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return {elements: main.querySelectorAll("*").length, ms: (times[14] + times[15]) / 2};
}
measureLibrary(library)
~~~

复测基线时，从 `71b6cc0` 的 `dist/client/app.js` 复制 `library()` 函数到同一控制台，改名为 `oldLibrary`，在函数首行添加 `let filter = "";`，再运行 `measureLibrary(oldLibrary)`。比较时保持视口、题库和浏览器版本一致。

### 家庭版页面切换

12 月 3 日在仓库版本复测。脚本创建临时 SQLite 和三年级账号，完成补做、复习、专项、整卷和挑战流程。在最后的 1366 × 900 视口，依次对每个路由调用 `go(key)` 并读取主区域尺寸，取 11 次中位数。此时已有作答历史，资源与统计缓存已预热。

| 浏览器 | 学习首页 | 原题题库 | 奥数学习报告 |
| --- | ---: | ---: | ---: |
| Chrome 158.0.8127.89 | 1.70 ms | 4.30 ms | 3.60 ms |
| WebKit 27.2 | 3.00 ms | 8.00 ms | 7.00 ms |

~~~powershell
python tools/check_math_center.py
python tools/check_math_center.py --channel webkit
~~~

输出 `Warm render medians (ms)` 对应上表。两款浏览器本次并行运行。采样范围止于布局，排除网络、图片解码及下一帧绘制。12 月 3 日正式站发布核验了资源、数据和访问权限，公网首屏与移动设备延迟仍待测量。[验收环境与命令](TEST_REPORT.md)

### 较长历史的统计与同步

在 Chrome 158、390 × 844 视口中，使用三年级 5,000 条合成作答分成 500 组。21 次中位数如下。

| 测量范围 | 中位数 |
| --- | ---: |
| 日志变化后计算首页汇总、到期计划和知识点 | 7.3 ms |
| 同一组日志再次查询相同指标 | 小于 0.1 ms |
| 从首次统计到生成报告并完成布局 | 13.0 ms |

连续 500 天每天一组 10 题，每四次首答设一次错误。预先重算积分，每轮用新的日志数组触发统计重算。第三行包含前两行的耗时。

<details>
<summary>用临时浏览器复测 5,000 条作答</summary>

在前述本机静态服务打开 `http://127.0.0.1:8870/#math-report`，选三年级，设视口宽 390、高 844 像素。以下代码仅在空历史的单机页面运行，结束时恢复内存中的原数组。

~~~javascript
(() => {
  if (cloud || grade !== 3 || state.logs.length) throw Error("请使用三年级空历史单机页面");
  const original = state.logs;
  const questions = pool().filter(q => q.answer != null);
  const samples = [[], [], []];
  try {
    state.logs = Array.from({length: 5000}, (_, i) => {
      const group = Math.floor(i / 10);
      return {grade, id: questions[i % questions.length].id, key: "topic-" + group,
        day: mathAnalysis.shift(dayKey(), group - 500), tryNo: 1, ok: i % 4 !== 0};
    });
    scoreAttempts(state.logs);
    for (let i = 0; i < 21; i++) {
      state.logs = state.logs.slice();
      const start = performance.now();
      mathSummary();
      mathTopics();
      const first = performance.now();
      mathSummary();
      mathTopics();
      const second = performance.now();
      mathReport();
      document.querySelector(".ma-stats").getBoundingClientRect();
      const end = performance.now();
      samples[0].push(first - start);
      samples[1].push(second - first);
      samples[2].push(end - start);
    }
    return samples.map(times => times.sort((a, b) => a - b)[10]);
  } finally {
    state.logs = original;
    mathReport();
  }
})()
~~~

</details>

报告按日志数组、条数、年级和日期复用统计。输入立即保存当前题单草稿，连续输入结束 650 ms 后触发同步。同步仍返回完整历史快照。测量长期账号的端到端耗时时，还需记录快照字节数、接口往返时间与浏览器合并耗时。[奥数模块说明](OLYMPIAD.md)

## 2026-11-30 家庭版历史测量

2026-11-30 在 Windows、Python 3.14.0、Chrome 158.0.8127.38 无头模式下运行。基线是修改前的完整本地工作树快照，包含此前尚未提交的功能。两轮比较使用相同测试脚本、题库和数据生成规则。以下是本机回环网络的实验数据。

### 冷启动与操作结果

每次启动创建全新的浏览器上下文，使用临时会话进入三年级学生首页。每个视口独立启动三次，表内为中位数。浏览器测量禁用 Service Worker，避免离线页缓存干扰。读数顺序为「修改前 → 修改后」。

| 指标 | 桌面 1366 × 900 | 平板 768 × 1024 | 手机 390 × 844 |
| --- | ---: | ---: | ---: |
| 首次内容绘制 FCP（ms） | 216 → 272 | 200 → 188 | 152 → 192 |
| 最大内容绘制 LCP（ms） | 532 → 504 | 620 → 572 | 420 → 528 |
| 首交互前 CLS | 0.057 → 0.024 | 0.944 → 0.053 | 0.933 → 0.050 |
| 进入基础练习并返回首页，最长一次可观察交互（ms） | 96 → 80 | 80 → 128 | 120 → 72 |
| 页面 JS 堆使用量（字节） | 3,931,484 → 3,500,352 | 3,896,052 → 3,488,448 | 3,897,900 → 3,417,752 |
| 纸翼穿风 Canvas 绘制频率（帧/秒） | 59.4 → 61.5 | 61.0 → 61.2 | 61.1 → 60.3 |
| 首页水平溢出（CSS 像素） | 0 → 0 | 0 → 0 | 0 → 0 |

浏览器通过 Event Timing API 记录操作，计入手机界面打开「更多」的实际步骤。实验最长延迟可作交互诊断。真实用户的 INP p75 需要跨会话采样，此次没有收集儿童遥测。CLS 仅统计导航后到首次交互间的无输入位移。JS 堆是 Chrome DevTools Protocol 在首页稳定后的一次读数，不包含整个进程和 GPU 内存。帧率测量通过正常入口进入纸翼穿风并起飞，统计 500 ms 内游戏主 Canvas 的实际场景绘制，短采样会在显示刷新率上下波动。

### 游戏待机绘制

独立的纸翼待机测试在 390 × 844 视口拦截实际 Canvas 绘制，每轮 2.2 秒，连续三轮。旧版 Chrome 的中位数为 60.32 次/秒。引入 120 ms 待机节流后，两次复测的中位数分别为 8.14 和 7.72 次/秒；新版在 Windows WebKit 中为 7.23 次/秒。上表的飞行帧率则来自起飞后的画面。可运行 `python tools/check_park_ui.py` 复测。

### 资源、接口与数据库

| 指标与范围 | 修改前 | 修改后 |
| --- | ---: | ---: |
| 冷首页请求数（含页面） | 53 | 46 |
| 冷首页所有响应体字节 | 1,167,470 | 979,069 |
| 其中 JS 响应体字节 | 1,039,053 | 794,067 |
| GET /api/progress 往返，含完整响应体，30 次中位数 | 9.524 ms | 6.690 ms |
| 年级钱包计算，100 次中位数 | 2.304 ms | 2.228 ms |
| 同一学生的有序作答查询，含 fetchall，100 次中位数 | 0.249 ms | 0.263 ms |

响应体使用 Resource Timing 的 encodedBodySize，排除响应头。题图和整份 PDF 仅在具体路径用到时请求。游戏脚本延后到乐园首次打开，首屏 JS 响应体减少 244,986 字节，约 23.6%。各视口的首页均可正常换行。预留导航与任务区域后，手机和平板的同步后位移变小。首屏脚本以 defer 加载，并提前请求成长页的 WebP 封面。

本轮手机 LCP 增加 108 ms，平板最长实验交互增加 48 ms。下载减少不能保证呈现或交互同幅度加快，尤其在切换入口、增加首屏内容后。样本量为每个视口 3 次，未控制主机并行负载，无法据此推断生产网速或用户总体的分位数。后台计时包含系统调度、SQLite 页面缓存和 Python 对象构造，家庭人数、磁盘或数据量变化时需重测。

在单独 SQLite 内存试验中，对 10,000 条合成记录比较 `(owner, stamp, name)` 索引。排序并读取作答从 18.477 ms 到 16.535 ms，全量同步选择从 34.304 ms 到 32.348 ms。取 20 次中位数，时间含构造并取出结果集。240 行时全量选择从 0.356 ms 到 0.378 ms。本次保留原进度表布局；如需支持长年历史，应先测量按游标同步和分页带来的读量变化。

### 交付版独立复测

为测量首页主操作何时就绪，在相同基线副本与交付版分别运行三次/视口，先完成基线再运行新版。用 MutationObserver 检测「开始/继续今日练习」进入页面后的下一动画帧，时间原点为导航开始。这是主操作就绪时间，不包含用户点击后的页面切换。两轮实验应分别对比；机器调度与渲染时序会影响延迟。

| 指标（基线 → 交付版） | 桌面 | 平板 | 手机 |
| --- | ---: | ---: | ---: |
| 主操作就绪（ms） | 476.2 → 442.4 | 483.4 → 260.1 | 367.0 → 287.8 |
| FCP（ms） | 192 → 340 | 204 → 160 | 132 → 200 |
| LCP（ms） | 508 → 540 | 504 → 340 | 380 → 368 |
| 首交互前 CLS | 0.057 → 0.024 | 0.940 → 0.053 | 0.927 → 0.050 |
| 最长实验交互（ms） | 96 → 96 | 96 → 64 | 96 → 64 |
| JS 堆（字节） | 3,940,128 → 3,426,848 | 3,936,560 → 3,424,960 | 3,921,320 → 3,432,704 |
| 飞行中 Canvas（帧/秒） | 60.76 → 60.86 | 59.24 → 61.29 | 61.31 → 59.06 |

这一轮首屏所有响应体为 1,167,470 → 979,515 字节（包含交付版最后的深色主题样式），JS 仍为 1,039,053 → 794,067 字节，请求数仍为 53 → 46。进度 API 为 6.326 → 7.689 ms，钱包计算为 2.295 → 2.354 ms，作答查询为 0.244 → 0.270 ms。两组冷启动都观察到更小的资源量、JS 堆和布局位移。不同轮次的手机 LCP 与 API 延迟变化方向不一致，不能据此承诺这些耗时有稳定提升。所有复测视口的水平溢出均为 0，未捕获的页面异常数为 0。

### 家长账号汇总

旧 `/api/admin/accounts` 为每个学生、每个年级分别读钱包。用 8 名活跃学生（每人八个年级共 240 条作答）、1 名无作答学生和 1 名管理员构造临时家庭库。夹具还包括星星兑换、作业、口语、纸翼奖励、游戏消费与贴图。先用 SQLite trace 统计实际读取语句，关闭 trace 后，预热并运行 21 次 `account_overview`。以下时间包含 SQLite 查询与 Python 奖励重放，排除登录、HTTP 和浏览器展示。

| 指标 | 逐账号逐年级 | 按家庭批读取 |
| --- | ---: | ---: |
| SELECT 数 | 434 | 5 |
| 21 次调用中位数 | 85.648 ms | 65.039 ms |

新路径仅在内存保留当前学生、当前年级的一组作答。年级钱包与账号汇总使用同一个复习奖励重放函数，额外奖励和贴图数按归属批量汇总。对照测试核实账号排序、当前年级、作答数、正确数、累计积分、累计星星、贴图数完全一致，也覆盖零作答但已拥有游戏奖励的学生。后续可执行 `python test_admin_overview.py --measure` 重测当前实现。

### 复现

~~~powershell
python -m pip install playwright Pillow
python tools/measure_studio.py --channel chrome --runs 3
~~~

如需比较另一份代码，追加 `--root <工作树副本路径>`。命令仅监听随机回环端口，自动创建并清理 SQLite 及浏览器上下文。夹具使用 1 名合成学生、240 条跨天作答，预置临时会话和游戏可玩状态。API、查询先预热一次。资源与 URL 均来自实际应用入口，不调用 AI 服务或使用真实家庭凭据。
