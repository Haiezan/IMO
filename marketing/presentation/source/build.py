"""Generate editable PowerPoint content from the editorial outline and local product captures."""
from pathlib import Path
from io import BytesIO
import json
from PIL import Image, ImageOps
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR
from pptx.oxml.xmlchemy import OxmlElement
M=Path(__file__).resolve().parents[2]
R=M.parent
S=M/"assets/screenshots"
slides=json.loads((M/"presentation/source/slides.json").read_text("utf8"))
speaker=json.loads((M/"presentation/source/speaker-notes.json").read_text("utf8"))
assert len(speaker)==len(slides)
prs=Presentation()
def u(x):return Inches(x/100)
prs.slide_width,prs.slide_height=u(1280),u(720)
pine="163E33"
ink="203930"
green="1C6751"
cream="F6F7F1"
gold="FFCF70"
pale="DCEADF"
def rgb(s):return RGBColor.from_string(s)
def box(s,x,y,w,h,col,shape=MSO_SHAPE.RECTANGLE):
    a=s.shapes.add_shape(shape,u(x),u(y),u(w),u(h))
    a.fill.solid()
    a.fill.fore_color.rgb=rgb(col)
    a.line.fill.background()
    return a
def txt(s,v,x,y,w,h,sz,col=ink,bold=False,role=None):
    a=s.shapes.add_textbox(u(x),u(y),u(w),u(h))
    if role:a.name=role
    f=a.text_frame
    f.word_wrap=True
    f.margin_top=f.margin_bottom=f.margin_left=f.margin_right=0
    for i,line in enumerate(v.split("\n")):
        p=f.paragraphs[0] if i==0 else f.add_paragraph()
        r=p.add_run()
        r.text=line
        r.font.name="Microsoft YaHei"
        r.font.size=Pt(sz)
        r.font.bold=bold
        r.font.color.rgb=rgb(col)
        ea=OxmlElement("a:ea")
        ea.set("typeface","Microsoft YaHei")
        r._r.get_or_add_rPr().append(ea)
    return a
def pic(s,path,x,y,w,h,crop=False):
    im=Image.open(path).convert("RGB")
    if crop:
        im=ImageOps.fit(im,(int(w*1.6),int(h*1.6)),centering=(.78,.5))
    else:
        factor=min(w/im.width,h/im.height)
        iw,ih=im.width*factor,im.height*factor
        x+=(w-iw)/2
        y+=(h-ih)/2
        w,h=iw,ih
    buf=BytesIO()
    im.save(buf,format="PNG")
    buf.seek(0)
    s.shapes.add_picture(buf,u(x),u(y),u(w),u(h))
def line(s,x,y,w,c=green):box(s,x,y,w,2,c)
for i,(title,section,body,kind) in enumerate(slides,1):
    s=prs.slides.add_slide(prs.slide_layouts[6])
    bg=s.background.fill
    bg.solid()
    bg.fore_color.rgb=rgb(cream)
    parts=body.split("|")
    if kind in ("cover","end"):
        box(s,0,0,1280,720,pine)
        pic(s,R/"dist/client/atlas-ridge.webp",610,0,670,720,True)
        pic(s,M/"assets/logos/atlas.png",66,65,75,75)
        txt(s,"IMO    /    家庭成长中心",67,169,510,45,16,gold,True)
        txt(s,title if kind=="cover" else "今晚，一起选\n一个小任务",61,232,560,191,51,"FFFFFF",True,"Title")
        txt(s,parts[0],67,443,486,120,23,"F0F5EB")
        txt(s,"产品介绍" if kind=="cover" else parts[-1],67,631,515,60,13,gold)
    else:
        txt(s,section,62,36,990,36,14,green,True)
        txt(s,title,58,83,1170,79,34,pine,True,"Title")
        txt(s,"数学习径   /   IMO 家庭版",62,667,560,32,11,green)
        txt(s,f"{i:02d}  /  {len(slides)}",1120,667,110,32,11,green)
        if kind=="arch":
            for j,(x,y,w) in enumerate([(62,208,300),(472,208,300),(906,208,300),(472,445,300)]):
                head,tail=parts[j].split("｜")
                box(s,x,y,w,149,pine if j==1 else pale,MSO_SHAPE.ROUNDED_RECTANGLE)
                txt(s,head,x+18,y+18,w-36,48,23,"FFFFFF" if j==1 else ink,True)
                txt(s,tail,x+18,y+80,w-35,65,16,"E0F1E4" if j==1 else ink)
            for x in (365,775):
                box(s,x,274,100,4,green)
            box(s,619,357,4,88,green)
        elif kind=="story":
            for j,(who,part) in enumerate(zip(["孩子","家长","一起回看"],parts)):
                y=195+j*135
                line(s,65,y,1147,pale)
                txt(s,who,78,y+35,222,82,24,green,True)
                txt(s,part,332,y+30,854,95,27,ink,j==0)
        elif kind=="roles":
            pic(s,S/"mobile-overview.png",91,169,315,467)
            for j,part in enumerate(parts):
                head,tail=part.split("｜")
                y=217+j*183
                txt(s,head,505,y,590,62,30,green,True)
                txt(s,tail,507,y+65,660,100,21,ink)
        elif kind=="flow" and section=="个性化规划":
            pic(s,S/"planner.png",55,199,697,379)
            for j,part in enumerate(parts):
                head,tail=part.split("｜")
                y=185+j*150
                txt(s,head,791,y,410,55,22,green,True)
                txt(s,tail,791,y+56,410,84,18,ink)
        elif kind in ["flow","map"]:
            count=len(parts)
            gap=21
            width=(1156-(count-1)*gap)/count
            for j,part in enumerate(parts):
                x=62+j*(width+gap)
                y=225+(j%2)*36 if kind=="story" else 216
                dark=j==0
                box(s,x,y,width,288,pine if dark else pale,MSO_SHAPE.ROUNDED_RECTANGLE)
                marker=f"{j+1:02d}" if kind!="arch" else ["WEB","API","DB","AI"][j]
                txt(s,marker,x+24,y+19,width-42,46,20,gold if dark else green,True)
                head,_,tail=part.partition("｜")
                txt(s,head,x+24,y+81,width-44,172,24 if tail else 22,"FFFFFF" if dark else ink,True)
                if tail:txt(s,tail,x+24,y+153,width-49,126,17,"E0F1E4" if dark else ink)
                if kind=="flow" and j<count-1:txt(s,"›",x+width+1,y+110,gap+4,50,22,green,True)
            if kind=="flow":
                caption={"学习成长闭环":"下次安排时，再看上一次的记录。","间隔复习":"复习时间由作答记录和当前间隔设置决定。","个性化规划":"模型提供建议，最终任务由家长分配。","积分与经验":"本例为普通家庭任务，分值由家庭设置。","成长路径":"示例家庭日程","学习与娱乐":"具体入场条件随游戏与家庭设置而异。"}[section]
                if section=="学习成长闭环":
                    for x in (105,1175): box(s,x,502,3,40,green)
                    line(s,106,541,1072,green)
                    box(s,99,500,15,11,green,MSO_SHAPE.ISOSCELES_TRIANGLE)
                txt(s,caption,62,562,1160,52,17,green)
        else:
            box(s,58,178,783,449,pale,MSO_SHAPE.ROUNDED_RECTANGLE)
            if kind=="parent":
                source=Image.open(S/"parent.png")
                crop=source.crop((int(source.width*.57),0,int(source.width*.976),int(source.height*.60)))
                buffer=BytesIO()
                crop.save(buffer,format="PNG")
                buffer.seek(0)
                pic(s,buffer,80,197,738,410)
            elif kind=="oral":
                pic(s,S/"oral.png",68,182,763,322)
                pic(s,S/"reader-controls.png",68,508,763,98)
            else:
                pic(s,S/(kind+".png"),68,187,763,430)
            for j,part in enumerate(parts):
                y=200+195*j
                line(s,883,y,55)
                txt(s,part,883,y+22,333,168,20 if j==0 else 17,ink,j==0)
    notes=s.notes_slide.notes_text_frame
    cue,source=speaker[i-1]
    notes.text="讲解提示\n"+cue+"\n\n依据\n"+source
prs.save(M/"presentation/IMO-产品介绍.pptx")
