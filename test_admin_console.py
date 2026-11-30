import csv
import io
import json
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

import admin_console
import lan
import model_usage


class ConsoleTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "fixture.db"
        lan.initialize(self.path)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        with self.db:
            self.db.executemany("INSERT INTO users(id,name,salt,password) VALUES(?,?,X'',X'')",
                                [("a","=student"),("b","second")])

    def test_usage_scope_paging_export_and_migration(self):
        with model_usage.account_scope(self.db,"a","card","sample",track=True):
            for i in range(27):
                with model_usage.attempt("local" if i==0 else "codex","model") as info:
                    info.update(status="truncated" if i==0 else "ok",input=10,output=1,cached=None if i==0 else 5)
        lan.initialize(self.path)
        report=admin_console.usage(self.db,{"days":"7","page":2})
        self.assertEqual(len(report["items"]),2)
        self.assertEqual([report["total"][k] for k in ("calls","input","output","cached","cachedKnown")],[27,270,27,130,26])
        params={"owner":"a","status":"ok","provider":"codex","model":"model"}
        report=admin_console.usage(self.db,params)
        self.assertEqual([r["name"] for r in report["accounts"]],["=student"])
        self.assertEqual(report["accounts"][0]["input"],report["models"][0]["input"])
        data=list(csv.reader(io.StringIO(admin_console.usage(self.db,params,True).decode("utf-8-sig"))))
        self.assertEqual(len(data),27)
        self.assertEqual(data[1][2],"'=student")
        detail=admin_console.read(self.db,"call",{"id":report["items"][0]["id"]})
        self.assertEqual((detail["question"],len(detail["related"])),("sample",27))
        empty=admin_console.usage(self.db,{"days":"custom","start":"2020-01-01","end":"2020-01-01"})
        self.assertEqual(empty["total"]["calls"],0)
        self.assertEqual(len(empty["accounts"]),2)

    def test_account_search_history_and_explicit_labels(self):
        uid="a"
        with self.db:
            self.db.execute("INSERT INTO account_labels VALUES(?)",(uid,))
            for i in range(30):
                data=dict(id="basic-en-1-test",day="2026-11-28",grade=1,ok=True)
                self.db.execute("INSERT INTO progress VALUES(?,?,?,?)",(uid,"attempt:"+str(i),str(100+i),json.dumps(data)))
        accounts=admin_console.accounts(self.db,{"role":"test","search":"STU"})
        self.assertEqual([x["id"] for x in accounts["items"]],[uid])
        page=admin_console.read(self.db,"history",dict(id=uid,subject="en",result="1",level="1",page=2))
        self.assertEqual((page["total"],len(page["items"]),sum(x["points"] for x in page["items"])),(30,5,1))

    def test_due_reviews_pay_after_retry_and_agree_with_filtered_history(self):
        q = "2025-ihc-1-17"
        sessions = [(26,"daily",1,False),(26,"daily",2,True),
                    (28,"daily",1,False),(28,"daily",2,True),(28,"review",1,True),
                    (29,"review",1,True),(30,"daily",1,True)]
        with self.db:
            for i,(d,mode,attempt,ok) in enumerate(sessions):
                day = f"2026-11-{d}"
                row = dict(id=q,grade=1,day=day,key=f"{mode}-1-{day}",tryNo=attempt,ok=ok,gain=0)
                self.db.execute("INSERT INTO progress VALUES(?,?,?,?)",("a",f"attempt:{i}",str(i),json.dumps(row)))
        self.assertEqual(lan.grade_wallet(self.db,"a",1)["points"],30)
        page = admin_console.read(self.db,"history",{"id":"a","from":"2026-11-28","result":"1"})
        self.assertEqual([a["points"] for a in page["items"]],[0,10,0,10])

