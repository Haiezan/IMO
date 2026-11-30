"""Exercise building signs, concurrent edits and rooftop clues on a temporary host."""
from threading import Event
from unittest.mock import patch

from check_skyline_district import open_city, skyline_receipt


def run_names(browser, url, cookie, token, database, image_path):
    import skyline_names
    from playwright.sync_api import expect
    from test_skyline_district import Builder, simulated_crane

    builder = Builder(database, "benchmark")
    with simulated_crane():
        builder.build(0)
        builder.buy(0)
        builder.build(0, lot=1)
    entered, release = Event(), Event()
    def model(_):
        entered.set()
        release.wait(15)
        return dict(source="ai", name="拖鞋请假办公室")

    ctx = browser.new_context(viewport=dict(width=420, height=880), reduced_motion="reduce")
    try:
        ctx.add_cookies([dict(name=cookie, value=token, url=url)])
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        root = open_city(page, url)
        click = lambda cmd: root.locator('[data-sky="'+cmd+'"]').first.click()
        with patch.object(skyline_names,"suggest",side_effect=model):
            click("plot-0")
            expect(root.locator(".sky-plaque")).to_contain_text("AI 正在想楼名")
            assert entered.wait(3)
            click("edit-name")
            root.locator("[data-name-input]").fill("橘猫赖床事务所")
            with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("op")=="skyName"):
                saved=skyline_receipt(page,"skyRename",lambda:root.get_by_text("保存楼名",exact=True).click())
                assert saved["identity"]["source"]=="custom"
                release.set()
            expect(root.locator(".sky-plaque>strong")).to_have_text("橘猫赖床事务所")
            click("lot-1")
            expect(root.locator(".sky-plaque>strong")).to_have_text("拖鞋请假办公室")
            sign = root.locator('[data-map-id="lot-1"]')
            expect(sign).to_have_text("拖鞋请假…")
            expect(sign).to_have_attribute("aria-label", "拖鞋请假办公室 · 河畔住宅 · 1 号地")
        page.reload()
        click("plot-0")
        expect(root.locator(".sky-plaque>strong")).to_have_text("橘猫赖床事务所")
        root.locator(".sky-rooftop summary").click()
        expect(root.locator(".sky-rooftop")).to_contain_text("猫咪验楼员")
        if image_path:
            root.locator("#sky-selection").screenshot(path=str(image_path))
        click("edit-name")
        root.locator("[data-name-input]").fill("取消这次改名")
        click("cancel-name")
        expect(root.locator(".sky-plaque>strong")).to_have_text("橘猫赖床事务所")
        assert not errors, errors
        print(browser.version, "Verified two parcels, custom name during AI, rooftop clue, reload and cancellation")
    finally:
        release.set()
        ctx.close()
