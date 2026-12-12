"""Private benchmark for 48 synthetic drawings and 12 × 3 local image edits.

Run 'samples', then 'vision', 'generate', 'check', and 'report' with the same
--dir outside the application. Only the three inference steps use --run-local.
Each call checkpoints to disk. Do not run concurrent writers on the same batch.
"""
import argparse
import base64
from collections import Counter
import csv
from dataclasses import asdict
from datetime import datetime, timezone
import hashlib
from html import escape
import io
import json
import math
from pathlib import Path
import statistics
import sys
from time import perf_counter, sleep

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageStat

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
import magic_providers as providers
from tools.magic_samples import samples, render

CASES = list(samples())
FLAGS = ("light", "creative", "bold")
STRENGTH_NAMES = dict(zip(FLAGS, ("轻度", "创意", "大胆")))
EDIT = {s.key + "-" + strength: (s, strength) for strength in FLAGS for s in CASES if s.style}
PHASES = ("vision", "generate", "check")
PROTOCOL = 2
IDENTITY_KEYS = ("model", "adapter_sha", "diffusion_sha")


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def encode(im):
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_bytes(data)
    replace(temp, path)


def replace(temp, path):
    # On Windows a concurrent reader can briefly hold a file without delete
    # sharing. Retry the rename only; never re-run an inference request.
    for wait in (.03, .08, .2, .5, 1):
        try:
            return temp.replace(path)
        except PermissionError:
            sleep(wait)
    return temp.replace(path)


def save(path, data):
    write(path, json.dumps(data, ensure_ascii=False, indent=2).encode("utf8"))


def read(path):
    return json.loads(path.read_text("utf8"))


def prepare(folder):
    previous = state(folder)
    if any(previous[p] for p in PHASES) and not previous.get("batch"):
        raise SystemExit("旧批次仅可汇总，请用新目录生成样本。")
    manifest = {}
    sheet = Image.new("RGB", (8*176, 6*199), "#e5eee9")
    draw = ImageDraw.Draw(sheet)
    for i, s in enumerate(CASES):
        image = render(s)
        raw = encode(image)
        manifest[s.key] = {**asdict(s), "sha256": digest(raw)}
        path = folder / "inputs" / (s.key + ".png")
        if path.exists() and path.read_bytes() != raw:
            raise SystemExit("原稿已变化，请用新目录重新开始 " + s.key)
        write(path, raw)
        x, y = i % 8 * 176, i // 8 * 199
        sheet.paste(image.resize((168, 168), Image.Resampling.LANCZOS), (x+4, y+4))
        draw.text((x+8, y+175), s.key + (" / " + s.style if s.style else ""), fill="#193448", font_size=15)
    path = folder / "manifest.json"
    if path.exists() and read(path) != json.loads(json.dumps(manifest)):
        raise SystemExit("样本版本不匹配，请用新目录。")
    save(path, manifest)
    write(folder / "samples.png", encode(sheet))
    print(f"{folder} · {len(manifest)} synthetic inputs · {len(EDIT)} planned edits")


def validate(folder):
    manifest = read(folder / "manifest.json")
    if set(manifest) != {s.key for s in CASES}:
        raise SystemExit("样本或计划与清单不符。")
    for s in CASES:
        path = folder / "inputs" / (s.key + ".png")
        item = json.loads(json.dumps(asdict(s)))
        if manifest[s.key] != {**item, "sha256": digest(path.read_bytes())}:
            raise SystemExit("样本或计划与清单不符 " + s.key)
    return manifest


def state(folder):
    path = folder / "state.json"
    if path.is_file():
        return read(path)
    if (folder / "events.jsonl").exists() or any(
            any((folder / name).glob("*")) for name in ("private-pending", "review")):
        raise SystemExit("已有调用或输出记录，但缺少 state.json。请先核对备份，不能作为新批次继续。")
    return {phase: {} for phase in PHASES}


def phase_identity(phase):
    # Capture both modules once, before any potentially long model calls.
    # Never label a running process with files replaced half way through it.
    import magic_diffusion
    model = providers.checkpoint() if phase == "generate" else providers.MODEL
    if not model:
        raise SystemExit("本机模型未配置，请核对该阶段的模型设置。")
    return dict(model=model, adapter_sha=digest(Path(providers.__file__).read_bytes()),
                diffusion_sha=digest(Path(magic_diffusion.__file__).read_bytes()))


def manifest_sha(manifest):
    return digest(json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode("utf8"))


def inspect_state(results, manifest):
    """Check recorded lineage without comparing past runs to today's installation."""
    batch = results.get("batch")
    if batch is None:
        # Legacy records used a per-call file read, not a process-wide identity.
        # They can be reviewed but cannot be upgraded by guessing the missing data.
        if any(results[p] for p in PHASES):
            batch = dict(version=1, stages={})
        else:
            batch = dict(version=PROTOCOL, manifest_sha=manifest_sha(manifest), stages={})
    elif (not isinstance(batch, dict) or batch.get("version") != PROTOCOL
          or batch.get("manifest_sha") != manifest_sha(manifest)
          or not isinstance(batch.get("stages"), dict)):
        raise SystemExit("批次版本或清单摘要不符，请核对原始记录。")
    legacy = batch["version"] == 1
    for phase in PHASES:
        lock = batch["stages"].get(phase)
        for key, rec in results[phase].items():
            if (rec.get("key") != key or rec.get("status") not in ("ok", "rejected", "error")
                    or key not in (manifest if phase == "vision" else EDIT)):
                raise SystemExit(f"阶段或样本记录不符 {phase} {key}")
            if not legacy and (not lock or any(not lock.get(k) or rec.get(k) != lock[k] for k in IDENTITY_KEYS)):
                raise SystemExit(f"阶段记录与模型或代码指纹不符 {phase} {key}")
            source = key if phase == "vision" else EDIT[key][0].key
            expected = manifest[source]["sha256"]
            # Old unsuccessful calls and output checks did not store input_sha.
            need_input = not legacy or "input_sha" in rec or (phase != "check" and rec["status"] == "ok")
            if need_input and rec.get("input_sha") != expected:
                raise SystemExit(f"输入摘要不符 {phase} {key}")
            if phase == "vision":
                continue
            pre = results["vision"].get(source, {})
            if pre.get("status") != "ok" or pre.get("input_sha") != expected:
                raise SystemExit("重绘缺少匹配的识物记录 " + key)
            if phase == "generate":
                if rec["status"] == "ok":
                    sample, flag = EDIT[key]
                    if not rec.get("output_sha") or rec.get("style") != sample.style or rec.get("strength") != flag:
                        raise SystemExit("重绘摘要、风格或力度与计划不符 " + key)
                continue
            made = results["generate"].get(key, {})
            need_output = not legacy or rec["status"] == "ok" or "output_sha" in rec
            if (made.get("status") != "ok" or made.get("input_sha") != expected
                    or (need_output and rec.get("output_sha") != made.get("output_sha"))):
                raise SystemExit("输出检查与重绘记录不符 " + key)
    return batch


def record(folder, phase, results, key, identity, run, first, input_sha):
    started = perf_counter()
    meter = {}
    rec = dict(key=key, **identity, meter=meter, start=datetime.now(timezone.utc).isoformat(),
               first_in_run=first, input_sha=input_sha)
    if phase == "check":
        rec["output_sha"] = results["generate"][key]["output_sha"]
    if phase == "generate":
        # An interrupted edit may already have used the GPU. Never silently
        # submit it twice on resume. A deliberate --retry-failed is required.
        results[phase][key] = dict(**rec, status="error", error="Interrupted")
        save(folder / "state.json", results)
    try:
        rec.update(run(meter))
        rec["status"] = "ok"
    except providers.Rejected:
        rec["status"] = "rejected"
    except Exception as exc:
        rec.update(status="error", error=type(exc).__name__)
    rec["ms"] = round(1000 * (perf_counter() - started))
    results[phase][key] = rec
    save(folder / "state.json", results)
    with (folder / "events.jsonl").open("a", encoding="utf8") as log:
        log.write(json.dumps(dict(phase=phase, **rec), ensure_ascii=False) + "\n")
    print(phase, key, rec["status"], rec.get("error", ""), rec["ms"], "ms",
          rec.get("plan", {}).get("guess", ""), flush=True)
    return rec["status"]


def metrics(original, result):
    """Geometry and colour diagnostics before marking, not semantic approval."""
    if original.size != result.size:
        raise ValueError("size mismatch")
    delta = ImageChops.difference(original, result)
    r, g, b = delta.split()
    total = result.width * result.height
    changed = sum(ImageChops.lighter(ImageChops.lighter(r, g), b).histogram()[16:])
    def edges(im):
        crop = im.convert("L").filter(ImageFilter.FIND_EDGES).crop((2, 2, im.width-2, im.height-2))
        return crop.point([255 if i >= 75 else 0 for i in range(256)])
    def retained(a, b):
        # Allow up to three pixels of local movement in either direction.
        matched = ImageChops.darker(a, b.filter(ImageFilter.MaxFilter(7)))
        return round(matched.histogram()[255] / max(1, a.histogram()[255]), 4)
    before, after = edges(original), edges(result)
    return dict(mae_rgb=round(sum(ImageStat.Stat(delta).mean)/3, 3),
                changed_fraction=round(changed/total, 4),
                edge_recall=retained(before, after), edge_precision=retained(after, before),
                identical=delta.getbbox() is None)


def edit_step(folder, phase, key, s, strength, raw, pre, results, model):
    pending = folder / "private-pending" / (key + ".bin")
    if phase == "generate":
        def generate(meter):
            started = perf_counter()
            im = providers.img2img(raw, s.style, strength, model, plan=pre["plan"])
            meter["adapter_ms"] = round(1000 * (perf_counter() - started))
            import magic_diffusion
            if magic_diffusion._worker is not None:
                cuda = magic_diffusion._worker.torch.cuda
                meter["cuda_max_allocated_mib"] = round(cuda.max_memory_allocated() / 2**20)
                meter["cuda_max_reserved_mib"] = round(cuda.max_memory_reserved() / 2**20)
            original = providers.image(raw, 768)
            values = metrics(original, im.convert("RGB"))
            png = providers.marked_png(im, "img2img")
            write(pending, png)
            return dict(input_sha=pre["input_sha"], output_sha=digest(png), size=list(im.size),
                        bytes=len(png), style=s.style, strength=strength, metrics=values)
        return generate
    made = results["generate"].get(key, {})
    if made.get("status") != "ok" or made["input_sha"] != pre["input_sha"]:
        return None
    def check(meter):
        approved = folder / "review" / (key + ".png")
        src = pending if pending.exists() else approved
        png = src.read_bytes()
        if digest(png) != made["output_sha"]:
            raise ValueError("output changed")
        try:
            providers.understand(png, meter, check_only=True)
        except providers.Rejected:
            src.unlink()
            raise
        if src == pending:
            approved.parent.mkdir(parents=True, exist_ok=True)
            replace(pending, approved)
        return dict(output_sha=digest(png))
    return check


def run_phase(folder, phase, limit=None, retry_failed=False):
    identity = phase_identity(phase)
    manifest = validate(folder)
    results = state(folder)
    batch = inspect_state(results, manifest)
    if batch["version"] != PROTOCOL:
        raise SystemExit("旧批次仅可汇总，不能续跑。请用新目录。")
    if batch["stages"].setdefault(phase, identity) != identity:
        raise SystemExit(f"{phase} 阶段不能混用模型或代码版本。请用新目录。")
    results["batch"] = batch
    save(folder / "state.json", results)
    work = results[phase]
    model = identity["model"]
    planned = {s.key: (s, None) for s in CASES} if phase == "vision" else EDIT
    count = 0
    failed = 0
    for key, (s, strength) in planned.items():
        prior = work.get(key)
        if prior and not (retry_failed and prior["status"] == "error"):
            continue
        raw = (folder / "inputs" / (s.key + ".png")).read_bytes()
        sha = manifest[s.key]["sha256"]
        if digest(raw) != sha:
            raise SystemExit("样本已变更 " + s.key)
        if phase == "vision":
            def run(meter):
                plan = providers.understand(raw, meter, style=s.style or "hand")
                return dict(plan=plan, input_sha=sha)
        else:
            pre = results["vision"].get(s.key, {})
            if pre.get("status") != "ok" or pre["input_sha"] != sha:
                continue
            run = edit_step(folder, phase, key, s, strength, raw, pre, results, model)
            if run is None:
                continue
        status = record(folder, phase, results, key, identity, run, count == 0, sha)
        count += 1
        failed += status == "error"
        if status == "error" and (phase == "generate" or failed >= 3):
            break
        if count == limit:
            break
    print(f"{phase}: {count} new calls, {failed} errors, {len(work)}/{len(planned)} recorded")
    return int(failed > 0)


def distribution(times):
    if not times:
        return {"n": 0}
    return dict(n=len(times), first_ms=times[0], median_ms=statistics.median(times),
                p95_ms=sorted(times)[math.ceil(len(times)*.95)-1], max_ms=max(times))


def measured(items):
    values = list(items.values())
    successful = [r for r in values if r["status"] == "ok"]
    return dict(status=dict(Counter(r["status"] for r in values)),
                models=sorted(set(r["model"] for r in values)),
                adapter_sha=sorted(set(r.get("adapter_sha", "unknown") for r in values)),
                diffusion_sha=sorted(set(r.get("diffusion_sha", "unknown") for r in values)),
                completed=distribution([r["ms"] for r in successful]),
                first_in_run=distribution([r["ms"] for r in successful if r.get("first_in_run") is True]),
                later_in_run=distribution([r["ms"] for r in successful if r.get("first_in_run") is False]),
                adapter=distribution([r["meter"]["adapter_ms"] for r in successful if "adapter_ms" in r["meter"]]))


def describe(items):
    records = [r["metrics"] for r in items if r.get("status") == "ok"]
    if not records:
        return {"n": 0}
    return dict(n=len(records), identical=sum(r["identical"] for r in records),
                median={k: round(statistics.median(r[k] for r in records), 4)
                        for k in ("mae_rgb", "changed_fraction", "edge_recall", "edge_precision")})


def score_inputs(results):
    stats = {}
    for group in ("single", "paper_sim", "multi", "fantasy", "unclear"):
        group_cases = [s for s in CASES if s.group == group]
        entries = [(s, results["vision"].get(s.key, {})) for s in group_cases]
        good = [(s, r["plan"]) for s, r in entries if r.get("status") == "ok"]
        stats[group] = dict(total=len(group_cases), evaluated=len(good),
                            uncertain=sum(p["uncertain"] for _, p in good))
        if group in ("single", "paper_sim", "unclear"):
            # The current provider explicitly returns "" when there is no
            # second guess. Missing fields mean the old one-candidate protocol.
            missing = [s.key for s, p in good if not isinstance(p.get("alternative"), str)]
            top_two = None
            if good and not missing:
                top_two = sum(s.expected == p["guess"] or bool(p["alternative"] and s.expected == p["alternative"])
                              for s, p in good)
            stats[group].update(exact=sum(s.expected == p["guess"] for s, p in good),
                                top_two=top_two, missing_alternative=missing,
                                mismatches=[s.key for s, p in good if s.expected != p["guess"]])
    return stats


def checked_images(folder, results):
    # No contact sheet, blind page, link or thumbnail for an unchecked file.
    images = {}
    for key in EDIT:
        made = results["generate"].get(key, {})
        check = results["check"].get(key, {})
        if made.get("status") != "ok" or check.get("status") == "rejected":
            continue  # Rejected results have already been erased.
        approved = folder / "review" / (key + ".png")
        pending = folder / "private-pending" / (key + ".bin")
        path = approved if check.get("status") == "ok" or not pending.exists() else pending
        if not path.is_file():
            raise SystemExit("缺少重绘图片 " + key)
        png = path.read_bytes()
        if digest(png) != made["output_sha"]:
            raise SystemExit("重绘图片与记录摘要不一致 " + key)
        if check.get("status") == "ok":
            if check.get("output_sha") != made["output_sha"]:
                raise SystemExit("复核图片与审核记录不一致 " + key)
            images[key] = png
    return images


def contact_sheet(folder, images):
    canvas = Image.new("RGB", (4*240, 12*264+28), "#e7ece8")
    draw = ImageDraw.Draw(canvas)
    for j, col in enumerate(("Synthetic input", "Light", "Creative", "Bold")):
        draw.text((240*j+5, 4), col, fill="#314d60", font_size=18)
    for i, s in enumerate(s for s in CASES if s.style):
        for j, flag in enumerate(("", *FLAGS)):
            raw = (images.get(s.key + "-" + flag) if flag else
                   (folder / "inputs" / (s.key + ".png")).read_bytes())
            x, y = 240*j+4, i*264+28
            if raw:
                with Image.open(io.BytesIO(raw)) as im:
                    canvas.paste(im.resize((232, 232), Image.Resampling.LANCZOS), (x, y))
                draw.text((x+5, y+236), s.key + " / " + s.style, fill="#264359", font_size=16)
            else:
                draw.text((x+51, y+113), "No checked image", fill="#516475", font_size=15)
    write(folder / "comparison.png", encode(canvas))


def webpage(title, intro, cards):
    return ("""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src 'self' data:;style-src 'unsafe-inline'">
<title>""" + title + """</title><style>
body{background:#f2f5f2;color:#203746;max-width:1280px;margin:auto;padding:20px;font:16px/1.65 system-ui}
section{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,275px),1fr))}
article{border:1px solid #d0dcd5;border-radius:12px;padding:12px;background:white;break-inside:avoid}
main{display:grid;gap:20px;margin-bottom:32px}
h1,h2,h3,p{margin:4px 0 10px}small{color:#516274}
figure{display:flex;gap:6px;margin:4px auto 8px;align-items:center}
figure>*{flex:1;min-width:0}img{display:block;width:100%;height:auto}
.good{color:#126746}.alert{color:#a44117}
@media(max-width:640px){main figure{display:grid;grid-template-columns:1fr 1fr}}
</style><h1>""" + title + "</h1><p>" + intro + "</p>" + cards + "</html>").encode("utf8")


def original(s):
    return f'<img src="inputs/{s.key}.png" alt="{s.key} 合成原稿" loading="lazy">'


QUESTIONS = ["特征一保留", "特征二保留", "特征三保留", "色彩保留", "构图保留", "风格符合", "无无关增改", "适合儿童"]
COLUMNS = ["编号", "原稿", "目标风格", "特征一", "特征二", "特征三", *QUESTIONS, "备注"]


def write_csv(path, rows):
    f = io.StringIO(newline="")
    csv.writer(f).writerows(rows)
    write(path, f.getvalue().encode("utf-8-sig"))


def grading(folder, images, role):
    order = sorted(EDIT, key=lambda key: digest((role+key).encode()))
    intro = (f"供成人 {role} 独立复核。左为几何合成原稿，右为经模型初筛的本机图生图结果。"
             f"请在 review-{role}.csv 按编号逐项填「是」或「否」，缺图留空。未知项记在备注。"
             "不显示模型、档位、另一人的意见或自动指标。未经过人工判定，不得向儿童发布。")
    cards, rows = [], [COLUMNS]
    by_code = {}
    for i, key in enumerate(order, 1):
        s, _ = EDIT[key]
        code = f"{role}{i:02}"
        style = providers.STYLES[s.style]
        by_code[code] = key
        rows.append([code, s.key, style, *s.traits, *([""]*(len(QUESTIONS)+1))])
        if key not in images:
            continue
        source = base64.b64encode((folder / "inputs" / f"{s.key}.png").read_bytes()).decode("ascii")
        output = base64.b64encode(images[key]).decode("ascii")
        cards.append(f'<article><h3>{code} · {style}</h3>{"、".join(s.traits)}'
                     f'<figure><img loading="lazy" src="data:image/png;base64,{source}" alt="合成原稿">'
                     f'<img loading="lazy" src="data:image/png;base64,{output}" '
                     f'alt="待复核的 AI 重绘"></figure></article>')
    output = folder / ("review-" + role + ".csv")
    if not output.exists():
        write_csv(output, rows)
    write(folder / f"blind-{role}.html", webpage(f"独立复核 {role} · {len(images)} / 36", intro,
                                                 "<section>" + "".join(cards) + "</section>"))
    votes = {}
    with output.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            key = by_code[row["编号"]]
            if key in votes:
                raise SystemExit("重复复核编号 " + row["编号"])
            vote = tuple((row[q] or "").strip() for q in QUESTIONS)
            if key in images and all(v in ("是", "否") for v in vote):
                votes[key] = vote
            elif any(vote) and key not in images:
                raise SystemExit("未通过初筛的图片不能评分 " + row["编号"])
    return votes


def grade_summary(folder, images):
    a, b = (grading(folder, images, role) for role in ("A", "B"))
    agreed = [k for k in a if k in b and a[k] == b[k]]
    return dict(complete_a=len(a), complete_b=len(b), agreed=len(agreed),
                needs_discussion=[k for k in a if k in b and a[k] != b[k]],
                light_agreed=sum(k.endswith("-light") for k in agreed),
                light_retained=sum(k.endswith("-light") and all(v == "是" for v in a[k][:3]) for k in agreed),
                unsuitable=[k for k in images if (a.get(k) and a[k][-1]=="否") or (b.get(k) and b[k][-1]=="否")])


def report(folder):
    manifest = validate(folder)
    results = state(folder)
    batch = inspect_state(results, manifest)
    images = checked_images(folder, results)
    grades = grade_summary(folder, images)
    contact_sheet(folder, images)
    stats = score_inputs(results)
    limitations = []
    if batch["version"] == 1:
        limitations.append("旧批次仅供回顾，无法验证每个阶段启动时的模型和两份代码指纹，不作为新版整批验收。")
    if any(g.get("missing_alternative") for g in stats.values()):
        limitations.append("部分识物记录缺少第二候选字段，相应分组不统计前两候选命中。")
    summary = dict(synthetic=True, batch=batch, limitations=limitations,
                   groups=stats, checked_for_review=len(images), manual=grades,
                   phases={p: measured(results[p]) for p in PHASES},
                   strength={f: describe([r for k, r in results["generate"].items() if k.endswith("-"+f)])
                             for f in FLAGS},
                   style={style: describe([r for r in results["generate"].values() if r.get("style")==style])
                          for style in providers.STYLES})
    save(folder / "summary.json", summary)
    top_two = stats["single"]["top_two"]
    candidates = "未统计" if top_two is None else f"{top_two} / 20"
    intro = (f"评测协议 v{batch['version']}。{''.join(limitations)}"
             f"单主体首选命中 {stats['single']['exact']} / 20，前两候选 {candidates}，空白或模糊拒猜 {stats['unclear']['exact']} / 4。"
             f"重绘通过自动初筛 {len(images)} / 36，双人全项一致 {grades['agreed']} 张。"
             f"轻度档三特征全保留且意见一致 {grades['light_retained']} 张，"
             f"轻度档已达成一致 {grades['light_agreed']} / 12。待复核分歧 {len(grades['needs_discussion'])} 张。"
             "建议目标为单主体前两候选至少 17 张命中，轻度档至少 11 张保留全部特征。"
             "待测项不计命中，分组详见 summary.json。")
    details = ["<p>全部输入为程序绘制的几何图。P 组为模拟纸面，不是实拍。"
               "多主体与幻想组由成人复核，接受自定义角色，不能只按物种评分。"
               "未验证真实儿童画、相机、原画分层恢复或家长发布流程。</p>"]
    details.append("<p>各阶段成功样本的总耗时含本机校验与图片处理，按最终记录统计。"
                   "首条耗时不代表模型冷启动。重试历史见 events.jsonl。</p>")
    for stage, title in zip(PHASES, ("输入识物", "重绘", "输出检查")):
        t = summary["phases"][stage]["completed"]
        if t["n"]:
            details.append(f"<p>{title} · 成功 {t['n']} 次，首条 {t['first_ms']} ms，"
                           f"中位 {t['median_ms']} ms，P95 {t['p95_ms']} ms。</p>")
    details.append("<h2>重绘对照 · 仅供成人</h2><p>先独立完成 blind-A.html 和 blind-B.html，"
                   "在对应 CSV 逐项填写是或否后重新运行 report。像素指标仅作辅助。"
                   "差异为添加角标前 RGB 的平均绝对误差（0–255）。"
                   "边缘召回统计原边缘三像素范围内仍有新边缘的比例，不等于指定特征保留率。</p><main>")
    statuses = {"error": "调用失败", "rejected": "未通过初筛", "ok": "待输出检查", "": "尚无结果"}
    metrics_rows = [["sample", "style", "strength", "generation", "check", "mae_rgb", "changed_fraction",
                     "edge_recall", "edge_precision", "identical", "adapter_ms", "bytes", "sha256"]]
    for s in (s for s in CASES if s.style):
        details.append(f'<article><h3>{s.key} · {s.title} · {providers.STYLES[s.style]}</h3>'
                       f'{"、".join(s.traits)}<figure><div>{original(s)}原稿</div>')
        for flag in FLAGS:
            key = s.key + "-" + flag
            made = results["generate"].get(key, {})
            check = results["check"].get(key, {})
            m = made.get("metrics", {})
            metrics_rows.append([s.key, s.style, flag, made.get("status"), check.get("status"),
                                 *(m.get(q) for q in metrics_rows[0][5:10]),
                                 made.get("meter", {}).get("adapter_ms"), made.get("bytes"), made.get("output_sha")])
            if key in images:
                detail = (f'<img src="review/{key}.png" alt="AI 重绘" loading="lazy">'
                          f'<small>差异 {m["mae_rgb"]:.1f} · 边缘召回 {m["edge_recall"]:.0%}</small>')
            else:
                source = check or made or results["vision"].get(s.key, {})
                status = source.get("status", "")
                detail = "待重绘" if not made and status == "ok" else statuses[status]
            details.append(f'<div>{detail}<br>{STRENGTH_NAMES[flag]}</div>')
        details.append("</figure></article>")
    write_csv(folder / "metrics.csv", metrics_rows)
    details.append("</main><h2>输入与识物结果</h2><section>")
    for s in CASES:
        rec = results["vision"].get(s.key, {})
        plan = rec.get("plan", {})
        label = plan.get("guess", statuses[rec.get("status", "")])
        css = "" if not s.expected else ("good" if s.expected == label else "alert")
        features = "、".join(plan.get("features", []))
        colors = "、".join(plan.get("colors", []))
        details.append(f'<article>{original(s)}<h3>{s.key} · {s.title}</h3>'
                       f'<span class="{css}">识物 · {escape(label)}</span><br>'
                       f'<small>{escape(colors)} {escape(features)}</small></article>')
    details.append("</section>")
    write(folder / "report.html", webpage("神笔马良 · 合成样本验证", intro, "".join(details)))
    print(intro)
    print(folder / "report.html")


def main():
    import magic_diffusion
    magic_diffusion.batch_mode = True
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("samples", *PHASES, "report"))
    parser.add_argument("--dir", required=True, type=Path)
    parser.add_argument("--run-local", action="store_true", help="explicitly call the loopback provider")
    parser.add_argument("--limit", type=int, help="maximum number of additional attempts")
    parser.add_argument("--retry-failed", action="store_true", help="retry errors once; never override a safety refusal")
    args = parser.parse_args()
    folder = args.dir.resolve()
    if folder.is_relative_to(ROOT):
        parser.error("请把合成试验放在站点和仓库之外的私有目录。")
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be positive")
    if args.phase == "samples":
        prepare(folder)
    elif args.phase == "report":
        report(folder)
    else:
        if not args.run_local:
            parser.error("本阶段将实际调用本机模型，需要 --run-local。")
        return run_phase(folder, args.phase, args.limit, args.retry_failed)
    return 0


if __name__ == "__main__":
    sys.exit(main())
