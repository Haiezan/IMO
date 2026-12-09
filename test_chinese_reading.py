"""Regression tests for primary books, OCR access, recitations and grounded AI notes."""
from io import BytesIO
from pathlib import Path
import json
import tempfile
import unittest
from unittest.mock import patch

import chinese_catalog as catalog
from chinese_recitation import anthology, BOOK_ID
import chinese_study as study
import lan
from tools.preview_chinese_library import add_reader, publish


class PrimaryReadingTests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path=Path(folder.name)/"family.sqlite3"
        lan.provision_admin(self.path,"local-password")
        self.db=lan.connect(self.path)
        self.addCleanup(self.db.close)
        self.actor=self.db.execute("SELECT owner FROM administrators").fetchone()[0]
        self.student=(lan.insert_student(self.db,"reader","local-password",5),"reader",False,5)

    def call(self, action, **data):
        return study.handle(self.db,self.student,dict(action=action,owner=self.student[0],**data))

    def test_anthology_practice_and_source(self):
        b=anthology()
        with self.db:publish(self.db,self.actor,b)
        self.assertEqual([len(u["lessons"]) for u in b["units"]],[15]*5+[4])
        for l in catalog.lesson_list(b):
            self.assertTrue(l["attribution"])
            self.assertIn(l["questions"][0]["accepted"][0],"".join(l["paragraphs"]))
        sc=dict(book=BOOK_ID,lesson="prose-1",revision=catalog.published(self.db,BOOK_ID))
        code,l=self.call("lesson",**sc)
        self.assertEqual(code,200);self.assertIn("宋史",l["attribution"])
        q=self.call("start",**sc,lessons=[sc["lesson"]],count=1,request="recall")[1]
        self.assertEqual(q["question"]["format"],"fill")
        a=b["units"][-1]["lessons"][0]["questions"][0]["accepted"][0]
        result=self.call("answer",session=q["id"],slot=0,version=q["version"],choice=a)[1]
        self.assertTrue(result["feedback"]["correct"])

    def test_guidance_verifies_quotes_and_caches_by_task(self):
        with self.db:publish(self.db,self.actor,anthology())
        scope=dict(book=BOOK_ID,lesson="verse-4",revision=catalog.published(self.db,BOOK_ID))
        def envelope(quote):
            msg=json.dumps({"原句":quote,"讲解":"曲项指弯着脖子。"})
            return BytesIO(json.dumps({"message":{"content":msg}}).encode())
        explanations={f"第{i}句":"该句第"+str(i)+"条释义。" for i in range(1,5)}
        result=BytesIO(json.dumps({"message":{"content":json.dumps(explanations)}}).encode())
        with patch("chinese_coach.LOCAL.open",side_effect=[result,envelope("不存在的句子"),OSError()]) as model:
            code,a=self.call("interpret",**scope)
            self.assertEqual(code,200);self.assertEqual(a["source"],"本机 AI 释义")
            self.assertEqual([x["quote"] for x in a["entries"]],["鹅，鹅，鹅，","曲项向天歌。","白毛浮绿水，","红掌拨清波。"])
            self.assertEqual(self.call("interpret",**scope)[1],a)
            self.assertIn("暂未",self.call("background",**scope)[1]["source"])
            self.assertIn("暂未",self.call("background",**scope)[1]["source"])
            self.assertEqual(model.call_count,3)
        code,_=study.handle(self.db,self.student,dict(action="interpret",owner=self.actor,**scope))
        self.assertEqual(code,403)

    def test_can_interpret_past_original_limit_and_retry_incomplete_group(self):
        b=anthology()
        lesson=b["units"][0]["lessons"][0]
        lines=[("春风" * 125)+str(i)+"。" for i in range(17)]
        lesson["paragraphs"]=lines
        with self.db:publish(self.db,self.actor,b)
        scope=dict(book=BOOK_ID,lesson=lesson["id"],revision=catalog.published(self.db,BOOK_ID))
        self.assertEqual(self.call("lesson",**scope)[1]["interpretationCount"],17)
        self.assertEqual(self.call("interpret",group=5,**scope)[0],400)
        def response(fields):
            return BytesIO(json.dumps({"message":{"content":json.dumps(fields)}}).encode())
        with patch("chinese_coach.LOCAL.open",side_effect=[response({"第1句":"只有一句。"}),response({"第17句":lines[-1]}),response({"第17句":"末句写春风。"})]) as model:
            self.assertIn("暂未",self.call("interpret",group=0,**scope)[1]["source"])
            self.assertIn("暂未",self.call("interpret",group=4,**scope)[1]["source"])
            last=self.call("interpret",group=4,**scope)[1]
            self.assertEqual(last["entries"],[{"number":17,"quote":lines[-1],"explanation":"末句写春风。"}])
            data=json.loads(model.call_args.args[0].data)
            self.assertIn("第17句「"+lines[-1]+"」是什么意思",data["messages"][-1]["content"])
            self.assertEqual(self.call("interpret",group=4,**scope)[1],last)
            self.assertEqual(model.call_count,3)

    def test_page_reader_cache_and_restrictions(self):
        try:import pymupdf
        except ImportError:self.skipTest("PyMuPDF required for PDF reader")
        file=self.path.with_suffix(".pdf")
        with pymupdf.open() as doc:
            doc.new_page().insert_text((40,60),"小河边",fontname="china-s");doc.new_page();doc.save(file)
        add_reader(self.db,self.path,self.actor,file,3,"下册")
        book=catalog.library(self.db)[0]
        scope=dict(book=book["id"],revision=book["revision"])
        self.assertEqual(book["layout"],"pages")
        self.assertIn("小河边","".join(self.call("lesson",**scope,lesson="p1")[1]["paragraphs"]).replace(" ",""))
        self.assertFalse(self.call("lesson",**scope,lesson="p2")[1]["paragraphs"])
        with patch("chinese_coach.ocr",return_value="春天来了。") as ocr:
            for _ in range(2):
                self.assertEqual(self.call("pageText",**scope,lesson="p2"),(200,{"text":"春天来了。"}))
            ocr.assert_called_once()
        self.assertEqual(self.call("lesson",**scope,lesson="p2")[1]["paragraphs"],["春天来了。"])
        with self.db:
            publish(self.db,self.actor,anthology())
            import chinese_learning
            chinese_learning.configure(self.db,self.student[0],dict(book=BOOK_ID,units=["prose"],goal="综合",count=3,minutes=5))
        self.assertEqual(self.call("pageText",**scope,lesson="p2")[0],403)
        self.assertEqual(self.call("interpret",book=BOOK_ID,lesson="verse-4")[0],403)
