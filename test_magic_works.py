"""Layered drawing and backup checks, using only generated data and isolated SQLite files."""
import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import hashlib
import io
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
from unittest import TestCase
from unittest.mock import patch
import zipfile

from PIL import Image, ImageDraw, PngImagePlugin

from family_growth import Invalid
import lan
import magic_backup
import magic_policy
import magic_works as works


def encoded(im):
    buf = io.BytesIO()
    text = PngImagePlugin.PngInfo()
    text.add_text("Description", "private-camera-metadata")
    im.save(buf, format="PNG", pnginfo=text)
    return works.PNG_URL + base64.b64encode(buf.getvalue()).decode("ascii")


def painting(y=25, color="#EE0000", layer_kind="paint"):
    im = Image.new("RGBA", (400, 180))
    ImageDraw.Draw(im).line((35, y, 230, y), fill=color, width=6)
    return dict(width=im.width, height=im.height, background="#FFFFFF",
                ink=[dict(points=[[35, y], [230, y]])],
                layers=[dict(name="手绘", visible=True, locked=False, opacity=1,
                             kind=layer_kind, image=encoded(im))])


class MagicWorks(TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.seed = Path(folder.name) / "seed.sqlite3"
        with patch.dict(os.environ, MATHATLAS_MAGIC="1"):
            lan.initialize(cls.seed)
        with closing(lan.connect(cls.seed)) as db, db:
            for person in ("a", "b", "parent"):
                db.execute("INSERT INTO users(id,name,salt,password) VALUES(?,?,X'',X'')", (person, person))
            db.execute("INSERT INTO administrators(owner) VALUES('parent')")

    def setUp(self):
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.path = self.dir / "family.sqlite3"
        self.db = self.enterContext(closing(lan.connect(self.path)))
        with closing(lan.connect(self.seed)) as source:
            source.backup(self.db)
        self.a = ("a", "A", 0, 3)
        self.b = ("b", "B", 0, 5)
        self.input = dict(action="save", request="draft001", mode="daily",
                          title="给小雨的信", document=painting())

    def save(self, **values):
        return works.write(self.db, self.a, {**self.input, **values})["work"]

    def manage(self, work, action, request, **changes):
        data = dict(action=action, id=work["id"], revision=work["revision"], request=request, **changes)
        return works.write(self.db, self.a, data)

    def test_migration_is_repeatable_and_does_not_change_other_tables(self):
        self.db.execute("INSERT INTO progress VALUES('a','target:3','t','5')")
        self.db.commit()
        self.save()
        works.initialize(self.db)
        works.initialize(self.db)
        self.assertEqual(self.db.execute("SELECT count(*) FROM magic_work_schema").fetchone()[0], 1)
        self.assertEqual(self.db.execute("SELECT value FROM progress").fetchone()[0], "5")
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])
        self.assertEqual(works.read(self.db, "a", {})["total"], 1)

    def test_layers_private_metadata_composition_and_export(self):
        doc = painting()
        doc["layers"][0]["opacity"] = .5
        doc["layers"].append(dict(name="秘密", locked=True, visible=False, kind="import",
                                  image=encoded(Image.new("RGBA", (400, 180), "blue")), opacity=1))
        w = self.save(document=doc)
        params = {"id": w["id"], "version": "1"}
        full = works.read(self.db, "a", {**params, "action": "version"})["document"]
        self.assertEqual(full["width"], 400)
        self.assertEqual(len(full["layers"]), 2)
        self.assertFalse(full["layers"][1]["visible"])
        self.assertNotIn("ink", full)
        for layer in full["layers"]:
            self.assertNotIn(b"private-camera", base64.b64decode(layer["image"][len(works.PNG_URL):]))
        raw = works.image(self.db, "a", w["id"], 1)
        with Image.open(io.BytesIO(raw)) as im:
            self.assertEqual(im.getpixel((45, 25)), (246, 127, 127))
            self.assertEqual(im.getpixel((45, 100)), (255, 255, 255))
        mime, thumb = works.asset(self.db, "a", {**params, "kind": "thumb"})
        self.assertEqual(mime, "image/png")
        with Image.open(io.BytesIO(thumb)) as im:
            self.assertEqual(im.size, (320, 144))
        mime, raw_zip = works.asset(self.db, "a", {**params, "kind": "bundle"})
        self.assertEqual(mime, "application/zip")
        with zipfile.ZipFile(io.BytesIO(raw_zip)) as archive:
            self.assertEqual(archive.read("image.png"), raw)
            drawing = json.loads(archive.read("drawing.json"))
            self.assertNotIn("owner", drawing)
            for layer in drawing["document"]["layers"]:
                self.assertTrue(archive.read(layer["file"]).startswith(b"\x89PNG"))

    def test_rolling_draft_history_and_proof(self):
        draft = self.save(draft=True)
        key = draft["id"]
        doc = painting(40)
        self.save(id=key, revision=1, request="save2", document=doc, draft=True)
        only = works.read(self.db, "a", {"action": "detail", "id": key})
        self.assertEqual([r["version"] for r in only["versions"]], [2])
        # A second device can finish the same persisted drawing, without a
        # second transfer of the pen path. Later edits never change that image.
        del doc["ink"]
        self.save(id=key, revision=2, request="finish", document=doc)
        self.assertTrue(works.evidence(self.db, "a", key, 3)["eligible"])
        first = works.image(self.db, "a", key, 3)
        self.save(id=key, revision=3, request="save4", document=painting(60), draft=True)
        self.save(id=key, revision=4, request="save5", document=painting(90))
        detail = works.read(self.db, "a", {"action": "detail", "id": key})
        self.assertEqual([r["version"] for r in detail["versions"]], [5, 3])
        self.assertEqual(works.image(self.db, "a", key, 3), first)
        self.assertNotEqual(works.image(self.db, "a", key, 5), first)
        with self.assertRaises(Invalid):
            works.image(self.db, "a", key, 2)

    def test_original_requires_visible_brush_marks_and_is_deduplicated(self):
        shapes = [painting(layer_kind="import"), painting(layer_kind="template"),
                  painting(), painting(), painting(), painting(color="#FFFFFF")]
        shapes[2]["layers"][0]["visible"] = False
        shapes[3]["layers"][0]["opacity"] = 0
        shapes[4]["ink"] = [{"points": [[0, 5], [120, 5]]}]
        with self.db:
            self.db.execute("INSERT INTO magic_policy VALUES('a',1,0,0,1,1,1,3,30,1)")
        def finish(request, doc):
            return works.write(self.db, self.a, {**self.input, "request": request, "document": doc},
                               finish=magic_policy.finish)["reward"]
        for i, doc in enumerate(shapes):
            self.assertEqual(finish(f"ignored{i}", doc), {})
        self.assertEqual(finish("original", painting())["points"], 1)
        self.assertEqual(finish("recolor", painting(color="green")), {})
        self.assertEqual(finish("new", painting(y=55))["points"], 0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM magic_originals").fetchone()[0], 2)
        self.assertEqual(self.db.execute("SELECT points,xp FROM family_ledger").fetchall(), [(1, 1)])

    def test_owner_checks_and_separate_deduplication(self):
        w = self.save()
        used = works.usage(self.db, "a")
        for mode in ("thumb", "image", "bundle"):
            with self.assertRaises(Invalid) as ex:
                works.asset(self.db, "b", {"id": w["id"], "kind": mode})
            self.assertEqual(ex.exception.status, 404)
        for action in ("detail", "version"):
            with self.assertRaises(Invalid):
                works.read(self.db, "b", dict(action=action, id=w["id"]))
        with self.assertRaises(Invalid):
            works.write(self.db, self.b, dict(self.input, id=w["id"], revision=1))
        with self.assertRaises(Invalid):
            works.write(self.db, self.a, dict(self.input, owner="b"))
        with self.assertRaises(Invalid):
            works.write(self.db, ("parent", "家长", 1, 3), self.input)
        self.assertEqual(works.read(self.db, "b", {})["total"], 0)
        other = works.write(self.db, self.b, self.input)["work"]
        self.assertNotEqual(other["id"], w["id"])
        self.assertEqual(works.usage(self.db), used * 2)
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_receipts_conflicts_favorites_search_copies_and_reference_cleanup(self):
        w = self.save()
        self.assertEqual(self.save(), w)
        self.assertEqual(self.save(client="after-reload", generation="new-lease"), w)
        query = dict(action="receipt", request=self.input["request"])
        self.assertEqual(works.read(self.db, "a", query)["work"], w)
        self.assertIsNone(works.read(self.db, "b", query)["work"])
        with self.assertRaises(Invalid) as ex:
            self.save(title="different")
        self.assertEqual(ex.exception.status, 409)
        used = works.usage(self.db, "a")
        copy = self.manage(w, "copy", "copy")["work"]
        self.assertEqual(works.usage(self.db, "a"), used)
        self.assertFalse(works.evidence(self.db, "a", copy["id"], 1)["eligible"])
        changed = self.manage(w, "rename", "rename", title="新版")["work"]
        with self.assertRaises(Invalid) as ex:
            self.manage(w, "favorite", "stale", favorite=True)
        self.assertEqual(ex.exception.status, 409)
        starred = self.manage(changed, "favorite", "star", favorite=True)["work"]
        self.assertEqual(works.read(self.db, "a", dict(q="新版", kind="favorite"))["items"], [starred])
        self.assertEqual(works.read(self.db, "a", dict(action="detail", id=w["id"]))["related"], [copy])
        self.assertEqual(works.read(self.db, "a", dict(limit="1", page="2"))["total"], 2)
        self.manage(starred, "delete", "erase")
        with self.assertRaises(Invalid) as ex:
            self.save()
        self.assertEqual(ex.exception.status, 410)
        self.assertEqual(works.usage(self.db), used)
        self.assertTrue(works.image(self.db, "a", copy["id"], 1))
        detached = works.read(self.db, "a", {})["items"][0]
        self.assertIsNone(detached["sourceId"])
        self.manage(detached, "delete", "delete2")
        self.assertEqual(works.usage(self.db), 0)
        self.assertEqual(list((works.private_dir(self.db) / "objects").iterdir()), [])
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_validation_quota_and_transaction_rollback(self):
        docs = [painting() for _ in range(9)]
        docs[0]["width"] = 2049
        docs[1]["width"] = 300
        docs[2]["layers"] *= 7
        docs[3]["background"] = "invalid"
        docs[4]["layers"][0]["image"] = "data:image/webp;base64,AA=="
        docs[5]["layers"][0]["visible"] = 1
        docs[6]["layers"][0]["image"] = works.PNG_URL + "AA=="
        docs[7]["layers"][0]["opacity"] = float("nan")
        docs[8]["ink"][0]["points"][0] = [-1, 0]
        for doc in docs:
            with self.assertRaises(Invalid):
                self.save(document=doc)
        with patch.object(works, "OWNER_LIMIT", 1), self.assertRaises(Invalid) as ex:
            self.save()
        self.assertEqual(ex.exception.status, 507)
        def refuse(*args):
            self.assertTrue(self.db.in_transaction)
            raise Invalid(403, "暂停")
        with self.assertRaises(Invalid):
            works.write(self.db, self.a, self.input, authorize=refuse)
        with self.assertRaises(Invalid):
            works.write(self.db, self.a, self.input, finish=refuse)
        self.assertEqual(works.usage(self.db), 0)
        self.assertEqual(works.read(self.db, "a", {})["total"], 0)
        self.assertEqual(list((works.private_dir(self.db) / "objects").iterdir()), [])

    def test_two_clients_racing_one_revision(self):
        w = self.save()
        def submit(request):
            args = dict(self.input, request=request, id=w["id"], revision=1)
            with closing(lan.connect(self.path)) as db:
                try:
                    return works.write(db, self.a, args)["work"]["version"]
                except Invalid as exc:
                    return exc.status
        with ThreadPoolExecutor(max_workers=3) as pool:
            # Different devices compete for a single version.
            self.assertEqual(sorted(pool.map(submit, ["editA", "editB"])), [2, 409])
            repeated = list(pool.map(submit, ["editC", "editD"]))
            self.assertEqual(repeated, [409, 409])
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_orphan_collector_retains_referenced_files(self):
        w = self.save()
        directory = works.private_dir(self.db) / "objects"
        orphan = directory / ("f" * 32)
        orphan.write_bytes(b"orphan")
        for f in directory.iterdir():
            os.utime(f, (0, 0))
        works.initialize(self.db)
        self.assertFalse(orphan.exists())
        self.assertTrue(works.image(self.db, "a", w["id"], w["version"]))

    def test_backup_requires_stopped_new_directory_verifies_files_and_supports_restore(self):
        w = self.save()
        original = works.image(self.db, "a", w["id"], w["version"])
        taskdir = works.private_dir(self.db) / "tasks"
        taskdir.mkdir(exist_ok=True)
        key = "c" * 48
        (taskdir / key).write_bytes(original)
        with self.db:
            self.db.execute("""INSERT INTO magic_tasks(id,owner,work,version,kind,engine,style,strength,subject,
                model,policy,digest,state,stage,created,updated,expires,object_key,bytes,content_hash)
                VALUES('t','a',?,1,'beautify','palette','','','','test',1,'test','Pending','review',1,1,?, ?,?,?)""",
                (w["id"], int(time.time())+300, key,len(original), hashlib.sha256(original).hexdigest()))
        target = self.dir / "snapshot"
        with self.assertRaises(ValueError):
            magic_backup.backup(self.path, target)
        report = magic_backup.backup(self.path, target, stopped=True)
        self.assertEqual(magic_backup.verify(target), report)
        self.assertGreaterEqual(report["files"], 4)
        with self.assertRaises(FileExistsError):
            magic_backup.backup(self.path, target, stopped=True)
        archived = target / self.path.name
        with closing(sqlite3.connect(archived.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
            self.assertEqual(works.image(db, "a", w["id"], w["version"]), original)
        (target / (archived.name + ".magic") / "tasks" / key).write_bytes(b"changed")
        with self.assertRaises(ValueError):
            magic_backup.verify(target)
        self.assertTrue(works.image(self.db, "a", w["id"], 1))

    def test_backup_before_first_installation(self):
        db = self.dir / "old.db"
        with closing(sqlite3.connect(db)) as conn:
            conn.execute("CREATE TABLE users(id TEXT PRIMARY KEY)")
        result = magic_backup.backup(db, self.dir / "previous", stopped=True)
        self.assertEqual(result["files"], 0)
