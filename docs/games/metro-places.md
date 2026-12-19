# 地铁大亨 · 地名与语音维护

## 地图设计

本版覆盖 18 座城市。840 条地名按城市分别维护，共 817 个不同的中文名称，包含地区、街道、校园、医院、商圈、景区、体育设施和交通枢纽。游戏使用原创水域轮廓和简化布局，重点保留可辨认的地标与大致相对位置。真实地点不一定有同名地铁站。国际城市采用中文通用译名或简称。

在 `metro_places.ATLAS` 为每座城市定义地形、主要水域、11 个手工选定的初始位置与地名列表。位置使用 1000 × 660 游戏坐标，左上角为原点。前 11 行按 `metro_city.TYPES` 排列，每行首项用于名城挑战，其余用作新增街区候选。末行按北、东、南、西分组，用于自建站与补充地名。每个城市内的名称应唯一。`EXTRA` 定义 11 个站以外的开局站，广州、上海、东京各 7 个，其余各 2 个。站址有小幅种子偏移，地标遇到水域或站距冲突时优先在邻近地块搜索。经营小镇沿用原有四块起始用地，保证开局预算与可建性。

扩张、事件和自建站复用 `choose`。先按站点功能找未用名称，再看地图方位和剩余片区。用完可选名称后以间隔号和数字区分同名片区内的多个站点。不会额外抽取客流随机数。`metro_city.local_names` 只识别旧版按固定前后缀或“新站+数字”生成的名称。`metro_sim.view` 仅在响应中替换旧标签，按出生时间和旧名称同步显示发展历史和最近一期收据。旧档的原始地名、坐标、站点序号、线路、车次和票据不因显示转换被改写。

## 语音资源

`pa-clips.js` 原有录音覆盖其中 93 个不同地名。新增 724 段普通话合成语音，使用与教学相同的 Microsoft Huihui Desktop。跨城市同名录音只保留一份。`place-clips.js` 中每项为 `[文件编号, 起点毫秒, 时长毫秒]`。`places-0-zh.mp3` 到 `places-17-zh.mp3` 为 24 kHz 单声道，按需加载。播放器最多保留两份新增地名音库的解码缓存。报站词组之间保留 120 毫秒间距。

新增地名时先检查 `pa-clips.js` 和 `place-clips.js`。若无同名录音，将普通话录音去除首尾多余静音，保留起音和尾音，按 24 kHz 拼接并在每段前留 100 毫秒。根据未压缩音频的样本位置更新索引，编码为 48 kbps MP3，同步更新资源版本。抽听多音字与译名，并执行 [验收记录](metro-city-tests.md) 中的浏览器检查。

## 地名参考

地名采用人工整理，布局为游戏设计，未导入地图瓦片、矢量边界或真实线路几何。以下资料用于核对部分地名与交通枢纽。

- 国内城市参考 [广州公共交通资料](https://www.gz.gov.cn/attachment/7/7792/7792275/10198934.pdf)、[深圳地铁乘车指引](https://www.szmc.net/shentieyunying/yunyingfuwu/chengchezhiyin/)、[北京地铁线路图](https://map.bjsubway.com/)、[上海浦东新区](https://www.shanghai.gov.cn/pudong/index.html)、[港铁路线图](https://www.mtr.com.hk/ch/customer/services/system_map.html)。
- 亚洲城市参考 [东京地铁站信息](https://www.tokyometro.jp/lang_cn/station/index.html)、[新加坡陆交局](https://www.lta.gov.sg/content/ltagov/en/getting_around/public_transport/rail_network.html/)、[首尔市地铁介绍](https://english.seoul.go.kr/policy/transportation/modes-of-transport/subway/)、[迪拜交通管理局](https://www.rta.ae/wps/portal/rta/ae/public-transport/metro-stations-map)。
- 其他城市参考 [伦敦交通局](https://tfl.gov.uk/maps/track/tube)、[巴黎交通局](https://www.ratp.fr/informer/picts/plans/pdf/reseaux/metro.pdf)、[纽约大都会运输署](https://www.mta.info/map/5256) 和 [悉尼铁路网](https://transportnsw.info/sydney-trains-network-map)。

## 发布与回退

家庭站 `/#metro` 版本 `20261219-places1`。仅发布地铁相关的 4 个 Python 文件、7 个 JavaScript 文件和 18 个音频文件。不迁表，不变更权限、时限、积分或经验。

`/opt/mathatlas/releases/metro-places-20261219-01` 下保存 `git-commit`、`manifest.json`、`site-change.diff`、`candidate`、`app.before` 及停服后的数据库和画室备份。目录中执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 可验证服务、静态文件、接口、数据库和隔离库模拟。仅在当前在线版本匹配且核验通过时，将 `verify` 改成 `rollback`，空闲检查并备份后恢复原 9 个文件并移除 20 个新增文件，保留最新用户数据。
