import json
import os
import threading
import unittest
import wave
from contextlib import contextmanager
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from io import BytesIO
from unittest.mock import MagicMock, patch

import home_speech
import host_speech


@contextmanager
def local_worker():
    with ThreadingHTTPServer(("127.0.0.1", 0), home_speech.VoiceHandler) as server:
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval":0.02})
        thread.start()
        try:
            yield server.server_port
        finally:
            server.shutdown()
            thread.join()


def wav(pcm):
    data = BytesIO()
    with wave.open(data, "wb") as output:
        output.setparams((1, 2, host_speech.RATE, 0, "NONE", ""))
        output.writeframes(pcm)
    return data.getvalue()


class HomeSpeechTests(unittest.TestCase):
    def setUp(self):
        host_speech.home_pcm.cache_clear()
        host_speech.render_wav.cache_clear()
        self.addCleanup(host_speech.home_pcm.cache_clear)
        self.addCleanup(host_speech.render_wav.cache_clear)

    @patch.dict(os.environ, {"MATHATLAS_HOME_VOICES":"Microsoft Huihui, Microsoft Yaoyao"})
    @patch("host_speech.azure_credentials", return_value=None)
    @patch("host_speech.edge_tts", None)
    @patch("host_speech.installed_voices", return_value=host_speech.ESPEAK_VOICES)
    def test_selection_outage_and_recovery_preserve_language_and_pause(self, _installed, _azure):
        choices = [v for v in host_speech.choices() if v["lang"] == "zh-CN"]
        self.assertEqual(choices, [
            {"lang":"zh-CN", "name":"普通话（离线）"},
            {"lang":"zh-CN", "name":"慧慧", "provider":"home"},
            {"lang":"zh-CN", "name":"瑶瑶", "provider":"home"},
        ])
        job = host_speech.prepare({"chunks":[
            {"lang":"zh-CN", "voice":choices[1]["name"], "text":"题目"},
            {"lang":"zh-CN", "voice":"瑶瑶（家庭电脑）", "text":"选项"},
            {"pauseMs":500}, {"lang":"en-US", "text":"Question"},
            {"lang":"zh-CN", "voice":choices[1]["name"], "text":"答案"},
        ]})
        home = b"\x10\x05" * 15
        chinese = b"\x11\x05" * 15
        english = b"\x12\x05" * 15
        pause = bytes(host_speech.RATE)
        def connection():
            conn = MagicMock()
            response = conn.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.getheader.return_value = "audio/wav"
            response.read.return_value = wav(home)
            return conn
        first, second = connection(), connection()
        with patch("host_speech.HTTPConnection", side_effect=[OSError("offline"), first, second]) as connect, \
             patch("host_speech.espeak_pcm", side_effect=lambda token, *_: english if token=="espeak:en-us" else chinese):
            self.assertEqual(host_speech.wav_pcm(host_speech.render(job)), chinese * 2 + pause + english + chinese)
            self.assertEqual(connect.call_count, 1)
            for _ in range(2):
                self.assertEqual(host_speech.wav_pcm(host_speech.render(job)), home + pause + english + home)
            self.assertEqual(connect.call_count, 3)
            sent = json.loads(first.request.call_args.args[2])["chunks"]
            self.assertEqual([c["voice"] for c in sent], ["Microsoft Huihui", "Microsoft Yaoyao"])
            self.assertEqual([c["text"] for c in sent], ["题目", "选项"])

    @patch.dict(os.environ, {"MATHATLAS_HOME_VOICES":"Microsoft Huihui,zh-CN-XiaoxiaoNeural"})
    @patch("host_speech.installed_voices", return_value=host_speech.ESPEAK_VOICES)
    @patch("host_speech.edge_tts", object())
    @patch("host_speech.FFMPEG", "ffmpeg")
    def test_home_xiaoxiao_defaults_to_real_voice_and_reports_failure(self, _installed):
        data = {"chunks":[{"lang":"zh-CN", "text":"默认音色"}]}
        with patch("host_speech.azure_credentials", return_value=None):
            voices = [v for v in host_speech.choices() if v["lang"] == "zh-CN"]
            self.assertEqual(voices[0], {"lang":"zh-CN", "name":host_speech.XIAOXIAO, "provider":"home"})
            self.assertEqual(host_speech.prepare(data)[0][0], host_speech.HOME_XIAOXIAO)
            with patch("host_speech.HTTPConnection", side_effect=OSError) as connect, \
                 patch("host_speech.espeak_pcm") as offline:
                handler = MagicMock()
                host_speech.respond(handler, {"action":"speak", **data})
                self.assertEqual(handler.reply.call_args.args[0], 503)
                self.assertIn("晓晓", handler.reply.call_args.args[1]["error"])
                self.assertGreater(connect.call_args.kwargs["timeout"], 22)
                offline.assert_not_called()
        with patch("host_speech.azure_credentials", return_value=("region", "test-key")):
            self.assertEqual(host_speech.prepare(data)[0][0], host_speech.XIAOXIAO_MODEL)

    @patch("host_speech.installed_voices", return_value={})
    @patch("host_speech.edge_tts", object())
    @patch("host_speech.FFMPEG", "ffmpeg")
    def test_worker_only_accepts_opted_in_xiaoxiao_and_batches_same_speed(self, _installed):
        sentence = {"lang":"zh-CN", "voice":host_speech.XIAOXIAO_MODEL, "text":"第一句。"}
        chunks = [sentence, {**sentence, "text":"第二句。"}, {"pauseMs":500}, {**sentence, "text":"第三句。"}]
        with patch.dict(os.environ, {"MATHATLAS_HOME_VOICES":""}), self.assertRaises(ValueError):
            home_speech.prepare_job({"chunks":chunks})
        with patch.dict(os.environ, {"MATHATLAS_HOME_VOICES":host_speech.XIAOXIAO_MODEL}):
            self.assertEqual(home_speech.prepare_job({"chunks":chunks}), (
                (host_speech.EDGE_XIAOXIAO, 0, "第一句。\n第二句。"),
                (None, 0, ""), (host_speech.EDGE_XIAOXIAO, 0, "第三句。")))

    def test_worker_rejects_browser_requests_and_unknown_voices_before_synthesis(self):
        allowed = {("zh-CN", "Microsoft Huihui"):"HKEY_LOCAL_MACHINE\\voice"}
        with local_worker() as port, patch("host_speech.installed_voices", return_value=allowed), \
             patch("host_speech.render_wav") as synth:
            for path, headers, item, status in [
                ("/speak", {"Origin":"null"}, {}, 403),
                ("/speak", {"Host":"other.example"}, {}, 403),
                ("/other", {}, {}, 404),
                ("/speak", {}, {"lang":"en-US", "voice":"Microsoft Huihui", "text":"x"}, 400),
                ("/speak", {}, {"lang":"zh-CN", "voice":"home:Microsoft Huihui", "text":"x"}, 400),
            ]:
                with self.subTest(path=path, headers=headers, item=item):
                    conn = HTTPConnection("127.0.0.1", port, timeout=3)
                    try:
                        conn.request("POST", path, json.dumps({"chunks":[item]}), {"Content-Type":"application/json", **headers})
                        with conn.getresponse() as response:
                            self.assertEqual(response.status, status)
                    finally:
                        conn.close()
            synth.assert_not_called()

    @unittest.skipUnless(os.name == "nt", "Windows SAPI required")
    def test_real_local_worker_reads_mandarin_with_installed_sapi_voices(self):
        names = [name for lang, name in host_speech.installed_voices() if lang == "zh-CN"]
        if not names:
            self.skipTest("Mandarin voice not installed")
        with local_worker() as port, patch("host_speech.HOME_PORT", port):
            for name in names:
                with self.subTest(name=name):
                    pcm = host_speech.home_pcm((("home:" + name, 0, "先看清题目，再回答。"),))
                    self.assertGreater(len(pcm), host_speech.RATE)
