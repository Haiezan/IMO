"""Primary-school recitation anthology built from the project's verified poem list."""
from pathlib import Path
import re

import chinese_catalog as catalog

BOOK_ID="primary-recitations"
STANDARD="https://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220420582344386456.pdf#page=65"
PROSE_SOURCE="https://www.pep.com.cn/xw/zt/hd/zjywjytbskjc/201905/t20190517_1938342.html"
LIST=Path(__file__).parent/"学习资料"/"语文"/"中小学必备诗词清单.md"
PROSE=[
    ("司马光","《宋史·司马光传》节选","群儿戏于庭，一儿登瓮，足跌没水中。众皆弃去，光持石击瓮破之，水迸，儿得活。"),
    ("守株待兔","《韩非子·五蠹》节选","宋人有耕者。田中有株，兔走触株，折颈而死。因释其耒而守株，冀复得兔。兔不可复得，而身为宋国笑。"),
    ("学弈","《孟子·告子上》节选","弈秋，通国之善弈者也。使弈秋诲二人弈，其一人专心致志，惟弈秋之为听；一人虽听之，一心以为有鸿鹄将至，思援弓缴而射之。虽与之俱学，弗若之矣。为是其智弗若与？曰：非然也。"),
    ("杨氏之子","刘义庆《世说新语·言语》节选","梁国杨氏子九岁，甚聪惠。孔君平诣其父，父不在，乃呼儿出。为设果，果有杨梅。孔指以示儿曰：“此是君家果。”儿应声答曰：“未闻孔雀是夫子家禽。”"),
]


def lesson(key,title,author,body,prose=False):
    lines=re.findall(r"[^。！？\n]+[。！？]?[”’]?",body.strip())
    lines=[line.strip() for line in lines if line.strip(" ”’")]
    clauses=list(re.finditer(r"[^，。！？；：、\s“”]+",body))
    first,second=next((a,b) for a,b in zip(clauses,clauses[1:])
                      if len(a[0])>1 and len(b[0])>1 and body.count(a[0])==1 and a[0]!=b[0])
    cue,answer=first[0],second[0]
    sample=body[first.start():second.end()]
    return dict(id=key,title=title,attribution=author,paragraphs=lines,cards=[],questions=[dict(
        id=key+"-recall",kind="阅读" if prose else "古诗词",skill="文言积累" if prose else "诗句积累",
        format="fill",prompt="读到「"+cue+"」，接下来是什么？",options=[answer,cue],
        correct=0,accepted=[answer],explanation="原文写作：「"+sample+"」。")])


def anthology():
    primary=LIST.read_text("utf-8").split("## 小学（75篇）",1)[1].split("## 初中",1)[0]
    rows=re.findall(r"^### (\d+)\. (.+?)｜(.+?)\n([^#]+?)(?=\n### |\Z)",primary.strip(),re.M)
    if [int(n) for n,*_ in rows]!=list(range(1,76)): raise ValueError("小学推荐目录不完整")
    poems=[lesson("verse-"+n,title,author,body) for n,title,author,body in rows]
    units=[dict(id=f"poems-{i+1}",title=f"课标推荐古诗 · {i+1}–{i+15}",lessons=poems[i:i+15]) for i in range(0,75,15)]
    units.append(dict(id="prose",title="文言文补充选读",lessons=[lesson("prose-"+str(i),*row,True) for i,row in enumerate(PROSE,1)]))
    book=dict(id=BOOK_ID,title="小学必背诗文",author="历代诗文选编",rights="古代公版诗文",grade=1,term="上册",edition="小学全年级",units=units)
    catalog.validate(book)
    return book
