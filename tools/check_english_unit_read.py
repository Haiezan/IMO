"""Check ordered multi-text playback with deterministic audio on a disposable family server."""
from contextlib import closing
from copy import deepcopy

from check_english_ui import expect, lan, login, main


def check(browser, database, base, password, snapshots):
    catalog = lan.english_api.catalog
    with closing(lan.connect(database)) as db, db:
        draft = catalog.draft(db, "gz-1a")
        book = draft["book"]
        unit = book["units"][0]
        original = next(i for i in unit["items"] if i["kind"] == "text")
        second = deepcopy(original)
        second.update(id="test-reading", en="Second reading", page=original["page"]+1,
                      lines=[{"en":"Janet: Hello."}, {"en":"Ben: Hi."},
                             {"en":"Welcome back.", "speaker":"Janet"}, {"en":"The end."}])
        unit["items"].insert(0, second)
        revision = catalog.save(db, book, draft["revision"])
        catalog.publish(db, book["id"], revision, "preview")
    page = browser.new_page(service_workers="block")
    def fake_audio(route):
        response = route.fetch()
        route.fulfill(content_type="application/javascript; charset=utf-8", body=response.text()+"""
const realCreate=englishMedia.create;
englishMedia.create=(...args)=>{
  const media=realCreate(...args);
  media.play=async item=>{
    (window.spoken??=[]).push(item.spoken || item.en);
    (window.roles??=[]).push(item.speaker || null);
    return await new Promise(resolve=>window.finishSentence=()=>resolve(true));
  };
  return media;
};
""")
    page.route("**/english-media.js*", fake_audio)
    login(page, base+"/english", "english-student", password)
    page.locator('[data-en="books"]').click()
    page.locator('[data-en="unitRead"]').first.click()
    expect(page.locator("[data-roles]")).to_be_checked()
    expected = [line["en"] for line in original["lines"]] + ["Hello.", "Hi.", "Welcome back.", "The end."]
    page.wait_for_function("window.spoken?.length===1")
    page.locator('[data-en="pause"]').click()
    page.evaluate("finishSentence()")
    page.locator('[data-en="readAll"]').click()
    for n, line in enumerate(expected, 2):
        page.wait_for_function("n=>window.spoken.length===n", arg=n)
        assert page.evaluate("window.spoken.at(-1)") == line
        page.evaluate("finishSentence()")
    expect(page.locator('[data-en="readAll"]')).to_contain_text("从头播放")
    assert page.evaluate("roles.slice(-4)") == ["Janet","Ben","Janet",None]
    page.locator("[data-roles]").uncheck()
    page.locator('[data-en="readOne"]').nth(len(original["lines"])).click()
    page.wait_for_function("window.roles.at(-1)===null && window.spoken.at(-1)==='Hello.'")
    page.evaluate("finishSentence()")
    assert page.locator(".eng-lines b").all_text_contents() == [original["en"],second["en"]]
    with closing(lan.connect(database)) as db:
        assert db.execute("SELECT count(*) FROM english_answers").fetchone()[0] == 0
    page.close()


if __name__ == "__main__":
    main(check)
