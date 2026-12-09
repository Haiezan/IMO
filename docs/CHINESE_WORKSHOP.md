# 家庭版语文学习使用与维护

## 学生和家长怎么用

学生登录家庭版，从「基础练习 → 语文练习 → 英语练习」中间的入口进入。书架提供一年级上册原书、家庭自编课文、专项练习、一年级与四年级分级阅读。教材年级用于选材，学生档案的年级仍由家长管理。

| 想做的事 | 页面操作 |
| --- | --- |
| 对照教材读课文 | 选择教育部审定 2016 的一年级上册，展开第四单元，打开《秋天》。可翻原页、调字号、开关辅助注音、分句或分段听读。返回后点「继续读上次课文」。 |
| 学字词 | 课文中点会认字、会写字或字词卡。练字可选田字格或米字格、播放笔顺、描红、临写、默写、撤销和重写。字词收藏在语文报告里。 |
| 练习和续练 | 在书架勾选多课、多单元，或使用期中、全册范围。选择专项、难度、知识点、模式和题数。题数是上限。提交前保存选项或填写的答案，再在另一设备登录同一账号点「继续练习」。两台设备冲突时点「恢复题单」。 |
| 朗读与背诵 | 课文中选择朗读或背诵，可调整五级提示、录制最长 60 秒、先回放再保存。也可导入录音或文字默写。本机转写后可自行修改。版本详情可对照原文与输入文字的差异。 |
| 阅读、表达与写作 | 在分级阅读或课文中阅读原文，进入阅读回应、造句或写作。可看图写话、导入作文照片、手写或语音转文字。学生自己写初稿，选择「读读我的表达」获得带原句的修改建议，保存修改稿或定稿。 |
| 查看与删除作品 | 作品集保存逐笔轨迹、文字版本及主动保存的附件。学生可打开旧版，删除某版附件或整份作品；家长从学生档案查看版本、回放、评语及删除。附件配额为每名学生 100 MiB，保留至主动删除。 |
| 每日学习与复习 | 每日题单优先考虑到期、薄弱和当前进度，受家长设置的题量、时长与教材范围约束。错题可原题重练、选择同类题，或回课文换一种方式学习。有效复习以不同日期的独立练习为依据。 |
| 趣味语文 | 从语文首页或游戏乐园进入 12 类短挑战。拼音拼读、部件组合、字音义配对、接龙、诗句填空、排序和阅读线索使用服务端题单。笔顺、听写和故事创作保存轨迹或作品。游戏遵循家庭时限。 |
| 查看成绩 | 学生和家长能查看真题作答、错题、账本积分、单位进度、知识点复习日期、成长徽章和作品记录。能力图仅对满足样本条件的维度绘点。图中的活跃分钟按发生学习事件的不同分钟计算。 |

家长在「语文教材」上传学习资料，查看解析进度。完成后刷新教材架，选择「核对与编辑」，校对段落、字卡和答案，保存草稿，再「核对并发布」。JSON 编辑区可修改教材结构、单元、字词、资料和题库，也可导出版本包。AI 单题或批量出题从已发布版本取材，批量作业每次最多 16 篇。也可从学生报告中的薄弱知识点发起强化出题。生成的题必须有能在原文找到的依据，家长检查答案后才能发布。学生档案中的「每日语文任务」支持题量、时长、专项、教材和单元约束。

## 本地首册与内容

实测上册 PDF 为人民教育出版社、教育部审定 2016 的一年级上册，电子文件有 127 个物理页。PDF 不能确定手中纸本的具体印次。解析校对目录中的 55 个条目，含八个单元与附录。从电子书识字表和写字表按课提取，分别有 300 和 100 个不同的汉字。识字表中有多音字重复出现。页码使用 PDF 物理页码。正文与字表的自动转录、有上下文的机器注音均可与原页对照。拼音、图画或特殊字形以原页为核对底本。

此家庭按用户要求在本地学习其提供的教材。PDF、逐页图、提取段落和整册派生题保存在实例私有目录及数据库。仓库只包含导入器、规则、家庭自编内容和公开古诗的教学编排。663 道随册配套题是程序依据课内字词及自编字卡配制的同步练习。原书课后题可以在原页阅读；自动判题仅对题库中有判据的题目开放。

| 随仓库教材包 | 课文或专题数 | 题数 |
| --- | ---: | ---: |
| 窗边的小发现 | 4 | 12 |
| 小小语文工坊 | 7 | 71 |
| 桥边的小书架 | 8 | 8 |
| 四年级观察与表达 | 1 | 3 |

## 安装与迁移

家庭版沿用 Python、SQLite、原生浏览器 JS、现有学生登录、家长入口、成长服务与乐园时钟。家庭账号与预览库独立。安装可选的本地解析、识别与语音依赖后启动服务。本次 Windows 实测环境为 Python 3.14、PyMuPDF、Pillow、pypinyin、sherpa-onnx 2.0.3、rapidocr-onnxruntime 1.2.3、中文 Windows 语音与本机 Ollama。全功能运行需本地模型文件，普通客观题、作品保存和账本操作可在语言模型不可用时继续。手写默写给出候选字和轨迹对照，训练效果仍需家长或教师确认。

```powershell
python -m venv --system-site-packages .venv/chinese
$py = ".venv/chinese/Scripts/python.exe"
& $py -m pip install pymupdf pillow pypinyin numpy requests cryptography sherpa-onnx==2.0.3 rapidocr-onnxruntime==1.2.3
& $py tools/chinese_offline_models.py "$env:LOCALAPPDATA/IMO/hanzi-writer-data-2.0.1" strokes
& $py tools/chinese_offline_models.py "$env:LOCALAPPDATA/IMO/sensevoice" speech
```

笔顺数据为本地 Hanzi Writer Data 2.0.1，安装时核对归档 SHA-512 并保留包内许可和说明。SenseVoice 中文转写模型按固定版本取回并核对 SHA-256。可用环境变量 `IMO_CHINESE_STROKES`、`IMO_CHINESE_SPEECH` 指定其他路径。照片 OCR 在 CPU 本地运行。辅导和出题使用既有本机 Ollama 模型 `qwen3-vl:4b-instruct`。录音、作文和教材页均通过当前家庭身份读取。

先按家庭版原有步骤创建独立预览库、管理员和学生，再传入实际数据库路径与教材路径。下列脚本接受显式路径。

```powershell
& $py tools/migrate_chinese.py $previewDb --backup $backupFile
& $py tools/preview_chinese_book.py $previewDb $gradeOnePdf --workbooks --publish
& $py lan.py --bind 127.0.0.1 --port 56012 --database $previewDb
```

批量预置脚本对应本次已校对的上册。其他书籍通过家长上传并校对。扫描 PDF 逐页 OCR，带文本层的 PDF 按坐标提取；DOCX 按段落，UTF-8 文本/Markdown 按分节；照片支持 OCR，音频资源供课文播放器使用。单个来源上限 180 MiB，PDF 500 页，JSON 包 1 MB。旧式二进制 Word 文件可另存为 DOCX 后导入。特殊文字布局、图文对应、异体字和多音字需要人工复核。自建解析结果按内容哈希去重，任务按页提交，租约到期后重开服务或查看任务可以恢复。

浏览器麦克风需要本机回环入口或设备信任的 HTTPS。在现有端口启用家庭 TLS 时，可通过 `MATHATLAS_TLS_FOLDER` 指定独立证书目录。Windows、iPad 等安装家庭根证书的步骤见仓库 README「家庭 HTTPS」。未启用设备麦克风时可选录音文件、输入文字和朗读回放。

## 数据与回退

教材保存不可变的发布版本；会话固定教材版本、题单、年级、锁价与游标。个人作品固定课文来源，增量保存稿次。同一提交键和载荷重复发送返回已有工作成果；过期版本冲突返回 HTTP 409。解析后的原文件与页图位于 `<database>.chinese`，私有作品附件保存在所有者对应的 SQLite 行。作业、复习、作品、收藏和 AI 缓存都使用专属加表。新增表和已有表只在家庭库初始化时建立。

A 档沿用基础语文定价；首次独立答对按既有钱包事务记账。B 档新学或到期复习在开题时预约，满足原成长服务的条件后凭唯一目标收据结算。游戏复用同一次作答；作品经家长审核可解锁成就。该版本未引入新的写作或朗读现金式奖励费率。

迁移前备份 SQLite 及同名私有目录。回退应用到此前版本时保留最新数据库和私有目录，已入账的积分和作答可核查。重新升级能恢复作品和新会话。恢复旧备份前请保留当前库中的 `chinese_deletions` 删除记录，在迁移命令附加 `--replay-deletions-from $newerDatabase`，按 owner、原始作品 request、附件版本重放删除，再恢复服务，否则旧备份可能带回学生已删的内容。正式站的备份、发布和恢复是独立操作。

## API 摘要

| 身份及路径 | 主要操作 |
| --- | --- |
| 学生 POST `/api/chinese` | `home, lesson, bookmark, start, draft, answer, resume, hint, report, saveWord, glyph` |
| 学生作品与辅导，同路径 | `workSave, workList, workRead, mediaDelete, workDelete, coach, critique, photoText, transcribe` |
| 家长 POST `/api/admin/chinese` | `library, sample, draft, import, publish, withdraw, jobs, retryJob, batchGenerate, generate, configure, report, workRead, workReview, workDelete, mediaDelete` |
| 家长 POST `/api/admin/chinese/upload` | 请求体为原文件，查询参数 `filename, title, grade, term`，返回来源哈希 |
| 已登录读资源 | `/api/chinese/page?book=…&page=…`、`/api/chinese/attachment?id=…&version=…`。家长使用 `/api/admin/chinese/…`，作品附件另传 student。 |
| 普通话示范 | POST `/api/chinese/narrate`，传 text、rate，返回主机离线音色的 WAV |

学生 POST 传 owner 并携带本家庭会话。开题传 book、revision、lessons、request，可传 kind、skill、difficulty、count、mode、game、reserve。作答传 session、slot、version、choice。选择和听辨使用整数选项索引；填空用字符串；排序与配对用索引数组。服务端校验、给反馈、记掌握状态和核账。作品保存传 book、lesson、revision、kind、title、stage、request，修订另传 id 和 version；附件用有类型限制的 Base64，笔迹按每笔的归一化坐标数组传递。AI 草稿需通过题库导入约束、答案索引检查和阅读证据校验。

## 验收

复现命令与本机实测结果见[语文验收记录](CHINESE_WORKSHOP_TESTS.md)。家庭预览可以独立使用；专业普通话音素级评价、儿童笔迹阈值校准、逐页人工教材定稿和实物平板验收仍需相应服务、教师样本或硬件。
