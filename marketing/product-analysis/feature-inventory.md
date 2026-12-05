# 功能与验证范围

|模块|实现程度|依据与边界|
|---|---|---|
|学生首页与近七天练习|已实现|family-center.js 的 overview、练习趋势与下一项行动|
|每日、专项、题库、原卷、错题、报告|已实现|app.js、math-selection.js、review.js、math-analysis.js；部分原卷只提供自查|
|教材范围与词句训练|已实现|english_api.py、english_catalog.py；学生仅读取已发布册次，支持多单元|
|到期复习|已实现|english_memory.py 按阶段与答题证据计算到期时间。属于间隔复习，非个人记忆曲线测量|
|课文听读、口语|已实现但需完善|只覆盖已收录节选。完整录音、转写与模型反馈依赖设备、权限和服务；六下缺课文草稿|
|基础练习、作业打卡|已实现|basic_grading.py、homework.py；照片评分无法判断时转家长|
|家务、阅读与习惯打卡|已实现|family_growth.py 的任务、打卡、审核与撤销状态；文字、照片或视频|
|AI 起草与评分|已实现但有条件|family_planner.py 与 family_assessment.py；规则草稿和人工审核在模型缺席时接续|
|积分、星星、经验与心愿|已实现|family_shop.py、reward_wallet.py；兑换价格、规则与适用币种由家庭配置|
|游戏、挑战与成就|已实现|games.py、game_time.py、skyline.py、expedition.py；六款乐园游戏，房间与单人模式因玩法而异|
|档案、角色与成长记录|已实现|student_profile.py、profile_collection.py、profile_journal.py、growth_history.py|
|家长审核、报告和游戏时长|已实现|admin.html、admin_console.py、family_growth.py；独立管理员会话|
|B 档协议、盲盒|已实现的可选试点|docs/GROWTH_TRIAL.md 和 lan.py 的功能开关，演示采用一般家庭配置|
|正在开发|无独立确认项|已有试点与路线图分开记录，未据规划推断开发进度|
|增量同步、跨家庭角色、离线打卡草稿|未来规划|docs/FEATURE_ROADMAP.md；当前离线页面仅提供连接提示|

“已实现”依据源码及仓库验收用例。此次实际运行的页面与操作，以 quality-report.md 和录制日志为准。
