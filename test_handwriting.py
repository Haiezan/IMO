import unittest
from io import BytesIO
import json
from unittest.mock import patch

from ink_recognition import recognize_ink
from ink_vision import exemplars, vision_assessment
import ink_assessment


class TestLocalInk(unittest.TestCase):
    def test_score_checks_order_and_does_not_depend_on_pen_speed(self):
        self.assertEqual(ink_assessment.samples([[0,0],[8,0],[16,0]]),
                         ink_assessment.samples([[0,0],[16,0]]))
        def model(*args, **kwargs):
            answer = dict(uncertain=False,score=95,feedback="结构正确。")
            return BytesIO(json.dumps({"message":{"content":json.dumps(answer)}}).encode())
        with patch.object(ink_assessment.LOCAL,"open",side_effect=model):
            lines = exemplars()["十"]
            self.assertEqual(ink_assessment.grade_ink(lines,"十")["score"],95)
            self.assertIsNone(ink_assessment.grade_ink(lines[::-1],"十")["score"])
            self.assertIsNone(ink_assessment.grade_ink(lines,"木")["score"])

    def test_wrong_glyph_does_not_receive_target_in_blind_pass(self):
        with patch("ink_vision.choose", return_value="本") as choose:
            result = vision_assessment(exemplars()["本"], "木")
        self.assertEqual(result["visualCharacter"], "本")
        self.assertNotIn("structureTip", result)
        self.assertEqual(choose.call_count, 1)
        self.assertEqual(len(choose.call_args.args[1]), 1)

    def test_reference_only_after_recognition(self):
        for char, strokes in exemplars().items():
            with self.subTest(char=char), patch("ink_vision.choose", side_effect=[char, "基本协调"]) as choose:
                self.assertEqual(vision_assessment(strokes, char)["visualCharacter"], char)
                self.assertEqual(len(choose.call_args_list[1].args[1]), 2)

    def test_model_unavailable_preserves_existing_recognizer(self):
        with patch("ink_recognition.windows_character", return_value=(200, {"character":"十"})), \
                patch("ink_recognition.vision_assessment", side_effect=ConnectionRefusedError):
            self.assertEqual(recognize_ink({"strokes":exemplars()["十"],"target":"十"}), (200, {"character":"十"}))

    def test_rejects_invalid_input(self):
        for data in [{"strokes":[[[-1,0]]]}, {"strokes":[[[50,50]]],"target":"云"}]:
            self.assertEqual(recognize_ink(data)[0],400)
