"""Decode every output, check timelines, PDF text, native slides, sizes and still-frame samples."""
from pathlib import Path
import json, os, re, shutil, subprocess, sys
import wave
from io import BytesIO
import numpy as np
import pymupdf
from PIL import Image, ImageDraw, ImageOps
from pptx import Presentation
import imageio_ffmpeg
M=Path(__file__).resolve().parents[1]
ff=shutil.which("ffmpeg") or imageio_ffmpeg.get_ffmpeg_exe()
probe=shutil.which("ffprobe") or str(Path(os.getenv("LOCALAPPDATA",""))/"MathAtlas/media/bin/ffprobe.exe")
qa=M/"quality"
qa.mkdir(exist_ok=True)
films=json.loads((M/"video/source/films.json").read_text("utf8"))
slides=json.loads((M/"presentation/source/slides.json").read_text("utf8"))
ppt=Presentation(M/"presentation/IMO-产品介绍.pptx")
pdf=pymupdf.open(M/"presentation/IMO-产品介绍.pdf")
assert len(ppt.slides)==len(slides)==len(pdf)
assert abs(ppt.slide_width/ppt.slide_height-16/9)<.0001
def compact(s):return re.sub(r"\s+","",s)
for i,slide in enumerate(ppt.slides):
    page=pdf[i]
    title=slide.shapes.title
    txt="".join(a.text for a in slide.shapes if a.has_text_frame)
    assert compact(slides[i][0]) in compact(txt),(i,txt)
    assert compact(slides[i][0]) in compact(page.get_text()),i
    assert len([x for x in slide.shapes if x.has_text_frame and x.text])>=4
    for s in slide.shapes:
        assert s.left>=0 and s.top>=0 and s.left+s.width<=ppt.slide_width+10 and s.top+s.height<=ppt.slide_height+10
    im=Image.open(M/f"presentation/preview/{i+1:02}.png")
    assert im.size==(1600,900)
    assert np.asarray(im.convert("L")).std()>12
    pic=page.get_pixmap(matrix=pymupdf.Matrix(.35,.35),alpha=False)
    assert np.frombuffer(pic.samples,dtype=np.uint8).std()>12
records=[]
for name,ss in films.items():
    path=M/"video/output"/("IMO-"+name+".mp4")
    meta=json.loads(subprocess.check_output([probe,"-v","error","-show_streams","-show_format","-of","json",str(path)]))
    v=next(x for x in meta["streams"] if x["codec_type"]=="video")
    a=next(x for x in meta["streams"] if x["codec_type"]=="audio")
    size=(1080,1920) if name=="竖屏宣传片" else (1920,1080)
    assert (v["width"],v["height"])==size and v["r_frame_rate"]=="30/1" and v["avg_frame_rate"]=="30/1"
    assert v["codec_name"]=="h264" and a["codec_name"]=="aac"
    length=sum(s[1] for s in ss)
    assert int(v["nb_frames"])==length*30 and abs(float(a["duration"])-length)<.1
    scan=subprocess.run([ff,"-hide_banner","-nostats","-i",str(path),"-vf","blackdetect=d=0.15:pix_th=0.04","-af","volumedetect","-f","null","-"],capture_output=True,check=True)
    log=scan.stderr.decode("utf8","replace")
    assert "black_start:" not in log and "Error while decoding" not in log
    mean=re.search(r"mean_volume: ([-.\d]+) dB",log)
    assert mean and -48<float(mean[1])<-8
    srt=(M/"video/subtitles"/("IMO-"+name+".srt")).read_text("utf-8-sig")
    cues=re.findall(r"(\d+)\n([\d:,]+) --> ([\d:,]+)\n([^\n]+)",srt)
    phrases=[v for s in ss for v in s[4].split("|")]
    assert [c[3] for c in cues]==phrases
    def seconds(st):
        hh,mm,sec=st.replace(",",".").split(":")
        return int(hh)*3600+int(mm)*60+float(sec)
    with wave.open(str(M/"assets/audio"/(name+"-解说.wav")), "rb") as voice:
        rate=voice.getframerate()
        assert voice.getnchannels()==1 and voice.getsampwidth()==2
        assert voice.getnframes()==length*rate
        speech=np.frombuffer(voice.readframes(voice.getnframes()),dtype="<i2")
    last=0
    for idx,begin,end,_ in cues:
        assert last<=seconds(begin)<seconds(end)<=length
        start_sample=round(seconds(begin)*rate)
        end_sample=round(seconds(end)*rate)
        assert np.std(speech[start_sample:end_sample])>35,(name,idx,"silent narration")
        gap=speech[round(last*rate)+rate//500:max(0,start_sample-rate//500)]
        assert not np.any(gap),(name,idx,"narration outside subtitle")
        last=seconds(end)
    sheet=Image.new("RGB",(960,((len(ss)+2)//3)*194),"#EDF2E9")
    draw=ImageDraw.Draw(sheet)
    offset=0
    for j,s in enumerate(ss):
        t=offset+s[1]*.52
        data=subprocess.check_output([ff,"-v","error","-ss",str(t),"-i",str(path),"-frames:v","1","-vf","scale=-2:168","-f","image2pipe","-c:v","png","-"])
        sample=Image.open(BytesIO(data)).convert("RGB")
        sheet.paste(sample,(j%3*320+(320-sample.width)//2,j//3*194))
        draw.text((j%3*320+10,j//3*194+171),f"{j+1:02}   {t:.1f}s",fill="#163E33")
        offset+=s[1]
    sheet.save(qa/(name+"-抽帧.jpg"),quality=92)
    records.append(f"|{name}|{length} 秒|{size[0]} × {size[1]}|{int(v['nb_frames'])}|{path.stat().st_size:,} B|{len(cues)}|{mean[1]} dB|")
posters=sorted((M/"posters").glob("*.png"))
assert len(posters)==10
for i,path in enumerate(posters,1):
    im=Image.open(path)
    assert im.size==({3:(1080,1920),4:(900,383)}.get(i,(1920,1080))),path
    im.verify()
screens=list((M/"assets/screenshots").glob("*.png"))
clips=list((M/"assets/recordings").glob("*.webm"))
ops=json.loads((M/"assets/capture-log.json").read_text("utf8"))
assert set(["login","math","english","tasks","parent","shop","fulfilled","badges","profile","report"])<=set(ops)
assert (M/"assets/recordings/flight.webm").stat().st_size>0
tests=["test_family_growth","test_family_shop","test_english_engine","test_games","test_family_planner"]
result=subprocess.run([sys.executable,"-m","unittest",*tests],cwd=M.parent,check=True,capture_output=True)
count=re.search(rb"Ran (\d+) tests",result.stderr).group(1).decode()
report="""# 本地交付质量报告

## 演示文稿

PowerPoint 桌面版实际打开 PPTX、导出 PDF 和 1600 × 900 逐页预览。PowerPoint 文本渲染宽高对照文本框，超过预留尺寸 5 pt 的对象为零。再次用 PyMuPDF 独立渲染全部 PDF 页，核对每页标题、页面比例、页数及非空图像。PPTX 保留可编辑文本框、流程节点、连线、演讲者备注和独立截图。WPS 未作真机验收。

## 视频

三部视频均采用 OpenAI Coral 合成的 D 版自然对话旁白。三部成片逐帧解码，核对 H.264 / AAC、恒定 30 fps、帧数和音视频时长。黑场检测阈值为连续 0.15 秒。字幕逐条核对解说原文、起止顺序与时长。每个分镜的中段抽帧在 quality/ 中。音量是成片全片平均值，抽帧属于抽查，无法代替真人对语气和逐字口型的评价。

|成片|画面时长|尺寸|帧数|文件大小|字幕条数|平均音量|
|---|---:|---|---:|---:|---:|---:|
"""+ "\n".join(records)+f"""

## 实际操作与图像

- {len(slides)} 页演示文稿，{len(posters)} 张宣传图，{len(screens)} 张产品截图，{len(clips)} 段原始录屏。独立核对海报像素规格和文件可读性。
- 学生登录、首页、奥数错答后改正、错题页、多单元英语选词并判对、口语入口、家务打卡待审、家长确认、设置心愿、申请兑换、家长兑现、成长徽章、游戏操作、档案和报告。
- 录制从独立临时家庭库启动。奥数题面是原创数卡示例，保留产品判题与回放流程。游戏录制库采用内置娱乐模式。成片使用纸翼穿风。桌面素材按 1280 × 720 CSS 像素、1.5 倍密度截图；原始录屏为 1280 × 720，合成为全高清。竖版用窄视口重新采集。
- 本次画面中的余额、经验与成长记录属于演示账号。积分规则依家庭设置和玩法而异。AI 生成质量、真实麦克风转写、其他家庭配置和手机真机表现不在本次验收结论内。

## 功能回归与补充核验

本次使用 unittest 独立临时数据运行 {count} 项测试，涵盖家庭任务、兑换、英语引擎、游戏与任务起草。额外在未替换题库的浏览器内验证原题筛选、专项组题，打开课文逐句跟读控件。家长端验证模型忙碌时仍可生成两条可编辑的规则草稿。录制中的模型评分只代表该次响应，文字打卡不能证明书写质量。

## 素材和分发

来源见 assets/sources.md。此版为本地介绍与评审材料。正式环境未部署宣传内容。公开投放前复核教材与项目图像的适用授权，并在目标设备上实际试听。
"""
(M/"quality-report.md").write_text(report,"utf8")
print("OK",len(slides),"slides,",len(posters),"posters,",len(records),"films")
