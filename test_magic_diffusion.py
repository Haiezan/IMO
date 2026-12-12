"""Offline adapter contract tests. Never import CUDA or fetch model weights."""
import hashlib
from io import BytesIO
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from PIL import Image

import magic_diffusion as local
import magic_providers as providers
from tools import magic_gpu_setup as setup


class DownloadRecovery(TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory())).resolve()
        self.target = self.root / "README.md"
        self.partial = self.root / "README.md.incomplete"
        self.enterContext(patch.object(setup, "HASHES", {}))
        self.enterContext(patch.object(setup, "CARD", hashlib.sha256(b"verified").hexdigest()))
        self.fetch = self.enterContext(patch.object(setup.urllib.request, "urlopen"))
        self.enterContext(patch("builtins.print"))

    def response(self, raw):
        stream = BytesIO(raw)
        stream.status = 200
        stream.geturl = lambda: "https://example.invalid/fixture"
        return stream

    def test_disconnect_and_invalid_digest_do_not_block_retry(self):
        self.fetch.side_effect = [TimeoutError(), self.response(b"truncated"), self.response(b"verified")]
        for error in (TimeoutError, ValueError):
            with self.assertRaises(error):
                setup.download(self.root)
            self.assertFalse(self.partial.exists())
            self.assertFalse(self.target.exists())
        setup.download(self.root)
        setup.download(self.root)
        self.assertEqual(self.fetch.call_count, 3)
        self.assertEqual(self.target.read_bytes(), b"verified")

    def test_complete_staged_download_is_reused_after_rename_failure(self):
        self.fetch.return_value = self.response(b"verified")
        with patch.object(Path, "rename", side_effect=PermissionError()):
            with self.assertRaises(PermissionError):
                setup.download(self.root)
        self.assertEqual(self.partial.read_bytes(), b"verified")
        setup.download(self.root)
        self.assertEqual(self.target.read_bytes(), b"verified")
        self.assertFalse(self.partial.exists())
        self.fetch.assert_called_once()

    def test_preexisting_incomplete_file_is_preserved(self):
        self.partial.write_bytes(b"other process")
        with self.assertRaisesRegex(ValueError, "移到模型目录外"):
            setup.download(self.root)
        self.assertEqual(self.partial.read_bytes(), b"other process")
        self.assertFalse(self.target.exists())
        self.fetch.assert_not_called()


class OfflineAdapter(TestCase):
    def setUp(self):
        env = patch.dict(os.environ, MATHATLAS_MAGIC_DIFFUSERS="isolated",
                         MATHATLAS_MAGIC_SD_MODEL=local.UNET)
        env.start()
        self.addCleanup(env.stop)
        buf = BytesIO()
        sample = Image.new("RGB", (120, 240), "teal")
        sample.paste("yellow", (15, 20, 40, 45))
        sample.save(buf, "PNG")
        self.raw = buf.getvalue()

    def test_manifest_and_model_gate(self):
        self.assertEqual(providers.checkpoint(), local.MODEL)
        with patch.dict(os.environ, MATHATLAS_MAGIC_SD_MODEL="0123456789"):
            self.assertFalse(providers.checkpoint())
            with self.assertRaises(providers.Unavailable):
                providers.img2img(self.raw, "hand", "light", local.MODEL)
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path / "extra.bin").write_bytes(b"unexpected")
            self.assertRaises(ValueError, local.verify, path)

    def test_no_implicit_fallback_or_untrusted_prompt(self):
        plan = dict(guess="小猫", uncertain=False, subject="untrusted")
        self.assertIn("kitten", local.prompt("book", plan))
        self.assertNotIn("untrusted", local.prompt("book", plan))
        plan.update(guess="untrusted")
        self.assertNotIn("untrusted", local.prompt("book", plan))
        with patch.object(providers, "request") as outbound, patch.object(
                local, "generate", side_effect=RuntimeError("GPU unavailable")):
            with self.assertRaises(RuntimeError):
                providers.img2img(self.raw, "book", "light", local.MODEL, plan=plan)
            outbound.assert_not_called()

    def test_framing_does_not_crop(self):
        self.assertFalse(providers.has_lines(Image.new("RGB", (120, 240), "red")))
        for w, h in ((240, 120), (120, 240), (241, 241)):
            frame, box = local.canvas(Image.new("RGB", (w, h), "red"))
            self.assertEqual(frame.size, (512, 512))
            self.assertAlmostEqual((box[2]-box[0])/(box[3]-box[1]), w/h)
            self.assertEqual(frame.crop(box).getpixel((0, 0)), (255, 0, 0))

    def test_alternative_is_bounded_and_not_shown_if_uncertain(self):
        from test_magic_tasks import scripted
        import json
        with patch.object(providers, "request", side_effect=scripted):
            self.assertEqual(providers.understand(self.raw, {})["alternative"], "城堡")

        def modify(*params, **kwargs):
            result = scripted(*params, **kwargs)
            data = json.loads(result["message"]["content"])
            data.update(拿不准=True, 备选=alternative)
            result["message"]["content"] = json.dumps(data)
            return result

        with patch.object(providers, "request", side_effect=modify):
            alternative = "城堡"
            self.assertFalse(providers.understand(self.raw, {})["alternative"])
            alternative = "unknown"
            self.assertRaises(ValueError, providers.understand, self.raw, {})
