"""Exercise the two-mode client against the actual pre-split host and its saved crane."""
from contextlib import closing
from itertools import count
import json
from pathlib import Path
import subprocess
import time
from types import ModuleType
from unittest.mock import patch

from check_skyline_district import open_skyline, place_floor, skyline_receipt


def historical_host():
    # This committed host has a single run and does not return a mode field.
    # Use its actual serializer and rules so a change to the new server cannot
    # silently update the historical input and invalidate the regression.
    root=Path(__file__).resolve().parents[1]
    revision="35ce777063d8e3013981d91919febeb2a9c04ad6"
    source=subprocess.check_output(["git","show",revision+":skyline.py"],cwd=root)
    host=ModuleType("legacy_skyline")
    host.__file__=str(root/"skyline.py")
    exec(compile(source,revision+":skyline.py","exec"),host.__dict__)
    return host


def old_crane(database, old):
    from test_skyline_district import Builder
    import lan
    import skyline
    builder=Builder(database,"benchmark")
    city=old.new_city()
    city["tutorialComplete"]=True
    with closing(lan.connect(database)) as db,db:
        db.execute("INSERT INTO skyline_cities VALUES(?,?,?)",("benchmark",3,json.dumps(city)))
    with patch.object(skyline,"command",old.command),patch.object(old,"time",wraps=time) as clock,patch.object(old.secrets,"randbelow",return_value=17):
        clock.time.side_effect=count(int(time.time()),8).__next__
        # A delivered residence opens the office. Calculate the release ticks
        # with the historical physics too, independently of today's client.
        for site,levels in ((0,10),(3,2)):
            run=builder.call("skyStart",site=site,fee=0)["city"]["run"]
            for _ in range(levels):
                if run["offer"]:
                    run=builder.call("skySupply",id=run["id"],version=run["version"],kind=None)["city"]["run"]
                low,high=old.safe_landing_range(run["floors"])
                tick=next(t for t in range(360) if low<=(offset:=old.simulate(run,t)[0])<=high and old.grade_offset(offset)=="PERFECT")
                run=builder.call("skyDrop",id=run["id"],version=run["version"],ticks=tick)["city"]["run"]
    return run


def run_compat(browser,url,cookie,token,database):
    import skyline
    from test_skyline_district import Builder
    from playwright.sync_api import expect
    old=historical_host()
    tower=old_crane(database,old)
    ctx=browser.new_context(viewport=dict(width=390,height=844),has_touch=True,reduced_motion="reduce")
    try:
        ctx.add_cookies([dict(name=cookie,value=token,url=url)])
        page=ctx.new_page()
        commands=[]
        errors=[]
        def observe(request):
            if request.url.endswith("/api/game"):
                data=request.post_data_json or {}
                if data.get("op","").startswith("sky"): commands.append(data)
        page.on("request",observe)
        page.on("pageerror",lambda e:errors.append(str(e)))
        root=open_skyline(page,url)
        button=lambda key:root.locator(f'button[data-sky="{key}"]:visible').first
        panel=root.locator(".sky-map-panel")
        def action(key,op):
            return skyline_receipt(page,op,button(key).click)
        def view(name):
            expect(root).to_have_attribute("data-sky-view",name)
        def mutations():
            return [r for r in commands if r["op"] not in ("skyStatus", "skyDistrict")]
        def crane_changes():
            # A compatible host still receives its regular foreground clock
            # receipt while the player reads a parcel. It never resumes a job.
            return [r for r in mutations() if r["op"]!="skyClock"]
        def guarded(message="家庭主机需要更新"):
            view("compatibility")
            expect(root.get_by_role("alert")).to_contain_text(message)
            for key in ("start","teach","resume","tower-start","start-lot","plot-0"):
                expect(button(key)).to_have_count(0)
            expect(button("refresh")).to_be_enabled()
            assert not mutations(),mutations()
        def park(home="town"):
            button("pause").click()
            button("town").click()
            view(home)
        def leave(played):
            button("pause").click()
            if played: page.once("dialog",lambda d:d.accept())
            action("leave","skyLeave")
            button("town").click()
            view("town")
        def locate(other,name,run_id):
            before=len(crane_changes())
            if panel.count():button("close-panel").click()
            expect(root.locator('.sky-atlas-dock [data-sky="resume"]')).to_contain_text(name)
            button(other).click()
            expect(button("resume")).to_have_count(0)
            expect(panel.locator('button[data-sky="start"]')).to_have_count(0)
            expect(panel.locator('[data-sky="locate-work"]')).to_contain_text(name)
            panel.locator('[data-sky="locate-work"]').click()
            expect(panel.locator('h3')).to_contain_text(name)
            assert len(crane_changes())==before,crane_changes()[before:]
            correct=skyline_receipt(page,"skyResume",panel.locator('[data-sky="resume"]').click)["city"]["run"]
            assert correct["id"]==run_id and crane_changes()[-1]["op"]=="skyResume" and crane_changes()[-1].get("mode")=="district"
            expect(root.locator("[data-sky-context]")).to_contain_text(name)
            return correct

        with patch.object(skyline,"command",old.command):
            result=action("mode-district","skyStatus")
            assert "mode" not in result and result["city"]["run"]["site"]==3
            guarded()
            action("refresh","skyStatus")
            guarded()
        # Even a supported map must reject the wrong active crane. Alter
        # only the run in an otherwise valid, segment-aware response.
        modern=skyline.command
        def wrong_slot(*args):
            old_run=old.command(*args)["city"]["run"]
            reply=modern(*args)
            reply["city"]["run"]=old_run
            return reply
        with patch.object(skyline,"command",wrong_slot):
            action("refresh","skyStatus")
            guarded("家庭主机返回的工地与当前玩法或所选地块不符")
        def previous_map(db,uid,grade,payload,*rest):
            # The old two-mode contract returns its original paginated list
            # and ignores the new client's segment parameter.
            request={k:v for k,v in payload.items() if k!="segment"}
            reply=modern(db,uid,grade,request,*rest)
            for key in ("segment","segments","firstLot","lastLot","saleSegment"):
                reply["district"].pop(key,None)
            return reply
        with patch.object(skyline,"command",previous_map):
            result=action("refresh","skyStatus")
            assert result["mode"]=="district" and result["city"]["run"] is None
            guarded()
        def manual_supply_host(*args):
            reply=modern(*args)
            reply.pop("autoFloors")
            return reply
        with patch.object(skyline,"command",manual_supply_host):
            action("refresh","skyStatus")
            guarded()
        fresh=action("refresh","skyStatus")
        view("town")
        assert fresh["mode"]=="district" and fresh["city"]["run"] is None
        button("plot-0").click()
        new=action("start","skyStart")["city"]["run"]
        assert (new["site"],new.get("lot"),new["tutorial"])==(0,None,False)
        placed=place_floor(page,fresh)["city"]["run"]
        assert placed["id"]==new["id"] and len(placed["floors"])==1
        park()
        locate("plot-1","河畔住宅",new["id"])
        leave(True)

        lesson=action("teach","skyStart")["city"]["run"]
        assert lesson["tutorial"]
        park()
        locate("plot-1","吊装教学",lesson["id"])
        leave(False)

        builder=Builder(database,"benchmark")
        for _ in range(2):builder.buy(0)
        # The two extra lots were bought from a second device. Re-enter the
        # mode to load that city through the same new map as the first visit.
        button("modes").click()
        action("mode-district","skyStatus")
        button("lot-1").click()
        parcel=action("start-lot","skyStart")["city"]["run"]
        assert parcel["lot"]==1
        park()
        # Both new lots have the same residential use. Matching by site
        # alone would wrongly offer to continue lot 1 from lot 2's panel.
        locate("lot-2","扩建 1 号",parcel["id"])
        park()
        button("modes").click()
        corrected=action("mode-tower","skyStatus")["city"]["run"]
        for field in ("id","version","floors","residents","lostFloors","chances","clock","inv","phase"):
            assert corrected[field]==tower[field],field
        resumed=action("resume","skyResume")["city"]["run"]
        assert resumed["id"]==tower["id"] and len(resumed["floors"])==2
        assert not errors,errors
        print(json.dumps(dict(browser=browser.version,old_host_mode_absent=True,wrong_slot_blocked=True,missing_segment_blocked=True,
                    old_host_mutations=0,street_floor=1,wrong_lot_located=True,lesson_located=True,same_use_lots=True,
                    tower_floors=len(resumed["floors"]),tower_residents=resumed["residents"],page_errors=len(errors))))
    finally:
        ctx.close()
