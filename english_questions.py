"""Local English exercises. A question is frozen against a published revision."""
from collections import defaultdict
import random
import re
import unicodedata


KINDS = ("word", "phrase", "sentence", "text")
MODES = ("card", "en_zh", "zh_en", "listen", "picture", "sort", "spell",
         "dictation", "pair", "cloze", "shadow", "reader", "quiz", "dialog", "substitute")
SELF = {"reader", "card", "shadow"}
CHOICE = {"en_zh", "zh_en", "listen", "pair", "picture"}
GAMES = {"pair": "pair", "balloon": "zh_en", "puzzle": "sort", "train": "sort",
         "listen": "listen", "link": "picture", "treasure": None, "guard": None, "challenge": None}
SKILLS = {"card": "memory", "reader": "reading", "shadow": "speaking",
          "listen": "listening", "dictation": "listening", "spell": "spelling",
          "cloze": "spelling", "sort": "ordering", "quiz": "comprehension",
          "dialog": "comprehension", "substitute": "comprehension"}

EXPAND = {"i'm":"i am", "you're":"you are", "he's":"he is", "she's":"she is",
          "it's":"it is", "we're":"we are", "they're":"they are", "what's":"what is",
          "who's":"who is", "where's":"where is", "can't":"cannot", "don't":"do not",
          "isn't":"is not", "aren't":"are not", "won't":"will not", "let's":"let us"}

TOKEN = re.compile(r"[A-Za-z]+(?:['’-][A-Za-z]+)*")
SPELLINGS = {"colour":"color","colours":"colors","coloured":"colored","colourful":"colorful",
             "favourite":"favorite","favourites":"favorites","centre":"center","centres":"centers",
             "travelling":"traveling","travelled":"traveled","grey":"gray","theatre":"theater"}


def normalize(value):
    value = unicodedata.normalize("NFKC", value).replace("’", "'").casefold()
    return " ".join(re.sub(r"[.,?!，。？！]+", " ", value).split())


def spelling(value):
    # A finite list avoids turning unrelated words into supposed variants.
    return re.sub("[a-z]+",lambda m:SPELLINGS.get(m.group(),m.group()),normalize(value))


def expression(value):
    """Accept common contractions in phrase/sentence translation."""
    return " ".join(EXPAND.get(token,token) for token in spelling(value).split())


def blank(item):
    en = item["en"]
    example = item.get("example", "")
    if example and item["kind"] in ("word", "phrase"):
        replaced = re.sub(r"(?<!\w)" + re.escape(en) + r"(?!\w)", "____", example, flags=re.I)
        if replaced != example:
            return replaced, en
    if item["kind"] in ("sentence", "phrase"):
        words = list(TOKEN.finditer(en))
        if len(words) > 1:
            word = max(words, key=lambda w: len(w.group()))
            return en[:word.start()] + "____" + en[word.end():], word.group()
    return None


class OptionPool:
    """Index collisions once. Each bit represents an item (max 3000 per book).

    Computing available modes for an entire book should not scan all pairs
    when many items have the same gloss, aliases or illustration.
    """
    def __init__(self, items):
        self.items = items
        self.kinds = defaultdict(int)
        self.index = defaultdict(int)
        for pos,item in enumerate(items):
            if item["kind"] == "text" or not item.get("zh"):
                continue
            bit = 1 << pos
            self.kinds[item["kind"]] |= bit
            for key in self.keys(item,True):
                self.index[key] |= bit

    @staticmethod
    def keys(item,picture):
        yield ("zh",normalize(item["zh"]))
        for value in (item["en"], *item.get("aliases",[])):
            yield ("en",spelling(value))
        if picture:
            for field in ("image","symbol"):
                if item.get(field):
                    yield (field,item[field])

    def eligible(self,item,picture=False):
        mask = self.kinds[item["kind"]]
        for key in self.keys(item,picture):
            mask &= ~self.index[key]
        return mask

    def draw(self,item,picture):
        mask = self.eligible(item,picture)
        options = [item]
        while mask and len(options)<4:
            # A random starting point, then the first available bit at or
            # beyond it. No retries even with only one eligible distractor.
            offset = random.randrange(mask.bit_length())
            tail = mask >> offset
            pos = offset + (tail & -tail).bit_length() - 1
            other = self.items[pos]
            options.append(other)
            mask &= self.eligible(other,picture)
        return options


def tiles(item):
    return list(item["en"]) if item["kind"] == "word" else item["en"].split()


def contexts(unit):
    """Derive exercises only from adjacent lines or an exact one-word pattern."""
    result = defaultdict(dict)
    sentences = defaultdict(list)
    patterns = defaultdict(list)
    for item in unit["items"]:
        if item["kind"] != "sentence":
            continue
        en = item["en"]
        sentences[(item["lesson"],en)].append(item)
        tokens = list(TOKEN.finditer(en))
        if 2 <= len(tokens) <= 16:
            for token in tokens:
                pattern = (item["lesson"], en[:token.start()], en[token.end():])
                patterns[pattern].append((item,token.group()))
    for group in patterns.values():
        if len(group) < 3:
            continue
        distinct = {}
        seen = set()
        for item, word in group:
            zh = normalize(item["zh"])
            if word.casefold() not in distinct and zh not in seen:
                distinct[word.casefold()] = (item,word)
                seen.add(zh)
        if len(distinct) >= 3:
            for item,word in distinct.values():
                result[item["id"]]["substitute"] = (word,distinct)
    for passage in unit["items"]:
        lines = passage.get("lines", [])
        for prev,line in zip(lines,lines[1:]):
            if not line.get("reply") or not prev["en"].endswith("?"):
                continue
            for item in sentences[(passage["lesson"],line["en"])]:
                result[item["id"]]["dialog"] = (prev["en"],prev.get("page",passage["page"]))
    return result


def available(item, pool, disabled, context=None):
    if item["kind"] == "text":
        modes = {"reader", "shadow"}
        if item.get("questions"):
            modes.add("quiz")
    else:
        modes = {"card", "shadow", "dictation"}
        if item.get("zh"):
            modes.add("spell")
            if pool.eligible(item):
                modes.update(("en_zh", "zh_en", "listen", "pair"))
                if context and "dialog" in context:
                    modes.add("dialog")
                if (item.get("image") or item.get("symbol")) and pool.eligible(item,True):
                    modes.add("picture")
        if context and "substitute" in context:
            modes.add("substitute")
        if len(set(tiles(item))) > 1:
            modes.add("sort")
        if blank(item):
            modes.add("cloze")
    return modes.difference(disabled)


def recommend(item, modes, state, grade, daily):
    if daily and not state:
        intro = "reader" if item["kind"] == "text" else "card"
        if intro in modes:
            return intro
    # Prefer a skill with less evidence. Children start with touch and audio.
    choices = modes - SELF or modes
    if grade <= 3 and state.get("stage", 0) < 2:
        choices = choices - {"spell", "dictation", "cloze"} or choices
    if len(choices) > 1:
        choices = choices - {state.get("mode")}
    skills = state.get("skills", {})

    def priority(mode):
        skill = SKILLS.get(mode, "recognition")
        novelty = skills.get(skill, {}).get("correct", 0)
        return novelty + random.random() - (0.32 if mode in ("picture", "en_zh") else 0)
    return min(sorted(choices), key=priority)


def make(item, mode, pool, context=None, lang="en"):
    en, zh = item["en"], item.get("zh", "")
    q = dict(item=item["id"], mode=mode, prompt=en, options=[], tiles=[], expected=en, aliases=[])
    if mode in CHOICE or mode == "dialog":
        pair = pool.draw(item,mode=="picture")
        forward = mode in ("pair", "en_zh")
        q["expected"] = zh if forward else en
        q["prompt"] = en if forward else zh if mode == "zh_en" else ""
        q["options"] = [x["zh" if forward else "en"] for x in pair]
        random.shuffle(q["options"])
        if mode == "pair":
            q["partners"] = [x["en"] for x in pair]
            random.shuffle(q["partners"])
        if mode == "dialog":
            line,q["contextPage"] = context["dialog"]
            q["prompt"] = line + " → " + zh
    elif mode == "substitute":
        word,group = context["substitute"]
        alternatives = [v for k,v in group.items() if k != word.casefold()]
        random.shuffle(alternatives)
        source,_ = alternatives.pop()
        q.update(expected=word, contextPage=source["page"], prompt=source["en"]+" → "+zh,
                 options=[word]+[w for _,w in alternatives[:3]])
        random.shuffle(q["options"])
    elif mode == "sort":
        q.update(prompt=zh, tiles=tiles(item), separator="" if item["kind"] == "word" else " ")
        random.shuffle(q["tiles"])
        if q["tiles"] == tiles(item):
            q["tiles"].append(q["tiles"].pop(0))
    elif mode in ("spell", "dictation"):
        q["prompt"] = zh if mode == "spell" else ""
        if mode == "dictation":
            q["lang"] = lang
        if mode == "spell" or lang == "zh":
            q["aliases"] = item.get("aliases", [])
            q["expand"] = item.get("kind") in ("phrase","sentence")
    elif mode == "cloze":
        q["prompt"], q["expected"] = blank(item)
        if q["expected"] == en:
            q["aliases"] = item.get("aliases", [])
    elif mode == "quiz":
        source = random.choice(item["questions"])
        q.update(prompt=source["en"], expected=source["answer"], options=list(source["options"]))
        random.shuffle(q["options"])
    return q


def visible(q, item, unit, level):
    public = {k: v for k, v in q.items() if k not in ("expected", "aliases")}
    view = dict(item)
    if q["mode"] not in SELF:
        for key in ("ipa", "aliases", "example", "questions"):
            view.pop(key, None)
        if q["mode"] == "dictation":
            lang = public.setdefault("lang","en")
            if lang == "en":
                view.pop("zh", None)
            elif lang == "zh":
                view.pop("en", None)
                view.pop("audio", None)
            # Only send the material needed for narration.
            for key in ("grammar", "image", "symbol"):
                view.pop(key,None)
        if q["mode"] in ("en_zh", "pair", "listen", "picture"):
            view.pop("zh", None)
        if q["mode"] in ("zh_en", "picture", "sort", "spell", "cloze", "substitute", "dialog"):
            view.pop("en", None)
    public.update(item=view, unit=unit["title"], level=level)
    return public


def matches(q, answer):
    if q["mode"] in SELF:
        return None
    if q["options"]:
        return answer == q["expected"]
    convert = normalize if q["mode"]=="sort" else expression if q.get("expand") else spelling
    return convert(answer) in map(convert, [q["expected"], *q["aliases"]])
