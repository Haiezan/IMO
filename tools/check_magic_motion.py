"""Exercise the offline motion engine only. Decode every exported frame with Pillow."""
import argparse
import base64
from io import BytesIO
import json
from pathlib import Path
import shutil
import subprocess

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

CLIENT = Path(__file__).resolve().parents[1] / "dist/client"
INIT = """async () => {
    const decoded = async c => {
        const image = new Image();
        image.src = c.toDataURL();
        await image.decode();
        return image;
    };
    window.fixture = async color => {
        // Wide margins, off-centre, and a fully enclosed white window.
        const c=document.createElement('canvas');
        c.width=1100; c.height=650;
        const g=c.getContext('2d');
        g.fillStyle=color; g.fillRect(0,0,c.width,c.height);
        g.fillStyle='#163153'; g.fillRect(630,170,300,300);
        g.fillStyle='#ef363e'; g.fillRect(641,181,278,278);
        g.fillStyle='#163153'; g.fillRect(716,259,128,122);
        g.fillStyle='white'; g.fillRect(725,268,110,104);
        g.fillStyle='#ffe654'; g.fillRect(655,202,64,22);
        g.fillStyle='#163153'; g.fillRect(780,409,100,16);
        return decoded(c);
    };
    window.ref=document.querySelector('canvas');
    window.make=async c=>MagicMotion.create(await fixture(c));
    window.config={action:'jump',scene:'sky',speed:1,cutout:true,loop:true};
    window.blob64 = blob => new Promise((ok,fail)=>{
        const reader=new FileReader();
        reader.onload=()=>ok(reader.result);
        reader.onerror=fail;
        reader.readAsDataURL(blob);
    });
    window.motion = await make('#fffdf6');
    return motion.webp;
}"""


def pixels(url, mime):
    prefix, data = url.split(",", 1)
    assert prefix == f"data:{mime};base64", prefix
    return base64.b64decode(data, validate=True)


def decode(exported, fmt, expected_ms, loop):
    raw = pixels(exported["url"], "image/"+fmt)
    checks = [Image.open(BytesIO(pixels(url, "image/png"))).convert("RGB") for url in exported["refs"]]
    with Image.open(BytesIO(raw)) as im:
        assert im.format == fmt.upper() and im.size == (384, 384), (im.format, im.size)
        assert im.is_animated and im.n_frames == 24
        assert im.info.get("loop", 1) == (0 if loop else 1), im.info
        delays = []
        max_error = 0
        for i in range(im.n_frames):
            im.seek(i)
            frame = im.convert("RGB")
            delays.append(im.info["duration"])
            if i == 0:
                first = frame
            # The dancing puppet returns to centre each half beat.
            if i == 6:
                assert sum(ImageStat.Stat(ImageChops.difference(first, frame)).mean) > 8, "no motion"
            if i % 6 == 0:
                diff = ImageChops.difference(frame, checks[i//6])
                error = sum(ImageStat.Stat(diff).mean) / 3
                max_error = max(error, max_error)
                assert error < 9, (fmt, i, error)
        assert min(delays) >= 40 and sum(delays) == expected_ms, delays
    print(fmt, len(raw), "bytes,", sum(delays), "ms, loop", loop, "preview MAE", round(max_error, 2))


def decode_mp4(url, duration):
    raw = pixels(url, "video/mp4")
    assert raw[4:8] == b"ftyp" and b"avcC" in raw
    if not shutil.which("ffprobe") or not shutil.which("ffmpeg"):
        print("Browser decode passed. FFprobe / FFmpeg not installed, skipped independent decode.")
        return
    response = subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_entries",
                               "stream=width,height,codec_name,codec_type,duration,nb_read_frames",
                               "-count_frames", "-i", "pipe:0"], input=raw, capture_output=True, check=True, timeout=25)
    stream, = json.loads(response.stdout)["streams"]
    assert (stream["codec_name"], stream["codec_type"]) == ("h264", "video"), stream
    assert (stream["width"], stream["height"]) == (384, 384), stream
    assert abs(float(stream["duration"]) * 1000 - duration) < max(150, duration * .18), stream
    assert int(stream["nb_read_frames"]) >= 6, stream
    decoded = subprocess.run(["ffmpeg", "-v", "error", "-i", "pipe:0", "-vf", "scale=96:96",
                              "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"],
                             input=raw, capture_output=True, check=True, timeout=25).stdout
    size = 96 * 96 * 3
    first = Image.frombytes("RGB", (96, 96), decoded[:size])
    change = max(sum(ImageStat.Stat(ImageChops.difference(
        first, Image.frombytes("RGB", (96, 96), decoded[k:k+size]))).mean)
                 for k in range(size, len(decoded), size))
    assert change > 8, ("motion missing", change)
    print("MP4", len(raw), "bytes", stream)


def check_mp4(page):
    supported = page.evaluate("""async()=>{
        window.tracks=[];
        const proto=HTMLCanvasElement.prototype, capture=proto.captureStream;
        if(capture) proto.captureStream=function(...args) {
            const s=capture.apply(this,args);
            tracks.push(...s.getTracks());
            return s;
        };
        return motion.probeMP4();
    }""")
    print("H.264 MP4 verified", supported)
    if supported:
        for action, speed, expected, loop in (("jump",1,1680,True),("dance",1.5,960,False)):
            url = page.evaluate("""async options=>blob64(await motion.export(
                {...config,...options},"mp4",new AbortController().signal))""",
                                dict(action=action, speed=speed, loop=loop))
            decode_mp4(url, expected)
        for interrupt in ("cancel", "pagehide", "destroy"):
            assert page.evaluate("""async how=>{
                const abort=new AbortController();
                const pending=motion.export(config,"mp4",abort.signal);
                const active=tracks.some(t=>t.readyState==="live");
                if(how==="cancel")abort.abort();
                if(how==="pagehide")dispatchEvent(new Event("pagehide"));
                if(how==="destroy")motion.destroy();
                try {await pending;} catch(e) {
                    return e.name==="AbortError" && active && tracks.every(t=>t.readyState==="ended");
                }
                return false;
            }""", interrupt)
    else:
        assert page.evaluate("""async()=>{
            try {await motion.export(config,"mp4");}
            catch(e) {return e.message.includes("MP4");}
            return false;
        }""")
    # Test the actual mobile layout and availability gate in an isolated stage.
    page.set_viewport_size({"width": 320, "height": 720})
    page.add_style_tag(path=CLIENT / "magic-life.css")
    page.add_script_tag(path=CLIENT / "magic-life.js")
    page.evaluate("""async()=>{
        const area=document.createElement("div");
        document.body.replaceChildren(area);
        window.closeStage=mountMagicLife(area,{image:await fixture("white"), card:null, back:()=>{}});
    }""")
    page.wait_for_function("""document.querySelector('[data-life="formats"]').textContent.includes('MP4')""",
                           timeout=10000)
    assert page.locator('[data-life="mp4"]').is_visible() == supported
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    if supported:
        page.locator('[data-life="mp4"]').click()
        page.locator('[data-life="cancel"]').click()
        page.locator('[data-life="cancel"]').wait_for(state="hidden")
    assert page.evaluate("()=>{closeStage();return tracks.every(t=>t.readyState==='ended');}")


def check(browser):
    errors, requests = [], []
    page = browser.new_page()
    page.context.set_offline(True)
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("request", lambda req: requests.append(req.url) if req.url.startswith("http") else None)
    page.set_content('<!doctype html><canvas width="384" height="384"></canvas>')
    page.add_script_tag(path=CLIENT / "magic-motion.js")
    webp = page.evaluate(INIT)
    print(browser.version, "WebP encoder", webp)
    assert isinstance(webp, bool)
    detection = page.evaluate("""async () => {
        const test = (engine,t,cutout=true) => {
            const g=ref.getContext("2d",{willReadFrequently:true});
            engine.draw(ref,{...config,cutout},t);
            const p=g.getImageData(0,0,384,384).data;
            let red=0,y=0,opaque=true;
            for(let j=0;j<p.length;j+=4){
                if(p[j+3]!==255)opaque=false;
                if(p[j]>202 && p[j+1]<79 && p[j+2]<90){red++;y+=(j/4/384)|0;}
            }
            const at=(x,y)=>Array.from(g.getImageData(x,y,1,1).data);
            return {red,y:y/red,opaque,white:at(192,208),line:at(99,208)};
        };
        const colored=await make('#88cc99');
        const data=[test(motion,0),test(motion,.41),test(motion,0,false),test(colored,0)];
        colored.destroy();
        return data;
    }""")
    floor, peak, sheet, green = detection
    for observed in (floor, green):
        assert observed["red"] > 20_000 and observed["opaque"], observed
        assert min(observed["white"][:3]) >= 250, observed
        assert max(observed["line"][:3]) < 120, observed
    assert floor["red"] > 5*sheet["red"], detection
    assert 78 < floor["y"]-peak["y"] < 92, detection
    assert page.evaluate("""async () => {
        const stopped = new AbortController();
        const pending = motion.export(config, 'gif', stopped.signal);
        stopped.abort();
        try { await pending; } catch(e) { return e.name==='AbortError'; }
        return false;
    }""")
    if not webp:
        assert page.evaluate("""async()=>{
            try { await motion.export(config,'webp'); }
            catch(e){return e.message.includes('GIF');}
            return false;
        }""")
    for action, scene, speed, duration, loop in [
        ("jump", "sky", 1, 1680, True),
        ("dance", "forest", 1.5, 960, False),
        ("swim", "sea", .75, 2560, True),
        ("fly", "night", 1, 2160, False)
    ]:
        options = dict(action=action, scene=scene, speed=speed, loop=loop, cutout=action!="fly")
        for fmt in (("gif", "webp") if webp else ("gif",)):
            result = page.evaluate("""async ([options,fmt]) => {
                const refs=[0,.25,.5,.75,1].map(t=>{
                    motion.draw(ref,options,t);
                    return ref.toDataURL();
                });
                if(refs.pop()!==refs[0])throw Error('loop seam');
                const b=await motion.export(options,fmt,new AbortController().signal);
                return {url:await blob64(b),refs,duration:motion.duration(options)};
            }""", [options,fmt])
            assert result["duration"] == duration
            decode(result, fmt, duration, loop)
    assert page.evaluate("""async () => {
        const pending=motion.export(config,'gif');
        motion.destroy(); motion.destroy();
        try { await pending; } catch(e) { return e.name==='AbortError'; }
        return false;
    }""")
    page.evaluate("async()=>{window.motion=await make('white');}")
    check_mp4(page)
    page.evaluate("motion.destroy()")
    page.close()
    assert not requests, requests
    assert not errors, errors
    print("PASS: offline, 4 scenes, edge mask, paper, loop, timing, cancellation and cleanup")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="chrome", choices=["chrome","webkit","msedge"])
    channel = parser.parse_args().channel
    with sync_playwright() as pw:
        browser = pw.webkit.launch() if channel == "webkit" else pw.chromium.launch(channel=channel)
        try:
            check(browser)
        finally:
            browser.close()
