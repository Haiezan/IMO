"""Exercise the parent/child household workflow in a temporary LAN instance."""
import argparse
from io import BytesIO
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile
from threading import Thread
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import lan
from lan_tls import FamilyServer


class QuietHandler(lan.Handler):
    def log_message(self, *_):
        pass


def fixture_assessment(db, owner, task, note, media):
    if task["title"] == "整理画笔":
        return dict(verdict="fail", score=45, feedback="还少一支画笔。", writing=None)
    return dict(verdict="pass", score=80, feedback="已完成阅读。",
                writing=dict(verdict="pass", score=70, feedback="摘录清晰。"))


def check_batch(adult, student, base):
    """Exercise prompt drafts, a manual edit, and retrying a committed assignment."""
    from playwright.sync_api import expect
    import family_planner

    def create(name):
        response = adult.request.post(base+"/api/admin/accounts",headers={"Origin":base},
                                      data={"name":name,"grade":6,"password":secrets.token_urlsafe(18)})
        assert response.status == 201, response.status
        return response.json()["id"]

    included, excluded = create("一起练习"), create("本次不参加")
    def plans(owner):
        return adult.request.get(base+"/api/admin/family?owner="+owner).json()["plans"]

    def layout():
        for width,height in ((1366,900),(768,1024),(390,844),(320,568)):
            adult.set_viewport_size({"width":width,"height":height})
            assert adult.evaluate("document.documentElement.scrollWidth <= innerWidth"), width

    adult.get_by_role("link",name="家庭任务",exact=True).click()
    adult.get_by_text("批量安排任务",exact=True).click()
    adult.get_by_role("checkbox",name="全选学生").check()
    adult.get_by_role("checkbox",name="本次不参加").uncheck()
    expect(adult.get_by_role("checkbox",name="一起练习")).to_be_checked()
    adult.get_by_label("任务提示词").fill("阅读 10 分钟、整理书桌 5 分钟")
    adult.get_by_label("生成数量").fill("2")
    # Occupy the planner to exercise the offline path without a model dependency.
    with family_planner._available:
        adult.get_by_role("button",name="生成草稿").click()
        titles = adult.get_by_label("任务名称",exact=True)
        expect(titles).to_have_count(2)
    titles.first.fill("一起阅读")
    adult.get_by_role("button",name="添加任务").click()
    titles.last.fill("整理画笔")
    adult.get_by_label("怎样算完成").last.fill("把三支画笔放回笔筒。")
    adult.get_by_label("打卡后").last.select_option("0")
    layout()
    adult.get_by_role("button",name="核对分配").click()
    confirm = adult.get_by_role("button",name="确认分配")
    expect(confirm).to_be_visible()
    assert plans(included) == []
    layout()

    def lose_reply(route):
        assert route.fetch().ok
        route.abort()

    adult.route("**/api/admin/family",lose_reply,times=1)
    confirm.click()
    expect(adult.get_by_role("alert")).to_be_visible()
    confirm.click()
    expect(adult.get_by_text("继续安排",exact=True)).to_be_visible()
    assigned = plans(included)
    assert len(assigned) == 3 and plans(excluded) == []
    expected = {t["title"] for t in assigned}
    assert {"一起阅读","整理画笔"} <= expected
    own = student.request.get(base+"/api/family").json()["tasks"]
    assert len(own) == 4 and expected <= {t["title"] for t in own}


def check_video(adult, child, base):
    """Submit a video-only check-in and play it from the parent account."""
    from playwright.sync_api import expect
    if not (shutil.which("ffmpeg") and shutil.which("ffprobe")):
        print("缺少 FFmpeg 或 ffprobe，跳过视频播放检查。")
        return
    child.goto(base+"/#tasks")
    child.reload()
    task = child.locator("article[data-task]").filter(has_text="整理画笔")
    task.get_by_role("button",name="打卡",exact=True).click()
    with tempfile.TemporaryDirectory() as directory:
        movie = Path(directory)/"clip.mp4"
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","color=blue:s=160x100:d=2",
                        "-c:v","libx264","-pix_fmt","yuv420p",str(movie)],check=True)
        form = child.locator("#atlas-note-form")
        child.evaluate("() => { window.savedRecorder = window.MediaRecorder; window.MediaRecorder = undefined; }")
        form.get_by_role("button",name="录像",exact=True).tap()
        with child.expect_file_chooser() as chooser:
            form.get_by_label("使用系统录像").tap()
        assert chooser.value.element.get_attribute("accept") == "video/*"
        assert chooser.value.element.get_attribute("capture") == "environment"
        chooser.value.set_files(movie)
        child.evaluate("() => { window.MediaRecorder = window.savedRecorder; }")
        expect(child.get_by_label("待提交的打卡视频")).to_be_visible()
        if child.context.browser.browser_type.name == "chromium":
            form.get_by_role("button",name="录像",exact=True).tap()
            form.get_by_label("同时录音").check()
            expect(form.locator("input[type=file]:visible")).to_have_count(0)
            form.get_by_role("button",name="开始录像").tap()
            expect(form.get_by_role("status")).to_have_text("正在录像和录音。")
            # Record enough frames for a playable clip, then submit the browser's actual file.
            child.wait_for_timeout(1500)
            original = child.get_by_label("待提交的打卡视频").get_attribute("src")
            form.get_by_role("button",name="结束并使用录像").tap()
            expect(child.get_by_label("待提交的打卡视频")).not_to_have_attribute("src",original)
        child.get_by_role("button",name="保存并打卡").click()
        expect(task.locator("[data-status=pending]")).to_be_visible()
        expect(task).to_contain_text("AI 评分 · 45 分 · 未达标")
    adult.get_by_role("link",name="家庭测试学生",exact=True).click()
    adult.get_by_role("button",name="查看视频").click()
    adult.locator("#drawer video").evaluate("el => {el.muted = true; return el.play()}")
    adult.wait_for_function("document.querySelector('#drawer video').currentTime > 0")
    adult.get_by_role("button",name="关闭详情").click()
    pending = adult.locator("li").filter(has_text="还少一支画笔")
    expect(pending.get_by_role("button",name="确认完成",exact=True)).to_have_count(0)
    pending.get_by_role("button",name="修正评分").click()
    adult.get_by_label("任务评分").fill("60")
    adult.get_by_role("button",name="保存修正").click()
    expect(adult.get_by_text("当前没有待审核的打卡。")).to_be_visible()
    child.reload()
    expect(task.locator("[data-status=approved]")).to_be_visible()
    expect(task).to_contain_text("家长修正 · 60 分 · 达标")


def check_homework(adult, child, base, image):
    """An ungraded photo counts toward the quota and awaits a parent score for stars."""
    from playwright.sync_api import expect
    child.goto(base+"/#basic")
    card = child.locator("#homework-card")
    child.evaluate("() => { window.showOpenFilePicker = undefined; }")
    with patch("homework.assess", return_value=(False, 0, "无法辨认作答。", [])):
        options = card.locator(".photo-options")
        expect(card.locator(".media-picker:visible")).to_have_text(["拍照","录像","从相册选择"])
        expect(options).to_be_hidden()
        with child.expect_file_chooser() as chooser:
            card.get_by_role("button",name="从相册选择",exact=True).tap()
        assert chooser.value.element.get_attribute("capture") is None
        assert chooser.value.element.get_attribute("accept") == "image/*,video/*"
        chooser.value.set_files(dict(name="work.png", mimeType="image/png", buffer=image))
        expect(card.get_by_alt_text("待评分的作业照片")).to_be_visible()
        expect(options).to_be_hidden()
        child.evaluate("() => { window.showOpenFilePicker = async () => { throw Error('unavailable') }; }")
        card.get_by_role("button",name="从相册选择",exact=True).tap()
        expect(card.locator("input[type=file]:visible")).to_have_count(1)
        with child.expect_file_chooser() as chooser:
            options.get_by_label("从文件上传").tap()
        assert chooser.value.element.get_attribute("accept") is None
        chooser.value.set_files(dict(name="photo.jpg", mimeType="", buffer=image))
        expect(card.get_by_alt_text("待评分的作业照片")).to_be_visible()
        if child.context.browser.browser_type.name == "chromium":
            expect(options).to_be_hidden()
            card.get_by_role("button", name="拍照", exact=True).tap()
            expect(options.get_by_role("status")).to_be_visible()
            child.wait_for_function("document.querySelector('.photo-options video').videoWidth > 0")
            expect(card.locator("input[type=file]:visible")).to_have_count(0)
            tracks = options.locator("video").evaluate_handle("v => v.srcObject.getTracks()")
            assert tracks.evaluate("tracks => tracks.length === 1 && tracks[0].kind === 'video'")
            options.get_by_role("button", name="拍下这张").tap()
            expect(card.get_by_alt_text("待评分的作业照片")).to_be_visible()
            assert tracks.evaluate("tracks => tracks.every(t => t.readyState === 'ended')")
        card.get_by_role("button",name="提交评分").click()
        expect(card.locator(".chip")).to_contain_text("今日 1 /")
        expect(card).to_contain_text("待家长评分 · 暂未发星")

    adult.get_by_role("link",name="账号管理",exact=True).click()
    adult.get_by_role("link",name="家庭测试学生",exact=True).click()
    adult.get_by_role("link",name="作业打卡").click()
    adult.get_by_role("button",name="查看与修正").click()
    drawer = adult.get_by_role("dialog")
    expect(drawer.get_by_role("button",name="保存星数")).to_be_disabled()
    expect(drawer.get_by_label("作业评分")).to_have_value("")
    drawer.get_by_label("作业评分").fill("90")
    drawer.get_by_label("家长评语").fill("答案正确。")
    expect(drawer.get_by_role("status")).to_contain_text("2 颗星")
    assert drawer.evaluate("el => el.scrollWidth <= el.clientWidth")
    drawer.get_by_role("button",name="保存评分").click()
    expect(adult.get_by_text("家长 90 分 · 达标",exact=True)).to_be_visible()
    child.reload()
    expect(card.get_by_text("最近一次 · 90 分 · 达标 · 10 经验 · 2 颗星")).to_be_visible()
    history = card.locator("details").filter(has_text="今日打卡记录")
    history.locator("summary").click()
    for result in ("AI 评分 · 无法判定","无法辨认作答。","家长修正 · 90 分 · 达标","答案正确。"):
        expect(history).to_contain_text(result)


def check_trial_budget(browser,adult,base,path):
    """Exercise the negotiated A/B transition against its own SQLite host and real parent and child sessions."""
    from contextlib import closing
    from playwright.sync_api import expect
    import homework
    name="试点预约学生"
    password=secrets.token_urlsafe(18)
    headers={"Origin":base}
    created=adult.request.post(base+"/api/admin/accounts",headers=headers,data={"name":name,"grade":4,"password":password})
    assert created.status==201,created.text()
    owner=created.json()["id"]
    editor=adult.locator("form").filter(has=adult.get_by_role("button",name="分配给这个孩子"))
    def family_page():
        adult.get_by_role("link",name="家庭任务",exact=True).click()
        adult.get_by_role("link",name=name+" · 4 年级").click()
    def draft(title,category):
        adult.get_by_label("任务名称",exact=True).fill(title)
        adult.get_by_label("怎样算完成").fill("做完后向家长说明过程。")
        editor.locator("select[name=category]").select_option(category)
    old,new="试点前约好的收纳","自己测量并绘制餐桌图"
    family_page()
    draft(old,"chore")
    adult.get_by_role("button",name="分配给这个孩子").click()
    expect(adult.get_by_text(old,exact=True)).to_be_visible()
    adult.get_by_role("link",name="账号管理",exact=True).click()
    adult.get_by_role("link",name=name,exact=True).click()
    adult.get_by_role("link",name="成长与奖励",exact=True).click()
    adult.get_by_text("学习和家庭计奖试点",exact=True).click()
    enroll=adult.get_by_role("button",name="启用 B 档",exact=False)
    expect(enroll).to_be_disabled()
    adult.get_by_label("我已核对近期收入和旧约",exact=False).check()
    enroll.click()
    expect(adult.get_by_role("button",name="撤销试点预约")).to_be_visible()
    # Only this disposable fixture is aged. No mocks alter the actual eligibility/contract/settlement logic.
    assert path.name=="fixture.sqlite3"
    with closing(lan.connect(path)) as db,db:
        assert db.execute("SELECT start_day FROM growth_enrolments WHERE owner=?",(owner,)).fetchone()[0]>homework.today()
        db.execute("UPDATE growth_enrolments SET start_day=? WHERE owner=?",(homework.today(),owner))
    family_page()
    draft(new,"math")
    adult.get_by_label("试点任务奖励来源").select_option("household")
    editor.locator("select[name=evidenceOrigin]").select_option("paper")
    adult.get_by_role("button",name="分配给这个孩子").click()
    expect(adult.get_by_role("alert")).to_contain_text("只能记录")
    editor.locator("select[name=evidenceOrigin]").select_option("separate")
    adult.get_by_label("独立作品要交付什么",exact=False).fill("自己量桌边，绘制一张带标尺的桌面图。")
    adult.get_by_label("难度与积分").select_option("2")
    adult.get_by_role("button",name="分配给这个孩子").click()
    expect(adult.get_by_text(new,exact=True)).to_be_visible()
    # Both the existing agreement and the new independently reviewed work retain their amounts.
    snap=adult.request.get(base+"/api/admin/family?owner="+owner).json()
    assert [(p["growthPolicy"],p["points"]) for p in snap["plans"]]==[("A",4),("B1",5)]
    if not adult.request.post(base+"/api/admin/grade",headers=headers,data={"id":owner,"previousGrade":4,"grade":5}).ok:
        raise AssertionError("fixture grade change failed")
    with browser.new_context(viewport={"width":390,"height":844}) as student:
        child=student.new_page()
        assert student.request.post(base+"/api/login",headers=headers,data={"name":name,"password":password}).ok
        child.goto(base+"/#tasks")
        for title in (old,new):
            card=child.locator("article[data-task]").filter(has=child.get_by_role("heading",name=title,exact=True))
            card.get_by_role("button",name="打卡",exact=True).click()
            child.get_by_label("做了什么").fill("我已经完成，并给家长看了成果。")
            child.get_by_role("button",name="保存并打卡").click()
            expect(card.locator("[data-status=pending]")).to_be_visible()
        adult.reload()
        for title in (old,new):
            approve=adult.locator("li").filter(has_text=title).get_by_role("button",name="确认完成",exact=True)
            approve.click()
            expect(approve).to_have_count(0)
        child.reload()
        expect(child.locator("article[data-task] [data-status=approved]")).to_have_count(2)
        assert child.evaluate("document.documentElement.scrollWidth<=innerWidth")
        data=student.request.get(base+"/api/family").json()
        assert sorted((r["title"],r["grade"],r["points"],r["xp"]) for r in data["ledger"] if r["title"]!="每日登录签到")==sorted([(old,5,4,4),(new,4,5,5)])
        assert data["summary"]["points"]==9
        adult.get_by_role("link",name="奖励商店",exact=True).click()
        adult.get_by_label("奖励名称").fill("周末看展")
        adult.get_by_label("价格",exact=True).fill("9")
        adult.get_by_role("button",name="添加奖励").click()
        expect(adult.get_by_text("周末看展",exact=True)).to_be_visible()
        child.on("dialog",lambda dialog:dialog.accept())
        child.goto(base+"/#shop")
        item=child.locator(".atlas-line").filter(has_text="周末看展")
        item.get_by_role("button",name="设为心愿",exact=True).click()
        expect(child.get_by_role("progressbar",name="心愿积分进度")).to_have_attribute("value","9")
        item.get_by_role("button",name="申请兑换",exact=True).click()
        expect(child.get_by_role("button",name="取消申请",exact=True)).to_be_visible()
        assert student.request.get(base+"/api/family").json()["summary"]["points"]==0
        assert adult.request.post(base+"/api/admin/grade",headers=headers,data={"id":owner,"previousGrade":5,"grade":6}).ok
        child.reload()
        child.get_by_role("button",name="取消申请",exact=True).click()
        expect(child.get_by_role("progressbar",name="心愿积分进度")).to_have_attribute("value","9")
        purse=student.request.get(base+"/api/family").json()
        assert purse["summary"]["points"]==9 and purse["wish"]["remaining"]==0
        adult.get_by_role("link",name="账号管理",exact=True).click()
        adult.get_by_role("link",name=name,exact=True).click()
        adult.get_by_role("link",name="成长与奖励",exact=True).click()
        expect(adult.locator("#wallet")).to_contain_text("可用积分 9 分")
        expect(adult.get_by_label("历史年级")).to_have_count(0)


def check(browser, base, password, path):
    from playwright.sync_api import expect
    parent = browser.new_context(viewport={"width":1366,"height":900},service_workers="block")
    student = browser.new_context(viewport={"width":390,"height":844},has_touch=True,service_workers="block")
    adult, child = parent.new_page(), student.new_page()
    errors = []
    failed_requests = []
    for page in (adult,child):
        page.on("pageerror",lambda error: errors.append(str(error)))
        page.on("requestfailed",lambda request: failed_requests.append((request.url.split("?")[0],request.failure)))
        page.on("dialog",lambda dialog: dialog.accept())
        page.set_default_timeout(10000)
    try:
        adult.goto(base+"/admin")
        adult.get_by_label("用户名").fill("admin")
        adult.get_by_label("密码").fill(password)
        adult.get_by_role("button",name="登录",exact=True).click()
        adult.get_by_role("link",name="账号管理",exact=True).click()
        adult.get_by_role("button",name="新增学生").click()
        drawer = adult.get_by_role("dialog")
        student_password = secrets.token_urlsafe(18)
        drawer.get_by_label("用户名").fill("家庭测试学生")
        drawer.get_by_label("所在年级").select_option("3")
        drawer.get_by_label("密码（8 至 128 位）").fill(student_password)
        drawer.get_by_label("确认密码").fill(student_password+"x")
        drawer.get_by_role("button",name="创建账号").click()
        expect(drawer.get_by_role("alert")).to_contain_text("密码不一致")
        drawer.get_by_label("确认密码").fill(student_password)
        drawer.get_by_role("button",name="创建账号").click()
        expect(adult.get_by_role("status")).to_contain_text("学生账号已创建")
        expect(adult.get_by_role("heading",name="家庭测试学生",exact=True)).to_be_visible()
        response = student.request.post(base+"/api/login",headers={"Origin":base},
                                        data={"name":"家庭测试学生","password":student_password})
        assert response.ok, response.status
        adult.get_by_role("link",name="家庭任务",exact=True).click()
        adult.get_by_role("link",name="家庭测试学生 · 3 年级").click()
        adult.get_by_label("任务名称",exact=True).fill("复习手边的书")
        adult.get_by_label("怎样算完成").fill("读一页，说出最喜欢的一句。")
        adult.get_by_role("button",name="分配给这个孩子").click()
        expect(adult.get_by_text("复习手边的书",exact=True)).to_be_visible()
        family_url=adult.url
        adult.get_by_role("link",name="奖励商店",exact=True).click()
        adult.get_by_label("奖励名称").fill("选择周末家庭活动")
        adult.get_by_label("奖励介绍").fill("全家一起商量周末怎么玩。")
        from PIL import Image
        cover=BytesIO()
        Image.new("RGB",(64,48),"#318963").save(cover,"PNG")
        adult.get_by_label("上传奖励图片").set_input_files(
            {"name":"cover.png","mimeType":"image/png","buffer":cover.getvalue()})
        expect(adult.get_by_alt_text("奖励图片预览")).to_be_visible()
        adult.get_by_label("价格",exact=True).fill("3")
        adult.get_by_role("button",name="添加奖励").click()
        expect(adult.get_by_text("选择周末家庭活动",exact=True)).to_be_visible()
        adult.goto(family_url)

        # Newly assigned tasks adopt new rates. Existing assignments keep their agreed value.
        adult.get_by_text("调整任务积分规则",exact=True).click()
        adult.get_by_label("单步",exact=True).fill("4")
        adult.get_by_role("button",name="保存积分规则").click()
        expect(adult.get_by_label("难度与积分")).to_contain_text("单步 · 4 分")
        adult.get_by_text("预演家庭任务预算",exact=True).click()
        preview = adult.locator("details").filter(has=adult.get_by_role("button",name="查看七日预演"))
        preview.get_by_role("checkbox").check()
        preview.get_by_label("拟定积分").fill("2")
        preview.get_by_role("button",name="查看七日预演").click()
        expect(preview.get_by_text("已预留（模拟）",exact=True).first).to_be_visible()
        assert preview.evaluate("el => el.scrollWidth <= el.clientWidth")
        adult.get_by_text("预演家庭任务预算",exact=True).click()
        # A temporary read failure must leave a working retry action in the normal student UI.
        child.goto(base+"/#tasks")
        expect(child.get_by_role("button",name="打卡",exact=True)).to_be_visible()
        child.route("**/api/family?period=week&**",lambda route:route.abort())
        child.get_by_role("button",name="本周",exact=True).click()
        expect(child.get_by_text("暂时无法读取家庭记录",exact=False)).to_be_visible()
        child.unroute("**/api/family?period=week&**")
        child.get_by_role("button",name="重试",exact=True).click()
        child.get_by_role("button",name="今天",exact=True).click()
        child.get_by_role("button",name="打卡",exact=True).click()
        child.get_by_label("做了什么").fill("  \u200b ")
        child.get_by_role("button",name="保存并打卡").click()
        expect(child.locator("#atlas-note-form [role=alert]")).to_contain_text("请填写")
        assert student.request.get(base+"/api/family").json()["tasks"][0]["status"] == "open"
        child.get_by_label("做了什么").fill("我喜欢末尾的句子 <书>。")
        image = BytesIO()
        Image.new("RGB",(120,80),"green").save(image,format="PNG")
        form = child.locator("#atlas-note-form")
        expect(form.locator(".media-picker:visible")).to_have_text(["拍照","录像","从相册选择"])
        expect(form.locator(".photo-options")).to_be_hidden()
        form.get_by_role("button", name="拍照", exact=True).tap()
        expect(form.locator(".photo-options").get_by_role("status")).to_be_visible()
        child.evaluate("""bytes => { window.showOpenFilePicker = async options => {
            window.pickerStart = options.startIn;
            return [{getFile: async () => new File([Uint8Array.from(bytes)], "book.png", {type:"image/png"})}];
        }; }""", list(image.getvalue()))
        form.get_by_role("button",name="从相册选择",exact=True).tap()
        assert child.evaluate("window.pickerStart") == "pictures"
        expect(child.get_by_alt_text("待提交的打卡照片")).to_be_visible()
        assert child.locator("#dialog").evaluate("el => el.scrollWidth <= el.clientWidth")
        child.route("**/api/family/media",lambda route:route.abort(),times=1)
        child.get_by_role("button",name="保存并打卡").click()
        expect(child.locator("#atlas-note-form [role=alert]")).to_contain_text("重试")
        expect(child.get_by_alt_text("待提交的打卡照片")).to_be_visible()
        child.get_by_role("button",name="保存并打卡").click()
        expect(child.locator("[data-status=pending]")).to_be_visible()
        expect(child.get_by_text("书写 · 70 分 · 达标")).to_be_visible()
        adult.reload()
        expect(adult.get_by_text("我喜欢末尾的句子 <书>。",exact=True)).to_be_visible()
        adult.get_by_role("button",name="查看照片").click()
        adult.wait_for_function("document.querySelector('#drawer img')?.naturalWidth > 0")
        adult.get_by_role("button",name="关闭详情").click()
        adult.get_by_role("button",name="确认完成",exact=True).click()
        expect(adult.get_by_text("当前没有待审核的打卡。")).to_be_visible()
        expect(adult.locator(".family-checkins").get_by_role("button",name="查看照片")).to_be_visible()
        adult.get_by_role("button",name="修正评分").click()
        expect(drawer.get_by_label("任务评分")).to_have_value("80")
        drawer.get_by_label("任务评分").fill("94")
        drawer.get_by_label("书写评分").fill("90")
        drawer.get_by_label("书写评语").fill("摘录了完整句子。")
        drawer.get_by_role("button",name="保存修正").click()
        expect(adult.locator(".family-checkins")).to_contain_text("家长修正 · 94 分 · 达标")
        child.reload()
        for result in ("AI 评分 · 80 分 · 达标","家长修正 · 94 分 · 达标","书写 · 90 分 · 达标","摘录了完整句子。"):
            expect(child.get_by_text(result,exact=True)).to_be_visible()

        child.goto(base+"/#shop")
        expect(child.get_by_role("button",name="设为心愿",exact=True)).to_be_visible()
        expect(child.get_by_text("全家一起商量周末怎么玩。")).to_be_visible()
        child.wait_for_function("document.querySelector('img[src*=reward-image]')?.naturalWidth > 0")
        child.reload()
        child.get_by_role("button",name="设为心愿",exact=True).click()
        expect(child.get_by_role("button",name="当前心愿",exact=True)).to_be_disabled()
        expect(child.get_by_role("progressbar",name="心愿积分进度")).to_have_attribute("value","3")
        expect(child.get_by_label("消费年级")).to_have_count(0)
        child.get_by_role("button",name="申请兑换",exact=True).click()
        expect(child.get_by_role("button",name="取消申请")).to_be_visible()
        adult.reload()
        adult.get_by_text("先同意，稍后兑现",exact=True).click()
        adult.get_by_label("给孩子的话（选填）").fill("周末一起去。")
        adult.get_by_role("button",name="同意申请",exact=True).click()
        expect(adult.get_by_text("周末一起去。",exact=True)).to_be_visible()
        child.reload()
        expect(child.get_by_role("button",name="申请取消",exact=True)).to_be_visible()
        expect(child.get_by_text("家长留言 · 周末一起去。",exact=True)).to_be_visible()
        adult.get_by_role("button",name="确认已兑现").click()
        expect(adult.get_by_text("已兑现",exact=False)).to_be_visible()
        child.reload()
        expect(child.get_by_text("已兑现",exact=False)).to_be_visible()
        expect(child.get_by_role("heading",name="已实现的心愿",exact=True)).to_be_visible()
        child.get_by_role("button",name="成长徽章",exact=True).click()
        expect(child.get_by_role("heading",name="迈出第一步")).to_be_visible()
        child.get_by_role("button",name="里程碑",exact=True).click()
        expect(child.get_by_role("heading",name="里程碑",exact=True)).to_be_visible()
        snapshot = student.request.get(base+"/api/family").json()
        assert (snapshot["summary"]["points"],snapshot["summary"]["xp"]) == (0,4)
        assert snapshot["ledgerTotal"] == 3 and snapshot["achievements"][0]["unlockedOn"]
        for width,height in ((1366,900),(768,1024),(390,844),(320,568)):
            for page in (adult,child):
                page.set_viewport_size({"width":width,"height":height})
                overflow = page.evaluate("Math.max(0,document.documentElement.scrollWidth-innerWidth)")
                assert overflow == 0, (page.url,width,overflow)
        adult.get_by_role("link",name="系统设置").click()
        adult.get_by_label("网站外观").select_option("dark")
        expect(adult.locator("html")).to_have_attribute("data-theme","dark")
        check_batch(adult,student,base)
        check_video(adult,child,base)
        check_homework(adult,child,base,image.getvalue())
        owner=student.request.get(base+"/api/progress").json()["owner"]
        adult.goto(base+"/admin#shop")
        adult.get_by_label("奖励名称").fill("用两颗星选晚餐")
        adult.get_by_label("标价币种").select_option("stars")
        adult.get_by_label("价格",exact=True).fill("2")
        adult.get_by_role("button",name="添加奖励").click()
        expect(adult.get_by_text("用两颗星选晚餐",exact=True)).to_be_visible()
        child.goto(base+"/#shop")
        item=child.locator(".atlas-line").filter(has_text="用两颗星选晚餐")
        item.get_by_role("button",name="设为心愿").click()
        expect(child.get_by_role("progressbar",name="心愿星星进度")).to_be_visible()
        before=student.request.get(base+"/api/family").json()
        item.get_by_role("button",name="申请兑换").click()
        cancel=child.get_by_role("button",name="取消申请",exact=True)
        expect(cancel).to_be_visible()
        spent=student.request.get(base+"/api/family").json()
        assert spent["shopStars"]==before["shopStars"]-2 and spent["summary"]==before["summary"]
        cancel.click()
        expect(cancel).to_have_count(0)
        assert student.request.get(base+"/api/family").json()["shopStars"]==before["shopStars"]
        check_trial_budget(browser,adult,base,path)
        assert not errors, errors
    except Exception:
        print("Browser errors:", errors, "Failed requests:", failed_requests)
        for page in (adult,child):
            print(page.url, page.locator("body").inner_text()[:500])
        raise
    finally:
        student.close()
        parent.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel",default="chrome")
    args = parser.parse_args()
    from playwright.sync_api import sync_playwright
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory)/"fixture.sqlite3"
        password = secrets.token_urlsafe(18)
        lan.provision_admin(path,password)
        from contextlib import closing
        with closing(lan.connect(path)) as db:
            lan.sticker_boxes.initialize(db)
            lan.growth_accounting.enable(db,path)
        with FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host = f"127.0.0.1:{server.server_port}"
            server.hosts, server.database = {host}, path
            server.family_growth=True
            server.family_boxes=True
            thread = Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                with patch("family_assessment.assess", side_effect=fixture_assessment), sync_playwright() as engine:
                    browser = (engine.webkit.launch(headless=True) if args.channel=="webkit" else engine.chromium.launch(
                        channel=args.channel, headless=True, args=["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]))
                    try:
                        check(browser,"http://"+host,password,path)
                        print("家庭端到端流程通过。",browser.browser_type.name,browser.version)
                    finally:
                        browser.close()
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    main()
