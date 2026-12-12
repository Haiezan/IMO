"""Exercise real HTTP responses against disposable family databases."""
import hashlib
import json
import os
import time
import unittest
from contextlib import closing
from http.client import HTTPConnection
from unittest.mock import patch

import lan
import progress_sync
import test_progress_validation as validation


class ProgressSyncTests(unittest.TestCase):
    server = validation.HttpChecks.server

    def setUp(self):
        self.enterContext(patch.dict(os.environ, MATHATLAS_PROGRESS_SYNC="1"))
        self.host, self.path, self.headers = validation.HttpChecks.student_server(self)
        self.enterContext(progress_sync.observe(self.host))
        self.db = self.enterContext(closing(lan.connect(self.path)))

    def request(self, since="", *, headers=None, post=None, legacy=False, status=200):
        headers = dict(self.headers if headers is None else headers)
        if not legacy:
            headers.update({"X-Progress-Sync":"1", "X-Progress-Version":since})
        if post is not None:
            headers.update({"Origin":f"http://127.0.0.1:{self.host.server_port}", "Content-Type":"application/json"})
        with closing(HTTPConnection("127.0.0.1", self.host.server_port, timeout=10)) as client:
            client.request("POST" if post is not None else "GET", "/api/progress",
                           json.dumps({"owner":"sample","rows":post}) if post is not None else None, headers)
            response = client.getresponse()
            self.assertEqual(response.status, status)
            return json.loads(response.read())

    def test_idle_does_not_recalculate_or_skip_authentication(self):
        first = self.request()
        self.assertEqual(first["sync"], "full")
        with patch.object(lan, "progress_summary", side_effect=AssertionError("idle recalculation")):
            self.assertEqual(self.request(first["version"]),
                             dict(owner="sample", sync="unchanged", version=first["version"]))
            self.assertEqual(self.request(first["version"], headers={}, status=401), {})
        with self.db:
            self.db.execute("DELETE FROM sessions")
        self.request(first["version"], status=401)

    def test_delta_matches_legacy_results_even_with_older_stamps_and_deletes(self):
        first = self.request()
        self.request(post=[dict(name="target:1",value=2,stamp="99"),dict(name="target:3",value=3,stamp="1")])
        added = self.request(first["version"])
        self.assertEqual(added["sync"],"delta")
        self.assertEqual([r["name"] for r in added["rows"]], ["target:3","target:1"])
        with self.db:
            self.db.execute("UPDATE progress SET value='4' WHERE name='target:3'")
            self.db.execute("DELETE FROM progress WHERE name='target:1'")
            self.db.execute("INSERT INTO progress VALUES('sample','draft:photo','','image')")
        changed = self.request(added["version"])
        self.assertEqual(changed["rows"],[dict(name="target:3",stamp="1",value=4)])
        self.assertEqual(changed["removed"],["target:1"])
        self.assertEqual(changed["base"],added["version"])
        self.assertEqual({k:v for k,v in changed.items() if k not in ("version","base","sync","removed")},
                         self.request(legacy=True))
        # A second device may still be at the older revision.
        self.assertEqual(self.request(first["version"])["rows"],changed["rows"])

    def test_external_commit_grade_ledger_study_and_daily_boundary(self):
        first = self.request()
        day = lan.homework.today()
        with self.db:
            self.db.execute("UPDATE users SET grade=4 WHERE id='sample'")
            self.db.execute("INSERT INTO english_events VALUES('sample','days',?)", (json.dumps(day),))
            self.db.execute("""INSERT INTO family_ledger(owner,actor,day,title,reason,points,xp,grade)
                VALUES('sample','sample',?,'task','test',9,9,3)""",(day,))
        result = self.request(first["version"])
        self.assertEqual((result["sync"],result["rows"],result["grade"]),("delta",[],4))
        self.assertEqual(result["wallet"]["points"],9)
        self.assertEqual(result["englishStudy"]["days"],[day])
        with patch.object(lan.homework,"today",return_value="2043-01-02"):
            tomorrow = self.request(result["version"])
        self.assertEqual(tomorrow["sync"],"delta")
        self.assertEqual(tomorrow["homework"]["day"],"2043-01-02")

    def test_eviction_account_separation_oversized_manifest_and_opt_out(self):
        cache = self.host.progress_revisions
        cache.MAX_COUNT = 1
        first = self.request()
        with self.db:
            self.db.execute("INSERT INTO users VALUES('other','other',X'',X'',3)")
            self.db.execute("INSERT INTO sessions VALUES(?,?,?)",
                            (hashlib.sha256(b"other").hexdigest(),"other",time.time()+600))
        other = self.request(first["version"],headers={"Cookie":lan.COOKIE+"_student=other"})
        self.assertEqual((other["sync"],other["owner"]),("full","other"))
        self.assertEqual(self.request(first["version"])["sync"],"full")
        self.assertEqual(len(cache.saved),1)
        cache.MAX_BYTES = 1
        large = self.request()
        self.assertEqual(cache.size,0)
        self.assertEqual(self.request(large["version"])["sync"],"unchanged")
        self.request(post=[dict(name="target:1",stamp="1",value=1)])
        self.assertEqual(self.request(large["version"])["sync"],"full")
        with patch.dict(os.environ,MATHATLAS_PROGRESS_SYNC="0"):
            self.assertEqual(self.request(large["version"]), self.request(legacy=True))

    def test_invalid_row_is_localized_before_writing_the_batch(self):
        response = self.request(post=[dict(name="target:1",stamp="1",value=1),
                                      dict(name="target:3",stamp="2",value=0)],status=400)
        self.assertEqual(response["invalidRow"],1)
        self.assertEqual(self.request()["rows"],[])
