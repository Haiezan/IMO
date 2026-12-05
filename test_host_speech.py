import json
import os
import tempfile
import unittest
import wave
from array import array
from http.client import IncompleteRead
from io import BytesIO
from itertools import groupby
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import HTTPError
from xml.etree import ElementTree as ET

import host_speech


class HostNarrationTests(unittest.TestCase):
    def setUp(self):
        config = patch.dict(os.environ, {"MATHATLAS_HOME_VOICES":""})
        config.start()
        self.addCleanup(config.stop)

    @patch.dict(os.environ, {"SPEECH_KEY":"", "SPEECH_REGION":"", "CREDENTIALS_DIRECTORY":""})
    @patch("host_speech.edge_tts", object())
    @patch("host_speech.FFMPEG", "ffmpeg")
    @patch("host_speech.installed_voices", return_value={("zh-CN","Microsoft Yaoyao"):"local-token"})
    def test_keyless_default_uses_edge_and_keeps_choice_and_pause(self, _installed):
        self.assertEqual(host_speech.choices()[0]["name"], host_speech.XIAOXIAO)
        self.assertEqual(host_speech.choices()[0]["provider"], "edge")
        job = host_speech.prepare({"chunks":[{"lang":"zh-CN","text":"免密钥测试"}, {"pauseMs":500}]})
        self.assertEqual(job[0][0], host_speech.EDGE_XIAOXIAO)
        with patch("host_speech.edge_pcm", return_value=b"\x60\x01"*20) as online:
            with wave.open(BytesIO(host_speech.render(job))) as wav:
                self.assertEqual(wav.readframes(20), b"\x60\x01"*20)
                self.assertEqual(wav.readframes(wav.getnframes()), bytes(host_speech.RATE))
            online.assert_called_once_with("免密钥测试", 0, host_speech.XIAOXIAO_MODEL)
        self.assertEqual(host_speech.prepare({"chunks":[{
            "lang":"zh-CN", "voice":"Microsoft Yaoyao","text":"你好"}]})[0][0],"local-token")

    @patch.dict(os.environ, {"SPEECH_KEY":"test-key", "SPEECH_REGION":"eastasia", "CREDENTIALS_DIRECTORY":""})
    @patch("host_speech.installed_voices", return_value={("zh-CN","Microsoft Huihui"):"huihui-token"})
    def test_configured_xiaoxiao_is_default_and_keeps_local_choices(self, _installed):
        self.assertEqual(host_speech.choices(), [
            {"lang":"zh-CN", "name":host_speech.XIAOXIAO, "provider":"azure"},
            {"lang":"zh-CN", "name":"Microsoft Huihui"},
        ])
        text = "一 & 二 < 三"
        job = host_speech.prepare({"chunks":[{"lang":"zh-CN","text":text}]})
        self.assertEqual(job[0][0], host_speech.XIAOXIAO_MODEL)
        with patch("host_speech.urlopen", return_value=BytesIO(b"\x41\x02"*50)) as send:
            with wave.open(BytesIO(host_speech.render(job))) as wav:
                self.assertEqual(wav.getnframes(),50)
            req = send.call_args.args[0]
            self.assertEqual(req.full_url, "https://eastasia.tts.speech.microsoft.com/cognitiveservices/v1")
            self.assertEqual(req.get_method(), "POST")
            self.assertEqual(req.get_header("Ocp-apim-subscription-key"), "test-key")
            self.assertEqual(req.get_header("Content-type"), "application/ssml+xml")
            self.assertEqual(req.get_header("X-microsoft-outputformat"), "raw-22050hz-16bit-mono-pcm")
            xml = ET.fromstring(req.data)
            self.assertEqual(xml[0].get("name"),"zh-CN-XiaoxiaoNeural")
            self.assertEqual(xml[0][0].text,text)
        self.assertEqual(host_speech.prepare({"chunks":[{
            "lang":"zh-CN","text":text,"voice":"Microsoft Huihui"}]})[0][0],"huihui-token")

    @patch.dict(os.environ, {"SPEECH_KEY":"test-key", "SPEECH_REGION":"eastasia", "CREDENTIALS_DIRECTORY":""})
    @patch("host_speech.installed_voices", return_value=host_speech.ESPEAK_VOICES)
    def test_azure_failure_preserves_mixed_job_and_retries_after_recovery(self, _installed):
        failures = [TimeoutError(), HTTPError("https://example.invalid", 429, "quota", {}, None),
                    IncompleteRead(b"x"), BytesIO(b""), BytesIO(b"x")]
        azure = b"\x01\x06" * 20
        chinese = b"\x02\x06" * 20
        english = b"\x03\x06" * 20
        for i, failure in enumerate(failures):
            with self.subTest(failure=i):
                job = host_speech.prepare({"chunks":[{"lang":"zh-CN", "text":f"问题{i}"}, {"pauseMs":500},
                    {"lang":"en-US", "text":"What time?"}, {"lang":"zh-CN", "text":"结束", "voice":"普通话（离线）"}]})
                def offline(token, text, rate):
                    return {"espeak:cmn":chinese, "espeak:en-us":english}[token]
                with patch("host_speech.urlopen", side_effect=[failure, BytesIO(azure)]) as send, \
                     patch("host_speech.espeak_pcm", side_effect=offline):
                    for first in [chinese, azure, azure]:
                        with wave.open(BytesIO(host_speech.render(job))) as audio:
                            self.assertEqual(audio.readframes(audio.getnframes()),
                                             first + bytes(host_speech.RATE) + english + chinese)
                    self.assertEqual(send.call_count, 2)

    @patch.dict(os.environ, {"SPEECH_KEY":"test-key", "SPEECH_REGION":"eastasia", "CREDENTIALS_DIRECTORY":""})
    @patch("host_speech.installed_voices", return_value={("en-US", "English"): "espeak:en-us"})
    @patch("host_speech.urlopen", side_effect=TimeoutError())
    def test_azure_failure_without_offline_chinese_returns_unavailable(self, _send, _installed):
        handler = Mock()
        host_speech.respond(handler, {"action":"speak", "chunks":[{"lang":"zh-CN", "text":"独立测试"}]})
        handler.reply.assert_called_once_with(503, {"error":"家庭主机暂时无法合成语音。"})

    def test_preview_reports_unavailable_instead_of_playing_another_voice(self):
        handler = Mock()
        tokens = {("zh-CN", host_speech.XIAOXIAO):host_speech.XIAOXIAO_MODEL}
        with patch.object(host_speech, "voice_tokens", return_value=tokens), \
             patch.object(host_speech, "render_wav", side_effect=host_speech.AzureSpeechUnavailable), \
             patch.object(host_speech, "render_local") as fallback:
            host_speech.respond(handler, {"action":"speak", "preview":True, "chunks":[
                {"lang":"zh-CN", "voice":host_speech.XIAOXIAO, "text":"你好。"}]})
            self.assertEqual(handler.reply.call_args.args[0], 503)
            fallback.assert_not_called()

    @patch.dict(os.environ, {"SPEECH_KEY":"from-env", "SPEECH_REGION":"eastus"})
    @patch("host_speech.installed_voices", return_value={})
    def test_systemd_credential_is_used_for_inventory_and_request(self, _installed):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {"CREDENTIALS_DIRECTORY":folder}):
            credential = Path(folder) / "azure-speech.json"
            credential.write_text(json.dumps({"region":"eastasia", "key":"from-file"}), encoding="utf-8")
            with patch.object(Path, "read_text", wraps=credential.read_text) as read:
                self.assertEqual(host_speech.azure_credentials(), ("eastasia", "from-file"))
                self.assertEqual(host_speech.choices(), [{"lang":"zh-CN", "name":host_speech.XIAOXIAO, "provider":"azure"}])
                job = host_speech.prepare({"chunks":[{"lang":"zh-CN", "text":"文件凭据测试"}]})
                with patch("host_speech.urlopen", return_value=BytesIO(b"\x51\x03"*20)) as send:
                    host_speech.render(job)
                    req = send.call_args.args[0]
                    self.assertEqual(req.full_url, "https://eastasia.tts.speech.microsoft.com/cognitiveservices/v1")
                    self.assertEqual(req.get_header("Ocp-apim-subscription-key"), "from-file")
                read.assert_called_once()

    @patch.dict(os.environ, {"SPEECH_KEY":"test-key", "SPEECH_REGION":"not/a-region"})
    def test_invalid_or_missing_credential_has_no_azure_provider(self):
        for data in (None, "{", "[]", '{"key":"test-key"}', '{"region":"eastasia","key":"a b"}'):
            with self.subTest(data=data), tempfile.TemporaryDirectory() as folder, \
                 patch.dict(os.environ, {"CREDENTIALS_DIRECTORY":folder}):
                if data is not None:
                    (Path(folder) / "azure-speech.json").write_text(data, encoding="utf-8")
                self.assertIsNone(host_speech.azure_credentials())
                self.assertTrue(all(voice.get("provider") != "azure" for voice in host_speech.choices()))
                with patch.dict(os.environ, {"SPEECH_REGION":"eastus"}):
                    self.assertEqual(host_speech.azure_credentials(), ("eastus", "test-key"))

    @patch("host_speech.installed_voices", return_value={
        ("en-US", "Microsoft Zira"): "zira-token",
        ("en-US", "Microsoft David"): "david-token",
    })
    def test_selected_voice_and_default_after_a_voice_is_removed(self, _installed):
        for choice, expected in [("Microsoft David", "david-token"), ("removed", "zira-token")]:
            job = host_speech.prepare({"chunks":[{"lang":"en-US", "text":"Good morning!", "voice":choice}]})
            self.assertEqual(job, ((expected, 0, "Good morning!"),))
        with self.assertRaises(ValueError):
            host_speech.prepare({"chunks":[{"pauseMs":500}]})
        with self.assertRaises(ValueError):
            host_speech.prepare({"chunks":[{"lang":"en-US", "text":"a"*201}]})

    @patch.dict(os.environ, {"SPEECH_KEY":"", "SPEECH_REGION":"", "CREDENTIALS_DIRECTORY":""})
    @patch("host_speech.edge_tts", None)
    @patch("host_speech.ESPEAK", "/usr/bin/espeak-ng")
    def test_linux_offline_voices_render_bilingual_wav_from_stdin(self):
        with patch("host_speech.os.name", "posix"):
            available = host_speech.installed_voices.__wrapped__()
        text = "一 < 二"
        with patch("host_speech.installed_voices", return_value=available):
            job = host_speech.prepare({"chunks":[{"lang":"zh-CN", "text":text}, {"pauseMs":500},
                                                  {"lang":"en-US", "text":"--help", "rate":0.9}]})
        clip = BytesIO()
        samples = b"\x60\x01" * 20
        with wave.open(clip, "wb") as audio:
            audio.setparams((1, 2, host_speech.RATE, 0, "NONE", ""))
            audio.writeframes(samples)
        with patch("host_speech.subprocess.run") as run:
            run.return_value.stdout = clip.getvalue()
            with wave.open(BytesIO(host_speech.render(job))) as audio:
                self.assertEqual(audio.readframes(audio.getnframes()), samples + bytes(host_speech.RATE) + samples)
            self.assertEqual(run.call_count, 2)
            for call, lang, words in zip(run.call_args_list, ("cmn", "en-us"), (text, "--help")):
                args = call.args[0]
                self.assertEqual(args[0:3], ["/usr/bin/espeak-ng", "-v", lang])
                self.assertIn("--stdin", args)
                self.assertNotIn(words, args)
                self.assertEqual(call.kwargs["input"], words.encode("utf-8"))

    @patch("host_speech.voice_tokens", return_value={})
    def test_missing_voice_tells_student_which_language_is_unavailable(self, _voices):
        for lang, name in [("zh-CN", "中文"), ("en-US", "英文")]:
            handler = Mock()
            host_speech.respond(handler, {"action":"speak", "chunks":[{"lang":lang, "text":"1"}]})
            handler.reply.assert_called_once_with(503, {"error":f"朗读服务器缺少{name}音色。"})

    @unittest.skipUnless(os.name == "nt", "Windows SAPI required")
    def test_fill_is_half_a_second_inside_the_playable_wav(self):
        if not any(v["lang"] == "en-US" for v in host_speech.choices()):
            self.skipTest("English voice is not installed")
        job = host_speech.prepare({"chunks":[{"lang":"en-US", "text":"I read a"},
                                              {"pauseMs":500},
                                              {"lang":"en-US", "text":"after dinner."}]})
        with wave.open(BytesIO(host_speech.render(job))) as audio:
            self.assertEqual((audio.getnchannels(), audio.getsampwidth()), (1, 2))
            samples = array("h", audio.readframes(audio.getnframes()))
            runs = [sum(1 for _ in run) for silent, run in groupby(samples, key=lambda x: x == 0) if silent]
            self.assertEqual(max(runs), audio.getframerate() // 2)
