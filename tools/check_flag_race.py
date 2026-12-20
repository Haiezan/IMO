"""Real browser checks on a temporary family server. No preview state or account is used."""
import argparse
from contextlib import closing
import hashlib
from pathlib import Path
import secrets
import sys
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lan
import flag_race


class Quiet(lan.Handler):
    def log_message(self, *args):
        pass


def check(browser, url, tokens, args):
    errors = []
    pages = []
    def snap(page, name):
        if args.output:
            args.output.mkdir(exist_ok=True, parents=True)
            page.screenshot(path=str(args.output / (name + ".png")))

    def button(p, key, val=None):
        return p.locator(f'[data-fr="{key}"]:visible' + ("" if val is None else f'[data-val="{val}"]'))

    def click(p, key, val=None):
        button(p, key, val).click(timeout=7500)

    def phase(p, name, timeout=12000):
        try:
            expect(p.locator(".fr-game")).to_have_attribute("data-phase", name, timeout=timeout)
        except AssertionError:
            print(p.locator(".fr-game").inner_text(), errors, flush=True)
            snap(p, "failure")
            raise

    def play(p, correct=True):
        phase(p, "answer")
        # Read the test fixture's key. The answer must not be in the HTTP question payload.
        text = p.locator(".fr-question").text_content()
        chosen = next(card for pack in room().deck for card in pack.values() if card["text"] == text)
        i = chosen["options"].index(chosen["answer"])
        click(p, "answer", i if correct else (i+1)%3)

    def room():
        return next(r for r in flag_race.ROOMS.values() if r.members)

    for i, token in enumerate(tokens):
        ctx = browser.new_context(viewport=dict(width=390 if i else 1366,height=844 if i else 768),
                                  has_touch=bool(i))
        ctx.add_cookies([dict(url=url, name=lan.COOKIE + "_student", value=token)])
        p = ctx.new_page()
        p.set_default_timeout(8500)
        p.on("pageerror",lambda err:errors.append(str(err)))
        p.on("response",lambda r:errors.append((r.status,r.url)) if r.status >= 400 else None)
        p.goto(url + ("#flag-race" if i else ""))
        if i == 0:
            p.locator('nav [data-go="games"]:visible').first.click()
            p.locator('[data-park="open-flag-race"]').click()
        expect(button(p,"local")).to_be_visible()
        snap(p, f"setup-{i}")
        assert p.locator(".fr-game").evaluate("n=>n.scrollWidth<=n.clientWidth")
        pages.append(p)
    a, b = pages
    if args.channel=="chrome":
        expect(a.locator(".fr-world canvas")).to_be_visible()
    click(a,"view")
    expect(a.locator(".fr-flat")).to_be_visible()
    click(a,"view")
    if args.themes:
        from unittest.mock import patch
        click(a,"game","town")
        for theme, lot in (("meadow","花店"), ("snow","冰宫"), ("orbit","月港"), ("coral","椰林")):
            click(a,"theme",theme)
            expect(a.locator(".fr-game")).to_have_attribute("data-theme",theme)
            if args.channel=="chrome":
                expect(a.locator(".fr-world canvas")).to_be_visible()
                a.wait_for_timeout(350)
                snap(a,theme)
            click(a,"view")
            expect(a.locator(".fr-town-flat")).to_contain_text(lot)
            click(a,"view")
        click(a,"local")
        phase(a,"choose")
        click(a,"open")
        play(a)
        phase(a,"roll")
        a.locator(".fr-plays summary").click()
        expect(button(a,"aim",2)).to_contain_text("奇遇")
        snap(a,"hand")
        click(a,"aim",2)
        phase(a,"moving")
        with patch("flag_town.secrets.randbelow",return_value=14):
            phase(a,"land")
        expect(a.locator(".fr-panel")).to_contain_text("沉船宝藏")
        click(a,"finish")
        phase(a,"choose")
        click(a,"open")
        play(a)
        phase(a,"roll")
        with patch("flag_town.secrets.randbelow",return_value=0):
            click(a,"roll")
            phase(a,"moving")
        phase(a,"land")
        click(a,"card","coupon")
        expect(a.locator(".fr-news")).to_contain_text("花费 60 币")
        expect(button(a,"card","market")).to_have_count(0)
        click(a,"finish")
        phase(a,"choose")
        click(a,"open")
        play(a)
        phase(a,"roll")
        click(a,"roll")
        phase(a,"land")
        a.locator(".fr-plays summary").click()
        click(a,"construct",1)
        expect(a.locator(".fr-news")).to_contain_text("建到 1 层")
        click(a,"back")
        click(a,"leave")
        phase(a,"setup")
        print("Four maps, local aimed event, discount, construction OK",flush=True)
        click(a,"theme","orbit")
        click(a,"mode","rush")
        click(a,"preset","create")
        click(a,"create")
        phase(a,"waiting")
        click(b,"preset","join")
        b.locator(".fr-code").fill(a.locator(".fr-invite b").inner_text())
        click(b,"join")
        phase(b,"waiting")
        expect(a.locator(".fr-person")).to_have_count(2)
        for p in pages:
            expect(p.locator(".fr-tag")).to_contain_text("星环基地")
            click(p,"ready")
        click(a,"start")
        phase(b,"buzz",18000)
        click(b,"buzz")
        for p in pages:
            play(p)
        for p in pages:
            phase(p,"review")
            click(p,"next")
        phase(b,"roll")
        phase(a,"roll")
        expect(a.locator(".fr-hand")).to_have_count(0)
        snap(b,"hand-mobile")
        assert b.locator(".fr-game").evaluate("n=>n.scrollWidth<=n.clientWidth")
        with patch("flag_town.secrets.randbelow",return_value=5):
            click(b,"card","boost")
            for p in pages:
                phase(p,"moving")
                expect(p.locator(".fr-panel")).to_contain_text("前进 9 格")
        for p in pages:
            phase(p,"land")
            expect(p.locator(".fr-panel")).to_contain_text("星农场")
        b.reload()
        phase(b,"land")
        expect(b.locator(".fr-panel")).to_contain_text("已用 · 加速卡")
        click(b,"buy")
        expect(a.locator(".fr-news")).to_contain_text("买下星农场")
        click(b,"finish")
        phase(a,"roll")
        expect(button(a,"card","boost")).to_be_visible()
        with patch("flag_town.secrets.randbelow",return_value=1):
            click(a,"roll")
            phase(a,"moving")
        phase(a,"land")
        click(a,"buy")
        click(a,"card","market")
        expect(b.locator(".fr-news")).to_contain_text("招商，收入 40 币")
        expect(a.locator(".fr-hand")).to_have_count(0)
        assert not errors,errors
        print("Online rush, private cards, synchronized 9 steps and resume OK",flush=True)
        return
    if args.town:
        from unittest.mock import patch
        def roll(n, clients, p):
            phase(p,"roll")
            with patch("flag_town.secrets.randbelow",return_value=n-1):
                click(p,"roll")
                phase(p,"moving")
                for client in clients:
                    phase(client,"moving")
            if n==1:
                p.wait_for_timeout(450)
                snap(p,"dice")
            if n==3:
                with patch("flag_town.secrets.randbelow",return_value=1):
                    phase(p,"land")
            for client in clients:
                phase(client,"land")
                expect(client.locator(".fr-panel h2")).to_contain_text(f"掷出 {n} 点")
        click(a,"game","town")
        click(a,"view")
        expect(a.locator(".fr-town-flat")).to_be_visible()
        click(a,"view")
        snap(a,"town-setup")
        click(a,"local")
        for k in range(8):
            for seat in (k%2,1-k%2):
                phase(a,"choose")
                assert room().turn==seat
                click(a,"open")
                play(a,seat==0 and k<2 or k==0)
                if k==0:
                    roll(1,[a],a)
                    if seat==0:
                        click(a,"buy")
                        click(a,"build",1)
                        expect(a.locator(".fr-news")).to_contain_text("建到 1 层")
                        a.wait_for_timeout(700)
                        snap(a,"house")
                    else:
                        expect(a.locator(".fr-panel")).to_contain_text("支付过路费")
                        snap(a,"rent")
                elif seat==0 and k==1:
                    roll(2,[a],a)
                    click(a,"build",1)
                    expect(a.locator(".fr-news")).to_contain_text("建到 2 层")
                    snap(a,"event")
                else:
                    phase(a,"miss")
                    expect(button(a,"roll")).to_have_count(0)
                click(a,"finish")
        phase(a,"done")
        expect(a.locator(".fr-ledger>div")).to_have_count(2)
        expect(a.locator(".fr-panel h2")).to_contain_text("小橘")
        snap(a,"town-winner")
        click(a,"leave")
        phase(a,"setup")
        print("Local town: walk, buy, build twice, pay rent, event, misses and results OK",flush=True)
        click(a,"size",4)
        click(a,"mode","rush")
        click(a,"local")
        phase(a,"buzz",18000)
        click(a,"buzz",1)
        for _ in range(4):
            phase(a,"pass")
            click(a,"open")
            play(a,room().turn in (0,1))
        phase(a,"review")
        click(a,"next")
        phase(a,"roll")
        assert room().turn==1
        roll(1,[a],a)
        click(a,"buy")
        expect(button(a,"build",1)).to_be_visible()
        click(a,"finish")
        phase(a,"roll")
        assert room().turn==0
        roll(1,[a],a)
        expect(a.locator(".fr-panel")).to_contain_text("支付过路费")
        click(a,"back")
        click(a,"leave")
        phase(a,"setup")
        print("Local four-player rush: priority, successive rolls and rent OK",flush=True)
        for rush in (False,True):
            click(a,"mode","rush" if rush else "turn")
            click(a,"preset","create")
            click(a,"create")
            phase(a,"waiting")
            expect(a.locator(".fr-game")).to_have_attribute("data-game","town")
            click(b,"preset","join")
            b.locator(".fr-code").fill(a.locator(".fr-invite b").inner_text())
            click(b,"join")
            phase(b,"waiting")
            expect(a.locator(".fr-person")).to_have_count(2)
            for p in pages:
                click(p,"ready")
            click(a,"start")
            if rush:
                phase(b,"buzz",18000)
                click(b,"buzz")
                for p in pages:
                    play(p)
                for p in pages:
                    phase(p,"review")
                    click(p,"next")
                leader,other=b,a
            else:
                phase(a,"choose")
                click(a,"open")
                play(a)
                leader,other=a,b
            phase(other,"roll")
            expect(button(other,"roll")).to_have_count(0)
            roll(1,pages,leader)
            click(leader,"buy")
            expect(button(leader,"build",1)).to_be_visible()
            leader.reload()
            phase(leader,"land")
            click(leader,"build",1)
            expect(other.locator(".fr-news")).to_contain_text("建到 1 层")
            snap(b,"town-phone")
            click(leader,"finish")
            if not rush:
                phase(other,"choose")
                click(other,"open")
                play(other)
            roll(3,pages,other)
            expect(other.locator(".fr-panel")).to_contain_text("灯会义卖")
            click(other,"finish")
            phase(other,"read" if rush else "choose")
            click(other,"back")
            click(other,"leave")
            phase(leader,"closed")
            click(leader,"leave")
            phase(leader,"setup")
            phase(other,"setup")
            print("Online town","rush" if rush else "turn","synchronized dice, resume, buildings and events OK",flush=True)
        assert not errors,errors
        return
    if args.variants:
        for game in ("treasure","grid","storm"):
            click(a,"game",game)
            expect(a.locator(".fr-game")).to_have_attribute("data-game",game)
            snap(a,"mode-"+game)
            click(a,"view")
            expect(a.locator(".fr-flat")).to_be_visible()
            click(a,"view")
            for online in (False,True):
                rush = online == (args.variants=="standard")
                click(a,"mode","rush" if rush else "turn")
                click(a,"preset","create" if online else "local")
                if online:
                    click(a,"create")
                    phase(a,"waiting")
                    click(b,"preset","join")
                    b.locator(".fr-code").fill(a.locator(".fr-invite b").inner_text())
                    click(b,"join")
                    phase(b,"waiting")
                    expect(b.locator(".fr-game")).to_have_attribute("data-game",game)
                    expect(a.locator(".fr-person")).to_have_count(2)
                    for p in pages:
                        click(p,"ready")
                    click(a,"start")
                else:
                    click(a,"local")
                clients=pages if online else [a]
                for k in range(6):
                    if rush:
                        phase(a,"buzz",18000)
                        click(a,"buzz",None if online else 0)
                    for seat in ([0,1] if rush or k%2==0 else [1,0]):
                        p=pages[seat] if online else a
                        if not (online and rush):
                            phase(p,"pass" if rush else "choose")
                            click(p,"ticket" if game=="storm" and not rush and seat==k else "open")
                        phase(p,"answer")
                        if game=="treasure" and seat==0 and k<4:
                            click(p,"stride",2)
                            expect(button(p,"stride",2)).to_have_attribute("aria-pressed","true")
                            if k==0:
                                snap(p,"treasure-choice")
                        play(p,seat==0 or game=="storm")
                    for p in clients:
                        phase(p,"review")
                    if k==0:
                        snap(clients[-1],game+"-review")
                    for p in clients:
                        click(p,"next")
                    if game=="grid":
                        phase(a,"claim")
                        if k==0:
                            if online:
                                a.reload()
                                phase(a,"claim")
                                phase(b,"claim")
                                expect(button(b,"claim",1)).to_be_disabled()
                            snap(a,"grid-claim")
                        click(a,"claim",k+1)
                    if k+1==dict(grid=3,treasure=5,storm=3 if rush else 4)[game]:
                        break
                for p in clients:
                    phase(p,"done")
                    expect(p.locator(".fr-panel h2")).to_contain_text("全队救援成功" if game=="storm" else "小橘夺旗")
                snap(a,game+"-victory")
                for p in reversed(clients):
                    click(p,"leave")
                    phase(p,"setup")
                print(game,"online" if online else "local","rush" if rush else "turn","OK",flush=True)
        assert not errors,errors
        return
    click(a,"sub","life")
    click(a,"size",4)
    a.locator(".fr-filters summary").click()
    a.locator('[data-topic="math"]').select_option(label=a.locator('[data-topic="math"] option').nth(1).inner_text())
    a.locator(".fr-filters summary").click()
    click(a,"local")
    for j in range(4):
        for k in range(4):
            phase(a,"choose")
            assert room().turn==(j+k)%4
            click(a,"ticket" if room().turn==0 and j==0 else "open")
            play(a, room().turn==0)
        phase(a,"review")
        if not j:
            a.wait_for_timeout(470)
            snap(a,"ride")
        click(a,"next")
    phase(a,"done")
    assert room().winners==[0]
    snap(a,"winner")
    click(a,"again")
    phase(a,"count")
    click(a,"back")
    click(a,"leave")
    phase(a,"setup")
    print("Same screen turn + flight + victory + replay OK",flush=True)
    click(b,"mode","rush")
    click(b,"local")
    phase(b,"buzz")
    click(b,"buzz",1)
    for i in range(2):
        phase(b,"pass")
        click(b,"open")
        play(b,bool(i))
    phase(b,"review")
    assert room().players[1]["block"]==2
    click(b,"next")
    phase(b,"buzz")
    expect(button(b,"buzz",1)).to_be_disabled()
    click(b,"skip")
    phase(b,"pass")
    click(b,"back")
    click(b,"leave")
    phase(b,"setup")
    print("Same screen rush + lockout OK",flush=True)

    for game in ("turn","rush"):
        click(a,"mode",game)
        click(a,"preset","create")
        click(a,"create")
        phase(a,"waiting")
        code=a.locator(".fr-invite b").inner_text()
        click(b,"preset","join")
        b.locator(".fr-code").fill(code)
        click(b,"join")
        phase(b,"waiting")
        expect(a.locator(".fr-person")).to_have_count(2)
        for p in pages:
            click(p,"ready")
        click(a,"start")
        if game=="turn":
            phase(a,"choose")
            click(a,"open")
            phase(b,"answer")
            play(b,False)
            play(a)
            phase(b,"choose")
            b.reload()
            phase(b,"choose")
            click(b,"ticket")
            play(b)
            for p in pages:
                phase(p,"review")
            assert [s["pos"] for s in room().players]==[2,3]
            click(b,"back")
            click(b,"leave")
            phase(a,"closed")
            click(a,"leave")
            phase(a,"setup")
            phase(b,"setup")
            print("Online turn + spectator + reload + leave OK",flush=True)
        else:
            for k in range(5):
                phase(a,"buzz",18000)
                click(a,"buzz")
                for p in pages:
                    phase(p,"answer")
                if k==0:
                    snap(b,"phone-answer")
                assert a.locator(".fr-question").inner_text()==b.locator(".fr-question").inner_text()
                play(a)
                play(b)
                for p in pages:
                    phase(p,"review")
                assert room().players[0]["pos"]==min(9,(k+1)*2)
                for p in pages:
                    click(p,"next")
            for p in pages:
                phase(p,"done")
                assert "小橘夺旗" in p.locator(".fr-panel").inner_text()
            print("Online rush + shared podium OK",flush=True)
    assert not errors,errors


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel",choices=("chrome","webkit"),default="chrome")
    parser.add_argument("--output",type=Path)
    parser.add_argument("--themes", action="store_true", help="Town maps, cards and network synchronization")
    parser.add_argument("--town", action="store_true", help="Town dice, events, property and online turns")
    parser.add_argument("--variants",choices=("standard","reverse"),help="New games in local turn + online rush, or the reverse")
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, lan.lan_tls.FamilyServer(("127.0.0.1",0), Quiet) as server:
        server.database=Path(folder)/"flag.sqlite3"
        lan.initialize(server.database)
        tokens=[]
        with closing(lan.connect(server.database)) as db,db:
            db.execute("INSERT INTO park_settings VALUES(1,1)")
            for i in range(2):
                uid=f"test{i}"
                db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,?,?,3)",(uid,uid,b"",b""))
                token=secrets.token_urlsafe(32)
                db.execute("INSERT INTO sessions VALUES (?,?,?)",
                           (hashlib.sha256(token.encode()).hexdigest(),uid,int(time.time())+3600))
                tokens.append(token)
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser=pw.webkit.launch() if args.channel=="webkit" else pw.chromium.launch(
                    channel="chrome",args=["--enable-unsafe-swiftshader"])
                check(browser,"http://"+host+"/",tokens,args)
                browser.close()
        finally:
            server.shutdown()


if __name__=="__main__":
    main()
