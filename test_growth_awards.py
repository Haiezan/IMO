from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import json

import growth_awards as awards
import growth_journey
import lan


class GrowthAwardsTests(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)/"family.db"
        lan.initialize(self.path)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        awards.initialize(self.db)
        self.clock = patch.object(awards,"today",return_value="2026-12-03")
        self.clock.start()
        self.addCleanup(self.clock.stop)
        self.child = ("child","学生",0,1)
        self.parent = ("parent","家长",1,2)
        with self.db:
            self.db.executemany("INSERT INTO users(id,name,grade,salt,password) VALUES(?,?,1,0,0)",
                                [(n,n) for n in ("child","sibling","parent")])
            self.db.execute("INSERT INTO administrators VALUES('parent')")

    def snapshot(self, account=None, **extra):
        with closing(lan.connect(self.path)) as db:
            return awards.sync(db,account or self.child,dict(action="syncAwards",**extra))

    def test_concurrent_backfill_correction_requalification_and_private_history(self):
        days = ["2026-11-01","2026-11-08","2026-11-15","2026-11-22"]
        with self.db:
            tid = self.db.execute("""INSERT INTO family_tasks(owner,title,condition,category,difficulty,minutes,
                        points,review,startDay,repeat) VALUES('child','整理书桌','摆好书和笔','chore',1,3,3,1,?,'daily')""",
                        (days[0],)).lastrowid
            self.db.executemany("""INSERT INTO family_checkins(task,day,note,status,version,approvedOn)
                                 VALUES(?,?,'','approved',1,?)""",[(tid,d,d) for d in days])
        with ThreadPoolExecutor(2) as pool:
            results=list(pool.map(lambda _:self.snapshot(), range(2)))
        self.assertEqual(results[0],results[1])
        earned=next(b for b in results[0][1]["awards"] if b["key"].startswith("chore.weeks"))
        self.assertEqual((earned["progress"],earned["unlockedOn"],earned["firstEarned"]),(4,days[-1],days[-1]))
        updated = tuple(replace(r,stages=((4,(4,8),"家庭贡献","稀有"),)) if r.key=="chore.weeks" else r
                        for r in awards.RULES)
        with patch.object(awards,"RULES",updated):
            old=next(b for b in self.snapshot()[1]["awards"] if b["key"]==earned["key"])
            new=next(b for b in self.snapshot(self.parent,owner="sibling")[1]["awards"] if b["key"]==earned["key"])
            self.assertEqual((old["ruleVersion"],old["target"],old["unlockedOn"]),(1,4,days[-1]))
            self.assertEqual((new["ruleVersion"],new["target"],new["unlockedOn"]),(2,8,None))
        with self.db:
            self.db.execute("UPDATE family_checkins SET status='undone',approvedOn=NULL WHERE task=? AND day=?",(tid,days[-1]))
        corrected=next(b for b in self.snapshot(self.parent,owner="child")[1]["awards"] if b["key"]==earned["key"])
        self.assertEqual((corrected["corrected"],corrected["progress"],corrected["unlockedOn"]),(True,3,None))
        with self.db:
            self.db.execute("UPDATE family_checkins SET status='approved',approvedOn='2026-12-01' WHERE task=? AND day=?",(tid,days[-1]))
        restored=next(b for b in self.snapshot()[1]["awards"] if b["key"]==earned["key"])
        self.assertEqual((restored["unlockedOn"],restored["firstEarned"]),("2026-12-01",days[-1]))
        self.snapshot()
        self.assertEqual([action for action, in self.db.execute("SELECT action FROM growth_award_history ORDER BY id")],
                         ["earned","corrected","restored"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0],0)
        self.assertEqual(self.snapshot(owner="sibling")[0],403)
        sibling=self.snapshot(self.parent,owner="sibling")[1]
        self.assertFalse(any(b["unlockedOn"] for b in sibling["awards"]))

    def test_math_uses_verified_answers_and_all_three_due_rounds(self):
        qid="2025-ihc-1-1"
        answer=growth_journey.math_bank()[qid]["answer"]
        study=[("2026-11-01","不确定"),("2026-11-02",answer),("2026-11-05",answer),("2026-11-12",answer),
               ("2026-11-13","不确定")]
        with self.db:
            for day,attempt in study:
                key="review-1-"+day
                row=dict(id=qid,grade=1,input=attempt,key=key,day=day,tryNo=1,ok=False)
                self.db.execute("INSERT INTO progress VALUES('child',?,?,?)",("attempt:"+key+":"+qid,day,json.dumps(row)))
        badge = next(b for b in self.snapshot()[1]["awards"] if b["key"]=="review.math/1/0/")
        self.assertEqual(badge["unlockedOn"],"2026-11-12")
        with self.db:
            self.db.execute("UPDATE progress SET value=json_set(value,'$.tryNo',2) WHERE owner='child' AND stamp='2026-11-05'")
        badge = next(b for b in self.snapshot()[1]["awards"] if b["key"]=="review.math/1/0/")
        self.assertTrue(badge["corrected"])
        self.assertIsNone(badge["unlockedOn"])

    def test_series_year_isolation_and_read_only_game_keepsakes(self):
        with self.db:
            for year in (2025,2026):
                self.db.execute("INSERT INTO growth_pages VALUES('child','year',?,'student','我记得…',1,'child',?)",
                                (f"{year}-01-01",f"{year}-03-01"))
            self.db.execute("INSERT INTO duel_badges VALUES('child',2,'reader')")
            self.db.execute("INSERT INTO expedition_keepsakes VALUES('child',2,?)",
                            (json.dumps(dict(room="private-room",team=[dict(name="private teammate")])),))
            self.db.execute("INSERT INTO skyline_cities VALUES('child',2,?)",(json.dumps(dict(badges={"P01":{"at":1710000000}})),))
            for n,topic in enumerate((0,0,1,2,3)):
                review=dict(completedOn=f"2026-11-0{n+1}",scores=[1,1,1,1] if n<4 else [0,0,1,0])
                self.db.execute("""INSERT INTO oral_lessons(id,owner,grade,topic,turns,review)
                                  VALUES(?,'child',2,?,'[]',?)""",(f"lesson{n}",topic,json.dumps(review)))
        data=self.snapshot()[1]
        self.assertEqual({b["period"] for b in data["awards"] if b["key"].startswith("journal.year/") and b["unlockedOn"]},
                         {"2025","2026"})
        oral = next(b for b in data["awards"] if b["key"]=="oral.topics/3/0/")
        self.assertEqual(oral["unlockedOn"],"2026-11-04")
        self.assertEqual(len(data["gameKeepsakes"]),3)
        self.assertNotIn("private",json.dumps(data))
        self.assertEqual(self.db.execute("SELECT count(*) FROM park_time_days").fetchone()[0],0)
        self.assertFalse(self.db.execute("SELECT 1 FROM progress WHERE name LIKE 'draw:%'").fetchone())

    def test_merge_old_award_rows_without_second_grant_and_restore_on_account_evidence(self):
        def lesson(grade,topic,day):
            review=dict(completedOn=day,scores=[1,1,1,1])
            self.db.execute("""INSERT INTO oral_lessons(id,owner,grade,topic,turns,review)
                VALUES(?,'child',?,?,'[]',?)""",(str(grade)+"-"+str(topic),grade,topic,json.dumps(review)))
        with self.db:
            for g,day,active in [(1,"2026-08-03",1),(2,"2026-09-23",0)]:
                aid=self.db.execute("""INSERT INTO growth_awards(owner,series,stage,grade,period,rule_version,
                    first_earned,current_proof,witness,active) VALUES('child','oral.topics',3,?,'',1,?,?,?,?)""",
                    (g,day,day,"旧结课凭证",active)).lastrowid
                self.db.execute("INSERT INTO growth_award_history(award,action,changed_at,proof_day,witness) VALUES(?,?,?,?,?)",
                                (aid,"earned" if active else "corrected",day,day,"旧结课凭证"))
            self.db.execute("UPDATE users SET grade=7 WHERE id='child'")
        def badge():
            matches=[a for a in self.snapshot()[1]["awards"] if a["key"].startswith("oral.topics/")]
            self.assertEqual(len(matches),1)
            return matches[0]
        old=badge()
        self.assertTrue(old["retained"])
        self.assertEqual([o["wasActive"] for o in old["origins"]],[True,False])
        with self.db:
            lesson(1,0,"2026-10-01")
            lesson(2,0,"2026-10-02") # The same slot in two grades has two different named topics.
            lesson(4,2,"2026-10-03")
            lesson(6,2,"2026-10-04") # Free conversation is one topic across grades.
        now=badge()
        self.assertFalse(now["retained"])
        self.assertEqual((now["firstEarned"],now["unlockedOn"]),("2026-08-03","2026-10-03"))
        with self.db:
            self.db.execute("UPDATE oral_lessons SET review=NULL WHERE grade=2")
        self.assertTrue(badge()["corrected"])
        with self.db:
            lesson(7,1,"2026-11-02")
        self.assertEqual(badge()["unlockedOn"],"2026-11-02")
        recorded=self.db.execute("SELECT count(*) FROM growth_award_history").fetchone()
        badge()
        self.assertEqual(self.db.execute("SELECT count(*) FROM growth_award_history").fetchone(),recorded)
        self.assertEqual(self.db.execute("SELECT count(*) FROM growth_awards WHERE series='oral.topics'").fetchone()[0],2)
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0],0)
