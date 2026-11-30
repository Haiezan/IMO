"""Complete both turn-based puzzles through the actual game park UI."""
from contextlib import closing
import json
import random
from unittest.mock import patch


def run_puzzles(browser, url, cookie, token, database):
    from playwright.sync_api import expect
    import games
    import lan
    import park_puzzles
    from test_park_puzzles import solve

    ctx = browser.new_context(viewport={"width":390, "height":844}, has_touch=True)
    try:
        ctx.add_cookies([dict(name=cookie, value=token, url=url)])
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("dialog", lambda dialog: dialog.accept())
        page.goto(url)
        page.locator('nav [data-go="games"]:visible').first.click()
        park = page.locator("#park")

        def click(command):
            park.locator(f'[data-park="{command}"]').first.click()
            expect(park).not_to_have_attribute("aria-busy", "true")

        click("open-pairs")
        page.locator("#pair-level").select_option("easy")
        click("start-pairs")
        expect(page.locator(".pair-tile")).to_have_count(8)
        page.locator('[data-park="tile-0"]').press("ArrowRight")
        expect(page.locator('[data-park="tile-1"]')).to_be_focused()
        # The fixture reads its private temporary deck to force a known series
        # of misses and recalls. The browser only receives revealed artwork.
        with closing(lan.connect(database)) as db:
            code = db.execute("SELECT game FROM game_members WHERE owner='benchmark' AND grade=3").fetchone()[0]
            deck = games.load_game(db, code)["deck"]
        indices = [[i for i, card in enumerate(deck) if card == face] for face in dict.fromkeys(deck)]
        a, b, c, d = indices
        click(f"tile-{a[0]}")
        click(f"tile-{b[0]}")
        expect(page.locator(".pair-tile.face-up:enabled")).to_have_count(2)
        page.reload()
        expect(page.locator(".pair-tile.face-up:enabled")).to_have_count(2)
        for index in [a[1], a[0], b[1], b[0], *c, *d]:
            click(f"tile-{index}")
        expect(park).to_contain_text("本难度最少 5 对 · 最长回想连击 2 对")
        click("puzzle-again")
        expect(page.locator(".pair-tile.face-up")).to_have_count(0)
        click("leave")
        click("dismiss")
        click("open-maze")
        page.locator("#maze-contract").select_option("survey")
        with patch.object(games, "maze_board", lambda mode: park_puzzles.maze_board(mode, random.Random(27))):
            click("start-maze")
        board = page.locator(".park-maze")
        tiles = board.evaluate("""el => ({
            walls:[...el.children].flatMap((c,i)=>c.classList.contains("wall")?[i]:[]),
            key:[...el.children].findIndex(c=>c.querySelector('[aria-label="钥匙"]')),
            marker:[...el.children].findIndex(c=>c.querySelector('[aria-label="信标"]'))
        })""")
        route = solve(tiles)
        expect(park).to_contain_text(f"本图最短 {len(route)} 步")
        board.focus()
        board.press("Arrow" + route[0].title())
        expect(park).to_contain_text("已走 1 步")
        click("mode-plan")
        for direction in route[1:3]:
            click("walk-" + direction)
        click("preview")
        expect(park).to_contain_text("已走 1 步")
        page.reload()
        expect(park).to_contain_text("计划 2 步")
        click("undo")
        for direction in route[2:]:
            click("walk-" + direction)
        click("travel")
        expect(park).to_contain_text("达成最短路线")
        expect(park).to_contain_text("本路线最佳效率 100%")
        for w, h in [(390,844),(768,1024),(1366,900)]:
            page.set_viewport_size(dict(width=w, height=h))
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        click("dismiss")
        expect(park).to_contain_text("寻迹最佳效率 100%")
        assert not errors, errors
        print(json.dumps(dict(browser=browser.version, pairs_turns=5, best_recall_chain=2,
                              survey_par=len(route), survey_efficiency=100, page_errors=len(errors))))
    finally:
        ctx.close()
