import hashlib
import unittest
from unittest.mock import patch

import english_speakers as speakers
import english_api


class SpeakerTests(unittest.TestCase):
    def test_reading_and_online_speech_use_the_same_text(self):
        item = {"lines": [{"en": "Nikki: It helps you remember"}, {"en": "new words."},
                          {"en": "Lucas: Thank you!"}]}
        digest = hashlib.sha256("\n".join(line["en"] for line in item["lines"]).encode()).hexdigest()
        with (patch.object(speakers, "line_wraps", return_value={digest: [1]}),
              patch.object(english_api.engine, "prefs", return_value={"onlineVoice": True}),
              patch.object(english_api.engine, "Context") as context):
            context.return_value.items = {"passage": ({}, item)}
            first, second = speakers.annotate(item)["lines"]
            self.assertEqual((first["speaker"], first["spoken"]), ("Nikki", "It helps you remember new words."))
            self.assertEqual(second["speaker"], "Lucas")
            self.assertTrue(english_api.online_text(None, 1, 5, first["en"]))
            self.assertFalse(english_api.online_text(None, 1, 5, "remember new words."))
            item["lines"][1]["en"] = "everything."
            self.assertEqual(len(speakers.annotate(item)["lines"]), 3)

    def test_paragraph_wraps_keep_sentences_and_metadata(self):
        lines = [{"en": "We saw"}, {"en": "Dr. Lee. He was"}, {"en": "at home."}]
        joined = speakers.join_wrapped_lines(lines, [1, 2])
        self.assertEqual([x["en"] for x in joined], ["We saw Dr. Lee.", "He was at home."])
        for boundary in ({"page": 2}, {"audio": "audio.wav"}, {"zh": "译文"},
                         {"speaker": "Ben"}, {"reply": True}, {"en": "Ben: Hello."}):
            pair = [lines[0], dict(lines[1], **boundary)]
            self.assertEqual(speakers.join_wrapped_lines(pair, [1]), pair)

    def test_image_hints_only_apply_to_exact_passage(self):
        item = {"lines": [{"en": "Where are you?"}, {"en": "Here."}]}
        digest = hashlib.sha256(b"Where are you?\nHere.").hexdigest()
        with patch.object(speakers, "image_roles", return_value={digest: {"1": "Janet"}}):
            annotated = speakers.annotate(item)["lines"]
            self.assertNotIn("speaker", annotated[0])
            self.assertEqual(annotated[1]["voiceGroup"], "female")
            self.assertNotIn("speaker", item["lines"][1])
            item["lines"][0]["en"] = "Who is here?"
            self.assertEqual(speakers.annotate(item), item)

    def test_tags_and_neutral_roles(self):
        lines = [{"en": "Mr Chen： Hello."}, {"en": "Alex: Hi."}, {"en": "Janet waved."}]
        first, second, third = speakers.annotate({"lines": lines})["lines"]
        self.assertEqual((first["speaker"], first["voiceGroup"], first["spoken"]), ("Mr Chen", "male", "Hello."))
        self.assertEqual(second["voiceGroup"], "")
        self.assertEqual(third, lines[2])
        self.assertEqual(speakers.spoken_text(lines[0]["en"], True), first["spoken"])
        self.assertEqual(speakers.spoken_text(lines[0]["en"], False), lines[0]["en"])

    def test_choice_labels_are_not_dialogue(self):
        lines = [{"en": s} for s in ("Choose the correct answer.", "A: Red", "B: Blue")]
        self.assertEqual(speakers.annotate({"lines": lines})["lines"], lines)
