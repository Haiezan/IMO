"""Compose campaign graphics at their native output sizes."""
from pathlib import Path
import os
from PIL import Image, ImageDraw, ImageFont, ImageOps
M=Path(__file__).resolve().parents[1]
OUT=M/"posters"
OUT.mkdir(exist_ok=True)
S=M/"assets/screenshots"
hero=Image.open(M.parent/"dist/client/atlas-ridge.webp").convert("RGB")
logo=Image.open(M/"assets/logos/atlas.png").convert("RGB")
pine="#163E33"
cream="#F6F7F1"
gold="#FFCF70"
def text(d,x,y,v,size,col=pine,bold=False):
    ft=ImageFont.truetype(str(Path(os.environ["WINDIR"])/"Fonts"/("msyhbd.ttc" if bold else "msyh.ttc")),size)
    d.multiline_text((x,y),v,font=ft,fill=col,spacing=int(size*.25),anchor="la")
def brand(im,x,y,scale=1,light=False):
    d=ImageDraw.Draw(im)
    w=int(70*scale)
    im.paste(logo.resize((w,w)),(x,y))
    text(d,x+w+int(18*scale),y+int(9*scale),"数学习径   IMO",int(scale*32),"white" if light else pine,True)
def save(im,name):im.save(OUT/(name+".png"),optimize=True)
def landscape(w,h,title,sub,small=False):
    im=Image.new("RGB",(w,h),pine)
    seam=int(w*.53)
    im.paste(ImageOps.fit(hero,(w-seam,h),centering=(.83,.5)),(seam,0))
    d=ImageDraw.Draw(im)
    unit=w/1920
    x=int(w*.055)
    brand(im,x,int(h*.10),unit,True)
    text(d,x,int(h*.32),title,int(100*unit),cream,True)
    text(d,x,int(h*.77),sub,int(38*unit),gold)
    return im
save(landscape(1920,1080,"一道题，\n一个周末心愿","让孩子看见自己的每一步"),"01-产品主海报")
save(landscape(1920,1080,"放学以后","一个家庭的学习与成长故事"),"02-宣传片封面")
save(landscape(900,383,"今天，\n先做哪件小事？","数学习径家庭成长中心"),"04-微信公众号头图")
im=Image.new("RGB",(1080,1920),cream)
d=ImageDraw.Draw(im)
brand(im,76,76)
text(d,72,260,"放学以后",126,pine,True)
text(d,81,460,"一起约定一个小目标",50)
im.paste(ImageOps.fit(hero,(1080,920),centering=(.76,.5)),(0,700))
text(d,80,1720,"数学习径家庭成长中心",48,pine,True)
save(im,"03-竖屏封面")
def screen(name,category,title,desc,key):
    im=Image.new("RGB",(1920,1080),cream)
    d=ImageDraw.Draw(im)
    brand(im,72,62)
    text(d,76,245,category,40,"#387D62",True)
    text(d,70,337,title,81,pine,True)
    text(d,74,740,desc,35,pine)
    d.rounded_rectangle((758,162,1866,936),radius=42,fill="#DCEADF")
    shot=Image.open(S/(key+".png")).convert("RGB")
    # Feature detail, retaining the complete page as a source in assets/screenshots.
    shot=shot.crop((int(shot.width*.175),0,shot.width,shot.height))
    shot=ImageOps.contain(shot,(1052,700))
    im.paste(shot,(1312-shot.width//2,550-shot.height//2))
    if key=="flight":
        text(d,76,898,"成长徽章  /  迈出第一步",34,"#387D62",True)
        text(d,76,954,"在成长奖励里回看获得日期",29,pine)
    save(im,name)
screen("06-奥数练习","奥数练习","再想一次，\n找到规律","逐题提交答案\n在错题集中回看思路","question")
screen("07-教材英语","教材英语","最近学的词，\n放在一起练","组合教材单元\n按自己的节奏复习","word")
screen("08-成长奖励","成长奖励","周末的书，\n今天开始攒","设为心愿，申请兑换\n由家长一起兑现","order")
screen("09-游戏与成就","游戏乐园","看准风门，\n让纸翼抬升","飞过门心，挑战个人纪录\n在家庭约定的时间里玩","flight")
def diagram(name,title,items):
    im=Image.new("RGB",(1920,1080),pine)
    d=ImageDraw.Draw(im)
    brand(im,82,78,1,True)
    text(d,80,250,title,91,cream,True)
    n=len(items)
    step=1760/n
    d.line((115,560,115+(n-1)*step,560),fill="#82A899",width=6)
    for i,(label,copy) in enumerate(items):
        x=int(88+i*step)
        d.ellipse((x,532,x+56,588),fill=gold)
        text(d,x,644,label,52,cream,True)
        text(d,x,755,copy,34,"#DEF1DF")
    save(im,name)
diagram("05-功能全景","一个家庭的学习地图",[("学科练习","奥数与教材英语"),("家庭任务","阅读与家务打卡"),("成长反馈","报告与个人档案"),("共同约定","心愿与游戏时间")])
diagram("10-学习成长闭环","一次努力怎样留下来",[("先约定","说清完成条件"),("动手做","提交作答或打卡"),("看反馈","练习判题或家长审核"),("再安排","回看记录，接着练")])
