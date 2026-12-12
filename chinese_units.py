"""Per-source teaching indexes kept beside the family's private PDF files."""
from functools import lru_cache
from pathlib import Path
import json
import re

import chinese_catalog as catalog
import chinese_learning as learning
from family_growth import require


def index_path(db, book):
    if not re.fullmatch(r"src-[0-9a-f]{20}", book):
        return None
    name = db.execute("PRAGMA database_list").fetchone()[2]
    return Path(name + ".chinese") / (book + ".units.json")


@lru_cache(maxsize=24)
def load(path, modified):
    return json.loads(path.read_text("utf-8"))


def _current_book(db, data):
    key = catalog.identifier(data.get("book"))
    rev = catalog.published(db, key)
    require(rev == data.get("revision"), "教材已更新，请重新打开目录。", 409)
    return catalog.lookup(db, key, rev)


def sections(db, owner, data):
    book = _current_book(db, data)
    path = index_path(db, book["id"])
    require(path and path.is_file(), "本册尚无单元索引。", 404)
    index = load(path, path.stat().st_mtime_ns)
    require(index["source"] == book.get("source"), "单元索引与原书不匹配。", 409)
    pages = {p: l["id"] for l in learning.allowed(db, owner, book) if "pages" in l
             for p in range(l["pages"][0], l["pages"][1] + 1)}
    units = []
    for unit in index["units"]:
        lessons = [dict(l, anchor=pages[l["first"]]) for l in unit["lessons"]
                   if all(n in pages for n in range(l["first"], l["last"] + 1))]
        if lessons:
            units.append(dict(id=unit["id"], title=unit["title"], lessons=lessons))
    return units


def _lesson_row(lesson):
    from chinese_portfolio import dictation_characters
    cues = dictation_characters(lesson)
    return dict(title=lesson["title"], anchor=lesson["id"], chars=[c["char"] for c in cues],
                words=[c["text"] for c in lesson["cards"] if 1 < len(c["text"]) <= 12],
                cues={c["char"]: c["cue"] for c in cues})


def _dictation_selection(db, owner, data):
    require(data.get("mode") == "整词" and not any(k in data for k in
            ("unit", "first", "lessonOnly", "sourceChars", "offset")), "请选择一种听写范围。")
    requested = data["dictationLessons"]
    require(isinstance(requested, list) and requested, "请选择要听写的课文。")
    path = index_path(db, catalog.identifier(data.get("book")))
    indexed = path and path.is_file()
    if indexed:
        require(all(type(n) is int and n > 0 for n in requested), "请选择有效的课文起始页。")
    else:
        for key in requested:
            catalog.identifier(key)
    wanted = set(requested)
    require(len(wanted) == len(requested), "请勿重复选择课文。")
    # Use textbook order for the anchor and for words shared by several lessons.
    if indexed:
        lessons = [dict(l, unit=u["id"]) for u in sections(db, owner, data)
                   for l in u["lessons"] if l["first"] in wanted]
    else:
        book = _current_book(db, data)
        require(book.get("layout") != "pages", "本册尚无单元索引，请从教材原页选择生字。", 404)
        lessons = [_lesson_row(l) for l in learning.allowed(db, owner, book) if l["id"] in wanted]
    require(len(lessons) == len(wanted), "课文不在当前学习范围。", 403)
    title = lessons[0]["title"] if len(lessons) == 1 else f"自选 {len(lessons)} 篇课文"
    return title, lessons


def selected(db, owner, data):
    if "dictationLessons" in data:
        return _dictation_selection(db, owner, data)
    if data.get("lessonOnly") is True:
        from chinese_portfolio import scope
        _, _, lesson = scope(db, owner, data)
        return lesson["title"], [_lesson_row(lesson)]
    unit = next((u for u in sections(db, owner, data) if u["id"] == data.get("unit")), None)
    require(unit, "单元不在当前学习范围。", 403)
    first = data.get("first")
    lessons = [l for l in unit["lessons"] if first is None or l["first"] == first]
    require(lessons, "课文不在当前学习范围。", 403)
    return unit["title"], lessons


# Family-authored examples for characters without a multi-character lesson entry.
_COMMON_WORDS = """
参与 乃至 乖巧 买卖 亭子 千仞 仰望 文件 起伏 群众 佳节 侧面 王侯 俱乐部 疲倦 偏爱 偷看 傻笑 兼顾 再见 凤凰 凯旋 刺猬 剔除 剩余 副本 勤劳
印章 回去 县城 又名 另外 吐气 干吗 君子 吩咐 吭声 吵闹 吾辈 着呢 咽喉 哑铃 哎哟 口哨 哼唱 唉声叹气 吓唬 啃食 啄木鸟 啊呀 喂养 喘气 嘀嗒
嗓子 干嘛 嘶鸣 吵嚷 大坝 边塞 她们 化妆 娇小 嫌弃 孤单 宋代 住宿 尝试 尿布 履行 岂能 山岳 差别 帆船 篇幅 幽静 起床 寺庙 弓箭 自愧弗如
小径 很多 徐徐 恭敬 您好 悬挂 恩惠 扭动 拉扯 扳手 扶手 折纸 抢先 抵达 抹布 拖鞋 执拗 拜年 拧紧 拉拽 拿手 挂号 挑选 挖掘 挠头 捏泥人
捧场 掀开 掏出 掠过 揉面 插花 揪心 援助 搓手 搞笑 摘花 碰撞 擂台 斑马 斜坡 既然 旷野 昼夜 头晕 替换 未来 李子 拐杖 书架 栋梁 栖息 栽树
桑树 大概 歇息 地毯 肥沃 沾水 广泛 哭泣 倾泻 涂画 汹涌 涨潮 流淌 淳朴 添加 渡船 渺小 源头 潇洒 滚烫 熄灭 灰狼 瓦片 申请 疏通 伤疤 疯狂
痕迹 瘦小 皎洁 皱纹 锅盖 盯住 眼睑 瞅见 瞪眼 足矣 长短 砌墙 碎片 秦朝 稀少 稍微 稠密 稻田 麦穗 狭窄 逃窜 石窟 车站 文章 符号 花团锦簇
绊倒 送给 网络 绞线 刺绣 绷带 缩小 处罚 渔翁 耸立 聪明 肩膀 探索 胃口 轮胎 腮帮 膝盖 舔食 艾草 茅屋 浮萍 枯萎 蒸汽 藤蔓 海藻 蛇皮 蝉鸣 融化 包裹
荣誉 让座 欺诈 词语 造诣 诸位 所谓 贴纸 学费 依赖 赠送 输赢 跌倒 踢球 踩踏 磨蹭 蹲下 躲藏 躺椅 柔软 轿车 运输 迈步 逗乐 逛街 相逢 遨游 米醋
铲子 铺路 镶嵌 关闭 陡坡 陷阱 大雁 冰雹 韵律 书页 颇为 颈部 毛驴 责骂 骑车 年龄 小鹿 山峰 村口 山路 一年 二月 三天 四季 五星 六月 七天 八方 九月 十分
"""
_EXAMPLES = {}
for _word in _COMMON_WORDS.split():
    for _char in _word:
        _EXAMPLES.setdefault(_char, _word)


def whole_words(lessons, source_chars=None, *, with_source=False):
    from chinese_sources import characters
    pool = {}
    def add(word, kind, char=None):
        item = pool.setdefault(word, dict(text=word, cue=word, kinds=[], chars=[]))
        if with_source and "source" not in item:
            item["source"] = dict(lesson=lesson["anchor"], unit=lesson.get("unit"),
                                  first=lesson.get("first"), mode="整词")
        if kind not in item["kinds"]:
            item["kinds"].append(kind)
        if char and char not in item["chars"]:
            item["chars"].append(char)
    for lesson in lessons:
        words = [w for w in lesson["words"] if re.fullmatch(r"[一-鿿]{2,12}", w)]
        for char in lesson["chars"]:
            if source_chars is not None and char not in source_chars:
                continue
            options = [*(w for w in words if char in w), lesson.get("examples", {}).get(char),
                       characters().get(char, {}).get("word"), _EXAMPLES.get(char)]
            word = next((w for w in options if w and char in w and re.fullmatch(r"[一-鿿]{2,12}", w)), None)
            if word:
                add(word, "字", char)
        if source_chars is None:
            for word in words:
                add(word, "词")
    return list(pool.values())


def targets(lessons, mode, source_chars=None):
    if mode == "整词":
        if source_chars is not None:
            require(isinstance(source_chars,list) and 1<=len(source_chars)<=40 and
                    all(isinstance(c,str) and any(c in l["chars"] for l in lessons) for c in source_chars),
                    "请选择本课生字。")
        return whole_words(lessons, source_chars)
    if mode == "字词":
        from itertools import zip_longest
        groups = zip_longest(targets(lessons, "字"), targets(lessons, "词"))
        return list({item["text"]: item for pair in groups for item in pair if item}.values())
    require(mode in ("字", "词"), "请选择生字或词语。")
    result = {}
    for lesson in lessons:
        for word in lesson["words"] if mode == "词" else lesson["chars"]:
            if word in result:
                continue
            context = next((w for w in lesson["words"] if word in w), None)
            if not context and mode == "字":
                context = lesson.get("examples", {}).get(word)
            cue = "请写“"+context+"”的第"+str(context.index(word)+1)+"个字。" if mode=="字" and context and word in context else word
            result[word] = dict(text=word, cue=lesson.get("cues", {}).get(word, cue), kind=mode)
    return list(result.values())


def action(db, owner, data):
    if "dictationLessons" in data:
        require(data["action"] == "unitTargets" and "lesson" not in data, "请选择一种听写范围。")
    if data["action"] == "unitContents":
        return {"units": [dict(id=u["id"], title=u["title"], lessons=[
            dict(canListen=bool(l["paragraphs"]), **{k:l[k] for k in ("title","first","last","anchor","chars","words")}) for l in u["lessons"]
        ]) for u in sections(db, owner, data)]}
    title, lessons = selected(db, owner, data)
    if data["action"] == "unitInkInput":
        from chinese_portfolio import candidates, ink_feedback
        strokes=data.get("strokes")
        ink_feedback(None,strokes)
        letters=dict.fromkeys(text for l in lessons for text in l["chars"]+l["words"])
        pool={"cards":[{"text":text} for text in letters]}
        return {"candidates":candidates("",strokes,pool)}
    if data["action"] == "unitAudio":
        audible=[{k:l[k] for k in ("title","paragraphs","anchor","first")} for l in lessons if l["paragraphs"]]
        require(audible,"这一节为拼音图表，可打开教材原页。")
        return dict(title=title, lessons=audible)
    return dict(items=targets(lessons, data.get("mode"), data.get("sourceChars")), anchor=lessons[0]["anchor"])
