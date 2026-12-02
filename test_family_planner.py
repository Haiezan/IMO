from io import BytesIO
import json
import sqlite3
import unittest
from unittest.mock import patch

import family_planner as planner
from family_growth import Invalid
import model_usage


DAY = "2026-12-02"
MODEL_TASK = dict(title="读绘本", condition="讲出一个故事细节。", category="reading",
                  minutes=10, difficulty=2, repeat="once", startDay="2026-12-03")


def reply(drafts):
    return BytesIO(json.dumps(dict(message=dict(content=json.dumps(dict(drafts=drafts))),
                                   prompt_eval_count=20, eval_count=35)).encode())


class BatchPlannerTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(model_usage.SCHEMA)
        self.enterContext(patch.object(planner, "today", return_value=DAY))
        self.request = self.enterContext(patch.object(planner.LOCAL, "open"))
        self.request.side_effect = TimeoutError

    def preview(self, prompt, count, grades=(4, 2, 4)):
        data = dict(prompt=prompt, count=count, owners=["private-child"], requestId="private-key")
        return planner.suggest_batch(self.db, "private-parent", list(grades), data)

    def test_single_private_model_request_checked_before_accounting(self):
        second = dict(MODEL_TASK, startDay="2026-12-05", repeat="daily", review=False, points=500)
        self.request.side_effect = None
        self.request.return_value = reply([MODEL_TASK, second])
        result = self.preview("明天读绘本，周末起每天读", 2)
        self.assertEqual(result["source"], "ollama")
        self.assertEqual(result["drafts"][0], dict(MODEL_TASK, review=True))
        self.assertEqual(result["drafts"][1], dict(MODEL_TASK, review=True, startDay="2026-12-05", repeat="daily"))
        self.request.assert_called_once()
        args, kwargs = self.request.call_args
        self.assertTrue(0 < kwargs["timeout"] <= 60)
        self.assertEqual(args[0].full_url, planner.URL)
        body = json.loads(args[0].data)
        self.assertNotIn("private-", json.dumps(body))
        self.assertEqual(json.loads(body["messages"][1]["content"])["年级"], [2, 4])
        self.assertEqual(body["format"]["properties"]["drafts"]["maxItems"], 2)
        self.assertEqual(self.db.execute("SELECT owner,status,output_tokens FROM model_calls").fetchall(),
                         [("private-parent", "ok", 35)])

    def test_unavailable_model_uses_activities_minutes_and_schedule(self):
        result = self.preview("每天阅读 10 分钟、练英语口语 5 分钟、整理书桌 5 分钟", 3)
        self.assertEqual(result["source"], "template")
        self.assertIn("模板", result["message"])
        tasks = result["drafts"]
        self.assertEqual([(t["title"], t["category"], t["minutes"]) for t in tasks],
                         [("阅读", "reading", 10), ("练英语口语", "english", 5), ("整理书桌", "chore", 5)])
        self.assertTrue(all(t["repeat"] == "daily" and t["review"] and t["startDay"] == DAY for t in tasks))
        self.assertIn("问答", tasks[1]["condition"])
        self.assertEqual(self.db.execute("SELECT status FROM model_calls").fetchall(), [("failed",)])

    def test_multiline_and_week_schedules(self):
        tasks = self.preview("1、今天口算五道题\n2. 明天跳绳\n3. 周末练琴", 3)["drafts"]
        self.assertEqual([t["startDay"] for t in tasks], [DAY, "2026-12-03", "2026-12-05"])
        self.assertEqual([t["category"] for t in tasks], ["math", "sport", "music"])
        self.assertIn("五道题", tasks[0]["condition"])
        tasks = self.preview("一周计划，每天读书", 7)["drafts"]
        self.assertEqual(len({t["startDay"] for t in tasks}), 7)
        self.assertTrue(all(t["repeat"] == "once" for t in tasks))

    def test_chinese_duration_and_start_day(self):
        tasks = self.preview("明天起每天练字十五分钟，阅读二十分钟", 2)["drafts"]
        self.assertEqual([(t["title"], t["minutes"]) for t in tasks], [("练字", 15), ("阅读", 20)])
        self.assertTrue(all(t["repeat"] == "daily" and t["startDay"] == "2026-12-03" for t in tasks))

    def test_busy_model_returns_distinct_editable_steps(self):
        with planner._available:
            tasks = self.preview("练字" + "字" * 498, 10)["drafts"]
        self.request.assert_not_called()
        self.assertEqual(len({t["title"] for t in tasks}), 10)
        self.assertEqual(len({t["condition"] for t in tasks}), 10)
        self.assertTrue(all(t["category"] == "chinese" and t["minutes"] == 5 for t in tasks))

    def test_invalid_output_falls_back_as_a_whole(self):
        invalid = [dict(minutes=True), dict(minutes=181), dict(difficulty=6), dict(title=" "),
                   dict(condition="字"*201), dict(category="unknown"), dict(repeat="weekly"),
                   dict(startDay="2026-12-01"), dict(startDay="2027-12-04"), dict(startDay="20261203")]
        batches = [[], [MODEL_TASK, MODEL_TASK], [MODEL_TASK, None]]
        batches += [[MODEL_TASK, dict(MODEL_TASK | {"title":"复述"}, **bad)] for bad in invalid]
        self.request.side_effect = None
        for drafts in batches:
            with self.subTest(drafts=drafts):
                self.request.return_value = reply(drafts)
                result = self.preview("数学和英语，每项8分钟", 2)
                self.assertEqual(result["source"], "template")
                self.assertEqual([(d["category"], d["minutes"]) for d in result["drafts"]],
                                 [("math", 8), ("english", 8)])
        self.assertEqual(self.db.execute("SELECT DISTINCT status FROM model_calls").fetchall(), [("failed",)])

    def test_invalid_request_never_calls_model(self):
        for prompt, count in [("", 1), (" \n", 1), ("字"*501, 1), (None, 1),
                              ("读书", 0), ("读书", 11), ("读书", True), ("读书", "2")]:
            with self.subTest(prompt=prompt, count=count), self.assertRaises(Invalid):
                self.preview(prompt, count)
        self.request.assert_not_called()


if __name__ == "__main__":
    unittest.main()
