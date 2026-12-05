"""Assemble browser recordings, local SAPI narration, original music and subtitles."""
from pathlib import Path
import json, math, os, shutil, subprocess, tempfile, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps
import imageio_ffmpeg

M=Path(__file__).resolve().parents[2]
FF=shutil.which("ffmpeg") or imageio_ffmpeg.get_ffmpeg_exe()
FP=shutil.which("ffprobe") or str(Path(os.getenv("LOCALAPPDATA",""))/"MathAtlas/media/bin/ffprobe.exe")
films=json.loads((M/"video/source/films.json").read_text("utf8"))
shots=M/"assets/screenshots"
audio=M/"assets/audio"
out=M/"video/output"
subs=M/"video/subtitles"
for d in (audio,out,subs):d.mkdir(parents=True,exist_ok=True)
cream="#F6F7F1"
pine="#163E33"
gold="#FFCF70"
def font(size,bold=False):
    return ImageFont.truetype(str(Path(os.environ["WINDIR"])/"Fonts"/("msyhbd.ttc" if bold else "msyh.ttc")),size)
def write(draw,xy,s,size,fill=pine,bold=False):
    draw.text(xy,s,font=font(size,bold),fill=fill,anchor="lt",spacing=16)
def wrap(s,count):
    return "\n".join(s[i:i+count] for i in range(0,len(s),count))
def ff(args):
    subprocess.run([FF,"-hide_banner","-loglevel","error","-y",*map(str,args)],check=True)
def duration(path):
    return float(subprocess.check_output([FP,"-v","error","-show_entries","format=duration","-of","csv=p=0",str(path)]).strip())
def stamp(t,srt=False):
    t=round(t*(1000 if srt else 100))
    radix=1000 if srt else 100
    sec,sub=divmod(t,radix)
    return (f"{sec//3600:02}:{sec//60%60:02}:{sec%60:02},{sub:03}" if srt else f"{sec//3600}:{sec//60%60:02}:{sec%60:02}.{sub:02}")
def savewav(path,samples):
    with wave.open(str(path),"wb") as f:
        f.setparams((1,2,24000,0,"NONE",""))
        f.writeframes((np.clip(samples,-.98,.98)*32767).astype("<i2").tobytes())
def music(n,offset):
    t=(np.arange(n)+int(offset*24000))/24000
    beat=t/.75
    step=beat.astype(int)
    local=(beat-step)*.75
    notes=np.array([60,67,71,67,62,69,72,69,57,64,67,64,55,62,67,62])
    freq=440*2**((notes[step%16]-69)/12)
    env=np.minimum(local/.035,1)*np.exp(-4.5*local)
    return .028*env*(np.sin(2*np.pi*freq*local)+.2*np.sin(4*np.pi*freq*local))
def synthesize(tmp):
    manifest=[]
    for k,ss in enumerate(films.values()):
        for i,s in enumerate(ss):
            for j,phrase in enumerate(s[4].split("|")):
                manifest.append(dict(text=phrase,path=str(tmp/f"v{k}-{i}-{j}.wav")))
    path=tmp/"speech.json"
    path.write_text(json.dumps(manifest,ensure_ascii=False),"utf8")
    subprocess.run(["powershell","-NoProfile","-ExecutionPolicy","Bypass","-File",str(M/"scripts/voice.ps1"),str(path)],check=True)
def compose_audio(tmp,k,i,s,offset):
    phrases=s[4].split("|")
    voices=[]
    for j,phrase in enumerate(phrases):
        raw=tmp/f"v{k}-{i}-{j}.wav"
        with wave.open(str(raw)) as f:
            rate=f.getframerate()
            pcm=np.frombuffer(f.readframes(f.getnframes()),dtype="<i2").astype(float)/32768
        active=np.where(np.abs(pcm)>.008)[0]
        if len(active): pcm=pcm[max(0,active[0]-rate//30):min(len(pcm),active[-1]+rate//10)]
        voices.append(np.interp(np.arange(round(len(pcm)*24000/rate))*rate/24000,np.arange(len(pcm)),pcm))
    target=s[1]*24000
    available=target-int(.72*24000)-int(.29*24000)*(len(voices)-1)
    speed=max(1,sum(map(len,voices))/available)
    if speed>1.0:
        adjusted=[]
        for v in voices:
            # WSOLA changes duration while preserving the speaker's pitch.
            args=[FF,"-v","error","-f","f32le","-ar","24000","-ac","1","-i","pipe:0","-af",f"atempo={speed*1.025:.6f}","-f","f32le","pipe:1"]
            result=subprocess.run(args,input=v.astype("<f4").tobytes(),capture_output=True,check=True)
            adjusted.append(np.frombuffer(result.stdout,dtype="<f4"))
        voices=adjusted
    gap=min(.95,(target-sum(map(len,voices)))/24000/(len(voices)+1))
    pause=round(gap*24000)
    t=pause
    mix=music(target,offset)
    cues=[]
    for v,phrase in zip(voices,phrases):
        cues.append((t/24000,(t+len(v))/24000,phrase))
        mix[t:t+len(v)]+=.89*v
        t+=len(v)+pause
    mix[:2400]*=np.linspace(0,1,2400)
    mix[-4800:]*=np.linspace(1,0,4800)
    path=tmp/f"a{k}-{i}.wav"
    savewav(path,mix)
    speech=np.zeros(target)
    for v,(begin,_,_) in zip(voices,cues):
        first=round(begin*24000)
        speech[first:first+len(v)]=.89*v
    return path,cues,speech
def image_frame(s,vertical,index,total):
    key,seconds,title,context,_=s
    size=(1080,1920) if vertical else (1920,1080)
    bg=Image.new("RGB",size,cream)
    d=ImageDraw.Draw(bg)
    logo=Image.open(M/"assets/logos/atlas.png").convert("RGB").resize((66,66))
    bg.paste(logo,(66,44))
    write(d,(148,62),"数学习径",31,pine,True)
    if key in ("brand","close"):
        bg=ImageOps.fit(Image.open(M.parent/"dist/client/atlas-ridge.webp").convert("RGB"),size,centering=(.68,.5))
        shadow=Image.new("RGBA",size,(0,0,0,0))
        sd=ImageDraw.Draw(shadow)
        for x in range(1920):
            sd.line((x,0,x,1080),fill=(8,43,35,int(230*(1-x/2400))))
        bg=Image.alpha_composite(bg.convert("RGBA"),shadow).convert("RGB")
        bg.paste(logo,(112,107))
        d=ImageDraw.Draw(bg)
        write(d,(200,121),"数学习径   IMO",34,"#FFFFFF",True)
        write(d,(107,335),title,100,"#FFFFFF",True)
        write(d,(112,500),context,44,gold)
    elif vertical:
        write(d,(68,176),title,68,pine,True)
        write(d,(72,288),context,37,"#477463")
        im=ImageOps.contain(Image.open(shots/(key+".png")),(820,1225))
        x,y=(1080-im.width)//2,417
        d.rounded_rectangle((x-14,y-14,x+im.width+14,y+im.height+14),25,fill=pine)
        bg.paste(im,(x,y))
    else:
        write(d,(320,57),title,46,pine,True)
        write(d,(1510,69),f"家庭版演示    {index+1:02} / {total:02}",26,"#52685E")
        d.rounded_rectangle((101,142,1819,938),24,fill="#D5E4D8")
        write(d,(145,174),context,30,"#1C6751",bold=True)
    return bg
def assfile(path,size,cues,vertical):
    w,h=size
    fs=48 if vertical else 39
    margin=108 if vertical else 40
    lines=["[Script Info]",f"PlayResX: {w}",f"PlayResY: {h}","ScaledBorderAndShadow: yes","[V4+ Styles]","Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",f"Style: Base,Microsoft YaHei,{fs},&H00FFFFFF,&H00FFFFFF,&H001C362A,&H001C362A,0,0,0,0,100,100,0,0,3,8,0,2,80,80,{margin},1","[Events]","Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"]
    for a,b,v in cues:
        val=wrap(v,19 if vertical else 40).replace("\n",r"\N")
        lines.append(f"Dialogue: 0,{stamp(a)},{stamp(b)},Base,,0,0,0,,{val}")
    path.write_text("\n".join(lines),"utf-8-sig")
def render(tmp,k,name,scenes):
    vertical=name=="竖屏宣传片"
    size=(1080,1920) if vertical else (1920,1080)
    offset=0
    srt=[]
    clips=[]
    narration=[]
    for i,s in enumerate(scenes):
        key,seconds=s[:2]
        frame=image_frame(s,vertical,i,len(scenes))
        frame.save(tmp/"frame.png")
        sound,cues,speech=compose_audio(tmp,k,i,s,offset)
        narration.append(speech)
        assfile(tmp/"caption.ass",size,cues,vertical)
        args=["-loop","1","-framerate","30","-i","frame.png"]
        if not vertical and key not in ("brand","close"):
            source=M/"assets/recordings"/(key+".webm")
            initial=min(.85,duration(source)*.15)
            speed=(seconds-.25)/max(.2,duration(source)-initial)
            args+=["-ss",str(initial),"-i",source,"-i",sound]
            vf=f"[1:v]setpts={speed:.6f}*(PTS-STARTPTS),fps=30,scale=1248:702,tpad=stop_mode=clone:stop_duration=1[screen];[0:v][screen]overlay=336:218,ass=caption.ass[v]"
            audio_stream="2:a"
        else:
            args+=["-i",sound]
            # Slow, subtle push-in on the original landscape or mobile composition.
            vf=f"[0:v]zoompan=z='1+0.018*on/{seconds*30}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s={size[0]}x{size[1]}:fps=30,ass=caption.ass[v]"
            audio_stream="1:a"
        clip=tmp/f"part{k}-{i:02}.mp4"
        ff([*args,"-filter_complex_threads","3","-filter_complex",vf,"-map","[v]","-map",audio_stream,"-t",seconds,"-r","30","-c:v","libx264","-threads","5","-preset","veryfast","-crf","19","-pix_fmt","yuv420p","-c:a","aac","-b:a","160k","-ar","48000",clip])
        clips.append(clip)
        for a,b,v in cues:srt.append(f"{len(srt)+1}\n{stamp(offset+a,True)} --> {stamp(offset+b,True)}\n{v}\n")
        offset+=seconds
        print(name,i+1,"/",len(scenes),flush=True)
    savewav(audio/(name+"-解说.wav"),np.concatenate(narration))
    listing=tmp/"concat.txt"
    listing.write_text("\n".join("file '"+p.name+"'" for p in clips),"ascii")
    target=out/("IMO-"+name+".mp4")
    ff(["-f","concat","-safe","0","-i",listing,"-c","copy","-movflags","+faststart",target])
    (subs/("IMO-"+name+".srt")).write_text("\n".join(srt),"utf-8-sig")
if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="imo-edit-") as work:
        tmp=Path(work)
        original=Path.cwd()
        os.chdir(tmp)
        try:
            synthesize(tmp)
            for k,(name,scenes) in enumerate(films.items()):render(tmp,k,name,scenes)
        finally:os.chdir(original)
