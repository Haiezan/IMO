"""Exercise the learning center with disposable family accounts and SQLite."""
import argparse
from contextlib import closing
from datetime import date, timedelta
from io import BytesIO
import json
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Thread

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lan
from PIL import Image
from playwright.sync_api import expect, sync_playwright


class QuietHandler(lan.Handler):
    def log_message(self, *_):
        pass


def register(page, base, name):
    page.goto(base)
    page.get_by_role("button", name="首次使用？注册账号").click()
    page.get_by_label("用户名").fill(name)
    page.get_by_label("密码", exact=True).fill(secrets.token_urlsafe(20))
    page.get_by_label("所在年级").select_option("3")
    page.get_by_role("button", name="注册并开始练习").click()
    page.wait_for_function("typeof mounted !== 'undefined' && mounted")


def flush(page):
    page.wait_for_function("mounted && !syncing && !pendingRows().length")
    expect(page.locator("#sync-status")).to_have_text("已同步")


def fill(page, correct=True):
    expected = page.evaluate("byId.get(session.ids[session.index]).answer")
    if page.locator("#answer").count():
        value = expected if correct else "987654321"
        page.locator("#answer").fill(value)
    else:
        value = expected if correct else "A" if expected != "A" else "B"
        page.locator(f'#answerform label:has(input[value="{value}"])').click()
    return value


def route(page, name):
    page.locator(f'.math-nav [data-go="{name}"]').click()


def check_full_paper(page, browser, base, snapshots):
    route(page,"math")
    page.locator(".math-entries [data-go=papers]").click()
    cards = page.locator(".math-paper-list article")
    expect(cards).to_have_count(4)
    paper = cards.filter(has_text="2027 IHC")
    paper.locator(".primary").click()
    expect(page.locator("#math-jump option")).to_have_count(100)
    key = page.evaluate("session.key")
    fill(page)
    page.locator("#math-sheet").click()
    expect(page.locator(".math-sheet .filled")).to_have_count(1)
    page.locator('.math-sheet [data-sheet-index="17"]').click()
    expect(page.locator(".math-manual")).to_be_visible()
    expect(page.locator("main")).not_to_contain_text("查看原卷参考答案")
    page.locator("#answer").fill("手写思路 <核对>")
    page.locator("#math-forward").click()
    expect(page.locator("#math-jump")).to_have_value("18")
    fill(page,False)
    page.locator("#math-prev").click()
    expect(page.locator("#answer")).to_have_value("手写思路 <核对>")
    page.set_viewport_size(dict(width=360,height=780))
    page.locator("#math-sheet").click()
    expect(page.locator(".math-sheet .filled")).to_have_count(3)
    assert page.evaluate("document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth")
    if snapshots:
        page.screenshot(path=snapshots/"sheet.png")
    page.locator('#inside [data-go=papers]').click()
    expect(paper).to_contain_text("已填 3 / 100")
    flush(page)
    with closing(browser.new_context()) as device:
        device.add_cookies(page.context.cookies())
        other = device.new_page()
        other.goto(base+"/#papers")
        other.get_by_role("button",name="继续作答").click()
        expect(other.locator("#math-jump")).to_have_value("17")
        expect(other.locator("#answer")).to_have_value("手写思路 <核对>")
    paper.locator(".primary").click()
    page.locator("#math-sheet").click()
    page.get_by_role("button",name="去第一道未填题").click()
    expect(page.locator("#math-jump")).to_have_value("1")
    page.locator("#math-handin").click()
    expect(page.locator("#inside")).to_contain_text("95 道计分题未作答")
    expect(page.locator("#inside")).to_contain_text("2 道自查题未填写")
    page.locator("#math-confirm").click()
    expect(page.locator(".practice")).to_contain_text("练习得分 1 / 100")
    flush(page)
    page.reload()
    page.locator(".feedback [data-id]").first.click()
    expect(page.locator("#inside")).to_contain_text("手写思路 <核对>")
    expect(page.get_by_alt_text("原卷参考答案")).to_be_visible()
    page.locator("#dialog .close").click()
    assert page.evaluate("session.ids.length===97 && attemptsFor(session,mathSheetIds(session)[17]).length===0 && mathDone(session)===2")
    route(page,"papers")
    paper.locator(".textbtn").click()
    assert page.evaluate("session.key") == key
    route(page,"papers")
    paper.locator(".primary").click()
    assert page.evaluate("session.key") != key
    expect(page.locator("#math-progress")).to_have_text("0")
    flush(page)


def check(browser, base, database, snapshots):
    errors = []
    with closing(browser.new_context(viewport={"width":1366,"height":900})) as context:
        page = context.new_page()
        page.on("pageerror", lambda err: errors.append((page.url,str(err))))
        page.set_default_timeout(10000)
        register(page, base, "奥数同学")
        flush(page)
        owner = page.evaluate("owner")
        # An old daily plan with no session metadata and one due mistake.
        yesterday = (date.today()-timedelta(days=1)).isoformat()
        ids = page.evaluate("""() => {
          const assigned = new Set(daily().ids);
          return pool().filter(q=>q.answer && !assigned.has(q.id)).slice(0,2).map(q=>q.id);
        }""")
        key = "daily-3-"+yesterday
        old = dict(id=ids[0], key=key, grade=3, ok=False, input="?", day=yesterday)
        with closing(lan.connect(database)) as db, db:
            db.executemany("INSERT INTO progress VALUES(?,?,?,?)", [
                (owner,"plan:3-"+yesterday,"1",json.dumps(ids)),
                (owner,"attempt:"+key+":"+ids[0],"2",json.dumps(old))])
        page.reload()
        page.locator("#nav [data-go=math]").click()
        expect(page.locator(".math-entries button")).to_have_count(6)
        assert page.evaluate("mathSummary().due") == 1
        if snapshots:
            page.screenshot(path=snapshots/"home.png")
        assert page.evaluate("matches('２／４','0.5') && matches('50%','1/2') && !matches('3/0','3') && mathAnswer('2/3').includes('mfrac')")
        route(page,"mistakes")
        page.locator("[data-reason]").select_option("审题错误")
        page.locator("#start-review").click()
        paper = page.locator(".draft-paper")
        paper.locator(":scope > summary").click()
        expect(paper.locator(".photo-options")).to_be_hidden()
        page.evaluate("""() => { navigator.mediaDevices.getUserMedia = async () => {
            throw new DOMException("denied", "NotAllowedError");
        }; }""")
        paper.get_by_role("button", name="拍照上传草稿").click()
        expect(paper.locator(".photo-options fieldset")).to_be_visible()
        with page.expect_file_chooser() as chooser:
            paper.get_by_label("使用系统相机").click()
        assert chooser.value.element.get_attribute("capture") == "environment"
        photo = BytesIO()
        Image.new("RGB",(80,60),"white").save(photo,format="JPEG")
        chooser.value.set_files(dict(name="draft.jpg",mimeType="image/jpeg",buffer=photo.getvalue()))
        expect(paper.get_by_role("status")).to_have_text("已保存草稿纸")
        page.reload()
        paper.locator(":scope > summary").click()
        expect(paper.get_by_alt_text("本题草稿纸")).to_be_visible()
        fill(page)
        page.locator("#answerform button.primary").click()
        expect(page.locator(".feedback")).to_contain_text("答对了")
        assert page.evaluate("mathSummary().due") == 0
        route(page,"daily")
        page.locator("[data-go=daily-history]").click()
        page.locator("#math-days button").last.click()
        assert page.evaluate("session.key") == key
        fill(page)
        page.reload()
        page.wait_for_selector("#answerform")
        assert page.evaluate("session.index === 1 && session.key") == key
        page.locator("#answerform button.primary").click()
        page.locator("#next").click()
        expect(page.locator(".practice")).to_contain_text("本组练习已完成")
        route(page,"daily")
        page.locator("[data-target]").click()
        page.locator("#target-count").fill("2")
        page.locator("#target-form button").click()
        assert page.evaluate("session.ids.length") == 2
        page.locator("#math-zoom").click()
        expect(page.locator(".math-zoom img").first).to_be_visible()
        page.locator("#dialog .close").click()
        page.locator("#math-fav").click()
        flush(page)
        context.set_offline(True)
        fill(page,False)
        page.evaluate("() => {const form=$('answerform'); form.requestSubmit(); form.requestSubmit()}")
        expect(page.locator(".feedback")).to_contain_text("再试 2 次")
        assert page.evaluate("attemptsFor(session,session.ids[0]).length") == 1
        draft = fill(page)
        assert page.evaluate("session.drafts[session.ids[0]]") == draft
        expect(page.locator("#sync-status")).to_contain_text("待同步")
        context.set_offline(False)
        flush(page)
        assert page.evaluate("savedMathSession(session.key).drafts[session.ids[0]]") == draft
        page.reload()
        page.wait_for_selector("#answerform")
        assert page.evaluate("new FormData($('answerform')).get('answer')") == draft, page.evaluate("session")
        page.locator("#answerform button.primary").click()
        page.locator("#next").click()
        fill(page)
        page.locator("[data-target]").click()
        page.locator("#target-count").fill("1")
        page.locator("#target-form button").click()
        assert page.evaluate("session.ids.length===2 && session.index===1 && mathFilled(session)===1")
        page.locator("#answerform button.primary").click()
        page.locator("#next").click()
        expect(page.locator(".practice")).to_contain_text("答对 2 题")
        flush(page)
        assert page.evaluate("mathSummary().today.points") == 40
        route(page,"topics")
        expect(page.locator("#math-grade")).to_be_disabled()
        page.locator('input[name=topic]').first.check()
        page.locator('input[name=topic]').nth(1).check()
        page.locator('input[name=count]').fill("2")
        page.locator("#math-topic-start").click()
        assert page.evaluate("new Set(session.ids.map(id=>byId.get(id).topic)).size") == 2
        page.locator("#math-forward").click()
        draft = fill(page)
        flush(page)
        # Clean browser storage represents a second device after login.
        with closing(browser.new_context()) as device:
            device.add_cookies(context.cookies())
            other = device.new_page()
            other.goto(base+"/#math")
            other.locator('[data-math-task="0"]').click()
            assert other.evaluate("session.index") == 1
            assert other.evaluate("new FormData($('answerform')).get('answer')") == draft
            assert other.evaluate("id=>mathReason(id)",ids[0]) == "审题错误"
        route(page,"library")
        page.locator('[name=favorite]').select_option("yes")
        expect(page.locator("#math-bank-list [data-id]")).to_have_count(1)
        page.locator('[name=favorite]').select_option("")
        page.locator("#math-paper").click()
        page.locator("#math-paper-start").click()
        fill(page)
        page.locator("#math-forward").click()
        fill(page,False)
        flush(page)
        page.reload()
        page.wait_for_selector("#math-handin")
        assert page.evaluate("session.index===1 && mathFilled(session)===2")
        page.locator("#math-handin").click()
        page.locator("#math-confirm").click()
        expect(page.locator(".practice")).to_contain_text("练习得分")
        flush(page)
        page.reload()
        expect(page.locator(".practice")).to_contain_text("练习得分")
        assert page.evaluate("mathDone(session)===2 && session.submitted && !answered(session,session.ids[1]).ok")
        page.locator("[data-math-solution]").first.click()
        expect(page.locator("#inside")).to_contain_text("参考答案")
        page.locator("#dialog .close").click()
        route(page,"library")
        page.locator("#math-challenge").click()
        page.locator("#math-challenge-start").click()
        fill(page)
        # Advance only the client clock used by the countdown.
        page.evaluate("() => {window.realNow=Date.now; Date.now=()=>session.deadline+1}")
        expect(page.locator(".practice")).to_contain_text("练习得分")
        page.evaluate("() => {Date.now=window.realNow}")
        flush(page)
        check_full_paper(page,browser,base,snapshots)
        for width,height in [(360,780),(768,1024),(1024,768),(1366,900)]:
            page.set_viewport_size(dict(width=width,height=height))
            for name in ["math","topics","papers","library","daily","mistakes","math-report"]:
                route(page,name)
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (name,width)
                if snapshots and width == 360:
                    page.screenshot(path=snapshots/(name+".png"),full_page=True)
        expect(page.locator("#ma-history")).to_contain_text("已交卷")
        assert not errors, errors
        print("Warm render medians (ms)",page.evaluate("""() => Object.fromEntries(
          ["math","library","math-report"].map(key=>{
            const times=Array.from({length:11},()=>{const t=performance.now();go(key);main.getBoundingClientRect();return performance.now()-t});
            return [key,times.sort((a,b)=>a-b)[5].toFixed(2)];
          }))"""))
        flush(page)
        page.get_by_role("button",name="退出",exact=True).click()
        page.wait_for_selector("form")
        register(page,base,"另一位同学")
        assert page.evaluate("mathLogs().length===0 && mathSessions().length===0 && !pool().some(q=>mathFavorite(q.id)||mathReason(q.id))")
        with closing(lan.connect(database)) as db:
            original = db.execute("SELECT stamp,value FROM progress WHERE owner=? AND name=?",
                                  (owner,"attempt:"+key+":"+ids[0])).fetchone()
            assert tuple(original) == ("2",json.dumps(old))
            assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
            assert not db.execute("PRAGMA foreign_key_check").fetchall()
        print("Math learning, sync, exam and account checks passed",browser.version)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="chrome")
    parser.add_argument("--snapshots", type=Path)
    args = parser.parse_args()
    if args.snapshots:
        args.snapshots.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"fixture.sqlite3"
        lan.initialize(path)
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host=f"127.0.0.1:{server.server_port}"
            server.hosts,server.database={host},path
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                with sync_playwright() as engine:
                    browser = engine.webkit.launch() if args.channel=="webkit" else engine.chromium.launch(channel=args.channel)
                    with closing(browser):
                        check(browser,"http://"+host,path,args.snapshots)
            finally:
                server.shutdown()
                thread.join()
