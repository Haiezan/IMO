"""Run real local Chinese speech, OCR and tutoring checks against a disposable family database."""
import io
from pathlib import Path
import sys
import tempfile
import wave

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import numpy as np
from PIL import Image,ImageDraw,ImageFont

import chinese_coach as coach
import chinese_catalog as catalog
import host_speech
import lan


def main():
    voice=next(name for lang,name in host_speech.installed_voices() if lang=="zh-CN")
    job=host_speech.prepare({"chunks":[{"text":"小河边有一棵大树。","voice":voice,"lang":"zh-CN","rate":0.85}]},
                            tokens=host_speech.installed_voices(),require_voice=True)
    with wave.open(io.BytesIO(host_speech.render_wav(job))) as wav:
        pcm=np.frombuffer(wav.readframes(wav.getnframes()),dtype="<i2").astype("float32")/32768
        rate=wav.getframerate()
    rec=coach.recognizer();stream=rec.create_stream();stream.accept_waveform(rate,pcm);rec.decode_stream(stream)
    print("ASR",stream.result.text,flush=True)
    assert "大树" in stream.result.text
    im=Image.new("RGB",(520,130),"white")
    ImageDraw.Draw(im).text((18,18),"小河边有一棵大树",font=ImageFont.truetype("C:/Windows/Fonts/simhei.ttf",48),fill="black")
    out=io.BytesIO();im.save(out,format="JPEG");text=coach.ocr(out.getvalue())
    print("OCR",text,flush=True);assert "大树" in text
    import json
    from contextlib import closing
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"test.sqlite3";lan.provision_admin(path,"temporary-model-test")
        with closing(lan.connect(path)) as db:
            uid=lan.insert_student(db,"reader","temporary-model-test",1)
            actor=db.execute("select owner from administrators").fetchone()[0]
            b=json.loads(catalog.SAMPLE.read_text("utf8"))
            with db:
                r=catalog.admin_action(db,actor,dict(action="import",bookId=b["id"],book=b,version=0,original=True))
                catalog.admin_action(db,actor,dict(action="publish",bookId=b["id"],**r))
            d=dict(owner=uid,book=b["id"],lesson=catalog.lesson_list(b)[0]["id"],action="coach",question="读完课文怎样找到表示动作的词？")
            result=coach.reply(db,(uid,"reader",False,1),d,False);print(result["source"],result["text"],flush=True)
            assert result["source"]=="家庭本机 Ollama"
            grade=coach.reply(db,(uid,"reader",False,1),dict(d,action="critique",body="小雨点沿着叶尖滑下来了。",question="请给一句修改建议。"),False)
            print("Writing review",grade["source"],flush=True);assert "Ollama" in grade["source"]
            q=coach.reply(db,(actor,"admin",True,1),dict(d,action="generate",question="生成一道从原文直接找答案的阅读题。"),True)
            assert "question" in q,q
            l=catalog.lesson_list(b)[0];l["questions"].append(q["question"]);catalog.validate(b)
            print("Generated question passed schema and source-evidence validation",flush=True)

if __name__=="__main__": main()
