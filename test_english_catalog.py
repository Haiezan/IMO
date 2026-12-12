from collections import defaultdict
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
import wave
from zipfile import ZipFile

import english_catalog as catalog
from tools import english_import as importer


class Catalog(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.execute("PRAGMA foreign_keys = ON")
        catalog.initialize(self.db)
        self.book_id = "gz-1a"
        draft = catalog.draft(self.db, self.book_id)
        self.book, self.rev = draft["book"], draft["revision"]
        self.item = self.book["units"][0]["items"][0]

    def publish(self, revision):
        with self.db:
            catalog.publish(self.db, self.book_id, revision, "reviewer")

    def test_real_material_integrity_and_first_import(self):
        ids = {f"gz-{id}" for id in ("1a","2a","3a","3b","4a","4b","5a","5b","6a")}
        drafts = catalog.drafts(self.db)
        self.assertTrue(ids.issubset({b['id'] for b in drafts}))
        self.assertEqual(catalog.books(self.db), [])
        self.assertIsNone(catalog.load(self.db, self.book_id))
        for key in ids:
            book = catalog.draft(self.db,key)['book']
            catalog.validate(book)
            self.assertTrue(any('symbol' in item for unit in book['units'] for item in unit['items']))
            prompts = defaultdict(list)
            for u in book['units']:
                self.assertEqual({item['kind'] for item in u['items']}, {'word','phrase','sentence','text'})
                for item in u['items']:
                    if item['kind']=='text':
                        self.assertTrue(item['questions'] and len(item['lines']) >= 2)
                    else:
                        prompts[(item['kind'],item['zh'])].append(item)
                    if 'example' in item:
                        self.assertTrue(any(line['en']==item['example'] and text['page']==item['examplePage']
                            for text in u['items'] for line in text.get('lines',[])))
            for answers in prompts.values():
                for item in answers:
                    self.assertTrue({a['en'] for a in answers}.issubset({item['en'], *item.get('aliases',[])}))
            original = importer.SOURCES / book['source']
            if original.exists():
                self.assertEqual(importer.digest(original), book["sourceHash"])
        catalog.initialize(self.db)
        self.assertEqual(catalog.drafts(self.db), drafts)

    def test_idempotency_local_edits_and_release_history(self):
        self.publish(self.rev)
        self.publish(self.rev)
        self.item['aliases'] = ['Hello']
        with self.db:
            rev = catalog.save(self.db,self.book,self.rev)
            self.assertEqual(rev,catalog.save(self.db,self.book,self.rev))
        with self.assertRaises(ValueError):
            self.publish(self.rev)
        catalog.initialize(self.db)
        self.assertEqual(rev,catalog.draft(self.db,self.book_id)['revision'])
        self.assertEqual(self.rev,catalog.revision(self.db,self.book_id))
        self.publish(rev)
        self.assertEqual(self.book,catalog.load(self.db,self.book_id))
        with self.db:
            catalog.withdraw(self.db,self.book_id,rev,'teacher')
            catalog.withdraw(self.db,self.book_id,rev,'teacher')
        self.assertIsNone(catalog.load(self.db,self.book_id))
        history = self.db.execute('SELECT action,reviewer,snapshot FROM english_releases ORDER BY sequence').fetchall()
        self.assertEqual([r[:2] for r in history], [('publish','reviewer'),('publish','reviewer'),('withdraw','teacher')])
        self.assertNotEqual(history[0][2],history[1][2])

    def test_upgrade_is_draft_only_and_bad_bundle_isolated(self):
        self.publish(self.rev)
        with tempfile.TemporaryDirectory() as tmp, patch.object(catalog, 'DATA', Path(tmp)):
            path = Path(tmp, self.book_id+'.json')
            path.write_bytes(b'bad json')
            with self.assertLogs(level='WARNING'):
                catalog.initialize(self.db)
            self.assertEqual(catalog.revision(self.db,self.book_id),self.rev)
            Path(tmp,'invalid.json').write_bytes(b'[]')
            self.item['aliases'] = ['Hello']
            path.write_text(json.dumps(self.book), 'utf8')
            with self.assertLogs(level='WARNING'):
                catalog.initialize(self.db)
            self.assertNotEqual(catalog.draft(self.db,self.book_id)['revision'],self.rev)
            self.assertEqual(catalog.revision(self.db,self.book_id),self.rev)

    def test_validation(self):
        for field,value in [('confidence',1.1),('symbol','📖👋'),('page',0),('en','<img>'),('extra',1),
                            ('image','https://remote/a.jpg'),('image','/api/english/media/gz-1a/../a.jpg')]:
            with patch.dict(self.item, {field:value}), self.assertRaises(ValueError):
                catalog.save(self.db,self.book,self.rev)
        self.book['units'][0]['items'].append(dict(self.item,id='another'))
        with self.assertRaises(ValueError):
            catalog.validate(self.book)

    def test_restricted_media_and_tampering(self):
        # Match the resolved application media root even when TEMP is a Windows 8.3 alias.
        with tempfile.TemporaryDirectory() as tmp, patch.object(catalog,'MEDIA', Path(tmp).resolve()):
            src = Path(tmp,'hello.wav')
            src.write_text('not an audio resource')
            with self.assertRaises(ValueError):
                importer.attach(src,self.book_id)
            with wave.open(str(src), 'wb') as f:
                f.setparams((1,2,8000,0,'NONE',''))
                f.writeframes(b'\0\0'*10)
            url = importer.attach(src,self.book_id)
            self.assertEqual(url,importer.attach(src,self.book_id))
            name = url.split('/')[-1]
            self.item['audio'] = url
            with self.db:
                rev = catalog.save(self.db,self.book,self.rev)
            self.assertIsNone(catalog.media(self.db,self.book_id,name))
            self.assertIsNone(catalog.media(self.db,self.book_id,'../hello.wav',draft=True))
            self.publish(rev)
            path = catalog.media(self.db,self.book_id,name)
            self.assertEqual(path.read_bytes(),src.read_bytes())
            path.write_bytes(src.read_bytes()+b'changed')
            self.assertIsNone(catalog.media(self.db,self.book_id,name))
            with self.assertRaises(ValueError):
                self.publish(rev)

    def test_import_deduplication_and_docx(self):
        metadata = {k:self.book[k] for k in 'id title grade edition publisher volume'.split()}
        with tempfile.TemporaryDirectory() as tmp, patch.object(catalog, 'DATA', Path(tmp)):
            src = Path(tmp,'英语.md')
            src.write_text('# Page 2\n## Unit 1 Hi\n### Lesson 1\nHello 你好\nHello 你好\n'
                           'Page 3\nUnit 2 Say\n| Good morning! | 早上好！ |', 'utf8')
            book = importer.prepare(src, Path(tmp), metadata)
            self.assertEqual([len(u['items']) for u in book['units']], [1,1])
            self.assertEqual(book['units'][0]['items'][0]['lesson'], 'Lesson 1')
            self.assertEqual(book['units'][1]['items'][0]['page'], 3)
            self.assertEqual(book['units'][1]['items'][0]['kind'], 'sentence')
            src.write_text('no matches')
            with self.assertRaises(ValueError):
                importer.prepare(src, Path(tmp), metadata)
            docx = Path(tmp,'英语.docx')
            with ZipFile(docx,'w') as z:
                z.writestr('word/document.xml',
                    '<body xmlns="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                    '<p><r><t>Unit 1</t></r></p><p><r><t>Hello 你好</t></r></p></body>')
            b = importer.prepare(docx,Path(tmp),metadata)
            self.assertEqual(b['units'][0]['items'][0]['id'],book['units'][0]['items'][0]['id'])

    def test_low_ocr_confidence_preserved(self):
        result = 'block_num\tpar_num\tline_num\ttext\tconf\n1\t1\t1\thello\t94\n1\t1\t1\t你好\t61\n'
        with patch.object(importer.subprocess, 'run') as fake:
            fake.return_value.stdout = result.encode()
            lines = importer.recognize(b'image')
        self.assertEqual(lines, [('hello 你好',0.61)])
        b = importer.structure(self.book, [(1,'OCR',[('Unit 1',0.97),*lines])])
        self.assertEqual(b['units'][0]['items'][0]['confidence'],0.61)


if __name__ == '__main__':
    unittest.main()
