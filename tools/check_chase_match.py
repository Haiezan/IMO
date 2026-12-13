"""Play through new Chase modes with isolated Playwright students and original sample text."""
import hashlib
import secrets
import sys
import tempfile
import threading
import time
from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import lan
from test_chase_match import sample


class Handler(lan.Handler):
    protocol_version="HTTP/1.1"

    def log_message(self,*args):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size=128


def run(browser,server,out):
    base="http://127.0.0.1:"+str(server.server_port)
    errors=[]
    pages=[]
    def shot(page,name):
        if out:
            out.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=out/(name+".png"))
    with closing(lan.connect(server.database)) as db,db:
        db.execute("INSERT INTO park_settings VALUES(1,1)")
        for uid in ("parent","one","two","three"):
            db.execute("INSERT INTO users(id,name,grade,salt,password) VALUES(?,?,3,0,0)",(uid,uid))
            if uid=="parent":
                db.execute("INSERT INTO administrators VALUES('parent')")
                sample(db)
                continue
            token=secrets.token_urlsafe(32)
            db.execute("INSERT INTO sessions VALUES(?,?,?)",
                       (hashlib.sha256(token.encode()).hexdigest(),uid,int(time.time())+3600))
            width,height={"one":(1280,800),"two":(390,844),"three":(1024,768)}[uid]
            ctx=browser.new_context(viewport=dict(width=width,height=height),has_touch=uid!="one",is_mobile=uid!="one",service_workers="block")
            ctx.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
            page=ctx.new_page()
            page.on("pageerror",lambda error: errors.append(str(error)))
            page.on("console",lambda msg: errors.append(msg.text[:150]) if msg.type=="error" else None)
            page.on("response",lambda r: errors.append((r.status,r.url)) if r.status>=400 else None)
            page.set_default_timeout(20000)
            pages.append(page)
    def click(page,key):
        page.locator('[data-sc="net:'+key+'"]:visible').click()
    def play(group,mode):
        host=group[0]
        click(host,"lobby")
        click(host,mode)
        host.select_option('[name="distance"]',"50")
        click(host,"create")
        code=host.inner_text(".sc-invite strong")
        for page in group[1:]:
            click(page,"lobby")
            page.fill(".sc-code",code)
            click(page,"join")
            click(page,"ready")
        expect(host.locator(".sc-overlay .sc-seat")).to_have_count(len(group),timeout=10000)
        for name in ("赤焰狐","云朵兔","薄荷龙")[:len(group)]:
            expect(host.locator(".sc-panel")).to_contain_text(name)
        shot(host,mode+"-room")
        click(host,"ready")
        for page in group:
            expect(page.locator(".sc-live-tip")).to_contain_text("连击",timeout=14000)
        if mode=="race":
            click(host,"pause")
            for page in group:
                expect(page.locator(".sc-panelhead")).to_contain_text("已暂停",timeout=11000)
                click(page,"ready")
            for page in group:
                expect(page.locator(".sc-overlay")).to_be_hidden(timeout=12000)
                expect(page.locator(".sc-live-tip")).to_contain_text("连击",timeout=12000)
            group[1].locator('[data-char="f"]').tap()
            expect(group[1].locator(".sc-prompt mark")).to_have_text("j")
            shot(group[1],"phone")
        for i in range(12):
            if host.locator(".sc-overlay").is_visible():
                break
            host.keyboard.type(("fjfj jjff fjjf asdf jkl fdsa jkl "*4)[8*i:8*i+8],delay=65)
            if i==1:shot(host,mode)
        for page in group:
            expect(page.locator(".sc-panelhead")).to_contain_text("抓捕" if mode=="duel" else "冲线",timeout=14000)
            click(page,"back")
        print(mode,len(group),"OK",flush=True)
    try:
        for page in pages:
            page.goto(base+"/#chase",timeout=65000,wait_until="domcontentloaded")
            page.wait_for_selector(".sc-game[data-phase=menu]",timeout=50000)
        a,b,c=pages
        for page,look in zip(pages,("fox","bunny","dragon")):
            page.click('[data-sc="skin"]')
            expect(page.locator("[data-look]")).to_have_count(9)
            page.click('[data-look="robot"]')
            expect(page.locator("[data-wear]")).to_be_disabled()
            page.click('[data-uniform="thief"]')
            page.click('[data-look="detective"]')
            if page==a:shot(page,"detective")
            page.click('[data-spin]')
            page.click('[data-spin]')
            page.click('[data-look="tiger"]')
            if page==a:shot(page,"tiger-back")
            page.click('[data-spin]')
            page.click('[data-spin]')
            page.click('[data-uniform="police"]')
            page.click('[data-look="'+look+'"]')
            shot(page,"wardrobe-"+look)
            page.click('[data-wear]')
            expect(page.locator(".sc-wardrobe")).to_have_count(0)
        a.reload(wait_until="domcontentloaded")
        a.click('[data-sc="skin"]')
        expect(a.locator('[data-look="fox"]')).to_have_attribute("aria-pressed","true")
        a.keyboard.press("Escape")
        print("wardrobe OK",flush=True)
        shot(a,"menu")
        for page in (a,b):
            click(page,"solo")
            page.select_option('.sc-book-choice [name=part]',"1")
            shot(page,"choose" if page==a else "choose-phone")
            click(page,"create")
            page.locator(".sc-ime").focus()
            cdp=page.context.new_cdp_session(page)
            cdp.send("Input.imeSetComposition",dict(text="xiaoyu",selectionStart=6,selectionEnd=6))
            expect(page.locator(".sc-prompt mark")).to_have_text("小")
            cdp.send("Input.insertText",dict(text="小雨点"))
            expect(page.locator(".sc-prompt mark")).to_have_text("落")
            page.wait_for_timeout(850)
            shot(page,"chinese" if page==a else "chinese-phone")
            page.keyboard.insert_text("错落窗前")
            expect(page.locator(".sc-panelhead")).to_contain_text("课文练习完成",timeout=10000)
            expect(page.locator(".sc-panel")).to_contain_text("错误 1")
            click(page,"history")
            expect(page.locator(".sc-log")).to_contain_text("小雨点")
            click(page,"back")
        print("IME complete",flush=True)
        play(pages,"race")
        play([a,b],"duel")
        click(a,"lobby")
        click(a,"duel")
        a.select_option('[name=course]',"zh")
        a.select_option('[name=part]',"1")
        a.select_option('[name=role]',"thief")
        click(a,"create")
        code=a.inner_text(".sc-invite strong")
        click(b,"lobby")
        b.fill(".sc-code",code)
        click(b,"join")
        expect(a.locator(".sc-seat")).to_have_count(2)
        b.reload(wait_until="domcontentloaded")
        click(b,"lobby")
        click(b,"resume")
        expect(b.locator(".sc-invite strong")).to_have_text(code)
        for page in (a,b):click(page,"ready")
        for page in (a,b):
            expect(page.locator(".sc-live-tip")).to_contain_text("只输入汉字",timeout=12000)
            expect(page.locator(".sc-prompt mark")).to_have_text("小")
        b.locator(".sc-ime").focus()
        b.keyboard.insert_text("小雨点落窗前")
        for page in (a,b):
            expect(page.locator(".sc-panelhead")).to_contain_text("警察成功抓捕",timeout=12000)
        expect(b.locator(".sc-panelhead")).to_contain_text("你赢了")
        print("Chinese duel after reconnect OK",flush=True)
        assert not errors,errors[:8]
    except BaseException:
        for i,page in enumerate(pages):
            print(i,page.locator("body").inner_text()[-260:],flush=True)
            shot(page,"error-"+str(i))
        print(errors[:10],flush=True)
        raise


if __name__=="__main__":
    with tempfile.TemporaryDirectory() as tmp,Server(("127.0.0.1",0),Handler) as server:
        server.database=Path(tmp)/"test.db"
        lan.initialize(server.database)
        server.hosts={"127.0.0.1:"+str(server.server_port)}
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pl:
                browser=pl.chromium.launch(channel="chrome")
                try:run(browser,server,Path(sys.argv[1]) if len(sys.argv)>1 else None)
                finally:browser.close()
        finally:server.shutdown()
