import asyncio
import json
import os
import threading
import unittest
import wave
from contextlib import contextmanager
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from io import BytesIO
from types import SimpleNamespace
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
        host_speech.edge_pcm.cache_clear()
        self.addCleanup(host_speech.home_pcm.cache_clear)
        self.addCleanup(host_speech.render_wav.cache_clear)
        self.addCleanup(host_speech.edge_pcm.cache_clear)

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
    def test_home_xiaoxiao_defaults_to_real_voice_and_previews_offline_if_down(self, _installed):
        data = {"chunks":[{"lang":"zh-CN", "text":"默认音色"}]}
        with patch("host_speech.azure_credentials", return_value=None):
            voices = [v for v in host_speech.choices() if v["lang"] == "zh-CN"]
            self.assertEqual(voices[0], {"lang":"zh-CN", "name":host_speech.XIAOXIAO, "provider":"home"})
            self.assertEqual(host_speech.prepare(data)[0][0], host_speech.HOME_XIAOXIAO)
            with patch("host_speech.HTTPConnection", side_effect=OSError) as connect, \
                 patch("host_speech.espeak_pcm", return_value=b"ab"*32) as offline:
                handler = MagicMock()
                data["chunks"][0]["voice"] = host_speech.XIAOXIAO
                host_speech.respond(handler, {"action":"speak", "preview":True, **data})
                handler.reply.assert_not_called()
                self.assertTrue(handler.send.call_args.kwargs["speech_fallback"])
                self.assertLessEqual(connect.call_args.kwargs["timeout"], 10)
                offline.assert_called_once_with("espeak:cmn", "默认音色", 0)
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

    @patch.dict(os.environ, {"MATHATLAS_HOME_VOICES":
        "zh-CN-XiaoxiaoNeural,en-US-JennyNeural,en-US-GuyNeural,en-GB-SoniaNeural,en-US-UnknownNeural"})
    @patch("host_speech.azure_credentials", return_value=None)
    @patch("host_speech.installed_voices", return_value=host_speech.ESPEAK_VOICES)
    @patch("host_speech.edge_tts")
    @patch("host_speech.FFMPEG", "ffmpeg")
    def test_english_choices_reach_exact_models_in_a_bilingual_reading(self, vendor, _installed, _azure):
        models = [host_speech.XIAOXIAO_MODEL, "en-GB-SoniaNeural", "en-US-JennyNeural", "en-US-GuyNeural"]
        samples = {model:bytes([20, i+1])*20 for i, model in enumerate(models)}
        def communicate(text, model, rate):
            async def stream():
                yield {"type":"audio", "data":samples[model]}
            return SimpleNamespace(stream=stream)
        vendor.Communicate.side_effect = communicate
        voices = [v for v in host_speech.choices() if v["lang"] == "en-US"]
        self.assertEqual(voices[0], {"lang":"en-US", "name":"美式英语（离线）"})
        self.assertEqual([v["name"] for v in voices if v.get("provider") == "home"], ["Guy", "Jenny", "Sonia"])
        self.assertFalse(any("Unknown" in v["name"] for v in host_speech.choices()))
        self.assertEqual(host_speech.prepare({"chunks":[{"text":"Hello", "lang":"en-US"}]})[0][0], "espeak:en-us")
        chunks = [{"lang":"zh-CN", "text":"一起听。"}, {"lang":"en-US", "voice":"Sonia", "text":"Colour.", "rate":0.72},
                  {"pauseMs":500}, {"lang":"en-US", "voice":"Jenny", "text":"Color."},
                  {"lang":"en-US", "voice":"Guy", "text":"Hello."}]
        def decode(_args, input, **kwargs):
            return SimpleNamespace(stdout=input)
        job = host_speech.prepare({"chunks":chunks})
        self.assertEqual(job[1][1], -5)
        with local_worker() as port, patch("host_speech.HOME_PORT", port), patch("host_speech.subprocess.run", side_effect=decode):
            audio = host_speech.wav_pcm(host_speech.render(job))
        self.assertEqual(audio, samples[models[0]] + samples[models[1]] + bytes(host_speech.RATE)
                         + samples[models[2]] + samples[models[3]])
        self.assertEqual([call.args[1] for call in vendor.Communicate.call_args_list], models)
        self.assertEqual(vendor.Communicate.call_args_list[1].kwargs["rate"], "-29%")
        with self.assertRaises(ValueError):
            home_speech.prepare_job({"chunks":[{"lang":"zh-CN", "voice":models[1], "text":"Wrong group"}]})
        with self.assertRaises(ValueError):
            home_speech.prepare_job({"chunks":[{"lang":"en-US", "voice":"en-US-UnknownNeural", "text":"Unsupported voice"}]})

    @patch.dict(os.environ, {"MATHATLAS_HOME_VOICES":"en-GB-SoniaNeural"})
    @patch("host_speech.installed_voices", return_value={})
    def test_english_home_voice_error_names_the_selected_voice(self, _installed):
        handler = MagicMock()
        with patch("host_speech.HTTPConnection", side_effect=OSError("offline")), patch("host_speech.espeak_pcm") as espeak:
            host_speech.respond(handler, {"action":"speak", "chunks":[{"lang":"en-US", "voice":"Sonia", "text":"Hello"}]})
            self.assertEqual(handler.reply.call_args.args[0], 503)
            self.assertIn("Sonia", handler.reply.call_args.args[1]["error"])
            espeak.assert_not_called()

    @patch("host_speech.edge_tts")
    def test_english_only_retries_a_connect_timeout_before_any_audio(self, vendor):
        class ConnectTimeout(TimeoutError):
            pass
        def response(*events):
            async def stream():
                for event in events:
                    if isinstance(event, Exception):
                        raise event
                    yield {"type":"audio", "data":event}
            return SimpleNamespace(stream=stream)
        sonia = "en-GB-SoniaNeural"
        cases = [
            (sonia, [response(ConnectTimeout()), response(b"success")], None),
            (sonia, [response(ConnectTimeout()), response(ConnectTimeout())], ConnectTimeout),
            (sonia, [response(b"partial", ConnectTimeout())], ConnectTimeout),
            (sonia, [response(TimeoutError("read"))], TimeoutError),
            (sonia, [response(PermissionError("403"))], PermissionError),
            (host_speech.XIAOXIAO_MODEL, [response(ConnectTimeout())], ConnectTimeout),
        ]
        with patch("host_speech.EDGE_CONNECT_TIMEOUT", ConnectTimeout):
            for model, responses, error in cases:
                with self.subTest(model=model, error=error):
                    vendor.Communicate.reset_mock()
                    vendor.Communicate.side_effect = responses
                    attempt = host_speech.edge_mp3("Test", 0, model)
                    if error:
                        with self.assertRaises(error):
                            asyncio.run(attempt)
                    else:
                        self.assertEqual(asyncio.run(attempt), b"success")
                    self.assertEqual(vendor.Communicate.call_count, len(responses))

    @patch("host_speech.installed_voices", return_value=host_speech.ESPEAK_VOICES)
    def test_all_down_preserves_mixed_languages_rate_pause_and_recovery(self, installed):
        job = ((host_speech.HOME_XIAOXIAO, 0, "再听"), (None, 0, ""),
               ("home:en-US-JennyNeural", -5, "slow"))
        status = set()
        with patch("host_speech.request_pcm", side_effect=[TimeoutError(),b"xx"*15,b"yy"*15]), \
             patch("host_speech.espeak_pcm", side_effect=[b"ab"*15,b"cd"*15]) as offline:
            pcm = host_speech.wav_pcm(host_speech.render(job, fallback=status))
            self.assertEqual(pcm,b"ab"*15+bytes(host_speech.RATE)+b"cd"*15)
            self.assertEqual([c.args for c in offline.call_args_list],
                             [("espeak:cmn","再听",0), ("espeak:en-us","slow",-5)])
            self.assertEqual(status,{"offline"})
            self.assertEqual(host_speech.wav_pcm(host_speech.render(job)),b"xx"*15+bytes(host_speech.RATE)+b"yy"*15)

    def test_slow_voice_does_not_disable_other_voices_on_same_computer(self):
        with patch("host_speech.SPEECH_NODES", ()), patch("host_speech.request_pcm",
                side_effect=[TimeoutError(), ConnectionRefusedError(), b"ab"]) as fetch:
            host_speech.configure_nodes([dict(name="a", port=11434, speechPort=18780),
                                         dict(name="b", port=11435, speechPort=18779)])
            with self.assertRaises(OSError):
                host_speech.home_pcm((("home:en-US-GuyNeural",0,"Hello"),))
            self.assertGreater(fetch.call_args_list[0].args[2],6)
            self.assertEqual(host_speech.home_pcm((("home:Microsoft Huihui",0,"你好"),)),b"ab")
            self.assertEqual([c.args[0] for c in fetch.call_args_list],[18780,18779,18780])

    def test_two_nodes_failover_and_retry_after_cooldown(self):
        specs = [dict(name="a", port=11434, speechPort=18780),dict(name="b", port=11435, speechPort=18779)]
        with patch("host_speech.SPEECH_NODES", ()), patch("host_speech.time.monotonic",return_value=1) as now, \
             patch("host_speech.request_pcm",side_effect=[TimeoutError(),b"aa",b"bb",b"cc"]) as fetch:
            with self.assertRaises(ValueError):
                host_speech.configure_nodes([specs[0],specs[0]])
            host_speech.configure_nodes(specs)
            for i,want in enumerate([b"aa",b"bb",b"cc"]):
                now.return_value = [1,3,12][i]
                self.assertEqual(host_speech.home_pcm(((host_speech.HOME_XIAOXIAO,0,str(i)),)), want)
            self.assertEqual([c.args[0] for c in fetch.call_args_list],[18780,18779,18779,18780])
            self.assertEqual(fetch.call_args_list[0].args[1],fetch.call_args_list[1].args[1])
            self.assertTrue(all(not n.busy for n in host_speech.SPEECH_NODES))

    @patch.dict(os.environ, {"MATHATLAS_HOME_VOICES":"Microsoft Huihui"})
    @patch("host_speech.installed_voices",return_value={("zh-CN","Microsoft Huihui"):"HKEY_LOCAL_MACHINE\\voice"})
    def test_status_is_independent_of_ollama_and_does_not_render(self, installed):
        with local_worker() as port, patch("host_speech.HOME_PORT",port), patch("host_speech.render_wav") as render:
            state = host_speech.SpeechNode("speech",port).status()
            self.assertTrue(state["online"])
            self.assertEqual(state["voices"],["慧慧"])
            render.assert_not_called()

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
