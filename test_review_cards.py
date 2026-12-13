import json
import sqlite3
import unittest
from unittest.mock import patch

import ai_nodes
import ai_owner
import explanation
import review_cards as cards


def reply(value, model=ai_nodes.LARGE):
    text = json.dumps(dict(idea="观察", steps=[dict(body="逐图比较")], answer=value,
                           check="代入第二幅图", review="再数一次"))
    return dict(message={"content": text, "thinking": "private"}, model=model)


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(cards.SCHEMA)
        self.data = dict(action="generate", id="2025-ihc-5-4", wrong="3", request="question-00000001")
        pool = patch.object(ai_nodes, "POOL")
        self.pool = pool.start()
        self.addCleanup(pool.stop)

    def call(self, **changes):
        return cards.handle(self.db, "student", {**self.data, **changes})

    def test_recompute_without_leaking_key_and_save_only_checked_version(self):
        phases = []
        def simulate(body, *args, **kwargs):
            phases.append(self.call(action="status")[1]["phase"])
            self.assertTrue(body["think"])
            self.assertEqual(body["model"], ai_nodes.LARGE)
            self.assertFalse(kwargs["alternatives"])
            self.assertEqual(len(body["messages"][1]["images"]), 1)
            self.assertNotIn("2025", body["messages"][1]["content"])
            return reply("9" if len(phases)==1 else "2025")
        self.pool.chat.side_effect = simulate
        code, result = self.call(answer="9")
        self.assertEqual(code, 200)
        self.assertEqual(phases, ["generating", "retry"])
        card, = result["versions"]
        self.assertEqual(card["answer"], "2025")
        self.assertTrue(card["checked"] and card["retried"] and card["thinking"])
        self.assertNotIn("private", str(result))
        self.assertEqual(self.call()[1], result)
        self.assertEqual(self.pool.chat.call_count, 2)
        self.assertFalse(self.call(action="status")[1]["phase"])
        self.assertEqual(cards.history(self.db, ("other", self.data["id"])), [])

    def test_old_error_hidden_and_failed_retry_keeps_history(self):
        self.db.execute("INSERT INTO review_cards VALUES (?,?,?,?,?)",
                        ("student", self.data["id"], "legacy", "{}", '{"answer":"9"}'))
        self.assertFalse(self.call(action="read")[1]["versions"])
        self.pool.chat.return_value = reply("2025")
        before = self.call()[1]
        self.pool.chat.side_effect = [reply("9"), dict(message=dict(content="2025"))]
        self.assertEqual(self.call(request="question-00000002", regenerate=True)[0], 422)
        self.assertEqual(self.call(action="read")[1]["versions"], before["versions"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM review_cards").fetchone()[0], 2)

    def test_manual_choice_pinned_across_retry_and_followup(self):
        self.assertEqual(self.call(model="codex")[0], 400)
        self.pool.chat.assert_not_called()
        self.pool.chat.side_effect = [reply("2025"), reply("4", explanation.MODEL),
                                      reply("2025", explanation.MODEL), reply("解释", explanation.MODEL)]
        self.call()
        key = "question-00000002"
        code, result = self.call(model=explanation.MODEL, request=key)
        self.assertEqual(code, 200)
        self.assertEqual([v["model"] for v in result["versions"]], [explanation.MODEL, ai_nodes.LARGE])
        code, result = self.call(action="ask", step=0, version=key, request="question-00000003", question="为什么？")
        self.assertEqual(code, 200)
        self.assertEqual([len(v["turns"]) for v in result["versions"]], [1, 0])
        for call in self.pool.chat.call_args_list[1:]:
            self.assertEqual(call.args[0]["model"], explanation.MODEL)
            self.assertFalse(call.args[0]["think"])
            self.assertFalse(call.kwargs["alternatives"])

    def test_four_star_truncation_and_recovery(self):
        self.pool.chat.side_effect = [dict(done_reason="length"), reply("B")]
        self.assertEqual(self.call(id="2025-ihc-1-3")[0], 200)
        self.assertTrue(all(c.args[0]["think"] for c in self.pool.chat.call_args_list))

    def test_failed_easy_problem_retries_with_thinking(self):
        self.pool.chat.side_effect = [reply("1", explanation.MODEL), reply(9)]
        code, result = self.call(id="2025-ihc-1-1")
        self.assertEqual(code, 200)
        self.assertEqual(result["versions"][0]["answer"], "9")
        self.assertEqual([(c.args[0]["model"], c.args[0]["think"]) for c in self.pool.chat.call_args_list],
                         [(explanation.MODEL, False), (ai_nodes.LARGE, True)])

    def test_two_truncations_and_offline_selection_save_nothing(self):
        self.pool.chat.return_value = dict(done_reason="length")
        self.assertEqual(self.call()[0], 503)
        self.assertEqual(self.pool.chat.call_count, 2)
        self.pool.chat.side_effect = OSError("offline")
        with patch.object(explanation, "codex_solution") as cli:
            self.assertEqual(self.call(model=explanation.MODEL)[0], 503)
            cli.assert_not_called()
        self.assertEqual(self.call(action="read")[1]["versions"], [])

    def test_comparison(self):
        for value in ("0.5", "５０％", "答案是1/2。"):
            self.assertTrue(cards.agrees(value, {"answer": "1/2"}))
        for value in ("", "9 或 2025", "2025，实际是9", "20250"):
            self.assertFalse(cards.agrees(value, {"answer": "2025"}))
        self.assertTrue(cards.agrees("B", dict(options=["东", "西"], answer="西")))
        self.assertTrue(cards.agrees("3", dict(answer="3或5")))

    @patch.object(ai_owner, "OWNER", {"name": "test", "studentLessons": True})
    def test_subscriptions_require_confirmation_and_only_send_catalog_id(self):
        self.assertEqual(self.call(action="read")[1]["subscriptions"], explanation.SUBSCRIPTION_MODELS)
        with patch.object(ai_owner, "remote") as remote:
            for i, model in enumerate(explanation.SUBSCRIPTION_MODELS):
                key = "subscription-0000" + str(i)
                self.assertEqual(self.call(model=model)[0], 403)
                self.assertEqual(self.call(id="basic-x", model=model, confirmSubscription=True)[0], 403)
                remote.assert_not_called()
                remote.return_value = dict(provider="codex", model=model, text=reply("2025")["message"]["content"])
                for _ in range(2):
                    code, result = self.call(model=model, request=key, confirmSubscription=True,
                                             text="student data", wrong="secret")
                    self.assertEqual(code, 200)
                    self.assertEqual(result["versions"][0]["model"], model)
                remote.assert_called_once_with("card", self.data["id"], model=model)
                remote.reset_mock()
            self.pool.chat.return_value = reply("追问")
            code, _ = self.call(action="ask", step=0, version=key, request="subscription-ask1", question="为什么？")
            self.assertEqual(code, 200)
            remote.assert_not_called()
            self.assertEqual(self.pool.chat.call_args.args[0]["model"], ai_nodes.LARGE)

    def test_subscription_opt_out_and_no_paid_retry(self):
        for enabled in (False, True):
            with patch.object(ai_owner, "OWNER", dict(name="test", studentLessons=enabled)), \
                    patch.object(ai_owner, "remote") as remote:
                remote.return_value = dict(provider="codex", model=explanation.CODEX_MODEL,
                                           text=reply("9")["message"]["content"])
                self.assertEqual(self.call(model=explanation.CODEX_MODEL, confirmSubscription=True)[0],
                                 422 if enabled else 403)
                self.assertEqual(remote.call_count, int(enabled))
                self.assertEqual(self.call(action="read")[1]["versions"], [])
                self.pool.chat.assert_not_called()

    def test_bridge_allows_only_named_models_and_original_material(self):
        with patch.object(explanation, "codex_solution", return_value=(200, {"text":"ok"})) as cli:
            for model in ("arbitrary", None, {"model":"custom"}):
                with self.assertRaises(ValueError):
                    ai_owner.dispatch("card", self.data["id"], model)
            cli.assert_not_called()
            for model in explanation.SUBSCRIPTION_MODELS:
                ai_owner.dispatch("card", self.data["id"], model)
                self.assertEqual(cli.call_args.kwargs["model"], model)
                images, prompt = cli.call_args.args
                self.assertEqual(len(images), 1)
                self.assertEqual(set(json.loads(prompt)), {"grade", "topic", "text"})
