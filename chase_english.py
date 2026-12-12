"""The chase reads the published catalog and sends only blind spelling to English."""
import re
import secrets
import unicodedata

import english_engine as english
from park_rules import require


def context(db, owner, grade, book):
    require(not book or isinstance(book, str) and english.catalog.ID.fullmatch(book),
            "请重新选择教材。")
    ctx = english.Context(db, owner, grade, review_book=book or None)
    require(not book or ctx.book_id == book, "教材已下架或不在家长允许范围内。")
    require("games" not in ctx.settings["disabled"], "家长暂时关闭了英语小游戏。")
    return ctx


def materials(db, owner, grade, book):
    ctx = context(db, owner, grade, book)
    books = [{k: b[k] for k in ("id", "title", "grade", "volume")} for b in ctx.books]
    units = [dict(id=k, title=u["title"]) for k, u in ctx.units.items()]
    items = []
    for key, (unit, item) in ctx.items.items():
        if item["kind"] == "text":
            continue
        state = ctx.states.get(key, {})
        items.append(dict(id=key, unit=unit["id"], kind=item["kind"], en=item["en"],
                          zh=item.get("zh", ""), image=item.get("image", ""),
                          symbol=item.get("symbol", ""), audio=item.get("audio", ""),
                          available=sorted(ctx.available(item)), due=state.get("due", ctx.now+1) <= ctx.now,
                          wrong=bool(state.get("weak")), learned=bool(state.get("attempts"))))
    items.sort(key=lambda i: (not i["due"], not i["wrong"]))
    return dict(books=books, book=ctx.book_id, units=units, selected=ctx.selected,
                items=items, disabled=ctx.settings["disabled"])


def contract(db, owner, grade, config):
    """Snapshot terms at launch, without creating empty sessions in English."""
    if not config["book"]:
        return None
    ctx = context(db, owner, grade, config["book"])
    mode = {"listen":"dictation", "zh":"spell", "picture":"spell", "copy":"card"}[config["cue"]]
    disabled = ctx.settings["disabled"]
    require(mode not in disabled and not (config["cue"] == "picture" and "picture" in disabled),
            "家长暂时关闭了这项教材练习。")
    if config["cue"] == "copy":
        return None
    return dict(revision=ctx.revision, scope=ctx.scope, mode=mode, opened=ctx.now,
                terms=english.english_rates(db, owner, ctx.settings))


def grade_attempts(db, owner, grade, config, stats, attempts, contract):
    result = dict(points=0, xp=0, englishDone=0, englishNote="")
    if not contract or not attempts:
        return result
    ctx = english.Context(db, owner, grade, review_book=config["book"])
    if ctx.revision != contract["revision"] or ctx.scope != contract["scope"]:
        result["englishNote"] = "教材或权限已变化，只保存本局打字成绩。"
        return result
    require(isinstance(attempts, list), "请核对拼写记录。")
    unique = {}
    for attempt in attempts:
        require(isinstance(attempt, dict) and isinstance(attempt.get("id"), str)
                and attempt["id"] in ctx.items, "该题不在教材范围内。")
        unique.setdefault(attempt["id"], attempt)
        if len(unique) == 100:
            break
    if not unique:
        return result
    plan = []
    used = expected = 0
    for key, attempt in unique.items():
        item = ctx.items[key][1]
        mode = contract["mode"]
        require(item["kind"] != "text" and mode in ctx.available(item)
                and (config["cue"] != "picture" or item.get("symbol") or item.get("image")),
                "请重新选择教材题型。")
        answer = attempt.get("answer")
        require(isinstance(answer, str) and re.fullmatch(r"[ -~]{1,1000}", answer)
                and answer != "__skip__" and type(attempt.get("hint")) is bool
                and type(attempt.get("ms")) in (int, float) and 0 <= attempt["ms"] <= 86400000,
                "请核对本次拼写作答。")
        plan.append(english.questions.make(item, mode, ctx.pool))
        used += len(answer)
        expected += len(" ".join(unicodedata.normalize("NFKC", item["en"]).split()))
    require(expected <= stats["correct"] and used <= stats["correct"] + stats["errors"],
            "拼写长度超过本次练习。")
    # Create a complete batch only for first attempts. The existing SQL trigger
    # signs A/B eligibility using the launch time. No new wallet source exists.
    sid = secrets.token_hex(16)
    db.execute("""INSERT INTO english_sessions
        (id,owner,request,digest,book,revision,scope,game,plan,total,updated)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
        (sid, owner, "chase:"+sid, "", ctx.book_id, ctx.revision, ctx.scope,
         "chase", english.encode(plan), len(plan), contract["opened"]))
    english.awards.lock(db, owner, "english", sid, contract["terms"])
    session = english.session(ctx, sid)
    remaining = round(stats["elapsed"] * 1000)
    for attempt in unique.values():
        ms = min(int(attempt["ms"]), 600000, remaining)
        remaining -= ms
        english.record(ctx, session, attempt["answer"], ms, attempt["hint"])
    summary = english.summary(ctx, sid)
    result.update(englishDone=summary["done"], points=summary["points"] + summary["goalPoints"],
                  xp=summary["xp"] + summary["goalXp"])
    return result
