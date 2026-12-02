"""Check parent English settings on a disposable server. No online speech calls."""
from contextlib import closing
import os
from unittest.mock import patch

from check_english_ui import expect, lan, login, main, provision_student
import english_catalog as catalog
import english_engine as engine


def check_parent(browser, database, base, password, snapshots):
    provision_student(database, "second-student", password, 3)
    with closing(lan.connect(database)) as db:
        ids = dict(db.execute("SELECT name,id FROM users"))
        admin = db.execute("SELECT owner FROM administrators").fetchone()[0]
    first, second = ids["english-student"], ids["second-student"]

    def student(owner=first):
        with closing(lan.connect(database)) as db:
            return engine.home(engine.Context(db, owner, 1 if owner == first else 3))

    with closing(browser.new_context(viewport={"width":390,"height":860}, service_workers="block")) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.set_default_timeout(8000)
        login(page, base+"/admin#english?tab=student&owner="+first, "admin", password)
        form = page.locator(".en-admin form")
        voice = form.get_by_label("允许这位学生使用在线教材音色")
        book = form.locator("select[name=book]")
        lock = form.get_by_label("限定教材和单元范围")
        status = form.get_by_role("status")

        def button(name):
            return form.get_by_role("button",name=name,exact=True)

        def unit(i):
            return form.locator(f"input[name=unit][value=u{i}]")

        def save(online=None):
            with page.expect_request(lambda r:r.url.endswith("/api/admin/english")
                                     and r.post_data_json.get("action") == "configure") as req:
                button("保存目标").click()
            settings = req.value.post_data_json["settings"]
            if online is None:
                assert "onlineVoice" not in settings
            else:
                assert settings["onlineVoice"] is online
            expect(status).to_contain_text("已保存")

        # Online voices are enabled by default. A parent can opt out for one child.
        expect(form).to_contain_text("暂无已发布的同年级教材")
        expect(form).to_contain_text("默认使用在线音色")
        expect(form).to_contain_text("不含学生录音和练习记录")
        expect(voice).to_be_checked()
        voice.uncheck()
        save(online=False)
        expect(voice).not_to_be_checked()
        assert not student()["settings"]["onlineVoice"]
        assert student(second)["settings"]["onlineVoice"]
        # Editing an unrelated target cannot change the saved opt-out.
        form.locator("input[name=minutes]").fill("10")
        save()
        expect(voice).not_to_be_checked()
        voice.check()
        save(online=True)
        expect(voice).to_be_checked()
        assert student()["settings"]["onlineVoice"]

        with closing(lan.connect(database)) as db, db:
            for key in ("gz-1a","gz-3a"):
                catalog.publish(db, key, catalog.draft(db,key)["revision"], admin)
        page.reload()
        expect(book).to_have_value("")
        button("单个单元").click()
        unit(3).check()
        save()
        assert student()["match"]["source"] == "auto"
        assert student()["units"] == ["u3"]
        button("多个单元").click()
        unit(3).uncheck()
        button("保存目标").click()
        expect(status).to_contain_text("请至少选择一个单元")
        assert student()["units"] == ["u3"]
        unit(2).check()
        unit(4).check()
        save()
        expect(button("多个单元")).to_have_attribute("aria-pressed","true")
        assert student()["units"] == ["u2","u4"]

        for width in (1366,768,390,320):
            page.set_viewport_size({"width":width,"height":860})
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), width
            if snapshots:
                form.locator("fieldset").first.screenshot(path=snapshots/f"parent-units-{width}.png")
        lock.check()
        expect(book).to_have_value("gz-1a")
        save()
        assert student()["match"]["source"] == "locked"
        assert [u["id"] for u in student()["book"]["units"]] == ["u2","u4"]
        button("整本教材").click()
        save()
        assert len(student()["units"]) == 6
        expect(button("整本教材")).to_have_attribute("aria-pressed","true")

        # A failed catalog request cannot silently save another book's range.
        context.set_offline(True)
        book.select_option("gz-3a")
        expect(form).to_contain_text("单元载入失败")
        context.set_offline(False)
        button("保存目标").click()
        expect(status).to_contain_text("请等单元载入")
        button("重试").click()
        button("单个单元").click()
        unit(8).check()
        save()
        assert student()["book"]["id"] == "gz-3a"
        assert student()["units"] == ["u8"]

        # Withdrawn, locked books remain locked when the parent revokes consent.
        with closing(lan.connect(database)) as db, db:
            catalog.withdraw(db, "gz-3a", catalog.revision(db,"gz-3a"), admin)
        page.reload()
        expect(book).to_have_value("!keep")
        voice.uncheck()
        save(online=False)
        assert not student()["settings"]["onlineVoice"]
        assert student()["settings"]["locked"]
        book.select_option("")
        button("整本教材").click()
        save()
        assert student()["match"]["source"] == "auto"
        assert student()["book"]["id"] == "gz-1a"
        assert len(student()["units"]) == 6
        # Other installations retain the opt-in wording and behavior.
        with patch.dict(os.environ, {"MATHATLAS_ENGLISH_ONLINE_VOICE":"0"}):
            page.locator("select[name=owner]").select_option(second)
            expect(form).to_contain_text("默认关闭在线教材朗读")
            expect(voice).not_to_be_checked()
            voice.check()
            save(online=True)
            assert student(second)["settings"]["onlineVoice"]
            assert not student()["settings"]["onlineVoice"]
        assert not errors,errors


if __name__ == "__main__":
    os.environ["MATHATLAS_ENGLISH_ONLINE_VOICE"] = "1"
    main(check_parent)
