"""Exercise every textbook mode and game on a disposable household server."""
from contextlib import closing
import json

from check_english_ui import main, login, expect, lan
import english_catalog as catalog
import english_questions as questions


def check_modes(browser, database, base, password, snapshots):
    with closing(lan.connect(database)) as db, db:
        admin = db.execute("SELECT owner FROM administrators").fetchone()[0]
        revision = catalog.draft(db, "gz-1a")["revision"]
        catalog.publish(db, "gz-1a", revision, admin)

    context = browser.new_context(viewport={"width":360,"height":860}, reduced_motion="reduce",
                                  color_scheme="dark", service_workers="block")
    context.set_default_timeout(8000)
    errors = []
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("if (window.speechSynthesis) speechSynthesis.getVoices=()=>[]")
    page.route("**/api/english/speech", lambda route: route.fulfill(status=503, json={"error":"offline"}))
    login(page, base+"/english", "english-student", password)

    def button(action, value=None):
        suffix = "" if value is None else f'[data-val="{value}"]'
        return page.locator(f'[data-en="{action}"]{suffix}')

    button("books").click()
    button("range","all").click()
    button("select").click()
    plans = [("mode",mode) for mode in ["mixed",*questions.MODES]]
    plans += [("game",game) for game in questions.GAMES]
    plans += [("stage",mode) for mode in ("en_zh","sort","spell")]
    for action, name in plans:
        print(action, name, flush=True)
        button("config","").last.click()
        page.locator("main summary").first.click()
        page.locator("[name=amount]").fill("1")
        page.locator("[name=shuffle]").uncheck()
        if action=="stage":
            button("game","challenge").click()
        button(action,name).click()
        if action=="game" and name=="challenge":
            button("stage","mixed").click()
        if action=="mode":
            button("begin").click()
        expect(page.locator(".eng-session")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), name
        if snapshots:
            page.screenshot(path=snapshots/f"{action}-{name}.png")
        with closing(lan.connect(database)) as db:
            session, plan = db.execute("SELECT id,plan FROM english_sessions ORDER BY rowid DESC LIMIT 1").fetchone()
        q, = json.loads(plan)
        mode = q["mode"]
        if action in ("mode","stage") and name!="mixed":
            assert mode==name
        if mode in ("listen","dictation"):
            expect(page.locator(".eng-note")).to_contain_text("暂时无法播放")
        if mode=="sort":
            pile = page.locator("[data-zone=pile]")
            target = page.locator("[data-zone=build]")
            parts = list(q["expected"]) if not q["separator"] else q["expected"].split()
            for i, part in enumerate(parts):
                piece = pile.get_by_role("button", name=part.strip() or "␣", exact=True).first
                if i==0:
                    piece.drag_to(target)
                else:
                    piece.click()
                expect(target.locator("button")).to_have_count(i+1)
            button("assemble").click()
        elif mode in questions.SELF:
            if mode=="card":
                page.keyboard.press("ArrowRight")
                expect(page.locator("[data-back]")).to_be_visible()
                page.keyboard.press("3")
            else:
                button("answer","good").click()
        elif q["options"]:
            choice = page.locator(".eng-choices").get_by_role("button",name=q["expected"],exact=True)
            if action=="game" and name in ("pair","link"):
                button("anchor").drag_to(choice)
                expect(page.locator(".eng-hit")).to_be_visible()
                tile = page.locator(".eng-hit b").first
                assert tile.evaluate("el=>getComputedStyle(el).animationName")=="none"
            elif mode=="pair":
                choice.focus()
                assert page.locator(".eng-pairs path").get_attribute("d")
                choice.press("Enter")
            else:
                choice.click()
        else:
            page.locator("[name=english]").fill(q["expected"])
            page.locator(".eng form button").click()
        expect(page.locator(".eng-feedback")).to_contain_text("记录" if mode in questions.SELF else "答对")
        button("next").click()
        expect(page.locator(".eng-results")).to_be_visible()
        with closing(lan.connect(database)) as db:
            answer, = db.execute("SELECT game,mode,correct,skipped FROM english_answers WHERE session=?",
                                 (session,)).fetchall()
        game = "challenge" if action=="stage" else name if action=="game" else ""
        assert answer==(game,mode,None if mode in questions.SELF else 1,0)
        button("home").last.click()
    assert not errors, errors
    context.close()


if __name__=="__main__":
    main(check_modes)
