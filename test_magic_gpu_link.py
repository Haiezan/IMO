"""Isolated CPU fixtures for the paintbrush's SSH-forwarded GPU operations."""
import io
import os
from pathlib import Path
import secrets
import tempfile
from threading import Thread
from unittest import TestCase
from unittest.mock import patch

from PIL import Image, PngImagePlugin

import magic_diffusion as diffusion
import magic_gpu_host as host
import magic_gpu_link as link
import magic_providers as providers


def picture():
    source = Image.new("RGB", (1280, 640), "white")
    output = io.BytesIO()
    metadata = PngImagePlugin.PngInfo()
    metadata.add_text("title", "not for the GPU")
    source.save(output, "PNG", pnginfo=metadata)
    return output.getvalue()


def plan():
    return dict(guess="房子", uncertain=False, alternative="城堡", colors=["黄色"],
                features=["有屋顶"], palette="暖阳", tip="private text")


class GPULink(TestCase):
    def setUp(self):
        self.temp = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(self.temp) / "key"
        key = secrets.token_bytes(32)
        self.path.write_text(key.hex()+"\n", encoding="ascii")
        self.enterContext(patch.dict(os.environ, {link.ENV: str(self.path)}))
        self.enterContext(patch.object(link, "ADDRESS", ("127.0.0.1", 0)))
        self.server = self.enterContext(host.HomeServer(key, self.temp))
        link.ADDRESS = self.server.server_address
        thread = Thread(target=self.server.serve_forever, args=(.01,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)
        self.tags = self.enterContext(patch.object(providers, "request",
            return_value={"models": [{"name": providers.MODEL}]}))
        self.vision = self.enterContext(patch.object(providers, "understand", return_value=plan()))
        self.draw = self.enterContext(patch.object(diffusion, "generate"))

    def test_ready_requires_config_key_and_installed_vision_model(self):
        self.assertTrue(link.enabled())
        self.assertTrue(link.ready())
        self.tags.assert_called_once_with(11434, "/api/tags", limit=512_000, timeout=2)
        self.tags.return_value = {"models": []}
        self.assertFalse(link.ready())
        self.tags.reset_mock()
        self.path.write_text(secrets.token_hex(32), encoding="ascii")
        self.assertFalse(link.ready())
        with self.assertRaises(providers.Unavailable):
            link.understand(picture(), {})
        self.tags.assert_not_called()
        self.vision.assert_not_called()
        self.draw.assert_not_called()
        self.path.write_text("not configured", encoding="ascii")
        self.assertFalse(link.ready())
        self.path.unlink()
        self.assertFalse(link.ready())
        os.environ.pop(link.ENV)
        self.assertFalse(link.enabled())
        self.assertFalse(link.ready())

    def test_vision_normalized_and_closed_output(self):
        seen = []
        def understand(raw, meter, **flags):
            with Image.open(io.BytesIO(raw)) as image:
                seen.append((image.size, image.mode, image.info, flags))
            meter.update(input=1200, output=45, prompt="do not forward")
            return {**plan(), "other": "free-form text"}
        self.vision.side_effect = understand
        tokens = {}
        result = link.understand(picture(), tokens, style="book", release=True)
        self.assertEqual(tokens, {"input": 1200, "output": 45})
        self.assertEqual(seen, [((640, 320), "RGB", {}, dict(style="book", check_only=False, release=True))])
        self.assertEqual(result, {**plan(), "tip": "你可以改成自己喜欢的名字。"})
        self.draw.assert_not_called()

    def test_review_and_refusal(self):
        self.vision.return_value = None
        self.assertIsNone(link.understand(picture(), {}, check_only=True))
        self.assertTrue(self.vision.call_args.kwargs["check_only"])
        self.vision.side_effect = providers.Rejected()
        with self.assertRaises(providers.Rejected):
            link.understand(picture(), {}, check_only=True)
        self.draw.side_effect = providers.Rejected()
        with self.assertRaises(providers.Rejected):
            link.generate(providers.image(picture(), 768), "hand", "light", plan())

    def test_bad_outputs_fail_closed(self):
        self.vision.return_value = {**plan(), "guess": "outside vocabulary"}
        with self.assertRaises(providers.Unavailable):
            link.understand(picture(), {})
        self.draw.return_value = Image.new("RGB", (200, 200))
        with self.assertRaises(providers.Unavailable):
            link.generate(providers.image(picture(), 768), "book", "creative", plan())
        self.draw.side_effect = RuntimeError("do not forward")
        with self.assertRaises(providers.Unavailable) as err:
            link.generate(providers.image(picture(), 768), "book", "creative", plan())
        self.assertNotIn("do not forward", str(err.exception))

    def test_generate_uses_only_anonymous_bounded_parameters(self):
        source = providers.image(picture(), 768)
        self.draw.return_value = Image.new("RGB", source.size, "red")
        result = link.generate(source, "book", "creative", plan())
        self.assertEqual(result.size, (768,384))
        self.assertEqual(result.getpixel((0, 0)), (255,0,0))
        directory, image, style, strength, subset = self.draw.call_args.args
        self.assertEqual(directory, self.temp)
        self.assertEqual(image.tobytes(), source.tobytes())
        self.assertEqual((style, strength), ("book", "creative"))
        self.assertEqual(subset, {"guess": "房子", "uncertain": False})

    def test_only_fixed_vocabulary_and_pinned_checkpoint(self):
        command = dict(op="generate", image=link.pack_image(Image.new("RGB",(50, 50)), 768),
                       model=diffusion.MODEL, style="book", strength="light",
                       plan={"guess": "小猫", "uncertain": False})
        for extra in (dict(model="unavailable"), dict(style="other"), dict(strength="invalid"),
                      dict(prompt="unexpected field"), dict(plan=plan())):
            with self.subTest(field=next(iter(extra))), self.assertRaises(providers.Unavailable):
                link._call({**command, **extra})
        with self.assertRaises(providers.Unavailable):
            link.generate(Image.new("RGB",(769, 100)), "book", "light", plan())
        self.draw.assert_not_called()

    def test_no_queue_while_busy(self):
        with self.server.slot:
            self.assertFalse(link.ready())
            with self.assertRaises(providers.Unavailable):
                link.understand(picture(), {})
        self.vision.assert_not_called()
        self.assertTrue(link.ready())
