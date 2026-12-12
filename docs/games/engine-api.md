# 生死时速 · 规则接口

模块均位于 `dist/client/speed-chase/`，以原生 ES 模块加载。规则层不访问 DOM、时钟、音频和数据库。长度以米计，时间以秒计，百分数为 0–100。

## 配置

- `curriculum.js` 导出 `stages`、`levels`、`challenges`、`settingsFor(options)`、`goalFor(stage)`。数组下标从零开始，编号从 1 开始。
- `stages` 共 9 项，每项为 `{id,name,lessons:[{id,name},…]}`，每阶段 3 课。训练达标需要正确字符至少 `goalFor(stage) = 20 + (stage-1) × 3`，且准确率 ≥80%。不以追逐速度判定训练完成。能力测试固定 30 秒。升段和星级由主机评估。
- `levels` 为 18 项连续剧情，每项为 `{level,chapter,name,story,stage,lesson,role,map,weather,duration,distance,obstacles,items,challenge}`。chapter 为章节名，story 为剧情句。每章两关，追捕和逃脱交替，终关为 Boss。剧情在开局时应用对应关卡配置。
- `challenges` 每项为 `{id,name,description}`。空字符串表示常规，另有 words、clean、timed、extreme、combo、left、right、weak、review、boss、record。review 需由页面提供教材 prompts。record 使用历史最高有效 WPM。弱项不足时默认练习 b、v、d、p。
- `settingsFor(options)` 返回带默认值、挑战规则与剧情规则的浅拷贝。向主机开局和 `new Game(options)` 使用同一配置。mode 为 chase、escape、race、practice、training、story、test。role 为 police 或 thief。map 为 city、park、forest、snow、desert 或 future。weather 为 clear、rain、snow、dust、wind 或 night。difficulty 为 auto 或 1–6。duration 以秒计，practice 传 0 无限时。race 距离 distance 可选 100、200、400。obstacles 和 items 为布尔值。cue 为 copy、zh、listen、picture。
- `prompts` 为可选题组 `[{text,meaning,image,id,kind}]`，kind 取 word、phrase、sentence、keys、pinyin。留空按 stage、lesson 选题。练习自选键域可传 `range:"asdf"`。weak 为薄弱字符拼接的字符串，history 为从旧到新的 `[{wpm,accuracy,won,...}]`，ghost 为同赛程的 `{elapsed,trace}`。seed 为无符号 32 位种子。
- `typing.js` 导出 `rows`（从上到下的键位字符串数组，含空格行）、`keyInfo(character)`，后者返回 `{key,shift,finger,hand}`，key 是小写基础键，finger 为中文指法说明，hand 为 left、right 或 both。

## 单词挑战

传入 `{mode:"chase",challenge:"words",lesson:1,inputMode:"touch"}` 选择触屏，实体键盘使用 `inputMode:"keyboard"`。两者共用计时、输入、判定和统计公式。界面为每次触屏点按提交一个字符，实体键盘提交 keydown 事件。账号记录按输入方式区分。

挑战复用第三阶段三课。lesson 为 1 时练动物短词，2 为水果、颜色和数字，3 为家人和文具。使用当前题目的 `text`、`meaning` 和可选 `image`。每轮洗牌时增加薄弱键对应单词的抽签机会，同一轮每个单词只出现一次。开局会清除其他课程的键域和自定义题目，固定警察角色、照打、新手对手、60 秒、90 米，关闭障碍和随机道具。

起跑时背包客领先 13 米。必须在时限内完整输入至少 5 个单词，且追近到 0.85 米以内才获胜。词数未达标时，警察在约 2 米处逐渐放缓，背包客依然按预设节奏前进。第 5 个词完成后恢复正常追捕，仍有距离时请继续输入。落后 42 米时背包客会提前逃脱。界面读取 `game.remaining`、`game.gap` 和 `game.quotaLabel`，结算读取实际完成的 `words` 与 `won`。

## 每局

`engine.js` 导出 `Game`、`itemNames` 和 `obstacleNames`。后两者按物体 kind 索引中文名。

1. 创建 `const game = new Game(options)`，等待首键时页面只绘制，不推进模拟。通过 `game.input(event)` 提交 KeyboardEvent 或单字符，返回 true 正确、false 错误、null 忽略。页面阻止空格默认动作与粘贴，盲拼点提示时调用 `game.hint()`。
2. 运行中用 `game.step(deltaSeconds)` 推进。已内置固定步累积，无需额外细分。`game.pause()`、`game.resume()` 控制暂停。`game.finish()` 主动收尾练习，退出或重开未完成局直接丢弃实例。
3. 界面读取 `game.config, mode, distance, elapsed, remaining, paused, done, won, reason, gap, rank, coins, energy, shield, warning`。remaining 无限时为 null；reason 为中文结局；gap 为双方间距；energy 为 0–100，满时自动冲刺；warning 为 null 或 `{kind,needed,action}`，needed 为解除障碍还需连续答对的字符数。角色和物体见下文。
4. `game.typing` 上读取 `prompt, index, expected, wrong, hinted, correct, errors, words, combo, maxCombo, accuracy, wpm, cpm, peakWpm`。prompt 为当前题对象，index 为当前字符下标，expected 为目标字符，wrong 为布尔值。hinted 只对本题生效。错误留在当前字符，正确自动推进。每题结束会换 prompt，连续同题时可用 `typing.completed` 计数检测。
5. 循环调用 `for (const e of game.drain())` 取走事件。事件包括 `{type:"combo",label,count}`、`{type:"sprint"}`、`{type:"item",kind,label}`、`{type:"dodge"|"stumble"|"shield",kind}`、`{type:"coin"}`。正确、错误用 input 返回值，胜负用 done 和 won。
6. `game.result()` 返回 `{elapsed,active,correct,errors,words,maxCombo,peakWpm,keys,pairs,missed,attempts,won,coins,rank,trace,wpm,cpm,accuracy,reason,pos}`。建议一次序列化，结算重试复用相同结果。trace 为竞速从 0 开始每整秒的绝对位置米数组，末尾追加非整秒终点。ghost 在采样点之间线性插值。keys 和 pairs 以字符与二连键索引 `{correct,errors,ms}`，ms 为总耗时，平均值除以尝试总数。missed 为易错英文词到错误次数的映射。英文盲拼只记单词与总错误，不混入键位样本。attempts 为盲拼每个教材 ID 首次完成时的 `{id,answer,ms,hint}`，answer 保存每个位置首次键入值，纠正不覆盖误拼。

剧情额外词句目标可读取 `game.config.quota`、`game.quotaProgress` 和 `game.quotaLabel`，无任务时显示文本为空。起始难度、课程解锁、词句目标及计分公式见[课程与计分](speed-chase-curriculum.md)。

竞速模式的 `game.raceSnapshot()` 只输出 `{tick,distance,role,pos,speed,action,sprint}`。其他模式返回 null。tick 为开局起算、每秒 60 步的模拟序号。此处仅定义后续多人模式可消费的状态，不发起网络连接。

## 渲染

`game.player` 与 `game.opponents` 数组中的角色含 `{role,pos,speed,lane,action,actionTime,sprint,ghost}`，后两项为布尔值。lane 范围 −2 至 2，玩家为 0。actionTime 是当前动作已持续秒数，jump、slide、stumble 各 0.8 秒，turnHead 为 0.95 秒，其余动作 idle、walk、run、sprint、capture、celebrate、defeat。结束后规则停止，表现层自行播放结局动画。

`game.objects` 为复用的路线物体 `{type,kind,pos,lane,cleared}`。type 为 obstacle、item 或 coin。kind 名称见两个名称字典，金币使用 coin。已清除的物体不再交互。
