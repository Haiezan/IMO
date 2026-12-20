"""Check daily progress, route handoff and a short review with a disposable server."""
import argparse
import json
import secrets
import sys
import tempfile
import time
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from threading import Thread

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import expect, sync_playwright

import chinese_catalog
import chinese_learning
import english_catalog
import english_memory
import growth_journey
import lan
from check_navigation import QuietHandler
from homework import today


def seed(path, password):
    lan.provision_admin(path, password)
    with closing(lan.connect(path)) as db, db:
        parent, = db.execute("SELECT owner FROM administrators").fetchone()
        owner = lan.insert_student(db, "plan-student", password, 1)
        book = json.loads(chinese_catalog.SAMPLE.read_text("utf-8"))
        key = book["id"]
        draft = chinese_catalog.admin_action(db, parent, dict(
            action="import", book=book, bookId=key, original=True, version=0))
        chinese_catalog.admin_action(db, parent, dict(action="publish", bookId=key, **draft))
        chinese_learning.configure(db, owner, dict(count=8, minutes=2, book=key, units=[], goal="综合"))
        q = next(q for l in chinese_catalog.lesson_list(book) for q in l["questions"])
        db.execute("INSERT INTO chinese_mastery VALUES(?,?,?,?,0,1,0,0,?,?)",
                   (owner, key, q["skill"], q["kind"], today(), today()))
        english_catalog.publish(db, "gz-1a", english_catalog.draft(db, "gz-1a")["revision"], parent)
        unit = english_catalog.load(db, "gz-1a")["units"][0]
        for word in (w for w in unit["items"] if w["kind"] == "word"):
            state = {}
            english_memory.update(state, now=int(time.time())-500, kind="word", mode="en_zh",
                                  correct=False, answer="wrong", hint=False, ms=1000)
            db.execute("INSERT INTO english_concepts(owner,book,item,state) VALUES(?,?,?,?)",
                       (owner, "gz-1a", word["id"], json.dumps(state)))
        yesterday = (date.fromisoformat(today()) - timedelta(days=1)).isoformat()
        for qid in [k for k, q in growth_journey.math_bank().items() if q["grade"] == 1][:4]:
            key = "daily-1-" + yesterday
            entry = dict(key=key, id=qid, grade=1, day=yesterday, tryNo=1, ok=False, input="x")
            db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                       (owner, "attempt:"+key+":"+qid, yesterday, json.dumps(entry)))
        for subject in ("math", "chinese", "english"):
            db.execute("""INSERT INTO family_tasks(owner,title,condition,category,difficulty,minutes,
                points,review,startDay,repeat) VALUES(?,'练习','完成学习',?,1,5,2,1,?,'daily')""",
                       (owner, subject, today()))


def check(context, base, password, path):
    assert context.request.post(base+"/api/login", headers={"Origin": base},
                                data={"name": "plan-student", "password": password}).ok
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(base+"/#overview")
    plan = page.locator("[data-study-plan]")
    plan.locator("summary").click()
    expect(plan.locator(".study-goals button")).to_have_count(4)
    expect(plan.locator("[data-study-go=chinese]")).to_contain_text("0 / 4")
    for width in (360, 390, 768, 1280):
        page.set_viewport_size({"width":width, "height":800})
        assert plan.evaluate("p=>p.scrollWidth<=p.clientWidth")
        if width in (360, 390):
            plan.locator("[data-study-batch]").first.evaluate("b=>b.scrollIntoView({block:'center'})")
            assert plan.locator("[data-study-batch]").first.evaluate("""b=>b.getBoundingClientRect().bottom
                                      <=document.querySelector('#mobile-nav').getBoundingClientRect().top""")
    coach = page.locator("[data-daily-coach]")
    coach.locator("summary").click()
    page.evaluate("render()")
    expect(coach.locator("button")).to_be_visible()
    coach.locator("summary").click()
    expect(plan.locator("[data-study-time]")).to_be_visible()
    plan.locator("[data-study-time]").select_option("5")
    expect(plan.locator("[data-study-batch]")).to_have_count(3)
    plan.locator("[data-study-batch=math]").click()
    expect(page.locator("#answerform")).to_be_visible()
    page.goto(base+"/#overview")
    plan.locator("summary").click()
    plan.locator("[data-study-batch=english]").click()
    expect(page.locator(".eng-focus")).to_be_visible()
    page.goto(base+"/#overview")
    plan.locator("summary").click()
    plan.locator("[data-study-batch=chinese]").click()
    expect(page.locator("[data-zh=dueSkills]")).to_be_visible()
    page.goto(base+"/#tasks")
    for subject in ("chinese", "math", "english"):
        expect(page.locator(f".atlas-task [data-go={subject}]")).to_be_visible()
    page.goto(base+"/#profile")
    page.get_by_role("button", name="个人设置", exact=True).click()
    page.get_by_label("首页首选练习").select_option("chinese")
    page.get_by_role("button", name="保存偏好").click()
    expect(page.locator("#profile-notice")).to_have_text("学习偏好已保存")
    page.goto(base+"/#overview")
    expect(page.locator(".run-direct button")).to_have_attribute("data-go", "chinese")
    page.locator(".run-direct button").click()
    expect(page.locator("[data-zh=daily]").first).to_be_visible()
    # No sync writes are needed to make an English word due. An in-place refresh
    # must preserve any coach panel that the child has already opened.
    with closing(lan.connect(path)) as db, db:
        db.execute("UPDATE english_concepts SET state=json_set(state,'$.due',?)", (int(time.time())+5,))
    page.goto(base+"/#overview")
    plan.locator("summary").click()
    expect(plan.locator("[data-study-batch=math]")).to_be_visible()
    expect(plan.locator("[data-study-batch=english]")).to_have_count(0)
    coach.locator("summary").click()
    expect(plan.locator("[data-study-batch=english]")).to_be_visible(timeout=12000)
    expect(coach.locator("button")).to_be_visible()
    assert not errors, errors


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--channel", default="chrome")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        path, password = Path(folder)/"test.db", secrets.token_urlsafe(18)
        seed(path, password)
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host = f"127.0.0.1:{server.server_port}"
            server.hosts, server.database = {host}, path
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with sync_playwright() as engine:
                    browser = (engine.webkit.launch() if args.channel=="webkit" else
                               engine.chromium.launch(channel=args.channel))
                    with closing(browser), browser.new_context() as context:
                        check(context, "http://"+host, password, path)
                        print("Daily plan and cross-subject reviews passed", browser.version)
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    main()
