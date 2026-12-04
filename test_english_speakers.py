import hashlib
import unittest
from unittest.mock import patch

import english_speakers as speakers


class SpeakerTests(unittest.TestCase):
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
