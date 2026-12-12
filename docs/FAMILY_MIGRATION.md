# 家庭任务数据升级与回退

**含神笔马良的库需联合备份。** 单独备份 SQLite 无法恢复绘画文件。在停止主机与执行器后运行 `python magic_backup.py backup SOURCE_DB NEW_DIR --stopped`，再用 `python magic_backup.py verify NEW_DIR` 校验。恢复需把原文件名的库和同名附加 `.magic` 的子目录一起复制到新的私有目录。已有其他媒体和配置仍按原流程保管。[迁移、暂停与验证](magic-paintbrush/PHASE_ONE.md)

家庭局域网版在主机 SQLite 中保存任务、打卡、订单和奖励。一个学生账号共用积分、星星、经验、徽章、称号和全部角色收藏。升年级时延续原权益，历史现金流和学习成绩保留来源年级。退款和任务撤销关联原流水，收支计入账号。

升级副本时先核对各旧年级可用余额的合计，再核对账号期初、收藏份数、待兑现订单与已有称号。旧里程碑与称号在不同年级已计入的多份赠星均保留。核对旧换星时须同时检查最大序号和实际付款次数，序号差额不会因后来挣到积分而产生扣费。操作及测试见[成长试点指南](GROWTH_TRIAL.md#对账与回退)。

## 升级前备份

记下服务实际使用的 `--database` 路径，保留升级前的程序及本地未提交文件。服务运行时即可创建备份。在主机所有者选择的私有备份目录中创建一个**新文件**。该目录须位于 Git 仓库和网站静态目录之外。下面以默认数据库和已存在的备份目录为例。

```powershell
$familySource = Join-Path $env:LOCALAPPDATA 'MathAtlas\lan.sqlite3'
python tools/backup_family.py $familySource 'D:\家庭备份\升级前.sqlite3'
```

此工具使用 SQLite Online Backup API 读取同一时刻已提交的记录，包括 WAL 内的更改。它在副本上运行 `integrity_check` 与 `foreign_key_check`。目标文件名已存在时会退出。备份包含账号校验值、会话、儿童学习记录及已上传的作业图片，应限制文件读取权限。

## 启动时的迁移

使用新代码执行 `python lan.py`。若原来指定了 `--database`，继续使用相同路径。`lan.initialize` 调用 `family_growth.initialize`，在一个 SQLite 写事务内按需创建以下表及索引。重复启动可在原数据库上安全执行，无须导入或重算历史练习数据。

| 表 | 保存的数据 |
| --- | --- |
| `family_point_rules` | 按学生配置的五档任务积分，创建任务时固化该次分值 |
| `family_tasks`、`family_checkins` | 任务条件、难度、奖励和排期，以及每个任务每天至多一条的打卡、备注和审核版本 |
| `family_rewards`、`family_redemptions` | 自定义奖励、积分价格及每笔兑换的处理状态 |
| `family_ledger` | 归属学生、操作者、时间、来源任务或兑换、积分和经验变化 |
| `family_receipts` | 操作者作用域内的请求标识及请求摘要，用于网络重试去重 |

新表引用已有 `users.id`。系统在 SQLite 写事务中同时更新业务状态、流水、管理审计及重试回执。兑换申请先扣分，取消或退回时生成等额正向流水，确认兑现时不再扣款。撤销已确认的误打卡会同时冲回本次积分及经验。有余额冲突时，需先取消尚待审核的兑换。

## 回退程序与验证副本

1. 停止本次启动的服务，使用备份工具把**当前数据库**另外保存一份，例如 `回退前.sqlite3`。
2. 若只回退此次家庭任务功能，恢复升级前保留的完整程序，继续指向当前数据库。旧版会忽略新增的 `family_*` 表，新增期间的旧版业务数据也能继续使用。重启新版后可以继续查看该账本。
3. 若需验证升级前的完整快照，把 `升级前.sqlite3` 再复制成一个新路径。在独立端口以旧版程序和该**副本**启动，例如 `python lan.py --bind 127.0.0.1 --port 8876 --database "D:\家庭备份\恢复验证.sqlite3"`。核对账号、练习次数、星星、作业照片及已保存游戏。使用不同文件名可避开运行中数据库及其 `-wal`、`-shm` 文件。
4. 若选择让家庭服务切回已验证的快照，将启动命令中的数据库参数指向恢复副本，并保留原数据库。恢复得到的是备份时刻的全部记录。此后在其他数据库产生的记录不包含在快照内。

备份和恢复由主机所有者针对自己的文件操作。本次自动化验证只使用临时数据库。

## 奥数练习升级与回退

奥数练习沿用 `progress` 表和 `(owner, name)` 主键，无需建表、改索引或批量转换历史数据。旧版的题单、续练位置和作答可以直接读取。新会话、收藏和错因分别使用 `math-session:`、`math-favorite:` 和 `math-reason:` 前缀。整卷和挑战交卷时，服务器在同一事务中锁定答卷，并为已作答的题写入普通 `attempt:` 记录。[奥数练习开发说明](OLYMPIAD.md)

1. 让各设备等到「已同步」再关闭练习。若显示「待同步」，恢复连接后点击状态按钮重试。未上传的草稿只在原浏览器中，升级或回退期间请保留网站数据。
2. 暂停写入，按上文备份程序和主库。更新学生页面、家长页面与服务端，启动后在用户登录前再做一份快照。可用下方命令比较两份快照中的练习记录。
3. 在原账号核对年级、历史作答、错题复习日期、积分和星数。用测试账号填写一道题，等「已同步」后换设备继续。交卷后刷新，核对成绩和积分，再由家长在「账号管理 → 学生 → 学习概况」查看作答统计。
4. 回退前再次完成同步并备份最新主库。整套恢复旧程序，继续使用当前主库，让各设备重新加载页面。旧版可读取普通作答，奥数专用题单、草稿、收藏及错因在恢复新版后可见。[云端文件与缓存版本核对](CLOUD_DEPLOYMENT.md#已运行的家庭站点更新奥数练习)

下例以只读方式按主键顺序比较全部练习记录，输出行数或差异提示。将末行的两个路径换成实际快照路径。若期间有学生答题或同步，先核对新增记录和更新时间。

```powershell
@'
import sqlite3, sys
from contextlib import closing
from itertools import zip_longest
from pathlib import Path

def records(filename):
    uri = Path(filename).resolve(strict=True).as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as db:
        yield from db.execute("SELECT owner, name, stamp, value FROM progress ORDER BY owner, name")

count = 0
for before, after in zip_longest(records(sys.argv[1]), records(sys.argv[2])):
    if before != after:
        raise SystemExit("progress differs between snapshots")
    count += 1
print("Verified progress rows:", count)
'@ | python - 'D:\家庭备份\升级前.sqlite3' 'D:\家庭备份\升级后.sqlite3'
```

## 游戏时长与历史记录

`games.SCHEMA` 新增 `park_limits`、`park_time_days`、`park_presence`、`park_visits`、`park_finishes` 五张表。它们保存限时设置、分日时长、短期在线状态、最近游玩以及新增的通关纪录。已有房间、角色和摩天之城存档继续保存在原表。最近游玩、时长及新纪录从升级后开始计量。回退程序时可保留这些表；需要恢复到历史时点时按上面的快照副本步骤执行。

角色兑换继续使用旧的 `draw:` 与 `drawbatch:` 进度键；新收据沿用基础价格字段并存储所选角色，旧批次仍可读取。回退旧程序后，旧版本的随机兑换规则也会重新启用。
