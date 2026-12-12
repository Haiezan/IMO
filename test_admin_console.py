import csv
import io
import json
import tempfile
import unittest
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path

import admin_console
import family_growth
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

    def test_dashboard_collects_outstanding_work_across_dates_for_ordinary_students(self):
        empty = admin_console.read(self.db,"dashboard",{})
        self.assertEqual((empty["reviews"],empty["recent"]),([],[]))
        with self.db:
            self.db.execute("INSERT INTO users(id,name,salt,password) VALUES('parent','Parent',X'',X'')")
            self.db.execute("INSERT INTO administrators VALUES('parent')")
            self.db.execute("INSERT INTO account_labels VALUES('b')")
            self.db.execute("INSERT INTO student_profile_controls VALUES('a','小林',1)")
            self.db.execute("""INSERT INTO family_tasks(id,owner,title,condition,category,difficulty,minutes,
                points,review,startDay,repeat) VALUES(1,'a','阅读','一篇','reading',1,10,3,1,'2025-01-01','daily')""")
            self.db.executemany("""INSERT INTO family_checkins(task,day,note,status,version) VALUES(1,?,'',?,1)""",
                                [("2025-01-01","pending"),("2025-01-02","approved"),("2025-01-03","pending")])
            self.db.execute("INSERT INTO family_rewards(id,owner,title,cost) VALUES(1,'parent','家庭活动',3)")
            self.db.execute("""INSERT INTO family_redemptions(reward,day,status,buyer,approvedOn)
                VALUES(1,'2025-01-01','pending','a','2025-01-02')""")
            self.db.execute("""INSERT INTO homework_checkins(owner,day,grade,slot,fingerprint,photo,score,feedback,stars,ai_graded)
                VALUES('a','2025-01-01',2,1,'pending',X'',0,'',0,0)""")
            for owner in ("a","b","parent"):
                record = dict(day="2025-01-01",id="basic-zh-1-ink",inkPending=True)
                self.db.execute("INSERT INTO progress VALUES(?,'attempt:old','0',?)",(owner,json.dumps(record)))
            for i in range(2):
                record = dict(day=empty["today"],id="basic-zh-1-ink",inkPending=False)
                self.db.execute("INSERT INTO progress VALUES('a',?,?,?)",(f"attempt:{i}",str(i+1),json.dumps(record)))
        dashboard = admin_console.read(self.db,"dashboard",{})
        self.assertEqual(dashboard["reviews"], [dict(id="a",name="=student",studentName="小林",grade=3,
                         checkins=2,homework=1,ink=1,redemptions=1)])
        self.assertEqual((dashboard["students"],dashboard["attempts"],dashboard["recent"][0]["todayAttempts"]),(1,2,2))

    def test_today_counts_match_active_accounts_even_with_future_attempts(self):
        day = date.fromisoformat(admin_console.read(self.db,"dashboard",{})["today"])
        with self.db:
            self.db.execute("INSERT INTO account_labels VALUES('b')")
            self.db.execute("INSERT INTO users(id,name,salt,password) VALUES('c','future',X'',X'')")
            for owner,offsets in (("a",[-1,0,0,1]),("b",[0]),("c",[1])):
                for i,offset in enumerate(offsets):
                    answer = dict(day=(day+timedelta(days=offset)).isoformat(),id="basic-zh-1-w1",ok=True)
                    self.db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                                    (owner,f"attempt:{i}",str(i),json.dumps(answer)))
        dashboard = admin_console.read(self.db,"dashboard",{})
        self.assertEqual((dashboard["students"],dashboard["attempts"]),(2,3))
        self.assertEqual({r["id"]:r["todayAttempts"] for r in dashboard["recent"]},{"a":2,"b":1})
        active = admin_console.accounts(self.db,{"active":"1","role":"student"})
        self.assertEqual([(r["id"],r["todayAttempts"],r["attempts"]) for r in active["items"]],[("a",2,3)])

    def test_pending_homework_excludes_real_zero_scores_and_paginates_after_filtering(self):
        with self.db:
            self.db.executemany("""INSERT INTO homework_checkins(owner,day,grade,slot,fingerprint,photo,score,
                feedback,stars,ai_graded,parent_score) VALUES('a',?,?,1,?,X'',0,'',0,?,?)""",
                [(f"2025-02-{i:02}",2 if i==1 else 3,str(i),int(i==27),0 if i==28 else None)
                 for i in range(1,29)])
        query = dict(id="a",status="pending")
        page = admin_console.read(self.db,"homework",dict(query,page=2))
        self.assertEqual((page["total"],[r["day"] for r in page["items"]]),(26,["2025-02-01"]))
        self.assertEqual(admin_console.read(self.db,"homework",dict(query,level="3"))["total"],25)
        self.assertEqual(admin_console.read(self.db,"homework",{"id":"a"})["total"],28)
        self.assertEqual(admin_console.read(self.db,"dashboard",{})["reviews"][0]["homework"],26)

    def test_pending_redemptions_follow_buyer_and_only_filter_parent_history(self):
        parent, student = ("b","second",1,3), ("a","=student",0,3)
        with self.db:
            self.db.execute("INSERT INTO administrators VALUES('b')")
            self.db.executemany("INSERT INTO family_rewards(id,owner,title,cost) VALUES(?,'b','图书',5)",
                                [(i,) for i in range(1,28)])
            self.db.executemany("INSERT INTO family_redemptions(reward,day,status,buyer) VALUES(?,'2025-01-01',?,'a')",
                                [(i,"pending" if i<27 else "fulfilled") for i in range(1,28)])
        query = dict(owner="a",redemptionScope="pending",redemptionPage="2")
        page = family_growth.read(self.db,parent,query)[1]
        self.assertEqual((page["redemptionTotal"],[r["reward"] for r in page["redemptions"]]),(26,[1]))
        self.assertEqual(family_growth.read(self.db,student,query)[1]["redemptionTotal"],27)
        self.assertEqual(family_growth.read(self.db,parent,{"owner":"a"})[1]["redemptionTotal"],27)
        with self.db:
            self.db.execute("UPDATE family_redemptions SET status='fulfilled' WHERE reward=1")
        page = family_growth.read(self.db,parent,query)[1]
        self.assertEqual((page["redemptionPage"],len(page["redemptions"])),(1,25))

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
                data=dict(id="basic-en-1-w1",day="2026-11-28",grade=1,ok=True)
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

