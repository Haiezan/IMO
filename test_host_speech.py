import os
import unittest
import wave
from array import array
from io import BytesIO
from itertools import groupby
from unittest.mock import patch
from xml.etree import ElementTree as ET

import host_speech


class HostNarrationTests(unittest.TestCase):
    @patch.dict(os.environ, {"SPEECH_KEY":"", "SPEECH_REGION":""})
    @patch("host_speech.edge_tts", object())
    @patch("host_speech.FFMPEG", "ffmpeg")
    @patch("host_speech.installed_voices", return_value={("zh-CN","Microsoft Yaoyao"):"local-token"})
    def test_keyless_default_uses_edge_and_keeps_choice_and_pause(self, _installed):
        self.assertEqual(host_speech.choices()[0]["name"], host_speech.XIAOXIAO)
        job = host_speech.prepare({"chunks":[{"lang":"zh-CN","text":"免密钥测试"}, {"pauseMs":500}]})
        self.assertEqual(job[0][0], host_speech.EDGE_XIAOXIAO)
        with patch("host_speech.edge_pcm", return_value=b"\x60\x01"*20) as online:
            with wave.open(BytesIO(host_speech.render(job))) as wav:
                self.assertEqual(wav.readframes(20), b"\x60\x01"*20)
                self.assertEqual(wav.readframes(wav.getnframes()), bytes(host_speech.RATE))
            online.assert_called_once_with("免密钥测试",0)
        self.assertEqual(host_speech.prepare({"chunks":[{
            "lang":"zh-CN", "voice":"Microsoft Yaoyao","text":"你好"}]})[0][0],"local-token")

    @patch.dict(os.environ, {"SPEECH_KEY":"test-key", "SPEECH_REGION":"eastasia"})
    @patch("host_speech.installed_voices", return_value={("zh-CN","Microsoft Huihui"):"huihui-token"})
    def test_configured_xiaoxiao_is_default_and_keeps_local_choices(self, _installed):
        self.assertEqual(host_speech.choices()[0]["name"], host_speech.XIAOXIAO)
        text = "一 & 二 < 三"
        job = host_speech.prepare({"chunks":[{"lang":"zh-CN","text":text}]})
        self.assertEqual(job[0][0], host_speech.XIAOXIAO_MODEL)
        with patch("host_speech.urlopen", return_value=BytesIO(b"\x41\x02"*50)) as send:
            with wave.open(BytesIO(host_speech.render(job))) as wav:
                self.assertEqual(wav.getnframes(),50)
            req = send.call_args.args[0]
            xml = ET.fromstring(req.data)
            self.assertEqual(xml[0].get("name"),"zh-CN-XiaoxiaoNeural")
            self.assertEqual(xml[0][0].text,text)
        self.assertEqual(host_speech.prepare({"chunks":[{
            "lang":"zh-CN","text":text,"voice":"Microsoft Huihui"}]})[0][0],"huihui-token")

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
