"""Exercise P1 on a disposable family server using a real browser."""
import io
import os
from datetime import date, timedelta
import secrets
import sys
import tempfile
from contextlib import closing
from pathlib import Path
from threading import Thread

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from PIL import Image
from playwright.sync_api import expect,sync_playwright
import family_growth
import lan
from homework import today
from check_navigation import QuietHandler


def check(browser,base,path,password):
    def login(context,admin=False,name=None):
        return context.request.post(base+("/api/admin/login" if admin else "/api/login"),
            headers={"Origin":base},data={"name":name or ("admin" if admin else "学生甲"),"password":password})
    with browser.new_context(viewport={"width":360,"height":800}) as student,browser.new_context() as parent:
        assert login(student).ok and login(parent,True).ok
        page=student.new_page()
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto(base+"/#profile")
        expect(page.get_by_role("button",name="自定义头像")).to_have_count(0)
        page.get_by_text("成长数据",exact=True).click()
        expect(page.locator(".profile-metrics")).to_contain_text("60")
        page.get_by_role("button",name="我的装扮").click()
        dialog=page.locator("#dialog")
        dialog.get_by_role("button",name="使用",exact=True).click()
        expect(dialog.get_by_role("status")).to_have_text("已保存")
        expect(page.locator("#profile-card [data-profile-avatar]")).to_have_attribute("data-frame","leaf")
        dialog.get_by_role("button",name="徽章",exact=True).click()
        dialog.get_by_label("筛选装扮").select_option("已获得")
        dialog.locator(".closet-list button").filter(has_text="七日成长").click()
        dialog.get_by_role("button",name="展示到荣誉墙").click()
        expect(page.locator(".profile-collection .chip")).to_have_text("🏅 七日成长")
        dialog.get_by_role("button",name="头像",exact=True).click()
        dialog.get_by_label("筛选装扮").select_option("未解锁")
        dialog.locator(".closet-list button").filter(has_text="星轨探索者").click()
        page.once("dialog",lambda popup:popup.accept())
        dialog.get_by_role("button",name="兑换 · 20 分").click()
        expect(dialog.get_by_role("status")).to_have_text("已保存")
        dialog.get_by_label("筛选装扮").select_option("已获得")
        dialog.locator(".closet-list button").filter(has_text="星轨探索者").click()
        dialog.get_by_role("button",name="使用",exact=True).click()
        expect(page.locator("#profile-card [data-profile-avatar]")).to_have_text("☄️")
        page.keyboard.press("Escape")
        page.reload()
        expect(page.locator("#profile-card [data-profile-avatar]")).to_have_text("☄️")
        uid=student.request.get(base+"/api/profile").json()["owner"]
        adult=parent.new_page()
        adult.goto(base+"/admin#account?id="+uid)
        adult.get_by_role("button",name="管理账号",exact=True).click()
        adult.get_by_label("允许使用自定义头像",exact=False).check()
        adult.get_by_role("button",name="保存档案设置").click()
        page.reload()
        page.get_by_role("button",name="自定义头像").click()
        buf=io.BytesIO()
        Image.new("RGB",(440,280),"teal").save(buf,format="PNG")
        dialog.get_by_label("选择本地图片").set_input_files({"name":"art.png","mimeType":"image/png","buffer":buf.getvalue()})
        dialog.get_by_label("缩放").fill("150")
        dialog.get_by_label("左右位置").fill("30")
        dialog.get_by_role("button",name="保存头像").click()
        image=page.locator("#profile-card [data-profile-avatar] img")
        expect(image).to_be_visible()
        assert image.evaluate("el=>el.decode().then(()=>el.naturalWidth)") == 256
        url=base+image.get_attribute("src")
        assert student.request.get(url).headers["cache-control"]=="no-store"
        with browser.new_context() as peer:
            assert login(peer,name="学生乙").ok
            assert peer.request.get(url).status in (403,404)
        for width in (360,768,1280):
            page.set_viewport_size({"width":width,"height":820})
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        adult.reload()
        adult.get_by_role("button",name="管理账号",exact=True).click()
        adult.get_by_label("允许使用自定义头像",exact=False).uncheck()
        adult.once("dialog",lambda popup:popup.accept())
        adult.get_by_role("button",name="保存档案设置").click()
        expect(adult.get_by_role("button",name="保存档案设置")).to_have_count(0)
        assert student.request.get(url).status==403
        page.reload()
        expect(page.locator("#profile-card [data-profile-avatar]")).to_have_text("⛰️")
        expect(page.get_by_role("button",name="自定义头像")).to_have_count(0)
        page.get_by_role("button",name="成长历程",exact=True).click()
        expect(dialog.locator(".journal-list")).to_contain_text("首次连续学习 7 天")
        expect(dialog.locator(".journal-bars progress")).to_have_count(4)
        page.keyboard.press("Escape")
        page.get_by_role("button",name="个人设置",exact=True).click()
        dialog.get_by_label("首页首选练习").select_option("english")
        dialog.get_by_label("奥数专项默认题量").select_option("10")
        dialog.get_by_label("英语首页推荐").select_option("due")
        dialog.get_by_label("英语课文默认语速").select_option("0.72")
        dialog.get_by_label("站内学习提醒",exact=False).fill("00:00")
        dialog.get_by_role("button",name="保存偏好").click()
        expect(page.locator("#profile-notice")).to_have_text("学习偏好已保存")
        page.get_by_role("button",name="我的装扮").click()
        for tab,key,target in [("档案背景","星空航线","background"),("主题皮肤","海洋蓝","skin")]:
            dialog.get_by_role("button",name=tab,exact=True).click()
            dialog.locator(".closet-list button").filter(has_text=key).click()
            dialog.get_by_role("button",name="使用",exact=True).click()
            selected=page.locator("#profile-card" if target=="background" else "html")
            expect(selected).to_have_attribute("data-"+target,"orbit" if target=="background" else "ocean")
            expect(dialog.get_by_role("status")).to_have_text("已保存")
        page.goto(base+"/#overview")
        expect(page.locator(".atlas-hero button")).to_have_attribute("data-go","english")
        expect(page.locator("[data-study-reminder]")).to_be_visible()
        page.get_by_role("button",name="今天知道了").click()
        page.reload()
        expect(page.locator("[data-study-reminder]")).to_be_hidden()
        page.goto(base+"/#topics")
        expect(page.locator("#math-topic-form input[name=count]")).to_have_value("10")
        expect(page.locator("html")).to_have_attribute("data-skin","ocean")
        page.goto(base+"/#profile")
        expect(page.locator("#profile-card")).to_have_attribute("data-background","orbit")
        with browser.new_context() as other_device:
            assert login(other_device).ok
            values=other_device.request.get(base+"/api/profile").json()["style"]["personalization"]
            assert (values["subject"],values["quantity"],values["rate"])==("english",10,"0.72")
        assert not errors,errors


if __name__=="__main__":
    os.environ["MATHATLAS_PROFILE_EXCHANGE"]="1"
    password=secrets.token_urlsafe(18)
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"test.db"
        lan.provision_admin(path,password)
        with closing(lan.connect(path)) as db:
            uid=lan.insert_student(db,"学生甲",password,3)
            lan.insert_student(db,"学生乙",password,3)
            with db:
                family_growth.ledger(db,uid,uid,today(),"体验","奖励",60,3)
                days=[(date.fromisoformat(today())-timedelta(days=i)).isoformat() for i in range(7)]
                task=db.execute("""INSERT INTO family_tasks(owner,title,condition,category,difficulty,minutes,
                    points,review,startDay,repeat) VALUES(?,'读书','完成阅读','reading',1,5,2,1,?,'daily')""",(uid,days[-1])).lastrowid
                db.executemany("""INSERT INTO family_checkins(task,day,note,status,version,approvedOn)
                    VALUES(?,?,'','approved',1,?)""",[(task,d,d) for d in days])
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host=f"127.0.0.1:{server.server_port}"
            server.hosts,server.database={host},path
            thread=Thread(target=server.serve_forever,daemon=True);thread.start()
            try:
                with sync_playwright() as engine,closing(engine.chromium.launch(channel="chrome")) as browser:
                    check(browser,"http://"+host,path,password)
                    print("Wardrobe, photos, journal, appearance and study preferences passed:",browser.version)
            finally:
                server.shutdown();thread.join()
