"""Exercise parent dictation review using temporary students and local test images."""
from contextlib import closing
import json
import secrets
from unittest.mock import patch

from check_english_ui import expect, lan, login, main, provision_student
import english_catalog as catalog
import english_dictation_ai as ai
import english_engine as engine


def check_review(browser,database,base,password,snapshots):
    provision_student(database,"second-student",password,1)
    with closing(lan.connect(database)) as db, db:
        users = dict(db.execute("SELECT name,id FROM users"))
        admin = db.execute("SELECT owner FROM administrators").fetchone()[0]
        revision = catalog.draft(db,"gz-1a")["revision"]
        catalog.publish(db,"gz-1a",revision,admin)
    first,second = users["english-student"],users["second-student"]

    def call(owner,action,**kw):
        with closing(lan.connect(database)) as db:
            status,result = engine.handle(db,owner,1,dict(action=action,**kw))
        assert status==200,result
        return result

    def submit(owner,key,images):
        current = call(owner,"resume",id=key)
        current = call(owner,"paperMove",id=key,index=current["total"],version=current["paper"]["version"])
        call(owner,"paperSubmit",id=key,version=current["paper"]["version"],ms=36000,photos=images)

    def start(owner,images):
        current = call(owner,"start",requestId=secrets.token_hex(8),mode="dictation",lang="both",
                       paper=True,kinds=["word"],units=["u2"],count=3,shuffle=False)
        assert current["total"]==3
        submit(owner,current["id"],images)
        return current["id"]

    with (closing(browser.new_context(viewport={"width":1366,"height":860}, service_workers="block")) as ctx,
          patch.object(ai,"assess",side_effect=OSError) as assess):
        page=ctx.new_page()
        page.set_default_timeout(8000)
        errors=[]
        page.on("pageerror",lambda err:errors.append(str(err)))
        images=page.evaluate("""() => [1,2,3].map(n=>{
            const canvas = document.createElement("canvas");
            canvas.width=600;canvas.height=400;
            const ctx=canvas.getContext("2d");
            ctx.fillStyle="white";ctx.fillRect(0,0,600,400);
            ctx.fillStyle="black";ctx.font="32px serif";ctx.fillText("Sheet "+n,40,50);
            return canvas.toDataURL("image/jpeg");
        })""")
        key=start(first,images[:1])
        other=start(second,images[:1])
        with closing(lan.connect(database)) as db:
            plan=json.loads(db.execute("SELECT plan FROM english_sessions WHERE id=?",(key,)).fetchone()[0])
        expected=[q["expected"] for q in plan]
        login(page,base+"/admin#english?tab=papers","admin",password)
        cards=page.locator(".en-paper-list a")
        sheet=page.locator(".en-sheet")
        items=sheet.locator(".en-mark")
        check=sheet.get_by_label("我已对照照片核对每一题")

        def button(name):
            return sheet.get_by_role("button",name=name,exact=True)

        def decision(i,correct):
            return items.nth(i).get_by_label("正确" if correct else "需订正")

        finish=button("确认批改并计分")
        expect(cards).to_have_count(2)
        page.locator("select[name=owner]").select_option(first)
        expect(cards).to_have_count(1)
        expect(cards).to_contain_text("english-student")
        cards.click()
        expect(items).to_have_count(3)
        expect(finish).to_be_disabled()
        sheet.locator("[name=note]").fill("请拍清楚第二行")
        page.once("dialog",lambda dialog:dialog.accept())
        button("退回重拍").click()
        expect(sheet).to_contain_text("等待学生重新提交")
        expect(sheet.locator("img")).to_have_count(0)
        assert call(first,"resume",id=key)["paper"]["note"]=="请拍清楚第二行"
        submit(first,key,images[1:])
        page.reload()
        expect(items).to_have_count(3)
        button("请 AI 识别").click()
        expect(sheet).to_contain_text("家庭 AI 暂时无法识别")
        items.nth(2).locator("input[type=text]").fill("manual transcription")
        assess.side_effect=None
        assess.return_value=[
            dict(index=0,heard=expected[0],correct=True),
            dict(index=1,heard="incorrect",correct=False),
            dict(index=2,heard="unclear",correct=None)
        ]
        button("请 AI 识别").click()
        expect(items.nth(2)).to_contain_text("不确定，请手动判断")
        expect(items.nth(2).locator("input[type=text]")).to_have_value("manual transcription")
        expect(decision(0,True)).to_be_checked()
        expect(decision(1,False)).to_be_checked()
        expect(items.nth(2).locator("input:checked")).to_have_count(0)
        button("跳到未判断的题目").click()
        expect(decision(2,True)).to_be_focused()
        expect(decision(2,True)).not_to_be_checked()
        expect(check).to_be_disabled()
        items.nth(1).locator("input[type=text]").fill(expected[1])
        expect(decision(1,False)).not_to_be_checked()
        decision(1,True).check()
        decision(2,False).check()
        expect(sheet.get_by_role("status")).to_contain_text("请先查看全部照片")
        sheet.locator("select[name=photo]").select_option("1")
        button("放大").click()
        assert sheet.locator(".en-paper-image").evaluate("el=>el.scrollWidth>el.clientWidth")
        button("还原").click()

        for width in (1366,768,390,320):
            page.set_viewport_size({"width":width,"height":860})
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),width
            if snapshots:
                items.first.screenshot(path=snapshots/f"paper-review-{width}.png")
        button("看照片").last.click()
        expect(page.locator("#drawer img")).to_be_visible()
        expect(page.locator("#drawer select[name=photo]")).to_have_value("1")
        page.keyboard.press("Escape")
        expect(page.locator("#drawer img")).to_have_count(0)
        expect(finish).to_be_disabled()
        check.check()
        finish.click()
        expect(sheet).to_contain_text("答对 2 / 3 题")
        expect(sheet.locator("img")).to_have_count(0)
        with closing(lan.connect(database)) as db:
            assert db.execute("SELECT count(*),sum(correct),sum(points) FROM english_answers WHERE session=?",
                              (key,)).fetchone()==(3,2,2)
            assert list(db.execute("SELECT session FROM english_paper_photos"))==[(other,)]
            assert engine.handle(db,second,1,dict(action="resume",id=key))[0]!=200
            assert call(second,"resume",id=other)["paper"]["status"]=="pending"
            with db:
                catalog.withdraw(db,"gz-1a",revision,admin)
        page.get_by_role("link",name="← 听写列表").click()
        page.locator("select[name=owner]").select_option(second)
        expect(cards).to_contain_text("second-student")
        cards.click()
        expect(finish).to_have_count(0)
        page.once("dialog",lambda dialog:dialog.accept())
        button("作废并清理照片").click()
        expect(page.locator("main")).to_contain_text("还没有提交")
        page.goto(base+"/admin#english?tab=activity&days=7")
        page.locator("main").get_by_role("button",name="查看",exact=True).click()
        expect(page.locator("#drawer")).to_contain_text("纸笔听写 · 听中英文 · 家长批改")
        expect(page.locator("#drawer")).to_contain_text("manual transcription")
        assert not errors,errors


if __name__ == "__main__":
    main(check_review)
