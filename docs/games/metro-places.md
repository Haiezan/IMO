# 地铁大亨 · 地名与语音维护

## 地图设计

`20261226-atlas1` 为名城规划和城市经营的 18 座城市提供 4,126 条地名。按城市内的中文名称去重，每城 207 至 241 条，其中共 3,539 条带有参考坐标。站名既可以指真实车站，也可以指附近的街区、景区、校园或建筑。国外地名采用中文译名或简称。地图用于游戏，线路、用途、街坊建筑与开通次序不代表现实交通。

`metro_atlas.json` 是随程序发布的离线数据。每个城市包含以下字段。

- `center` 记录中心经纬度与控制中心区比例的距离（千米）。`sites` 保存固定地标和郊区，`nearby` 是可搜索的周边地名。两表的值依次为经度、纬度和可选的 Wikidata 编号。街区用代表点。部分地名经过人工消歧、校正或近似定位。`reserve` 补充没有坐标的地名。
- `water`、`islands` 是同坐标系下的水域和陆地轮廓。`features` 标注水域、山地等地理要素，`hills` 保存简化的工程影响半径。
- `metro_places.ATLAS` 继续定义地形、主要水域、11 类站点名称和外围片区。`EXTRA` 补充开局站点的名称与用途。广州、上海、东京各有 18 个开局站点，其余各 13 个。广州经营模式由中山大学起步，大学城在扩张时开放。

## 地形与扩张

横屏北向上，竖屏北向右。小地图的箭头指北。将经度差乘以中心纬度的余弦，再以每度 111.32 千米估算向东、向南的距离。两个方向各用 `round(100 × asinh(3.8 × 距离 / 中心区比例参数))` 压缩远郊。`metro_geography.atlas` 将水岸、岛屿和地点一起放入游戏视野，城市经营按开局四站取景。超出名城规划边缘的地标移到内侧。密集位置从锚点螺旋搜索陆地，保持至少 64 单位站距。经营模式在新区预告位置附近找空地，与原站至少相距 115 单位。

新局使用 `geography=2`。水域仅覆盖数据采样范围，远郊继续扩张时可能超出该区域。`geography=1` 的旧局继续使用 `metro_geography.TERRAIN`、`ISLANDS` 和旧锚点。更早的无标记存档沿用程序生成的地形。读取存档不会移动站点、改写历史或重算已建线路。

## 命名和定位

放大地图可以看到灰绿色的周边地名。右下角「查找」可搜索当前地图范围内的站点、线路和周边地名。周边地名只用于定位，不占用站点名额。已经建站的名称从周边列表移除。低画质、简图或关闭站名时仍可搜索。

新区优先使用固定地标。其余街区、事件和自建站优先取最近的未用名称，保留经营模式尚未开放的固定站名。坐标库用尽后从本地分类名录和补充名单中取名。全部用完才启用 `metro_places.surprise`，例如广州的木棉小巷、骑楼天台。沙盒和虚构城市也不再靠编号区分新站。彩蛋组合在本机生成，不访问外部服务，不消耗客流随机数。

`metro_city.local_names` 识别旧版编号、通用名和早期名录中的非固定站名。早期简称依据城市、站点序号和旧名共同识别。开局地标优先使用对应的新名称，其余按站点顺序选择附近未使用的地名，避开保留名称。`geography=1` 以最近四个共同地标的偏移量估算周边地名位置。更早的程序地形缺少相同的定位依据，沿用新版周边地名的参考位置。

`metro_sim.view` 仅在响应中更新站名、发展历史与最近一期收据，原存档保留不变。查找和列车报站使用同一份结果。旧图新建车站也按周边地名取名。

## 地理数据与许可

坐标和部分中文名参考 [Wikidata 地理坐标 P625](https://www.wikidata.org/wiki/Property:P625)，结构化数据按 [CC0](https://www.wikidata.org/wiki/Wikidata:Reuse) 提供。地名也参考[悉尼市辖区资料](https://www.cityofsydney.nsw.gov.au/areas-of-service)。维护时应检查同名异地、跨城边界、同一地点的不同译名，以及同城内正在使用的固定站名。

水岸取自 [ESA WorldCover 2021 v200](https://esa-worldcover.org/en/data-access) 的永久水体类别 80。离线读取城市周围的降采样栅格，平滑、闭合、拼接分块、提取多边形并按投影简化，保留主要岛屿。细小支流、池塘、桥下水面可能省略。© ESA WorldCover project 2021，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。Contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium.

地理资料用于核对相对方位。珠江航道参考[广州沿岸规划图](https://lyylj.gz.gov.cn/attachment/7/7081/7081656/8181643.pdf#page=4)，两江与半岛参考[渝中自然地理](https://www.cqyz.gov.cn/zjyz/yzgk/zrdl/202302/t20230223_11646635.html)，岛屿和港湾参考[香港地政总署](https://www.landsd.gov.hk/tc/resources/mapping-information/hk-geographic-data.html)，黄浦江与苏州河参考[上海市规划和自然资源局](https://ghzyj.sh.gov.cn/tpxw/20231027/c26c8ccbe9454ac09cf6dfbbd950b8bf.html)。另参考[北京地形](https://www.beijing.gov.cn/renwen/bjgk/bjgk/dx/201512/t20151230_1872551.html)、[深圳地理](https://www.sz.gov.cn/cn/zjsz/gl/content/post_12318788.html)、[首尔汉江岛屿](https://english.seoul.go.kr/service/amusement/hangang/islands/)和[迪拜城市地图](https://www.visitdubai.com/explore-dubai/-/media/Images/pdf/2023/dubai-map/Dubai-Map.pdf)。

## 语音资源

原有 817 个地名的录音保留。其他地名和彩蛋在没有录音时走朗读回退路径，能否播报取决于设备及可用语音服务。

`pa-clips.js` 覆盖其中 93 个不同地名。另有 724 段普通话合成语音，使用与教学相同的 Microsoft Huihui Desktop。跨城市同名录音只保留一份。`place-clips.js` 中每项为 `[文件编号, 起点毫秒, 时长毫秒]`。`places-0-zh.mp3` 到 `places-17-zh.mp3` 为 24 kHz 单声道，按需加载。播放器最多保留两份新增地名音库的解码缓存。报站词组之间保留 120 毫秒间距。

新增地名时先检查 `pa-clips.js` 和 `place-clips.js`。若无同名录音，将普通话录音去除首尾多余静音，保留起音和尾音，按 24 kHz 拼接并在每段前留 100 毫秒。根据未压缩音频的样本位置更新索引，编码为 48 kbps MP3，同步更新资源版本。抽听多音字与译名，并执行 [验收记录](metro-city-tests.md) 中的浏览器检查。

## 地名参考

地名采用人工整理，布局为游戏设计，未导入地图瓦片、矢量边界或真实线路几何。以下资料用于核对部分地名与交通枢纽。

- 国内城市参考 [广州公共交通资料](https://www.gz.gov.cn/attachment/7/7792/7792275/10198934.pdf)、[深圳地铁乘车指引](https://www.szmc.net/shentieyunying/yunyingfuwu/chengchezhiyin/)、[北京地铁线路图](https://map.bjsubway.com/)、[上海浦东新区](https://www.shanghai.gov.cn/pudong/index.html)、[港铁路线图](https://www.mtr.com.hk/ch/customer/services/system_map.html)。
- 亚洲城市参考 [东京地铁站信息](https://www.tokyometro.jp/lang_cn/station/index.html)、[新加坡陆交局](https://www.lta.gov.sg/content/ltagov/en/getting_around/public_transport/rail_network.html/)、[首尔市地铁介绍](https://english.seoul.go.kr/policy/transportation/modes-of-transport/subway/)、[迪拜交通管理局](https://www.rta.ae/wps/portal/rta/ae/public-transport/metro-stations-map)。
- 其他城市参考 [伦敦交通局](https://tfl.gov.uk/maps/track/tube)、[巴黎交通局](https://www.ratp.fr/informer/picts/plans/pdf/reseaux/metro.pdf)、[纽约大都会运输署](https://www.mta.info/map/5256) 和 [悉尼铁路网](https://transportnsw.info/sydney-trains-network-map)。

## 旧版发布与回退（地名语音包）

家庭站 `/#metro` 版本 `20261219-places1`。仅发布地铁相关的 4 个 Python 文件、7 个 JavaScript 文件和 18 个音频文件。不迁表，不变更权限、时限、积分或经验。

`/opt/mathatlas/releases/metro-places-20261219-01` 下保存 `git-commit`、`manifest.json`、`site-change.diff`、`candidate`、`app.before` 及停服后的数据库和画室备份。目录中执行 `/opt/mathatlas/venv/bin/python -B release.py verify` 可验证服务、静态文件、接口、数据库和隔离库模拟。仅在当前在线版本匹配且核验通过时，将 `verify` 改成 `rollback`，空闲检查并备份后恢复原 9 个文件并移除 20 个新增文件，保留最新用户数据。
