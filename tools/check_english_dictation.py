"""Verify keyboard groups and a single continuous paper on a temporary family site."""
from contextlib import closing
import json
import sys
from unittest.mock import patch

from check_english_ui import expect, lan, login, main
from check_english_paper import picture, stub_speech
import english_catalog as catalog
import english_dictation_ai as ai


def check_dictation(browser, database, base, password, snapshots):
    with closing(lan.connect(database)) as db, db:
        admin = db.execute("SELECT owner FROM administrators").fetchone()[0]
        draft = catalog.draft(db, "gz-1a")
        catalog.publish(db, "gz-1a", draft["revision"], admin)
    units = draft["book"]["units"]
    items = [x for u in units for x in u["items"] if x["kind"] != "text"]
    context = browser.new_context(viewport={"width":360,"height":850}, service_workers="block")
    context.set_default_timeout(9000)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e:errors.append(str(e)))
    stub_speech(page)
    if sys.platform=="win32" and browser.browser_type.name=="webkit":
        # Playwright's Windows WebKit rejects even a silent WAV with MEDIA_ERR_SRC_NOT_SUPPORTED.
        # Exercise the timer and session transitions here. Chromium plays the actual WAVs.
        page.add_init_script("""window.Audio=class {
            pause(){clearTimeout(this.timer);}
            play(){
                this.pause();
                this.timer=setTimeout(()=>this.onended?.(),120);
                return Promise.resolve();
            }
        }""")
    login(page, base+"/english", "english-student", password)
    panel = page.locator(".eng")

    def button(action, value=None):
        suffix = "" if value is None else f'[data-val="{value}"]'
        return panel.locator(f'[data-en="{action}"]{suffix}')

    def plan(action="dictBegin"):
        with page.expect_response(lambda r:r.url.endswith("/api/english") and
                                  r.request.post_data_json["action"]=="start") as response:
            button(action).click()
        session = response.value.json()
        assert response.value.ok, session
        expect(panel.locator(".eng-session .eng-top b")).to_have_text(f"1 / {session['total']}")
        expect(panel).not_to_have_attribute("aria-busy","true")
        with closing(lan.connect(database)) as db:
            rows = db.execute("SELECT plan FROM english_sessions WHERE id=?", (session["id"],))
            questions = json.loads(rows.fetchone()[0])
        assert all(q["mode"]=="dictation" for q in questions)
        return [q["item"] for q in questions]

    button("dictation").click()
    master = panel.locator("[name=dictKindsAll]")
    all_items = panel.locator("[name=dictAll]")
    count = panel.locator("[name=dictCount]")
    choices = panel.locator("[name=dictItem]")
    expect(count).to_have_value("10")
    master.uncheck()
    expect(button("dictBegin")).to_be_disabled()
    panel.locator("[name=dictKind][value=word]").check()
    expect(choices).to_have_count(3)
    master.check()
    panel.locator(".eng-pick summary").click()
    button("pickNone").click()
    expect(button("dictBegin")).to_be_disabled()
    search = panel.locator("[data-find]")
    search.fill("MORNING")
    expect(choices).to_have_count(2)
    button("pickAll").click()
    search.fill("嗨")
    choices.first.check()
    search.fill("")
    expect(panel.locator("[name=dictItem]:checked")).to_have_count(3)
    expect(all_items).to_be_checked()
    expect(count).to_be_disabled()
    all_items.uncheck()
    count.fill("0")
    expect(button("dictBegin")).to_be_disabled()
    count.fill("2")
    expect(panel.locator("[data-total]")).to_contain_text("本次听写 2 题")
    all_items.check()
    for width in (360, 1280):
        page.set_viewport_size({"width":width,"height":900})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        if snapshots:
            panel.screenshot(path=snapshots/f"picker-{width}.png")
    panel.locator("[name=dictShuffle]").uncheck()
    panel.locator("[name=lang][value=both]").check()
    assert plan()==[x["id"] for x in items[:4] if x["en"]!="name"]
    button("home").click()
    button("dictation").click()
    button("map").click()
    panel.locator(".eng-filter summary").click()
    panel.locator('[name=lesson][value="Story Time"]').check()
    button("configure").click()
    expect(choices).to_have_count(5)
    assert plan()==[x["id"] for x in items[:10] if x["lesson"]=="Story Time"]
    button("home").click()
    button("dictation").click()
    button("map").click()
    button("range","all").click()
    button("configure").click()
    expect(choices).to_have_count(len(items))
    panel.locator("[name=dictShuffle]").check()
    expect(panel.locator("[data-group] option")).to_have_count(2)
    first = plan()
    assert len(first)==50
    for index in range(50):
        expect(panel.locator(".eng-top b")).to_have_text(f"{index+1} / 50")
        with page.expect_response(lambda r:r.url.endswith("/api/english") and
                                  r.request.post_data_json["action"]=="answer") as response:
            # Use keyboard navigation while the playback label updates.
            button("answer","__skip__").press("Enter")
        assert response.value.ok, response.value.json()
    second = plan("dictNext")
    assert sorted(first+second)==sorted(x["id"] for x in items)
    button("home").click()
    button("dictation").click()
    panel.locator("[name=write][value=paper]").check()
    expect(panel.locator("[data-group]")).to_be_hidden()
    expect(panel.locator("[data-total]")).to_contain_text("整卷 90 题")
    page.set_viewport_size({"width":360,"height":850})
    if snapshots:
        panel.screenshot(path=snapshots/"paper-all.png")
    paper = plan()
    assert sorted(paper)==sorted(x["id"] for x in items)
    for n in range(1,20):
        button("move",n).press("Enter")
    expect(panel.locator(".eng-session h2")).to_have_text("第 20 题")
    panel.locator("[data-gap]").select_option("10")
    button("continuous").click()
    expect(panel.locator(".eng-session h2")).to_have_text("第 21 题",timeout=22000)
    expect(button("continuous")).to_have_attribute("aria-pressed","true")
    button("continuous").click()
    page.reload()
    button("resume").first.click()
    expect(panel.locator(".eng-top b")).to_have_text("21 / 90")
    button("move",90).click()
    button("move",89).click()
    expect(panel.locator(".eng-session h2")).to_have_text("第 90 题")
    button("move",90).click()
    page.evaluate("window.showOpenFilePicker=undefined")
    with page.expect_file_chooser() as chooser:
        panel.get_by_role("button", name="从相册选择", exact=True).click()
    chooser.value.set_files([picture(f"{n}.png",f"{n}. test") for n in (1,21,41,61,81)])
    expect(panel.locator(".eng-photos img")).to_have_count(5)
    with patch.object(ai,"read_page",return_value=[]) as read:
        button("submitPaper","ai").click()
        expect(panel).to_contain_text("待家长确认 · 90 题")
        expect(panel.locator(".eng-chip")).to_have_count(90)
        expect(panel.locator(".eng-chip").last).to_contain_text("第 90 题")
        expect(button("dictNext")).to_have_count(0)
        assert read.call_count==5
    with closing(lan.connect(database)) as db:
        assert db.execute("SELECT status,tries FROM english_papers").fetchall()==[("pending",1)]
        assert db.execute("SELECT count(*) FROM english_paper_photos").fetchone()==(5,)
    assert not errors, errors
    context.close()


if __name__=="__main__":
    main(check_dictation)
