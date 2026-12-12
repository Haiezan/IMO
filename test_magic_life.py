"""Character card tests using temporary SQLite files, generated paint layers and no model."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import os
from pathlib import Path
import shutil
import tempfile
import threading
import unittest
from unittest.mock import patch

from family_growth import Invalid
import lan
import magic_life as life
import magic_policy as policy
import magic_works as works
from test_magic_works import painting


class MagicLife(unittest.TestCase):
    child = ("a", "画家", 0, 3)
    other = ("b", "作者", 0, 3)
    parent = ("p", "家长", 1, 3)

    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.seed = Path(folder.name) / "seed.sqlite3"
        with patch.dict(os.environ, MATHATLAS_MAGIC="1"):
            lan.initialize(cls.seed)
        with closing(lan.connect(cls.seed)) as db:
            life.initialize(db)
            with db:
                db.executemany("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,X'',X'',3)",
                               [a[:2] for a in (cls.child, cls.other, cls.parent)])
                db.execute("INSERT INTO administrators(owner) VALUES('p')")
                db.execute("INSERT INTO park_settings VALUES(1,1)")
            for account in (cls.child, cls.other):
                work = works.write(db,account,dict(action="save", request="save", mode="free",
                                   title="小鱼", document=painting(layer_kind="import")))["work"]
                if account == cls.child:
                    cls.source = work
                else:
                    cls.unrelated = work

    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(folder) / "test.sqlite3"
        self.db = self.enterContext(closing(lan.connect(self.path)))
        with closing(lan.connect(self.seed)) as db:
            db.backup(self.db)
        shutil.copytree(str(self.seed)+".magic", str(self.path)+".magic")
        self.data = dict(owner="a", action="save", work=self.source["id"], version=1, revision=0,
                         name="云朵·邮差", personality="curious", actionName="swim", scene="sea",
                         speed=.75, loop=True, cutout=False, **self.lease(self.child))

    def lease(self, account, client="board"):
        result = policy.session(self.db, account, dict(action="open", client=client))
        return dict(client=client, generation=result["generation"])

    def save(self, **changes):
        return life.write(self.db,self.child,{**self.data, **changes})["card"]

    def delete(self, revision, version=1):
        return life.write(self.db,self.child,dict(action="delete", owner="a", work=self.source["id"],
                                                  version=version, revision=revision))

    def detail(self, version=1):
        return life.read(self.db,"a",dict(action="detail",work=self.source["id"],version=str(version)))["card"]

    def items(self, owner="a"):
        return life.read(self.db,owner,dict(action="list"))["items"]

    def test_private_imported_card_reopens_without_awards_or_tasks(self):
        self.assertIsNone(self.detail())
        card = self.save()
        self.assertEqual(set(card), set(life.FIELDS))
        self.assertTrue(type(card["loop"]) is bool and type(card["cutout"]) is bool)
        self.assertEqual(card["revision"], 1)
        self.assertGreater(card["updated"],0)
        self.assertEqual(self.items(),[card])
        self.assertEqual(self.detail(),card)
        self.assertEqual(self.items("b"),[])
        self.assertIsNone(life.read(self.db,"b",dict(action="detail",work=card["work"],version="1"))["card"])
        with closing(lan.connect(self.path)) as reopened:
            life.initialize(reopened)
            self.assertEqual(life.read(reopened,"a",{})["items"],[card])
            for table in ("family_ledger", "magic_claims", "magic_stamps", "magic_badges",
                          "magic_task_usage", "magic_tasks"):
                self.assertEqual(reopened.execute(f"SELECT count(*) FROM {table}").fetchone(), (0,), table)
            self.assertFalse(reopened.execute("PRAGMA foreign_key_check").fetchall())

    def test_idempotent_save_edit_delete_and_recreation_conflicts(self):
        first = self.save()
        self.assertEqual(self.save(),first)
        self.assertEqual(self.save(revision=1),first)
        with self.assertRaises(Invalid) as stale:
            self.save(name="不同昵称")
        self.assertEqual(stale.exception.status,409)
        revised = self.save(revision=1,name="Little Dragon",personality="brave",speed=1.5,loop=False)
        self.assertEqual(revised["revision"],2)
        self.assertEqual(self.save(revision=1,name="Little Dragon",personality="brave",speed=1.5,loop=False),revised)
        for operation in (lambda:self.save(revision=1,name="旧草稿"),lambda:self.delete(1),lambda:self.delete(0)):
            with self.assertRaises(Invalid):
                operation()
        self.assertEqual(self.delete(2),dict(deleted=True))
        self.assertEqual(self.delete(2),dict(deleted=True))
        self.assertIsNone(self.detail())
        created = self.save(name="新伙伴")
        self.assertGreater(created["revision"],2)
        with self.assertRaises(Invalid):
            self.delete(2)
        self.assertEqual(self.detail(),created)

    def test_versions_recent_order_and_source_deletion(self):
        with patch.object(life, "time") as clock:
            clock.time_ns.side_effect = [1000000001,1000000002,1000000003]
            self.save()
            next_work = works.write(self.db,self.child,dict(action="save", request="next", mode="free",
                         id=self.source["id"], revision=1, title="大鱼", document=painting(52)))["work"]
            second = self.save(version=2, actionName="jump", scene="forest", speed=1)
            self.assertEqual(self.items()[0],second)
            changed = self.save(revision=1, name="鱼鱼", personality="gentle", actionName="fly",scene="sky")
            self.assertEqual(self.items(),[changed,second])
            self.assertEqual(self.detail(2),second)
        self.delete(changed["revision"])
        works.write(self.db,self.child,dict(action="delete",request="remove",id=next_work["id"],
                                            revision=next_work["revision"]))
        self.assertEqual(self.items(),[])
        self.assertEqual(self.db.execute("SELECT count(*) FROM magic_life_deletions").fetchone(),(0,))
        self.assertFalse(self.db.execute("PRAGMA foreign_key_check").fetchall())
        self.assertTrue(works.image(self.db,"b",self.unrelated["id"],1))

    def test_no_draft_generated_or_cross_student_sources(self):
        draft = works.write(self.db,self.child,dict(action="save",mode="free",request="unsaved",
                            title="草稿",draft=True,document=painting(41)))["work"]
        generated = works.write(self.db,self.child,dict(action="copy",request="copy",
                                id=self.source["id"],revision=1))["work"]
        # Exercise a non-drawing branch without calling a provider.
        with self.db:
            self.db.execute("UPDATE magic_works SET kind='image' WHERE owner='a' AND id=?", (generated["id"],))
        for key in (draft["id"],generated["id"],self.unrelated["id"]):
            with self.assertRaises(Invalid) as invalid:
                self.save(work=key)
            self.assertEqual(invalid.exception.status,404)
        with self.assertRaises(Invalid):
            self.save(version=2)
        with self.assertRaises(Invalid):
            life.read(self.db,"b",dict(action="list",owner="a"))
        with self.assertRaises(Invalid):
            self.save(owner="b")
        with self.assertRaises(Invalid):
            life.write(self.db,self.parent,{**self.data,"owner":"p"})
        self.assertEqual(self.items(),[])

    def test_saved_version_can_be_used_when_latest_is_a_draft(self):
        latest = works.write(self.db,self.child,dict(action="save",request="autosave",mode="free",
                        id=self.source["id"],revision=1,title="小鱼",draft=True,document=painting(66)))["work"]
        self.assertTrue(latest["draft"])
        card = self.save()
        self.assertEqual(self.detail(),card)
        self.assertIsNone(self.detail(latest["version"]))
        with self.assertRaises(Invalid) as rejected:
            self.save(version=latest["version"])
        self.assertEqual(rejected.exception.status,404)

    def test_login_recheck_active_lease_and_deletion_without_play_time(self):
        def revoked(db):
            self.assertTrue(db.in_transaction)
            return None
        with self.assertRaises(Invalid) as exc:
            life.write(self.db,self.child,self.data,current_account=revoked)
        self.assertEqual(exc.exception.status,401)
        with self.assertRaises(Invalid):
            self.save(generation="old")
        with self.assertRaises(Invalid):
            self.save(**self.lease(self.other))
        saved = self.save()
        with self.db:
            self.db.execute("INSERT INTO magic_policy VALUES('a',0,0,0,0,1,1,3,30,1)")
        with self.assertRaises(Invalid) as paused:
            self.save(revision=1,name="水花")
        self.assertEqual(paused.exception.status,403)
        self.assertEqual(self.detail(),saved)
        policy.session(self.db,self.child,{**self.data,"action":"stop"})
        deletion = dict(owner="a",action="delete",revision=1,work=self.source["id"],version=1)
        with patch.dict(os.environ,MATHATLAS_MAGIC="archive"):
            with self.assertRaises(Invalid):
                life.write(self.db,self.child,deletion,current_account=revoked)
            self.assertEqual(life.write(self.db,self.child,deletion,current_account=lambda db:self.child),
                             dict(deleted=True))
            self.assertIsNone(self.detail())
            self.assertTrue(works.image(self.db,"a",self.source["id"],1))

    def test_nickname_and_enum_validation(self):
        invalid = dict(name=("", "甲"*17, "<script>", "a--b", "我叫小明", "联系·我", "邮 箱",
                             "https://example", "ＷＷＷ", "13812345678","一二三四五六", "小鱼\n", "x@a.cn"),
                       speed=(True, "1", 1.25, float("nan")), loop=(0,"true"),cutout=(1,None),
                       personality=("smart",), actionName=("walk",), scene=("swamp",),
                       revision=(True,"0",-1), version=(True,0,"1.5"), work=("",None,"/abc"))
        for key, values in invalid.items():
            for value in values:
                with self.subTest(key=key,value=value), self.assertRaises(Invalid):
                    self.save(**{key:value})
        for required in ("name","speed","revision","cutout","loop","client","generation","owner"):
            with self.assertRaises(Invalid):
                life.write(self.db,self.child,{k:v for k,v in self.data.items() if k!=required})
        self.assertEqual(self.items(),[])
        self.assertEqual(self.save(name="燕",actionName="dance",scene="night")["name"],"燕")

    def test_concurrent_changes_preserve_the_winning_revision(self):
        other = self.lease(self.child,"tablet")
        for revision in (0,1):
            sync = threading.Barrier(2, timeout=15)
            def save_once(payload):
                with closing(lan.connect(self.path)) as db:
                    sync.wait()
                    try:
                        return life.write(db,self.child,{**self.data,**payload,"revision":revision})["card"]
                    except Invalid as error:
                        self.assertEqual(error.status,409)
                        return None
            names = ("燕子","雨滴") if revision == 0 else ("小星","小月")
            with ThreadPoolExecutor(2) as pool:
                results = list(pool.map(save_once, (dict(name=names[0]),dict(name=names[1],**other))))
            self.assertEqual(results.count(None),1)
            self.assertEqual(self.items(),[card for card in results if card])
            self.assertEqual(self.detail()["revision"],revision+1)

    def test_limit_is_per_student_only_new_cards_count(self):
        self.save()
        for i in range(1,101):
            clone = works.write(self.db,self.child,dict(action="copy",request=f"copy{i}",
                                id=self.source["id"],revision=1))["work"]
            if i<100:
                self.save(work=clone["id"])
        with self.assertRaises(Invalid) as full:
            self.save(work=clone["id"])
        self.assertEqual(full.exception.status,409)
        self.assertEqual(len(self.items()),100)
        self.assertEqual(self.save(revision=1,name="大鱼")["revision"],2)
        life.write(self.db,self.other,{**self.data,**self.lease(self.other),
                                       "owner":"b","work":self.unrelated["id"]})
        self.assertEqual(len(self.items("b")),1)
        self.delete(2)
        self.save(work=clone["id"])
        self.assertEqual(len(self.items()),100)
