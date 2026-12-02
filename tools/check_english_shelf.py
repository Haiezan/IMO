"""Verify grade, semester and practice ranges with real logins on a temporary server."""
from contextlib import closing
from datetime import datetime, timezone
import json
from unittest.mock import patch

from check_english_ui import expect, lan, login, main, provision_student
import english_catalog as catalog
import english_engine as engine


def check_shelf(browser, database, base, password, snapshots):
    provision_student(database, "shelf-student", password, 3)
    with closing(lan.connect(database)) as db:
        admin = db.execute("SELECT owner FROM administrators").fetchone()[0]
        uid = db.execute("SELECT id FROM users WHERE name='shelf-student'").fetchone()[0]
    context = browser.new_context(viewport={"width":360,"height":860})
    context.set_default_timeout(8000)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    panel = page.locator("main .eng")

    def publish(book):
        with closing(lan.connect(database)) as db, db:
            catalog.publish(db, book, catalog.draft(db,book)["revision"], admin)

    def withdraw(book):
        with closing(lan.connect(database)) as db, db:
            catalog.withdraw(db, book, catalog.revision(db,book), admin)

    def button(action, value=None):
        suffix = "" if value is None else f'[data-val="{value}"]'
        return panel.locator(f'[data-en="{action}"]{suffix}')

    def current(book):
        expect(button("book",book)).to_have_attribute("aria-pressed","true")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")

    def unit(key):
        return panel.locator(f'input[name=unit][value="{key}"]')

    def plan_units(book):
        with closing(lan.connect(database)) as db:
            items = {x["id"]:u["id"] for u in catalog.load(db,book)["units"] for x in u["items"]}
            plan, = db.execute("SELECT plan FROM english_sessions WHERE owner=? AND book=? "
                               "ORDER BY rowid DESC LIMIT 1", (uid,book)).fetchone()
        return {items[q["item"]] for q in json.loads(plan)}

    # Replace only the engine clock. HTTP sessions still use real system time.
    with patch.object(engine, "time") as clock:
        clock.time.return_value = datetime(2026,1,31,15,59,tzinfo=timezone.utc).timestamp()
        login(page, base+"/english", "shelf-student", password)
        expect(panel).to_contain_text("没有已发布的教材")
        expect(button("books")).to_have_count(0)
        button("report").click()
        expect(panel).to_contain_text("全部教材")
        publish("gz-1a")
        button("home").click()
        expect(panel).to_contain_text("三年级教材尚未发布")
        expect(button("daily")).to_have_count(0)
        expect(panel.locator("[data-go=oral]")).to_be_visible()
        button("books").click()
        expect(panel.locator(".eng-map")).to_have_count(0)
        button("book","gz-1a").click()
        current("gz-1a")
        publish("gz-3a")
        page.reload()
        button("books").click()
        current("gz-1a")
        button("auto").click()
        current("gz-3a")
        expect(panel.locator("[data-other] summary")).to_be_visible()
        expect(button("book","gz-1a")).to_be_hidden()
        # Single selection, then change to multiple units with no stale lesson.
        expect(button("range","single")).to_have_attribute("aria-pressed","true")
        unit("u2").check()
        expect(unit("u1")).not_to_be_checked()
        button("quick").click()
        expect(panel.locator(".eng-session")).to_be_visible()
        assert plan_units("gz-3a")=={"u2"}
        button("home").click()
        button("map").click()
        expect(unit("u2")).to_be_checked()
        panel.locator(".eng-filter summary").click()
        panel.locator("input[name=lesson]").first.check()
        button("select").click()
        button("map").click()
        expect(panel.locator("input[name=lesson]:checked")).to_have_count(1)
        unit("u3").check()
        expect(panel.locator("input[name=lesson]:checked")).to_have_count(0)
        button("range","multi").click()
        button("range","none").click()
        expect(button("quick")).to_be_disabled()
        expect(button("select")).to_be_disabled()
        unit("u1").check()
        unit("u3").check()
        expect(panel.locator("[data-units]")).to_contain_text("2 个单元")
        button("select").click()
        expect(button("resume")).to_contain_text("之前范围")
        button("map").click()
        expect(button("range","multi")).to_have_attribute("aria-pressed","true")
        button("quick").click()
        expect(panel.locator(".eng-session")).to_be_visible()
        assert plan_units("gz-3a")=={"u1","u3"}
        button("home").click()
        button("map").click()
        panel.locator(".eng-filter summary").click()
        panel.locator("input[name=lesson]").first.check()
        button("range","all").click()
        expect(panel.locator(".eng-filter")).to_be_hidden()
        expect(panel.locator("input[name=unit]:not(:checked)")).to_have_count(0)
        if snapshots:
            page.screenshot(path=snapshots/"all-units.png")
        button("select").click()
        expect(button("daily")).to_be_visible()
        expect(panel.locator(".eng-hero")).to_contain_text("整本书")
        button("map").click()
        expect(button("range","all")).to_have_attribute("aria-pressed","true")
        expect(panel.locator("input[name=lesson]:checked")).to_have_count(0)
        unit("u2").uncheck()
        expect(button("range","multi")).to_have_attribute("aria-pressed","true")
        button("range","single").click()
        expect(panel.locator("input[name=unit]:checked")).to_have_count(1)
        expect(unit("u1")).to_be_checked()
        button("range","all").click()
        button("quick").click()
        expect(panel.locator(".eng-session")).to_be_visible()
        assert len(plan_units("gz-3a"))==8

        clock.time.return_value += 60  # Beijing midnight, February 1.
        page.reload()
        button("books").click()
        current("gz-3a")
        expect(panel).to_contain_text("三年级下册尚未发布")
        publish("gz-3b")
        page.reload()
        button("books").click()
        current("gz-3b")
        expect(button("range","single")).to_have_attribute("aria-pressed","true")
        if snapshots:
            page.screenshot(path=snapshots/"shelf.png")
        button("pin").click()
        expect(panel).to_contain_text("已手选教材")
        clock.time.return_value = datetime(2026,8,1,tzinfo=timezone.utc).timestamp()
        page.reload()
        button("books").click()
        current("gz-3b")
        withdraw("gz-3b")
        page.reload()
        expect(panel).to_contain_text("之前选的教材暂时不可用")
        button("auto").click()
        current("gz-3a")

        with closing(lan.connect(database)) as db:
            code, _ = engine.configure(db,uid,3,dict(book="gz-1a",locked=True,units=["u2","u4"]),admin)
            assert code==200
        page.reload()
        button("books").click()
        current("gz-1a")
        expect(button("book")).to_have_count(1)
        expect(button("auto")).to_have_count(0)
        expect(panel.locator("input[name=unit]")).to_have_count(2)
        expect(panel.locator(".eng-pin").first).to_have_text("2")
        expect(panel.locator(".eng-pin").last).to_have_text("4")
        expect(button("range","all")).to_have_text("全部允许的单元")
        button("range","all").click()
        button("quick").click()
        expect(panel.locator(".eng-session")).to_be_visible()
        assert plan_units("gz-1a")=={"u2","u4"}
        withdraw("gz-1a")
        page.reload()
        expect(panel).to_contain_text("家长指定的学习范围暂时不可用")
        expect(button("books")).to_have_count(0)
        expect(button("auto")).to_have_count(0)
        expect(panel.locator("[data-go=oral]")).to_be_visible()
    assert not errors, errors
    context.close()


if __name__=="__main__":
    main(check_shelf)
