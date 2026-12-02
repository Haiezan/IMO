"""Local-only OCR contract. Test data is synthetic and no model is contacted."""
import json
import unittest
from unittest.mock import patch
import english_dictation_ai as ai


def question(text):
    return dict(expected=text,options=[],aliases=[],mode="dictation")


def line(number,text,clear=True):
    return dict(number=number,text=text,clear=clear)


class DictationAI(unittest.TestCase):
    def test_numbering_uncertainty_spelling_and_duplicates(self):
        qs=[question(s) for s in ["color","go to school","red","I like rice.","orange","big","lake"]]
        pages=[[line(2,"go to scool"),line(1,"colour"),line(6,"b[i]g")],
               [line(7,"lake"),line(4,"I like rice"),line(5,"orange",False),line(7,"fake"),line(0,"red")]]
        with patch.object(ai,"read_page",side_effect=pages):
            marks=ai.assess(qs,["photo1","photo2"])
        self.assertEqual([r["correct"] for r in marks],[True,False,None,True,None,None,None])
        self.assertEqual(marks[1]["heard"],"go to scool")
        self.assertEqual(marks[-1]["heard"],"")

    @patch.object(ai,"HTTPConnection")
    def test_no_answers_or_metadata_sent_and_no_redirects(self, connection):
        response=connection.return_value.getresponse.return_value
        response.status=200
        response.read.return_value=json.dumps({"message":{"content":json.dumps({"lines":[line(1,"seen")]})}}).encode()
        photo="data:image/jpeg;base64,JPEG"
        self.assertFalse(ai.assess([question("secret key")],[photo])[0]["correct"])
        call=connection.return_value.request.call_args.args
        self.assertEqual(connection.call_args.args,("127.0.0.1",11434))
        self.assertEqual(call[0:2],("POST","/api/chat"))
        self.assertNotIn("secret key",call[2])
        self.assertEqual(json.loads(call[2])["messages"][0]["images"],["JPEG"])
        response.status=307
        with self.assertRaises(OSError):
            ai.read_page(photo,2)
        self.assertEqual(connection.call_count,2)
        with patch.object(ai,"URL","http://example.invalid/api/chat"),self.assertRaises(ValueError):
            ai.read_page(photo,2)
        self.assertEqual(connection.call_count,2)

    @patch.object(ai,"HTTPConnection")
    def test_reject_invalid_response_types_and_truncated_output(self,connection):
        response=connection.return_value.getresponse.return_value
        response.status=200
        for lines in [None,[line(True,"x")],[line(1,"x","false")],[line(1,None)],[line(1,"z"*1001)]]:
            response.read.return_value=json.dumps({"message":{"content":json.dumps({"lines":lines})}}).encode()
            with self.assertRaises(ValueError):
                ai.read_page("data:image/jpeg;base64,JPEG",3)
        response.read.return_value=b"*"*(ai.MAX_REPLY+1)
        with self.assertRaises(ValueError):
            ai.read_page("data:image/jpeg;base64,JPEG",3)

