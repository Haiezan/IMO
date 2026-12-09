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


def sections(db, owner, data):
    key = catalog.identifier(data.get("book"))
    rev = catalog.published(db, key)
    require(rev == data.get("revision"), "教材已更新，请重新打开目录。", 409)
    book = catalog.lookup(db, key, rev)
    path = index_path(db, key)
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


def selected(db, owner, data):
    if data.get("lessonOnly") is True:
        from chinese_portfolio import scope, dictation_characters
        _, _, lesson = scope(db, owner, data)
        cues = dictation_characters(lesson)
        row = dict(title=lesson["title"], anchor=lesson["id"], chars=[c["char"] for c in cues],
                   words=[c["text"] for c in lesson["cards"] if 1 < len(c["text"]) <= 12],
                   cues={c["char"]: c["cue"] for c in cues})
        return lesson["title"], [row]
    unit = next((u for u in sections(db, owner, data) if u["id"] == data.get("unit")), None)
    require(unit, "单元不在当前学习范围。", 403)
    first = data.get("first")
    lessons = [l for l in unit["lessons"] if first is None or l["first"] == first]
    require(lessons, "课文不在当前学习范围。", 403)
    return unit["title"], lessons


def targets(lessons, mode):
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
    return dict(items=targets(lessons, data.get("mode")), anchor=lessons[0]["anchor"])
