"""Run the opt-in character studio on an isolated family server, using a synthetic drawing."""
import argparse
from contextlib import closing
import io
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import threading
from unittest.mock import patch
from urllib.parse import urlsplit

from PIL import Image
from playwright.sync_api import expect, sync_playwright

from check_magic_ui import Handler, seed, lan
import magic_samples
import magic_tasks
import magic_providers
import magic_works
from test_magic_works import encoded


def setup(path):
    seed(path)
    with closing(lan.connect(path)) as db:
        uid = db.execute("SELECT id FROM users WHERE name='小画家'").fetchone()[0]
        cat = magic_samples.render(next(magic_samples.samples()))
        layer = dict(kind="import", visible=True, locked=False, opacity=1, name="示例", image=encoded(cat))
        work = magic_works.write(db, (uid, "小画家", False, 3), dict(action="save", mode="free",
            title="围巾猫", request="example", document=dict(width=cat.width, height=cat.height,
                                                         background="#FFFFFF", layers=[layer])))["work"]
        return uid, work["id"], magic_works.image(db,uid,work["id"],1)


def redraw(browser, page, base, path, gpu, sample, cmd, dest):
    """Only the temporary, synthetic fixture and its two local browser contexts."""
    uid, key, original = sample
    cmd("magic").click()
    page.locator("[data-engine]").select_option("img2img")
    page.locator("[data-style]").select_option("cartoon")
    page.locator("[data-strength]").select_option("light")
    cmd("beautify").click()
    expect(cmd("cancel")).to_be_visible()
    page.goto(base+"/#profile")
    print("Queued local cartoon, leaving studio while the isolated worker runs",flush=True)
    subprocess.run([str(gpu),"-B",str(Path(lan.__file__).with_name("magic_tasks.py")),
                    "--database",str(path),"--once"],check=True,timeout=480)
    with closing(lan.connect(path)) as db:
        row = db.execute("SELECT id,state,engine,model FROM magic_tasks").fetchone()
        assert row[1:]==("Pending","img2img",magic_providers.checkpoint()),row
        assert magic_tasks.read(db,uid,{})["usage"]["reservedToday"]==1
    request = page.request
    assert request.get(base+"/api/magic/result",params={"owner":uid,"id":row[0]}).status==404
    # Simulate the consent click only for the test student. This is not a human rating.
    adult=browser.new_page()
    try:
        adult.on("dialog",lambda d:d.accept())
        assert adult.request.post(base+"/api/admin/login",headers={"Origin":base},
                                  data=dict(name="admin",password="temporary-admin")).ok
        adult.goto(base+"/admin#magic")
        adult.get_by_role("link",name="新图审核").click()
        adult.get_by_role("button",name="查看新图").click()
        adult.get_by_role("button",name="通过并展示给孩子").click()
        expect(adult.locator("main")).to_contain_text("当前没有待审核的新图")
    finally:
        adult.close()
    page.goto(base+"/?reopen=1#magic")
    cmd("tasks").click()
    cmd("task").click()
    expect(cmd("adopt")).to_be_visible()
    with page.expect_download() as result:
        page.get_by_role("link",name="下载新图").click()
    png=Path(result.value.path()).read_bytes()
    assert png.startswith(b"\x89PNG") and png!=original
    cmd("adopt").click()
    expect(page.locator(".mp-grid")).to_contain_text("围巾猫")
    with closing(lan.connect(path)) as db:
        adopted=db.execute("SELECT id,source_id,source_version FROM magic_works WHERE kind='image'").fetchone()
        assert adopted[1:]==(key,1) and magic_works.image(db,uid,adopted[0],1)==png
        bill=magic_tasks.read(db,uid,{})["usage"]
        assert (bill["reservedToday"],bill["usedToday"],bill["cost"])==(0,1,0)
        assert db.execute("SELECT count(*) FROM magic_task_calls WHERE status='ok'").fetchone()[0]==3
    if dest:
        (dest/"scarf-cat-original.png").write_bytes(original)
        (dest/"scarf-cat-cartoon.png").write_bytes(png)
    print("Approved and adopted",len(png),"bytes, spent once. Returning to original version",flush=True)
    page.locator(".mp-grid .mp-tile").first.click()


def check(browser, base, path, sample, dest, mobile, gpu):
    uid, key, src = sample
    page = browser.new_page(viewport=dict(width=1280,height=920), has_touch=True)
    page.set_default_timeout(45000)
    expect.set_options(timeout=26000)
    errors, resources = [], []
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("request",lambda r: resources.append(r.url))
    page.on("dialog",lambda d:d.accept())
    assert page.request.post(base+"/api/login",headers={"Origin":base},
                             data=dict(name="小画家",password="temporary-student")).ok

    def cmd(k):
        return page.locator(f'[data-mp="{k}"]').first

    def life(k,value=""):
        return page.locator(f'[data-life="{k}"]'+(f'[data-value="{value}"]' if value else ""))

    def relief(k):
        return page.locator(f'[data-relief="{k}"]')

    def layout(name):
        page.evaluate("()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), name
        if dest:
            page.locator(".mp-stage").screenshot(path=dest/(name+".png"),animations="disabled")

    def download(button, ext):
        with page.expect_download(timeout=60000) as result:
            button.click()
        assert result.value.suggested_filename.lower().endswith("."+ext)
        raw=Path(result.value.path()).read_bytes()
        if dest:
            (dest/("scarf-cat."+ext)).write_bytes(raw)
        return raw

    try:
        page.goto(base+"/#magic")
        page.locator(".mp-tile").first.click()
        expect(cmd("life")).to_be_visible()
        assert not any("magic-motion.js" in p or "magic-relief.js" in p for p in resources)
        if gpu:
            redraw(browser,page,base,path,gpu,sample,cmd,dest)
        cmd("life").click()
        expect(life("name")).to_be_visible()
        life("name").fill("团团")
        life("personality","brave").click()
        life("action","jump").click()
        life("scene","forest").click()
        life("speed","1.5").click()
        life("save").click()
        expect(life("tip")).to_contain_text("已保存")
        expect(page.locator(".reward-burst")).to_have_count(0)
        layout("character")
        if mobile:
            page.set_viewport_size(dict(width=390,height=844))
            layout("portrait")
            page.set_viewport_size(dict(width=1024,height=768))
            layout("tablet")
        page.reload(wait_until="domcontentloaded")
        cmd("characters").click()
        expect(cmd("playLife")).to_contain_text("团团")
        cmd("playLife").click()
        expect(life("name")).to_have_value("团团")
        for k,v in [("speed","1.5"),("scene","forest"),("personality","brave")]:
            expect(life(k,v)).to_have_attribute("aria-pressed","true")
        for lang in ("en","zh"):
            life("language").select_option(lang)
            life("phrase").select_option(index=1)
            expect(life("line")).to_contain_text("Be brave" if lang=="en" else "勇敢")
            supported=life("speak").is_enabled()
            if supported:
                assert life("voice").evaluate("""el=>speechSynthesis.getVoices().some(
                    v=>v.localService && v.voiceURI===el.value)""")
                if browser.browser_type.name=="chromium":
                    life("speak").click()
                    expect(life("speak")).to_have_text("听一听",timeout=15000)
                    assert "换个本机声音" not in life("tip").inner_text()
                    assert "无法播放" not in life("tip").inner_text()
            print("local voice available",lang,supported,flush=True)
        for fmt in ("gif","webp"):
            button=life(fmt)
            if fmt=="webp" and (not button.is_visible() or button.is_disabled()):
                continue
            raw=download(button,fmt)
            with Image.open(io.BytesIO(raw)) as im:
                assert im.format.lower()==fmt and im.n_frames==24 and im.size==(384,384)
                a=im.convert("RGB").tobytes()
                im.seek(9)
                assert a!=im.convert("RGB").tobytes()
            print(fmt,len(raw),"bytes, 24 frames",flush=True)
        expect(life("formats")).to_contain_text("MP4",timeout=12000)
        if life("mp4").is_visible() and life("mp4").is_enabled():
            video=download(life("mp4"),"mp4")
            assert video[4:8]==b"ftyp"
            print("MP4",len(video),flush=True)
        cmd("lifeSource").click()
        cmd("relief").click()
        expect(relief("glb")).to_be_visible()
        available=page.locator(".mr-view").is_visible()
        if available:
            canvas=page.locator(".mr-view canvas")
            if mobile:
                page.set_viewport_size(dict(width=1280,height=920))
            layout("relief")
            canvas.scroll_into_view_if_needed()
            relief("front").click()
            before=canvas.screenshot()
            relief("side").click()
            side=canvas.screenshot()
            relief("back").click()
            back=canvas.screenshot()
            assert len({before,side,back})==3
            relief("reset").click()
            initial=canvas.screenshot()
            relief("in").click()
            assert canvas.screenshot()!=initial
            relief("reset").click()
            canvas.scroll_into_view_if_needed()
            box=canvas.bounding_box()
            x,y=box["x"]+box["width"]*.45,box["y"]+box["height"]*.45
            page.mouse.move(x,y)
            page.mouse.down()
            page.mouse.move(x+70,y+12,steps=7)
            page.mouse.up()
            assert canvas.screenshot()!=initial
            relief("wire").click()
            expect(relief("wire")).to_have_attribute("aria-pressed","true")
            relief("full").click()
            expect(relief("full")).to_have_text("退出全屏")
            assert page.locator(".mr-full").evaluate("""el=>Math.abs(innerWidth-el.offsetWidth)<3 &&
                                                        Math.abs(innerHeight-el.offsetHeight)<3""")
            relief("full").click()
            relief("spin").click()
            expect(relief("spin")).to_have_attribute("aria-pressed","true")
            if mobile:
                page.set_viewport_size(dict(width=390,height=844))
                layout("relief-phone")
        glb=download(relief("glb"),"glb")
        assert struct.unpack_from("<4sII",glb)==(b"glTF",2,len(glb))
        n,kind=struct.unpack_from("<I4s",glb,12)
        assert kind==b"JSON"
        spec=json.loads(glb[20:20+n])
        prim=spec["meshes"][0]["primitives"][0]
        points=spec["accessors"][prim["attributes"]["POSITION"]]
        assert points["max"][2]>points["min"][2] and points["count"]>500
        stl=download(relief("stl"),"stl")
        assert 84+struct.unpack_from("<I",stl,80)[0]*50==len(stl)
        print("3D viewer",available,"GLB",len(glb),"STL",len(stl),flush=True)
        page.goto(base+"/#profile")
        page.get_by_role("button",name="我的魔法作品馆",exact=True).first.click()
        page.locator('.magic-modal [data-mp="characters"]').click()
        cmd("playLife").click()
        life("remove").click()
        life("confirm-remove").click()
        expect(life("tip")).to_contain_text("已删除")
        cmd("characters").click()
        expect(cmd("pickLife")).to_be_visible()
        expect(cmd("playLife")).to_have_count(0)
        with closing(lan.connect(path)) as db:
            assert magic_works.image(db,uid,key,1)==src
            for table in ("magic_life_cards","magic_tasks","magic_task_usage","magic_claims"):
                expected=int(bool(gpu) and table in ("magic_tasks","magic_task_usage"))
                assert db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]==expected
            assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert not errors, errors
        assert not any(urlsplit(url).scheme in ("http","https") and not url.startswith(base+"/") for url in resources)
        print(browser.version,"OK, private card and downloads, no rewards. Native redraw:",bool(gpu))
    except Exception:
        print(errors,page.locator("body").inner_text()[-500:])
        if dest:
            page.screenshot(path=dest/"failure.png",full_page=True)
        raise
    finally:
        page.close()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel",default="chrome",choices=["chrome","msedge","webkit"])
    parser.add_argument("--out",type=Path)
    parser.add_argument("--mobile",action="store_true")
    parser.add_argument("--gpu-python",type=Path,help="Opt in to a real local cartoon in the isolated CUDA runtime")
    args=parser.parse_args()
    if args.gpu_python and (not args.gpu_python.is_file() or
                            not os.getenv("MATHATLAS_MAGIC_DIFFUSERS") or not magic_providers.checkpoint()):
        parser.error("Native GPU mode requires the dedicated interpreter and pinned local model.")
    if args.out:
        args.out.mkdir(exist_ok=True,parents=True)
    with (tempfile.TemporaryDirectory() as folder,
          lan.lan_tls.FamilyServer(("127.0.0.1",0),Handler) as server,
          patch.dict(os.environ,MATHATLAS_MAGIC="1",MATHATLAS_MAGIC_LIFE="1",
                     MATHATLAS_MAGIC_SD_MODEL=os.getenv("MATHATLAS_MAGIC_SD_MODEL","") if args.gpu_python else "")):
        server.database=Path(folder)/"life.sqlite3"
        sample=setup(server.database)
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            with sync_playwright() as p:
                browser=p.webkit.launch() if args.channel=="webkit" else p.chromium.launch(channel=args.channel)
                try:
                    check(browser,"http://"+host,server.database,sample,args.out,args.mobile,args.gpu_python)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()


if __name__=="__main__":
    main()
