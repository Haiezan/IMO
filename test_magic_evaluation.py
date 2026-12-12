"""Private evaluation protocol checks with synthetic, offline test doubles only."""
from contextlib import redirect_stdout
import copy
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image

import magic_diffusion
from tools import magic_evaluation as evaluation


class EvaluationProtocol(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(redirect_stdout(io.StringIO()))
        cases = evaluation.CASES[:2]
        self.keys = [s.key for s in cases]
        self.edits = [s.key + "-light" for s in cases]
        self.enterContext(patch.object(evaluation, "CASES", cases))
        self.enterContext(patch.object(evaluation, "EDIT", dict(zip(self.edits, [(s,"light") for s in cases]))))
        self.enterContext(patch.object(evaluation, "render", side_effect=lambda s:
            Image.new("RGB", (96,96), "ivory" if s == cases[0] else "skyblue")))
        # Isolate the code signatures from any concurrent edits in the project.
        self.adapter = self.folder / "adapter.fixture"
        self.diffusion = self.folder / "diffusion.fixture"
        self.adapter.write_bytes(b"provider-1")
        self.diffusion.write_bytes(b"diffusion-1")
        providers = evaluation.providers
        self.enterContext(patch.object(providers, "__file__", str(self.adapter)))
        self.enterContext(patch.object(magic_diffusion, "__file__", str(self.diffusion)))
        self.enterContext(patch.object(magic_diffusion, "_worker", None))
        self.enterContext(patch.object(providers, "MODEL", "fixture-vision"))
        self.checkpoint = self.enterContext(patch.object(providers, "checkpoint", return_value="fixture-image"))
        self.vision = self.enterContext(patch.object(providers, "understand", side_effect=self.plan))
        self.generate = self.enterContext(patch.object(providers, "img2img",
                                             return_value=Image.new("RGB", (96,96), "pink")))
        self.enterContext(patch.object(providers, "marked_png", side_effect=lambda image, engine:evaluation.encode(image)))
        evaluation.prepare(self.folder)
        self.state = self.folder / "state.json"
        self.summary = self.folder / "summary.json"

    def plan(self, raw, meter, **kw):
        if kw.get("check_only"):
            return {}
        return {"guess":evaluation.CASES[0].expected, "alternative":evaluation.CASES[1].expected,
                "uncertain":False}

    def complete(self):
        for phase in evaluation.PHASES:
            self.assertEqual(evaluation.run_phase(self.folder, phase), 0)

    def test_first_request_sees_lock_and_running_process_keeps_initial_fingerprints(self):
        def replace_files(raw, meter, **kw):
            saved = evaluation.read(self.state)
            self.assertEqual(saved["batch"]["stages"]["vision"]["adapter_sha"],
                             evaluation.digest(b"provider-1"))
            self.adapter.write_bytes(b"provider-2")
            self.diffusion.write_bytes(b"diffusion-2")
            return self.plan(raw,meter,**kw)
        self.vision.side_effect = replace_files
        self.assertEqual(evaluation.run_phase(self.folder,"vision"), 0)
        old = self.state.read_bytes()
        for rec in evaluation.read(self.state)["vision"].values():
            self.assertEqual(rec["adapter_sha"], evaluation.digest(b"provider-1"))
            self.assertEqual(rec["diffusion_sha"], evaluation.digest(b"diffusion-1"))
        for source, engine in ((b"provider-2",b"diffusion-1"),(b"provider-1",b"diffusion-2")):
            self.adapter.write_bytes(source)
            self.diffusion.write_bytes(engine)
            with self.assertRaises(SystemExit):
                evaluation.run_phase(self.folder,"vision")
        self.assertEqual(self.vision.call_count, 2)
        self.assertEqual(self.state.read_bytes(), old)

    def test_per_phase_resume_retry_and_model_change(self):
        self.assertEqual(evaluation.run_phase(self.folder,"vision",limit=1), 0)
        with patch.object(evaluation.providers, "MODEL", "other"):
            with self.assertRaises(SystemExit):
                evaluation.run_phase(self.folder, "vision")
        evaluation.run_phase(self.folder, "vision")
        self.assertEqual(self.vision.call_count, 2)
        self.generate.side_effect = ValueError("synthetic error")
        self.assertEqual(evaluation.run_phase(self.folder,"generate"), 1)
        self.checkpoint.return_value = "different-image"
        with self.assertRaises(SystemExit):
            evaluation.run_phase(self.folder,"generate",retry_failed=True)
        self.assertEqual(self.generate.call_count, 1)
        self.checkpoint.return_value = "fixture-image"
        self.generate.side_effect = None
        self.assertEqual(evaluation.run_phase(self.folder,"generate",retry_failed=True), 0)
        self.assertEqual(self.generate.call_count, 3)
        evaluation.run_phase(self.folder,"check",limit=1)
        with patch.object(evaluation.providers, "MODEL", "other"):
            with self.assertRaises(SystemExit):
                evaluation.run_phase(self.folder, "check")
        evaluation.run_phase(self.folder,"check")
        evaluation.report(self.folder)
        result = evaluation.read(self.summary)
        self.assertEqual(result["batch"]["version"], 2)
        self.assertEqual(result["groups"]["single"]["top_two"], 2)
        self.assertEqual(result["groups"]["single"]["exact"], 1)
        self.assertEqual(result["checked_for_review"], 2)
        for role in "AB":
            html = (self.folder / f"blind-{role}.html").read_text("utf8")
            self.assertEqual(html.count('src="data:image/png;base64,'), 4)
            self.assertNotIn('src="inputs/', html)
        self.assertEqual(result["limitations"], [])

    def test_report_checks_lineage_before_publishing_review_files(self):
        self.complete()
        original = evaluation.read(self.state)
        for phase, field in (("vision","input_sha"), ("generate","input_sha"),
                             ("check","input_sha"), ("generate","output_sha"),
                             ("check","output_sha"), ("check","diffusion_sha"),
                             ("vision","adapter_sha"), ("generate","model")):
            with self.subTest(phase=phase,field=field):
                corrupted = copy.deepcopy(original)
                key = self.keys[0] if phase == "vision" else self.edits[0]
                corrupted[phase][key][field] = "a"*64
                evaluation.save(self.state,corrupted)
                with self.assertRaises(SystemExit):
                    evaluation.report(self.folder)
                self.assertFalse(self.summary.exists())
                self.assertFalse((self.folder/"blind-A.html").exists())
        for phase,key in (("vision",self.keys[0]),("generate",self.edits[0])):
            orphan = copy.deepcopy(original)
            del orphan[phase][key]
            evaluation.save(self.state,orphan)
            with self.assertRaises(SystemExit):
                evaluation.report(self.folder)
        evaluation.save(self.state,original)
        path = self.folder/"review"/(self.edits[0]+".png")
        path.write_bytes(b"wrong image")
        with self.assertRaises(SystemExit):
            evaluation.report(self.folder)
        self.assertFalse((self.folder/"comparison.png").exists())

    def test_consistent_replacement_of_both_manifest_and_input_cannot_resume(self):
        evaluation.run_phase(self.folder,"vision",limit=1)
        path = self.folder/"manifest.json"
        modified = evaluation.read(path)
        key = self.keys[1]
        raw = evaluation.encode(Image.new("RGB",(96,96),"black"))
        (self.folder/"inputs"/(key+".png")).write_bytes(raw)
        modified[key]["sha256"] = evaluation.digest(raw)
        evaluation.save(path,modified)
        with self.assertRaises(SystemExit):
            evaluation.run_phase(self.folder,"vision")
        with self.assertRaises(SystemExit):
            evaluation.report(self.folder)
        self.assertEqual(self.vision.call_count,1)

    def test_legacy_records_can_only_be_reported_and_never_infer_missing_candidate(self):
        self.complete()
        previous = evaluation.read(self.state)
        del previous["batch"]
        for stage in evaluation.PHASES:
            for rec in previous[stage].values():
                del rec["diffusion_sha"]
                if stage == "check":
                    del rec["input_sha"]
        del previous["vision"][self.keys[0]]["plan"]["alternative"]
        previous["vision"][self.keys[1]]["adapter_sha"] = "legacy"
        evaluation.save(self.state,previous)
        evidence = {p:p.read_bytes() for p in (self.state,self.folder/"events.jsonl",self.folder/"manifest.json")}
        self.vision.reset_mock()
        self.generate.reset_mock()
        evaluation.report(self.folder)
        report = evaluation.read(self.summary)
        self.assertEqual(report["batch"]["version"],1)
        self.assertTrue(report["limitations"])
        self.assertEqual(report["groups"]["single"]["exact"],1)
        self.assertEqual(report["groups"]["single"]["missing_alternative"],[self.keys[0]])
        self.assertIsNone(report["groups"]["single"]["top_two"])
        self.assertIn("前两候选 未统计",(self.folder/"report.html").read_text("utf8"))
        for phase in evaluation.PHASES:
            with self.assertRaises(SystemExit):
                evaluation.run_phase(self.folder,phase,retry_failed=True)
        with self.assertRaises(SystemExit):
            evaluation.prepare(self.folder)
        for path, before in evidence.items():
            self.assertEqual(path.read_bytes(), before)
        self.vision.assert_not_called()
        self.generate.assert_not_called()

    def test_missing_state_does_not_authorize_starting_over(self):
        evaluation.run_phase(self.folder,"vision",limit=1)
        self.state.unlink()
        with self.assertRaises(SystemExit):
            evaluation.run_phase(self.folder,"vision")
        self.assertEqual(self.vision.call_count,1)
        self.assertFalse(self.state.exists())

    def test_pending_and_rejected_results_not_used_as_approved_images(self):
        evaluation.run_phase(self.folder,"vision")
        evaluation.run_phase(self.folder,"generate")
        evaluation.report(self.folder)
        self.assertEqual(evaluation.read(self.summary)["checked_for_review"],0)
        self.vision.side_effect = evaluation.providers.Rejected("synthetic refusal")
        evaluation.run_phase(self.folder,"check",limit=1)
        self.vision.side_effect = self.plan
        evaluation.run_phase(self.folder,"check",retry_failed=True)
        evaluation.report(self.folder)
        self.assertEqual(evaluation.read(self.summary)["checked_for_review"],1)
        self.assertFalse((self.folder/"private-pending"/(self.edits[0]+".bin")).exists())
        self.assertNotIn("review/"+self.edits[0]+".png",(self.folder/"report.html").read_text("utf8"))
