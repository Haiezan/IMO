# 数据、权限和接口契约

[总览](README.md) · [架构](ARCHITECTURE.md) · [项目接入](IMO_INTEGRATION.md) · [验证](VALIDATION.md)

本文是开发前的逻辑设计。**没有执行 DDL 或改变现有数据库。** 一期正式开发提供版本化迁移脚本、重复执行测试、旧库夹具和联合恢复工具。表名采用现有 SQLite 的蛇形命名，接口 JSON 沿用前端驼峰命名。

## 1. 关系与约束

项目是整理单位，作品是可以单独改名、收藏、编辑和删除的一项内容。每项作品有独立的不可变版本。输出既能和原画放在同一项目，也能被另一个项目按确定版本引用。物理文件和逻辑作品分离。例如项目 P 下的猫原画 W1 第三版，派生出 W2 绘本图和 W3 游戏。W3 还引用另一项目中的小鱼第七版。改动鱼不会悄悄改变已存游戏。显式「换用新版」后再产生 W3 的下一版。

~~~mermaid
erDiagram
    users ||--o{ magic_projects : owns
    magic_projects ||--o{ magic_works : organizes
    magic_works ||--o{ magic_versions : keeps
    magic_versions ||--o{ magic_links : derives
    magic_versions ||--o{ magic_links : used_by
    magic_versions ||--o{ magic_version_assets : uses
    magic_assets ||--o{ magic_version_assets : supplies
    magic_versions ||--o{ magic_tasks : input
    magic_tasks ||--o{ magic_task_steps : contains
    magic_tasks ||--o{ magic_usage_records : incurs
    magic_tasks ||--o| magic_reservations : holds
~~~

共享约定如下。

- `owner TEXT NOT NULL REFERENCES users(id)` 属于学生本人，升年级不变。所有私有行都有 owner 或从强约束父行继承。对外 ID 是不可枚举的随机字符串。即使 ID 全局唯一，父表仍声明 `UNIQUE(owner,id)`，子表必须以 `(owner,parent_id)` 复合外键引用。项目与版本同理。所有连接启用外键。关联多件作品时逐项验权。
- `created/updated/expires` 为服务端 UTC 秒，排序带稳定 ID。业务日和账月取北京时间。版本、字节、次数及能量为非负整数。真实金额以币种和百万分之一货币单位整数记录，汇率与税另记，未知为 null。枚举用 CHECK。受控 JSON 带 `schemaVersion`，业务层验字段、长度、总量、深度及有限数值。自由文本以纯文本显示。
- `version` 表示不可变内容序号。`revision` 是可变资源的乐观锁。所有发布、任务、模型和账目引用确定版本。头指针以复合外键指向所属作品版本，首次创建允许暂为空。正文变更追加，改名、收藏和游标不复制媒体。

### 一期实体

下表名称均加 `magic_` 前缀。U 表示唯一约束，I 为额外索引方向。具体列长度和索引采用实测查询计划校准。

| 表 | 关键列 | 约束、检索和用途 |
| --- | --- | --- |
| migrations | version、checksum、applied | 模块版本主键，避免抢占整库版本号 |
| guardians | owner、admin、scope、active、revision、granted_by、updated | U(owner,admin,scope)，admin 引用 administrators.owner。查看、下载、审核、管理、外部同意分别授权 |
| policies / consents | owner、scope、feature、provider、region、policy_version、limits、actor、accepted、revoked | 策略按学生有版本，全家限额另设站点行。授权是有时效的历史凭据，I(owner,feature,updated)。未配置拒绝外发 |
| projects | id、owner、title、cover_work、grade_at_create、revision、created、updated、deleted | I(owner,deleted,updated,id)，封面仅指向本项目可见作品，删除先置空 |
| works | id、owner、project、kind、title、head、favorite、state、revision、created、updated | I(owner,project,updated,id)、I(owner,kind,state,updated,id)、收藏部分索引。个人作品收藏用本行，游戏可同样收藏 |
| drafts | owner、work、copy、base_version、revision、manifest_asset、preview_asset、updated | U(owner,work,copy)，独立滚动稿，校验基线。未完成的稿件可无 head。稿件资源参与引用计数 |
| versions | id、owner、work、version、grade、origin、magic、config、model_revision、created | U(owner,work,version)，同一作品内历史只追加。保留画笔引擎、模板、受控参数和用户确认项，作品媒体另存 |
| links | owner、child_version、source_version、relation、slot | U(owner,child_version,relation,slot)，I(owner,source_version)。区分原画、直接上版、角色、场景和道具。只向已有祖先或素材引用，禁止自环和循环 |
| assets | id、owner、sha256、object_key、mime、bytes、width、height、duration_ms、origin、rights、scan、state、created | 活跃实体 U(owner,sha256)，对象名唯一。字节相同不提升授权级别。私有物理对象无公开 URL |
| version_assets | owner、version_id、asset_id、role、ordinal、rights、provenance | U(owner,version_id,role,ordinal)，I(owner,asset_id)。原始底图、绘制指令、缩略图、导出、遮罩、生成文件、纹理等均分角色 |
| uploads / upload_parts | owner、upload、kind、expected_bytes、expires、part、digest、actual_bytes、state | 上传会话 U(owner,upload)。分块 U(owner,upload,part)，同号同摘要可重复，暂存有过期索引 |
| receipts | owner、actor、operation、request、digest、resource、result_code、created | U(actor,operation,request)。摘要含目标 owner。冲突 409，重放仍查当前权限，禁止把已删除内容放进响应缓存 |
| ai_providers | id、capability、adapter、model、region、config_version、tariff、secret_ref、enabled、review_until | U(id,config_version)。能力、价格和授权有版本。只存服务端凭据引用。对前端只给许可后的能力 |
| quotes | id、owner、input_version、params_hash、provider_revision、policy_revision、max_energy、max_cost、currency、expires、used_by | 单次确认，保存已审核的意图快照引用和必要选项，执行器按版本读取。未使用到期即清理快照。参数、地区、权限、输入或报价变动需重新报价。已知零成本也留计量口径 |
| tasks | id、owner、input_version、kind、request、digest、cache_key、quote、state、stage、priority、run_after、lease_until、generation、executor、cancel_requested、retry_of、output_version、error_code、created、updated、expires | U(owner,request)，活动任务部分唯一(owner,cache_key)，I(state,run_after,priority,created)、I(state,lease_until)、I(owner,updated,id)。同一任务只能发布一次 |
| task_steps | owner、task、step、revision、input_hash、attempt、state、checkpoint、output_asset、provider_ref、updated | U(owner,task,step,revision)。保留成功检查点及输出引用。模型提交后固定外部回执，不保存明文回调链接 |
| reservations | owner、task、business_day、month、energy、cost_cap、currency、energy_state、money_state、price_version | U(owner,task)，I(owner,business_day)、I(month,currency,money_state)。能量与供应商承诺分别变更，跨日不重复预留 |
| usage_records | owner、task、step、attempt_id、provider_revision、external_ref、status、elapsed_ms、tokens、recorded | 每次实际尝试单独登记，U(owner,attempt_id)，非空外部回执按供应商账户去重。I(owner,recorded)、I(status,recorded) |
| usage_items | owner、attempt_id、item、event、unit、quantity、estimated、actual、currency、original_item、recorded | U(owner,attempt_id,item,event)，每个计费项或更正事件一行，更正追加并链接原条目，按事件号拒绝账单重放 |
| reviews / notices | owner、target、kind、state、reason_code、policy_version、actor、created、read_at | 审核对象用版本、任务、受控意图或资源外键且恰选一项。站内通知 U(owner,task,event)，I(owner,read_at,created)，不附正文与图片 |
| sessions | owner、client、generation、activity、grade、started、expires、closed、final_save_used | 与登录 sessions 区分。U(owner,client,generation)。用已准入的代次防止暂停后旧心跳重启计时，收尾写入仅一次 |
| events / achievements | owner、event_key、kind、business_day、evidence、rule_version、grade、created | 事件 U(owner,event_key)，印记按日与类别限次，章 U(owner,kind)。保留最小核验证据，引用删除后可脱敏 |
| claims | owner、business_day、category、evidence、rule_version、ledger_id、points、xp | U(owner,business_day,category)、U(owner,category,evidence)、U(ledger_id)，引用 family_ledger.id 并核对归属 |
| audit / deletions | owner、actor、action、target_id、reason、created、expires、status | 授权变更、审核、配置、撤销、删除追踪与重放阻断。保留最少标识，I(status,expires)。管理总览只写去敏摘要 |

角色小档案、风格和绘画模式放版本配置，笔迹及分块索引放清单资源，避免把大文件塞进 JSON。首版若仅接单图上传，分块表随首个大文件接口迁移。浏览器的恢复密钥封装由受限主机密钥服务管理，数据库及日志均不存可直接解密的密钥。

### 后续按需扩展

- 二期 `magic_compute_nodes` 保存节点、受权能力、版本、状态和汇总心跳。`magic_node_leases` 按任务、步骤、代次唯一。`magic_characters` 引用角色作品版本并索引名称、蒙版、关节、骨骼和音色 ID。高频样本仅保留有限窗口。
- 三期 `magic_games` 引用版本、模板版本、有限配置和验收状态。`magic_play_records` 按本人、游戏版本、场次唯一，记录难度、关卡、完成条件、耗时及是否可验证。收藏沿用 works。独立包来自授权快照。
- 四期 `magic_movies` 引用作品版本、片名、化名、比例、帧率、配音语言及输出。`magic_storyboards` 按电影版本、镜头 ID 唯一，排序位唯一，记录时间码、对白与已确认的镜头版本。镜头输入到输出用步骤依赖表约束，禁止环路。
- 五期 `magic_scenes` 保存场景版本、地形与环境，`magic_instances` 按场景版本和实例唯一，引用角色或物件版本，记录有范围限制的变换、碰撞形状与动作。导出关卡或分镜使用快照，保留来源链接。

## 2. 写入和费用的一致性

1. **保存。** 先上传、校验、规范化媒体。`BEGIN IMMEDIATE` 内核对当前会话、授权和请求回执，读取基准版，核对配额与同属资源，追加版本、关系、引用，再更新头指针和回执。并发版本不同则返回冲突保留本机稿。绝不以客户端时钟判定覆盖。存稿、主动完成和采纳生成结果各自有幂等键。
2. **奖励。** 只在 `lan.py` 所在进程核验有效原创，写事件和唯一领取凭证，同事务调用 `family_growth.ledger` 并关联生成的流水 ID，失败一起回滚。工作进程不碰钱包，影子账的进程内观察状态不会跨进程继承。每日上限、重复内容、关闭及零额见[成长设计](IMO_INTEGRATION.md)。拟定 `magic.original` 仅可调积分、经验，无直接赠星。主机首次确认日为入账日，开启或调价不追补历史，限时收尾只存作品不自动发起新任务。恢复时按凭证复核，禁止从生成次数补发。
3. **任务。** 服务端规范化参数后以账号范围内缓存键查重。同键已生成且许可仍有效则只返回引用。主动换图另带一次性变化号。提交事务核验最新报价、授权、日/月限制、家庭币种上限、未决预留与剩余容量，创建任务、预留和回执。过期未使用报价不占额。外发前再次检查同意和禁用状态。
4. **执行。** 领取比较状态和租约，递增 generation。提交前记录尝试。只有当前代次且未取消、未删源、未撤权、通过审核时才能将结果版本、任务终态、能量结算与通知一起提交。识物结果只作版本附属建议，孩子确认才更新作品。删除源时先取消任务，迟到文件不入馆。真实供应商回执即使迟到也要独立入费用账。
5. **结算。** 可用能量等于周期额度减已交付消耗再减有效预留。未交付释放孩子能量。家庭费用剩额等于授权上限减已确认实费再减未决最大承诺，同一项不能同时记两边。跨日以首次预留业务日计，供应商发生日另存。新账月遇未决请求按风险占用限制继续派发。价格或最终账单未知显示「待核对」，未获确定前禁止自动再扣。明确失败重试新建关联任务，重新确认报价，旧预留须已妥善处理。
6. **后台隔离。** [model_usage.attempt](../../model_usage.py)在退出时使用自己的提交上下文。异步执行必须重建账号上下文并与业务写事务隔离。推荐沿用计量字段和计时逻辑，将魔法明细写入专表，不默认双写旧表。旧 [后台查询和 CSV](../../admin_console.py)、[用量页面](../../dist/client/admin-usage.js)与 `/api/admin/model-usage` 面向全库管理员，不能透出受限记录。禁止把作品 ID、描述或提示放进 question。Codex 订阅额度与本项目费用无关。

**删除与不变性。** 版本仅在保留期间不可变。删除时把来源历史与仍需实际文件的引用分开，先确认后者保留、改绑独立副本或随之删除。原版本仅保留无内容标识和删除时间以维持外键与幂等，断开媒体引用，清标题、配置、建议、意图、封面、通知正文及可恢复缓存。同步处理任务检查点、隔离件及导出副本。过保留期且没有依赖的记录再按外键顺序清除。

## 3. 家庭 API 草案

保留现有 GET/POST 风格，普通 JSON 遵守现有 3,000,000 字节上限并对具体接口收紧。独立的流式路径在通用解析前分派。写请求校验同源、登录、角色、版本和 `request`，学生 owner 从会话取，家长的 actor 取自后台会话，目标 owner 须通过逐学生 scope 检查。主机所有者通过受限主机命令分配监护关系并记录审计，普通管理员不能自授。学生接口前缀 `/api/magic`，监护接口必须用 `/api/admin/magic`，让 [Handler.admin_entry](../../lan.py)选择正确 Cookie。现有 `/api/game` 状态只增能力标记，供大厅判定，旧主机缺字段按关闭处理。

| 方法与相对路径 | 主要输入和返回 |
| --- | --- |
| GET /capabilities、/summary | 可用技能、材料限制、计时、剩余能量、等级、未读数。按能力返回能用的格式和原因，不传供应商凭据 |
| POST /session | open、resume、pause、close，携带 client、活动与代次。校验乐园准入，返回新代次和剩余时长。扩展原 `/api/game` 的 parkPulse、parkStop 传代次 |
| POST /projects、/works | 创建、改名、收藏、复制、移至项目、删除预览、确认删除。写入带 revision。删除预览返回受影响项和确认版本 |
| GET /projects、/works、/timeline | project、kind、favorite、q、sort、cursor、limit。按更新时间和 ID 等稳定组合分页，默认 20、最大 50。返回本人可见摘要与下一游标 |
| GET /work、/version、/draft | 指定 id 或 work+copy，返回可编辑清单引用、当前版与关联关系。删除后拒绝陈旧写入 |
| POST /draft、/versions、/finish | 更新滚动稿、固化版本、确认完成。返回 revision、versionId、实际获得印记和到账。冲突可 fork 另存 |
| POST /uploads、/uploads/part、/uploads/complete | 初始化类型、长度和容量预留。带 upload、part、摘要的二进制块建议 4 MiB。完成时核对总长、顺序、格式、指纹和授权，返回 assetId |
| GET /assets、POST /exports | assetId、用途、相关版本和下载选项，返回受权文件流或导出任务。禁用任意路径。长打包走任务，导出时再次校验素材许可 |
| POST /quotes、/tasks | 绑定输入版本和规范化意图。先报价后确认为 202，缓存命中为 200。识物可用明确同意的零额策略，仍受次数限制 |
| GET /tasks、/task、POST /task-action | 状态增量、指定任务进度、取消、重试、选用或丢弃。等待页 2、4、8 秒递增轮询，隐藏停，重回时立即拉取 |
| GET /notices、POST /notice-read | 按账号游标取站内消息，幂等已读。提醒包含通用类型与受限目标，不公开作品 |
| 后续 POST /characters、/games、/plays、/movies、/shots、/scenes | 按作品基版编辑角色、验证模板、保存试玩、确认或重做分镜、更新场景。生成类操作统一用报价和任务 |

**示例。** 下列 ID 和状态仅用于约定字段。在孩子确认「小雨」后，提交当前作品版本的美化报价。服务器锁定参数，不接受客户端提供的价格和模型名。

~~~json
{
  "request": "r-example-01",
  "kind": "beautify",
  "inputVersion": "v-cat-3",
  "intent": {
    "style": "picture_book",
    "preservation": "light",
    "keep": ["两只不一样大的耳朵", "红围巾"],
    "note": "加一只信封"
  }
}
~~~

在已获批准的家庭内，报价可能为下例。提交时只传报价、当前创作代次及新请求号。家长另见货币成本。

~~~json
{
  "quote": "q-example-01",
  "energy": 1,
  "available": 3,
  "processing": "已获家长允许的外部绘图服务",
  "expiresInSeconds": 300,
  "needsConfirmation": true
}
~~~

~~~json
{"request":"r-example-02","quote":"q-example-01","client":"tablet-example","generation":4}
~~~

~~~json
{"id":"t-example-01","state":"Queued","stage":"waiting","progress":null,"canCancel":true,"inputVersion":"v-cat-3"}
~~~

若步骤确实知道已完成镜头数，可返回 `{"done":2,"total":3,"unit":"shot"}`。失败响应含 `code`、儿童短句、`retryable`、`requestId`，不含堆栈或原始模型文本。401 重新登录，403 权限或时长，404 对象不可见，409 版本或幂等冲突，410 本人已删除或报价失效，413 过大，415 类型不支持，422 内容或配置不符合要求，429 额度不足或频控，503 暂时不可用，507 存储不足。不可见对象不通过错误差异暴露存在性。

### 管理和节点

| 范围 | 请求设计 | 权限与检查 |
| --- | --- | --- |
| `/api/admin/magic` | GET overview、queue、usage、storage、nodes、providers、reviews，POST policy、consent、review、provider、node、cancel、reconcile | 普通管理员只看去识别汇总。监护管理依 owner+scope。站点配置权限由主机所有者指定。写入有 revision、影响预览和审计 |
| 凭据管理 | 显示已配置、最后校验时间、停用和轮换状态。主机侧配置工具写系统凭据，后台仅选已登记别名并触发测试 | 不接受任意目标地址，前端无密钥读写与回显。撤销后不再派发。测试使用合成素材，涉及费用仍需预算 |
| `/api/magic-node` | POST enroll、heartbeat、claim、progress、result、fail、recover，GET input，POST upload | 单独的节点认证处理器，仅对这些路径使用节点身份，不放宽浏览器入口来源校验。任务、步骤、代次、资源清单绑定。分片、完成和失败均可幂等重传 |

## 4. 迁移交付约定

拟用独立脚本 `001_magic_core`、`002_magic_nodes`、`003_magic_games`、`004_magic_movies`、`005_magic_scenes`。只创建当期可用实体，不触碰原进度键、既有题目、角色库存和钱包历史。版本记录和建表语句在同一显式事务中完成，避免在已有事务中调用会提前提交的脚本执行方式。由主机先迁移，执行进程校验版本后才接单。旧库、空库、重复启动和中断回滚都要测。若启用本地美化而提前需要节点子集，则将该子集独立为一期补充迁移并纳入同一恢复演练。

切换前同时保存现有主库、私有媒体与程序。迁移后复核完整性、外键、旧表行数、代表账号余额及存档、清单和文件摘要。回退优先关闭能力、排空或冻结任务、保留新增表和文件。旧程序无法读取新结果时保留兼容取回服务。模糊删除、重建全库和重算历史积分均不作为回退方法。
