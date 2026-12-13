# 生死时速 · 家庭版接口

使用游戏乐园的 `POST /api/game`，所有操作带已登录学生的 `owner`、`grade`、`parkClient`。沿用乐园 `parkPulse` 和 `parkStop`，活动名 `clockActivity: "chase"`。开局按纸翼穿风的免费入场条件检查每日练习、娱乐模式和时间。首键触发第一条计时心跳，等待首键和暂停期间不计入游戏时长。普通游戏不改变家庭账本。

## 联机与中文练习

同一路径使用 `op: "chaseMatch"`，房间由主机统一调用家庭计时模块。客户端不再另发普通追逐心跳。

- `cmd: "books"` 列出可选小学教材。`lessons` 传 book、revision，返回可用课文的单元、编号、标题和含汉字段落数。
- `create` 传 mode（solo、race、duel）、course（keys、words、zh）、inputMode、map、distance、role。单人模式仅用 zh。中文附带 book、revision、lesson、part（0 为整篇）和布尔值 punct。
- `join` 传六位字符串 code。`resume` 由当前账号接管该账号的房间席位，旧页面失去控制权。返回房间 id、玩家数组、本人序号 me、阶段、倒计时、练习文本和已确认序号 seq。
- `create` 和 `join` 可传 skin。主机逐个检查形象编号和游戏金币门槛，未知、未解锁或未指定时使用 classic。房间快照的 players 含开局时的 skin，恢复不重选。已有房间缺少此字段时使用 classic，不修改历史档案。
- `ready`、`poll`、`pause`、`finish`、`leave` 均传 id。准备状态用 ready 布尔值。poll 可带最多 64 个字符 keys 及上一序号加一，重试相同序号不会重复计入。finish 仅供单人练习使用。
- `history` 只返回本人最近 50 条成绩。chase_scores 按账号和房间联合去重。chase_matches 存储临时状态，创建、加入或恢复时清理一天未更新的房间，独立成绩保留。

## 账号摘要

`op: "hub"` 返回 `chase: {stage, bestWpm, touchStage, touchBestWpm}`。前两个字段始终是实体键盘成绩，后两个是触屏成绩。上次游玩写入 `recent.chase`。完整记录用 `op: "chaseStatus"`。

### 切换输入方式

`chaseStatus` 和 `chaseStart` 都接受 `inputMode`。实体键盘传 `keyboard`，触屏传 `touch`，省略时默认为实体键盘。两种方式均可玩单词挑战。切换输入方式后重新请求对应的状态，以该状态的历史、弱项和幽灵选择训练内容及 AI 难度。

- **各自记录**练习速度、最佳纪录、历史、周报、月报、键位、组合、易错词、测级、课程、剧情星级和分赛程幽灵。触屏成绩不改变键盘 WPM，也不替键盘课程升段。
- **全账号共享**游戏金币、按日期计量的家庭游戏时间、英语记忆、教材奖励额度和已解锁成就。抓捕、逃脱、单词数量、地图、字母和课程覆盖按两种方式累计或去重。速度成就和刷新纪录按本局输入方式单独判定，每项成就全账号只解锁一次。

| 字段 | 结构 |
| --- | --- |
| inputMode | 当前报告所属的输入方式，取 `keyboard` 或 `touch` |
| stage, bestWpm, coins | 最高已开放训练阶段（1–9）、有效最佳速度和游戏内金币 |
| levels, lessons | 星级字典，剧情键为 `"1"` 到 `"18"`，课程键为 `"1-1"` 到 `"9-3"`。缺省为零。剧情按顺序通关，训练同阶段可任选小节 |
| achievements | 全部成就数组，每项 `{id,title,condition,day}`，未解锁 day 为 null |
| history | 按当前输入方式筛选后，取最近 200 局，按时间由旧到新。每项 `{id,inputMode,day,at,mode,role,stage,lesson,level,map,challenge,distance,cue,won,stars,elapsed,active,wpm,cpm,accuracy,correct,errors,maxCombo,words,peakWpm,rank,coins,points}`。at 是 Unix 秒，day 为北京时间 YYYY-MM-DD |
| ghosts | 按赛距存储最快完赛轨迹，例如 `{"100":{elapsed,trace}}`。trace 为每秒位置数组，起点为 0，末项为终点 |
| keys, pairs | 累计键位与组合字典，值为 `{correct,errors,ms}`。ms 为总耗时。盲拼题排除在键位统计外 |
| missed | 易错词次数字典 |
| runs, wins, captures, escapes, words | 当前输入方式的总局数、胜局、成功抓捕、成功逃脱和英文词累计数 |
| periods.week, periods.month | 北京时间本周一或本月一日零时起的全部结算汇总，含起始日期 since、局数 runs、有效秒数 active、游戏秒数 elapsed、正确字符 correct 和误击 errors。与最近 200 局明细分别查询 |

## 开局与结算

`op: "chaseStart"` 请求带 `{inputMode,mode,stage,lesson,level,role,challenge,map,distance,cue,book}`，响应 `{id,seed}`。mode 取 chase、escape、race、practice、training、story、test。stage 为 1–9，lesson 为 1–3，剧情 level 为 1–18。role 取 police 或 thief，map 取 city、park、forest、snow、desert、future。distance 为米。非教材训练 book 为空。cue 取 copy、zh、listen、picture。

单词挑战传 `challenge: "words"`、`mode: "chase"`、`role: "police"`、`cue: "copy"` 和 `stage: 3`。在 60 秒内既要完成至少 5 个单词，也要追上背包客。少于 5 词、未追上或超时均不授予通关星。挑战不要求先开放第三阶段，也不代替第三阶段课程。

`op: "chaseSettle"` 带 `{id,result}`，result 使用 `game.result()` 的 `{elapsed,active,correct,errors,words,maxCombo,peakWpm,keys,pairs,missed,attempts,won,coins,rank,trace,pos}`。elapsed 和 active 单位为秒。速度和准确率（0–100）由服务端重算。响应 `{status,stats,points,xp,unlocked,stars,englishDone,englishNote}`。status 为完整 chaseStatus，stats 对应该局历史条目。主机按开局时保存的输入方式填入 `status.inputMode` 和 `stats.inputMode`，在结算或重试时不能改换归属。points、xp 为原英语账本实际新增值，unlocked 为本局新解锁成就名称数组。重试必须传同一局号。

### 训练进度

1. 每课正确字符目标为 `20 + 3 × (阶段 − 1)`，准确率至少 80%。胜利获得一星，90% 再得一星，96% 且连击达到 8 再得一星。各课和剧情关记录历史最高星级。
2. 同阶段三课均达标，至少一课达到 `阶段 + 3` 连击和 `2 × (阶段 − 1)` WPM，且该课至少两个键的正确数分别多于错误数，才能升段。第一段没有速度门槛。重练不会抹去先前记录。
3. 30 秒测级直接开放对应课程，保留此前实练星级。第 2–9 阶段依次要求 3、5、8、12、16、21、28、36 WPM，连击数和正确字母种类均至少达到目标阶段数，准确率不低于 `78 + 2 × 阶段`%。测级不发免练星。
4. 有效最佳速度要求至少 8 秒游戏时间、5 秒有效练习、20 个正确字符和 80% 准确率。每次输入间隔最多计 3 秒有效时间。所有模式以排除暂停后的游戏总秒数换算 WPM/CPM，最低分母 1 秒。峰值为 5 秒滚动速度。数据按账号累计，升年级后保留，原局保存来源年级。

## 英语

`op: "chaseEnglish"` 可指定教材 ID `book`，不修改学生的英语练习范围。响应为 `{books:[{id,title,grade,volume}],book,units:[{id,title}],selected:[单元ID],items:[{id,unit,kind,en,zh,image,symbol,audio,due,wrong,learned,available}],disabled}`。unit 为单元 ID，due、wrong、learned 为布尔值。available 为该词句可用的题型数组。未选中教材时 book 为 null。范围受发布与家长设置约束。

照打不改变英语记忆。盲拼的 `attempts` 记录每词首次作答 `{id,answer,ms,hint}`，一局最多取 100 个不同的知识点。中文、图片使用教材拼写判题，听音使用教材听写判题。已看提示的题按提示记录，复习间隔、积分限额和 A/B 档规则沿用英语练习。

仅在结算时将有作答的知识点组成教材会话，使用开局时的教材版本、家长允许范围和奖励条件。教材版本或允许范围变化时只保存打字成绩。A 档由教材规则核实首次独立答对、到期独立答对或首次掌握。B 档沿用原有的掌握突破判定，游戏局不能代替单独预约的学习小目标。赛道金币、星级、成就和胜场都不能兑换家庭积分。

## 存储、边界和回归

- `chase_runs` 按账号与服务端随机局号保存开局和结算收据。写事务中合并汇总、解锁成就、核验教材、提交账本、停止计时。重复结算读取该局收据并附最新账号状态。新开局清理本账号超过七天仍未完成的旧局。
- `chase_profiles` 存放账号汇总和最佳轨迹。键盘资料沿用原 JSON 路径，触屏资料保存在 `state.touch`，金币仅存于 `state.coins`。不新增表或列，未注明输入方式的历史局、未结局和收据都按键盘局处理。每种输入方式分别保留最多 1,024 项组合和 200 项易错词。服务端不留普通打字逐键原始日志。盲拼按原英语作答记录保存首答和提示情况。
- `chase_badges` 按账号与成就唯一。成长档案「成就勋章」的游戏纪念读取同一批数据。回退程序时保留新表和英语账本。
- 主机检查身份、年级、入园资格、家庭时长、开局时间、取值范围、计数上限与轨迹。客户端提供胜负、移动和键位汇总，主机未逐帧回放按键。速度、星级与排名仅供私人训练。
- 在仓库根目录运行 `python -m unittest test_speed_chase test_game_time test_games test_growth_awards test_english_engine`。已安装 Node 时，测试还会用实际 JS 引擎跑 52 局并交给家庭版结算，覆盖 27 课、18 关、5 种其他玩法和两种输入方式的单词挑战。此项检验引擎与主机的数据约定，触控手势需另做浏览器验收。
