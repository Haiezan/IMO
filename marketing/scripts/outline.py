"""Keep production documents in step with the editable timeline."""
from pathlib import Path
import json
V=Path(__file__).resolve().parents[1]/"video"
films=json.loads((V/"source/films.json").read_text("utf-8"))
board=[]
script=[]
for name,scenes in films.items():
    board.extend(["## "+name,"","|秒|镜头素材|主题|画面重点|","|---|---|---|---|"])
    script.extend(["## "+name,""])
    t=0
    for key,seconds,title,context,words in scenes:
        board.append(f"|{t}–{t+seconds}|{key}|{title}|{context}|")
        script.extend(["**"+title+"**　"+words.replace("|"," "),""])
        t+=seconds
    board.append("")
(V/"storyboard.md").write_text("\n".join(board),"utf8")
(V/"narration.md").write_text("\n".join(script),"utf8")
