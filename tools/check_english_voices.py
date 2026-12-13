"""Check shared site voices in textbook practice using simulated providers and a local WAV."""
from contextlib import closing
import io
import os
from unittest.mock import patch
import wave

from check_english_ui import expect, lan, login, main
import english_catalog as catalog
import english_engine as engine
import host_speech as host


DEVICE = """
window.spoken=[];
window.played=[];
window.playErrors=[];
const devices = ["Device A","Device B"].map((name,i)=>({
  name,lang:"en-US",localService:i===0,voiceURI:name
}));
const synth = {
  getVoices:()=>devices,
  speak:clip=>{spoken.push([clip.voice.name,clip.text]);clip.onstart?.();clip.onend();},
  cancel:()=>{}
};
Object.defineProperty(window,"speechSynthesis",{value:synth});
Object.defineProperty(window,"SpeechSynthesisUtterance",{value:class {
  constructor(text){this.text=text;}
}});
const nativePlay=HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play=function(){
  if(!this.src.startsWith("blob:"))return nativePlay.call(this);
  this.addEventListener("ended",()=>played.push(this.src),{once:true});
  if(window.simulatePlayback){
    this.dispatchEvent(new Event("playing"));
    this.dispatchEvent(new Event("ended"));
    return Promise.resolve();
  }
  return nativePlay.call(this).catch(e=>{playErrors.push(String(e));throw e;});
};
"""


def check_voices(browser, database, base, password, snapshots):
    with closing(lan.connect(database)) as db, db:
        admin = db.execute("SELECT owner FROM administrators").fetchone()[0]
        uid = db.execute("SELECT id FROM users WHERE name='english-student'").fetchone()[0]
        catalog.publish(db,"gz-1a",catalog.draft(db,"gz-1a")["revision"],admin)

    def allow(value):
        with closing(lan.connect(database)) as db:
            status, _ = engine.configure(db,uid,1,{"onlineVoice":value},admin)
            assert status == 200

    local = {("en-US","Zira"):"local-zira"}
    available = {**local, **{names:"home:"+key for key,names in host.ONLINE_VOICES.items()}}
    audio = io.BytesIO()
    with wave.open(audio,"wb") as f:
        f.setparams((1,2,16000,0,"NONE",""))
        f.writeframes(b"\x00\x00"*2400)
    events = []

    simulate_offline = False

    def render(job, *, fallback=None):
        if simulate_offline:
            fallback.add("offline")
            return audio.getvalue()
        token, _, text = job[0]
        events.append((token,text))
        if "Sonia" in token:
            raise OSError("Simulated unavailable relay")
        return audio.getvalue()

    # Keep permissions, inventory serialization and blob playback real where supported.
    with (patch.object(host,"installed_voices",return_value=local),
          patch.object(host,"voice_tokens",return_value=available),
          patch.object(host,"render_local",side_effect=render),
          patch.object(host,"render",side_effect=render),
          closing(browser.new_context(viewport={"width":390,"height":860},
                                      service_workers="block")) as context):
        page=context.new_page()
        errors=[]
        page.on("pageerror",lambda err:errors.append(str(err)))
        page.add_init_script(DEVICE)
        page.set_default_timeout(8000)
        login(page,base+"/english","english-student",password)
        picker = page.locator(".sound-preference .voice-settings")
        play = page.locator('[data-en="play"][data-val="0.94"]')
        source = page.locator("[data-voice]")

        def open_picker():
            expect(page.locator(".eng")).to_be_visible()
            expect(page.locator(".eng .voice-settings")).to_have_count(0)
            expect(picker).to_have_count(1)
            if not picker.locator("dialog").is_visible():
                picker.locator(".voice-trigger").click()

        def dismiss():
            if picker.locator("dialog").is_visible():
                picker.get_by_role("button",name="取消").click()

        def radio(name):
            return picker.locator(f'[data-voice-lang="en-US"] input[value="{name}"]')

        def choose(name):
            open_picker()
            radio(name).locator("..").click()
            expect(radio(name)).to_be_checked()
            picker.get_by_role("button",name="保存").click()

        def listen(control, initial=False):
            dismiss()
            count = page.evaluate("played.length")
            control.click()
            page.wait_for_function("count=>played.length>count || playErrors.length",arg=count)
            errors = page.evaluate("playErrors")
            # The Windows Playwright WebKit build advertises audio/wav but rejects it.
            if initial and browser.browser_type.name=="webkit" and errors and "NotSupportedError" in errors[0]:
                page.wait_for_function("spoken.at(-1)?.[0]==='Device A'")
                print("WebKit reports no WAV playback support. Device fallback verified; simulating subsequent playback.")
                page.add_init_script("window.simulatePlayback=true")
                page.evaluate("window.simulatePlayback=true; playErrors.length=0")
                return listen(control)
            assert not errors,errors
            return page.evaluate("played.at(-1)")

        def sizes(screen):
            for width in (1366,768,390,320):
                page.set_viewport_size({"width":width,"height":860})
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (width,screen)
                if snapshots:
                    picker.screenshot(path=snapshots/f"voice-{screen}-{width}.png")

        def resume():
            page.reload()
            page.locator("[data-en=resume]").click()
            expect(page.locator(".eng-session")).to_be_visible()
            open_picker()

        open_picker()
        expect(radio("Jenny")).to_have_count(1)
        expect(radio("Jenny")).to_be_checked()
        expect(picker.locator(".voice-trigger")).to_contain_text("中文 晓晓 · 英文 Jenny")
        sizes("home")
        guy = radio("Guy").locator("../..")
        expect(guy).to_contain_text("美式英语 · 男声")
        expect(guy).to_contain_text("家庭主机 · 微软在线")
        expect(guy.locator(".voice-wave")).to_have_count(1)
        radio("Guy").check()
        expect(picker.get_by_role("radiogroup",name="中文音色")).to_be_visible()
        mandarin = picker.locator('[data-voice-lang="zh-CN"] .voice-row').filter(has_text="晓晓")
        expect(mandarin.locator(".voice-portrait")).to_have_count(1)
        expect(picker.get_by_role("radiogroup",name="英文音色")).to_be_visible()
        expect(radio("Guy")).to_be_checked()
        page.keyboard.press("Escape")
        expect(picker.locator(".voice-trigger")).to_be_focused()
        open_picker()
        expect(radio("Jenny")).to_be_checked()
        radio("Device A").locator("../..").get_by_role("button").click()
        page.wait_for_function("spoken.at(-1)?.[0]==='Device A'")
        expect(radio("Jenny")).to_be_checked()
        dismiss()
        page.locator('[data-en=config][data-val=word]').click()
        page.locator('[data-en=mode][data-val=card]').click()
        page.locator('[data-en=begin]').click()
        expect(page.locator(".eng-session")).to_be_visible()
        open_picker()
        # The owner enabled the site default. No parent or student action needed.
        listen(play,initial=True)
        assert events[-1][0] == "home:en-US-JennyNeural"
        assert page.evaluate("localStorage.getItem(cacheKey+':host-voice:en-US:provider')")==None
        events.clear()
        choose("Device A")
        resume()
        expect(radio("Device A")).to_be_checked()
        dismiss()
        play.click()
        page.wait_for_function("spoken.at(-1)?.[0]==='Device A'")
        assert not events
        choose("Jenny")
        allow(False)
        resume()
        expect(radio("Jenny")).to_be_checked()
        radio("Jenny").locator("../..").get_by_role("button").click()
        expect(picker.locator(".voice-status")).to_contain_text("仅允许离线")
        dismiss()
        play.click()
        expect(source).to_contain_text("当前仅允许离线朗读")
        page.wait_for_function("spoken.at(-1)?.[0]==='Device A'")
        assert not events
        # Restoring consent reuses the global choice without selecting it again.
        allow(True)
        resume()
        expect(radio("Jenny")).to_be_checked()
        sizes("practice")
        simulate_offline = True
        radio("Jenny").locator("../..").get_by_role("button").click()
        expect(picker.locator(".voice-status")).to_contain_text("离线音色")
        expect(radio("Jenny")).to_be_checked()
        listen(play)
        expect(source).to_contain_text("本次使用离线音色")
        simulate_offline = False
        n = len(events)
        first = listen(play,initial=True)
        assert events[-1][0] == "home:en-US-JennyNeural"
        word = events[-1][1]
        assert first == listen(play)
        choose("Guy")
        second = listen(play)
        assert events[-1] == ("home:en-US-GuyNeural",word)
        assert first != second
        choose("Jenny")
        assert first == listen(play)
        assert len(events) == n+2

        choose("Sonia")
        dismiss()
        play.click()
        expect(source).to_contain_text("所选音色暂不可用")
        open_picker()
        expect(radio("Sonia")).to_be_checked()
        assert page.evaluate("spoken.at(-1)") == ["Device A",word]
        choose("Device B")
        dismiss()
        play.click()
        page.wait_for_function("spoken.at(-1)[0]==='Device B'")
        allow(False)
        # A stale open tab cannot send the word to a remote browser provider.
        dismiss()
        play.click()
        page.wait_for_function("spoken.at(-1)[0]==='Device A'")
        assert page.evaluate("spoken.filter(v=>v[0]==='Device B').length") == 1
        # Previously failed synthesis was not cached. Revocation must prevent
        # a new request reaching the relay even while the stale picker is open.
        before = len(events)
        count = page.evaluate("spoken.length")
        choose("Sonia")
        dismiss()
        play.click()
        page.wait_for_function("n=>spoken.length>n",arg=count)
        assert page.evaluate("spoken.at(-1)") == ["Device A",word]
        assert len(events) == before
        resume()
        expect(radio("Sonia")).to_be_checked()
        dismiss()
        play.click()
        expect(source).to_contain_text("当前仅允许离线朗读")
        assert len(events) == before
        # A previous textbook-only picker may have stored a host offline voice.
        page.evaluate("localStorage.setItem(cacheKey+':host-voice:en-US:provider','local:Zira')")
        resume()
        expect(radio("Zira")).to_be_checked()
        listen(play)
        assert events[-1] == ("local-zira",word)
        # The reading screen uses the same footer and voice as word practice.
        choose("Guy")
        with closing(lan.connect(database)) as db:
            with db:
                catalog.publish(db,"gz-5a",catalog.draft(db,"gz-5a")["revision"],admin)
            status,_ = engine.configure(db,uid,1,dict(book="gz-5a",units=["u6"],
                                                       locked=True,onlineVoice=True),admin)
            assert status==200
        page.reload()
        page.locator('[data-en=config][data-val=text]').click()
        page.locator('[data-en=mode][data-val=reader]').click()
        page.locator('[data-en=begin]').click()
        expect(page.locator(".eng-session")).to_contain_text("Space Travel")
        expect(page.locator(".eng .voice-settings")).to_have_count(0)
        listen(page.locator('[data-en=readOne]').first)
        assert events[-1] == ("home:en-US-GuyNeural","Hi there, future space travellers!")
        open_picker()
        picker.get_by_role("radiogroup",name="中文音色").get_by_role("radio",name="系统默认",exact=False).check()
        radio("Sonia").check()
        picker.get_by_role("button",name="保存").click()
        expect(picker.locator(".voice-trigger")).to_contain_text("中文 系统默认 · 英文 Sonia")
        page.reload()
        open_picker()
        expect(picker.get_by_role("radiogroup",name="中文音色").get_by_role("radio",name="系统默认",exact=False)).to_be_checked()
        expect(radio("Sonia")).to_be_checked()
        assert not errors, errors


if __name__ == "__main__":
    with patch.dict(os.environ,{"MATHATLAS_ENGLISH_ONLINE_VOICE":"1"}):
        main(check_voices)
