"""Exercise keyboard and paper dictation using a temporary family and stubbed AI/voices."""
from contextlib import closing
import io
import json
import wave
from unittest.mock import patch

from PIL import Image, ImageDraw
from check_english_ui import expect, lan, login, main
import english_catalog as catalog
import english_dictation_ai as ai


def picture(name, text):
    image = Image.new("RGB",(320,100),"white")
    ImageDraw.Draw(image).text((15,15),text, fill="black")
    data = io.BytesIO()
    image.save(data,format="PNG")
    return {"name":name,"mimeType":"image/png","buffer":data.getvalue()}


def stub_speech(page):
    # Distinct clip lengths identify the language even on audio cache hits.
    clips = {}
    for lang, frames in (("en-US",2000),("zh-CN",4000)):
        data = io.BytesIO()
        with wave.open(data,"wb") as sound:
            sound.setparams((1,2,16000,0,"NONE","NONE"))
            sound.writeframes(bytes(2*frames))
        clips[lang] = data.getvalue()
    page.route("**/api/english/speech",lambda route:route.fulfill(
        content_type="audio/wav",body=clips[route.request.post_data_json.get("lang","en-US")]))
    # Observe the real browser player, including detached Audio elements.
    # Ignore the short data URL used to unlock audio on the first tap.
    page.add_init_script(r"""(() => {
        if (window.speechSynthesis) speechSynthesis.getVoices=()=>[];
        window.readings=[];
        const play=HTMLMediaElement.prototype.play, watched=new WeakSet();
        HTMLMediaElement.prototype.play=function(){
            if(!watched.has(this)){
                watched.add(this);
                this.addEventListener('ended',()=>{
                    if(!this.currentSrc.startsWith('blob:')) return;
                    const label=document.querySelector('.eng [data-voice]')?.textContent || '';
                    const round=label.match(/第 (\d+) \/ 3 遍/);
                    const lang=({125:'en',250:'zh'})[Math.round(this.duration*1000)];
                    readings.push([lang,round?Number(round[1]):0]);
                },true);
            }
            return play.call(this);
        };
    })()""")


def check_paper(browser, database, base, password, snapshots):
    with closing(lan.connect(database)) as db, db:
        admin = db.execute("SELECT owner FROM administrators").fetchone()[0]
        student = db.execute("SELECT id FROM users WHERE name='english-student'").fetchone()[0]
        catalog.publish(db, "gz-1a", catalog.draft(db,"gz-1a")["revision"], admin)
    context = browser.new_context(viewport={"width":360,"height":875},service_workers="block")
    context.set_default_timeout(8000)
    adult = context.new_page()
    login(adult,base+"/admin","admin",password)
    expect(adult.locator("main h1")).to_have_text("工作台")
    page = context.new_page()
    panel = page.locator(".eng")
    errors = []
    page.on("pageerror",lambda e:errors.append(str(e)))
    stub_speech(page)
    login(page,base+"/english","english-student",password)

    def button(action, value=None):
        suffix = "" if value is None else f'[data-val="{value}"]'
        return panel.locator(f'[data-en="{action}"]{suffix}')

    def choose(name, value):
        panel.locator(f'input[name="{name}"][value="{value}"]').check()

    def assert_readings(expected):
        page.wait_for_function("n=>readings.length>=n",arg=len(expected),timeout=12000)
        # Stay on this question beyond the 1s gap and a complete clip so
        # an unwanted fourth automatic or second manual reading is observable.
        page.wait_for_timeout(1800)
        actual = page.evaluate("readings")
        assert actual==expected, actual

    def parent(action,**kwargs):
        reply = adult.evaluate("""async data=>{
            const r=await fetch('/api/admin/english',{method:'POST',
                headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
            return [r.status,await r.json()];
        }""",dict(action=action,id=key,owner=student,**kwargs))
        assert reply[0]==200, reply[1].get("error")
        return reply[1]

    def size(name):
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        if snapshots:
            page.screenshot(path=snapshots/f"dictation-{name}.png")

    def submit(method):
        button("submitPaper",method).click()
        expect(panel).to_contain_text("待家长确认")

    def assert_paper_counts(answers, photos):
        with closing(lan.connect(database)) as db:
            assert db.execute("SELECT count(*) FROM english_answers WHERE session=?",(key,)).fetchone()[0]==answers
            assert db.execute("SELECT count(*) FROM english_paper_photos WHERE session=?",(key,)).fetchone()[0]==photos

    # Existing word practice uses the same options and accepts an English answer
    # to a Chinese-only prompt. No English answer is sent before submission.
    button("config","word").click()
    button("mode","dictation").click()
    choose("lang","zh")
    page.locator("main summary").first.click()
    page.locator("[name=amount]").fill("1")
    with page.expect_response(lambda r:r.url.endswith("/api/english")) as response:
        button("begin").click()
    q = response.value.json()["question"]
    assert q["lang"]=="zh" and "en" not in q["item"]
    chinese = [["zh",n] for n in (1,2,3)]
    assert_readings(chinese)
    button("play","0.72").click()
    assert_readings(chinese+[["zh",0]])
    page.locator("[name=english]").fill("incorrect")
    page.locator("main form button").click()
    expect(button("retry")).to_be_visible()
    button("home").click()
    button("dictation").click()
    choose("write","paper")
    choose("lang","both")
    button("map").click()
    button("range","multi").click()
    panel.locator('input[name=unit][value="u2"]').check()
    button("configure").click()
    expect(panel.locator("[name=dictKind]:checked")).to_have_count(3)
    panel.locator("[name=dictCount]").fill("3")
    expect(panel.locator('[name=write][value=paper]')).to_be_checked()
    expect(panel.locator('[name=lang][value=both]')).to_be_checked()
    size("setup")
    page.evaluate("readings.length=0")
    button("dictBegin").click()
    expect(panel.locator(".eng-session h2")).to_have_text("第 1 题")
    with closing(lan.connect(database)) as db:
        key,plan = db.execute("SELECT id,plan FROM english_sessions WHERE owner=? ORDER BY rowid DESC LIMIT 1",
                              (student,)).fetchone()
        plan = json.loads(plan)
    assert all(q["mode"]=="dictation" and q["lang"]=="both" for q in plan)
    expect(button("hint")).to_have_count(0)
    expect(panel.locator("[name=english]")).to_have_count(0)
    size("question")
    panel.locator("[data-gap]").select_option("10")
    # Join during playback. Both the first and automatically advanced
    # question must play three complete English-then-Chinese cycles.
    page.wait_for_function("readings.length>=1")
    button("continuous").click()
    expect(button("continuous")).to_have_attribute("aria-pressed","true")
    both = [[lang,n] for n in (1,2,3) for lang in ("en","zh")]
    assert_readings(both)
    expect(panel.locator(".eng-session h2")).to_have_text("第 1 题")
    expect(panel.locator(".eng-session h2")).to_have_text("第 2 题",timeout=22000)
    expect(button("continuous")).to_have_attribute("aria-pressed","true")
    assert_readings(both*2)
    button("play",".94").click()
    expect(button("continuous")).to_have_attribute("aria-pressed","false")
    assert_readings(both*2+[["en",0],["zh",0]])
    button("continuous").click()
    expect(button("continuous")).to_have_attribute("aria-pressed","true")
    button("continuous").click()
    expect(button("continuous")).to_have_attribute("aria-pressed","false")
    with closing(lan.connect(database)) as db:
        assert db.execute("SELECT ms FROM english_papers WHERE session=?",(key,)).fetchone()[0]>=9000
    page.reload()
    button("resume",key).click()
    expect(panel.locator(".eng-session h2")).to_have_text("第 2 题")
    button("move",0).click()
    expect(panel.locator(".eng-session h2")).to_have_text("第 1 题")
    button("move",3).click()
    expect(button("submitPaper","ai")).to_be_disabled()
    # Log in on a second device with no shared cookies, timer or client storage.
    page.close()
    phone = browser.new_context(viewport={"width":390,"height":900},has_touch=True,service_workers="block")
    phone.set_default_timeout(8000)
    page = phone.new_page()
    panel = page.locator(".eng")
    page.on("pageerror",lambda e:errors.append(str(e)))
    login(page,base+"/english","english-student",password)
    button("resume",key).click()
    expect(button("submitPaper","ai")).to_be_disabled()
    pictures = [picture("first.png","1. test"),picture("second.png","2. test")]
    page.evaluate("""() => { navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException("denied", "NotAllowedError");
    }; }""")
    panel.get_by_role("button", name="拍照", exact=True).tap()
    expect(panel.locator(".photo-options").get_by_role("status")).to_contain_text("相机访问被拒绝")
    page.evaluate("() => { window.showOpenFilePicker = undefined; }")
    with page.expect_file_chooser() as chooser:
        panel.get_by_role("button",name="从相册选择",exact=True).tap()
    assert chooser.value.is_multiple()
    chooser.value.set_files(pictures)
    expect(panel.locator(".eng-photos img")).to_have_count(2)
    button("removePhoto",0).click()
    expect(panel.locator(".eng-photos img")).to_have_count(1)
    size("upload")
    with patch.object(ai,"assess") as model:
        submit("parent")
        model.assert_not_called()
    assert_paper_counts(0,1)
    detail = parent("paperDetail")
    parent("paperReturn",version=detail["paper"]["version"],note="请补拍第一页")
    button("resume",key).click()
    expect(panel).to_contain_text("请补拍第一页")
    expect(panel.locator(".photo-options")).to_be_hidden()
    page.evaluate("() => { window.showOpenFilePicker = async () => { throw Error('unavailable') }; }")
    panel.get_by_role("button",name="从相册选择",exact=True).tap()
    with page.expect_file_chooser() as chooser:
        panel.get_by_label("从文件上传").tap()
    assert chooser.value.is_multiple()
    chooser.value.set_files(pictures)
    suggestions = [dict(index=i,heard=plan[i]["expected"] if mark else "test",correct=mark)
                   for i,mark in enumerate([True,None,False])]
    with patch.object(ai,"assess",side_effect=[OSError("offline"),suggestions]) as model:
        submit("ai")
        expect(panel.locator("[data-ai]")).to_contain_text("家长仍可批改")
        button("suggest").click()
        expect(panel).to_contain_text("AI 批改建议")
        expect(panel).to_contain_text("不确定")
        expect(panel).to_contain_text("可能正确")
        expect(panel).to_contain_text("需要再看")
        assert model.call_count==2
    size("pending")
    assert_paper_counts(0,2)
    detail = parent("paperDetail")
    marks = [dict(correct=i!=2,answer=q["expected"] if i!=2 else "incorrect") for i,q in enumerate(plan)]
    parent("paperGrade",version=detail["paper"]["version"],marks=marks,note="继续练习第三题")
    button("dictation").click()
    expect(button("resume",key)).to_contain_text("查看成绩")
    button("resume",key).click()
    expect(panel).to_contain_text("家长已确认")
    expect(panel).to_contain_text("2 / 3 题正确")
    expect(panel).to_contain_text("继续练习第三题")
    size("graded")
    assert_paper_counts(3,0)
    with closing(lan.connect(database)) as db:
        assert db.execute("SELECT sum(ms) FROM english_answers WHERE session=?",(key,)).fetchone()[0]>=9000
    assert not errors,errors
    phone.close()
    context.close()


if __name__=="__main__":
    main(check_paper)
