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
    def test_global_numbers_cross_page_and_batch_boundaries(self):
        qs=[question("word") for _ in range(103)]
        pages=[[line(1,"word"),line(20,"word"),line(21,"bad")],
               [line(19,"word"),line(40,"word"),line(100,"word")],
               [line(1,"repeat"),line(41,"word",False),line(103,"word"),line(104,"extra")]]
        with patch.object(ai,"read_page",side_effect=pages) as read, \
             patch.object(ai,"mark_batch",wraps=ai.mark_batch) as batches:
            marks=ai.assess(qs,["a","b","c"])
        self.assertEqual([call.args for call in read.call_args_list],[("a",90),("b",90),("c",90)])
        self.assertEqual([(len(c.args[0]),c.args[1]) for c in batches.call_args_list],
                         [(20,0),(20,20),(20,40),(20,60),(20,80),(3,100)])
        self.assertEqual([m["index"] for m in marks],list(range(103)))
        self.assertEqual([m["index"]+1 for m in marks if m["correct"]],[19,20,40,100,103])
        self.assertEqual([m["index"]+1 for m in marks if m["correct"] is False],[21])
        self.assertEqual(marks[0]["heard"],"")

    def test_numbering_uncertainty_spelling_and_duplicates(self):
        qs=[question(s) for s in ["color","go to school","red","I like rice.","orange","big","lake"]]
        pages=[[line(2,"go to scool"),line(1,"colour"),line(6,"b[i]g")],
               [line(7,"lake"),line(4,"I like rice"),line(5,"orange",False),line(7,"fake"),line(0,"red")]]
        with patch.object(ai,"read_page",side_effect=pages):
            marks=ai.assess(qs,["photo1","photo2"])
        self.assertEqual([r["correct"] for r in marks],[True,False,None,True,None,None,None])
        self.assertEqual(marks[1]["heard"],"go to scool")
        self.assertEqual(marks[-1]["heard"],"")

    @patch.object(ai.ai_nodes,"POOL")
    def test_family_nodes_get_one_photo_per_request_without_answers(self,pool):
        pool.chat.side_effect=[dict(message=dict(content=json.dumps({"lines":[line(n,"seen")]}))) for n in (1,21)]
        photos=["data:image/jpeg;base64,"+s for s in ("page1","page2")]
        marks=ai.assess([question("secret key")]*21,photos)
        self.assertEqual([m["index"] for m in marks if m["correct"] is False],[0,20])
        self.assertEqual(len(pool.chat.call_args_list),2)
        for call,photo in zip(pool.chat.call_args_list,["page1","page2"]):
            body,timeout=call.args
            self.assertEqual(body["messages"][0]["images"],[photo])
            self.assertNotIn("secret key",json.dumps(body))
            self.assertEqual(timeout,90)

    @patch.object(ai.ai_nodes,"POOL",None)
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

    @patch.object(ai.ai_nodes,"POOL",None)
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

