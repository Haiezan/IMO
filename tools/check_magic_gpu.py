"""Real local pipeline integration on an isolated, generated test image only."""
import argparse
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lan
import magic_diffusion
import magic_policy
import magic_providers as providers
import magic_tasks as tasks
import magic_works as works
from family_growth import Invalid
from test_magic_tasks import house


def run(folder):
    if not os.getenv("MATHATLAS_MAGIC_DIFFUSERS") or providers.checkpoint() != magic_diffusion.MODEL:
        raise ValueError("请配置本机图生图路径及模型摘要。")
    if folder.resolve().is_relative_to(Path(__file__).resolve().parents[1]):
        raise ValueError("请使用仓库外的新私有测试目录。")
    folder.mkdir(exist_ok=False, parents=True)
    t = time.perf_counter()
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "trial.db"
        with closing(lan.connect(path)) as db:
            lan.initialize(path)
            with db:
                for name in ("test", "parent"):
                    db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,X'',X'',3)",
                               (name, name))
                db.execute("INSERT INTO administrators VALUES('parent')")
                db.execute("INSERT INTO park_settings VALUES(1,1)")
            magic_policy.assign(db, "parent", "test", magic_policy.SCOPES)
            magic_policy.configure(db, "parent", "test", dict(drawing=True, vision=True, beautify=True,
                rewards=False, points=0, xp=0, daily=1, monthly=1, revision=0))
            account = ("test", "test", False, 3)
            raw = dict(action="save", title="合成小屋", mode="free", request="save1", document=house())
            w = works.write(db, account, raw)["work"]
            params = dict(action="version", id=w["id"], version=1)
            original = works.image(db, "test", w["id"], 1)
            editable = works.read(db, "test", params)["document"]
            data = dict(action="submit", request="new1", version=1, work=w["id"], kind="beautify",
                        engine="img2img", style="watercolor", strength="creative")
            job = tasks.write(db, account, data)["task"]
            assert tasks.write(db, account, {**data, "request":"duplicate"})["task"]["id"] == job["id"]
            start = time.perf_counter()
            # Raise the cause during this synthetic diagnostic. Production only logs its type.
            row = tasks._claim(db)
            result, png = tasks._render(db, row)
            tasks._publish(db, row, result, png)
            took = time.perf_counter()-start
            assert tasks.pending(db, "test")[0]["id"] == job["id"]
            assert tasks.read(db, "test", {})["usage"]["reservedToday"] == 1
            try:
                tasks.asset(db, "test", job)
            except Invalid:
                pass
            else:
                raise AssertionError("未审核的图片不应交付。")
            new_image = tasks.preview(db, "test", job["id"])[1]
            assert png == new_image and png != original
            # Simulate the separate guardian decision only for this temporary,
            # generated fixture. Never authenticate to a running household.
            tasks.review(db, "test", job["id"], True, "parent")
            assert tasks.asset(db, "test", job)[1] == png
            child = works.write(db, account, dict(action="adopt", task=job["id"], request="adopt1"))["work"]
            assert child["sourceId"] == w["id"] and child["sourceVersion"] == 1
            assert works.image(db, "test", child["id"], 1) == png
            assert works.image(db, "test", w["id"], 1) == original
            assert works.read(db, "test", params)["document"] == editable
            usage = tasks.read(db, "test", {})["usage"]
            assert usage["usedMonth"] == usage["usedToday"] == 1 and not usage["reservedToday"]
            assert not db.execute("PRAGMA foreign_key_check").fetchall()
            calls = db.execute("SELECT provider,model,stage,elapsed_ms,status FROM magic_task_calls ORDER BY rowid").fetchall()
            assert len(calls) == 3 and all(call[-1] == "ok" for call in calls)
            import torch
            metrics = dict(gpu=torch.cuda.get_device_name(), cuda=torch.version.cuda, torch=torch.__version__,
                           max_allocated_mib=round(torch.cuda.max_memory_allocated() / 2**20),
                           max_reserved_mib=round(torch.cuda.max_memory_reserved() / 2**20),
                           worker_ms=round(took*1000), total_ms=round((time.perf_counter()-t)*1000),
                           charges=usage, calls=calls, guess=result["guess"], model=providers.checkpoint(),
                           original_sha=hashlib.sha256(original).hexdigest(),
                           generated_sha=hashlib.sha256(png).hexdigest(),
                           role="synthetic-only", approval="isolated guardian fixture")
            (folder/"original.png").write_bytes(original)
            (folder/"watercolor.png").write_bytes(png)
            (folder/"metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8")
            print(json.dumps(metrics, ensure_ascii=False))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--run-local", action="store_true", required=True)
    cli.add_argument("--dir", type=Path, required=True)
    args = cli.parse_args()
    if os.getenv("MATHATLAS_MAGIC") != "1":
        cli.error("需要在独立测试进程中启用 MATHATLAS_MAGIC=1。")
    run(args.dir)
