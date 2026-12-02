"""Prepare local, reviewable English drafts. This command never opens a database."""
import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import sys
from xml.etree import ElementTree
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import english_catalog as catalog

SOURCES = catalog.DATA.parent / "学习资料"
MEDIA = {'.wav', '.mp3', '.ogg', '.png', '.jpg', '.jpeg', '.webp'}
FORMATS = MEDIA | {'.pdf', '.docx', '.txt', '.md', '.json'}
UNIT = re.compile(r'Unit\s*(\d{1,2})\b[\s:：.－-]*(.*)', re.I)
LESSON = re.compile(r'Lesson\s*(\d{1,2})\b.*', re.I)
PAGE = re.compile(r'(?:Page\s+(\d+)|PDF\s*第\s*(\d+)\s*页.*)', re.I)
ROW = re.compile(r"([A-Za-z][a-zA-Z0-9!?.,: '’_-]{0,120})\s*\|?\s*([\u4e00-\u9fff][^|]{0,120})")


def digest(path):
    with path.open('rb') as src:
        return hashlib.file_digest(src, 'sha256').hexdigest()


def known():
    for path in catalog.DATA.glob("*.json"):
        try:
            book = json.loads(path.read_text("utf8"))
            catalog.validate(book)
            if 'sourceHash' in book:
                yield book['sourceHash'], path
        except (ValueError, OSError) as e:
            print(f"跳过无效草稿 {path.name} · {e}", file=sys.stderr)


def scan(root):
    seeds = dict(known())
    for path in sorted(root.rglob("*")):
        suffix = path.suffix.lower()
        name = path.relative_to(root).as_posix()
        if not path.is_file() or suffix not in FORMATS or path.resolve() != path:
            continue
        if not re.search("英语|英文|english", name, re.I) and suffix not in MEDIA:
            continue
        key = digest(path)
        status = "资源待关联" if suffix in MEDIA else "未匹配草稿"
        if key in seeds:
            status = seeds[key].stem
        elif suffix == ".pdf":
            try:
                from pypdf import PdfReader
                if PdfReader(path).is_encrypted:
                    status = "受限，跳过"
            except ImportError:
                status = "缺少 pypdf，未检查权限"
            except Exception:
                status = "PDF 无法读取"
        yield name, key, status


def write_once(path, data):
    if path.exists() and path.read_bytes() == data:
        return
    with path.open("xb") as dest:
        dest.write(data)


def attach(path, book_id):
    if not catalog.ID.fullmatch(book_id):
        raise ValueError("请指定有效的教材编号")
    name = catalog.media_name(path)
    dest = catalog.MEDIA / book_id / name
    if dest.resolve() != dest:
        raise ValueError('资源路径无效')
    dest.parent.mkdir(parents=True, exist_ok=True)
    write_once(dest, path.read_bytes())
    return f"/api/english/media/{book_id}/{name}"


def recognize(data):
    """Tesseract word confidence is engine-specific. Keep the weakest token per line."""
    result = subprocess.run(['tesseract', 'stdin', 'stdout', '-l', 'eng+chi_sim', 'tsv'],
                            input=data, capture_output=True, timeout=90, check=True)
    grouped = {}
    for row in csv.DictReader(io.StringIO(result.stdout.decode('utf-8')),
                              delimiter='\t', quoting=csv.QUOTE_NONE):
        if row['text'] and float(row['conf']) >= 0:
            key = tuple(row[f] for f in ('block_num', 'par_num', 'line_num'))
            grouped.setdefault(key, []).append((row['text'], float(row['conf']) / 100))
    return [(' '.join(a for a, _ in seq), min(c for _, c in seq)) for seq in grouped.values()]


def _lines(text):
    return [(line, None) for line in text.splitlines()]


def extract(path, ocr=False):
    suffix = path.suffix.lower()
    if suffix == '.pdf':
        from pypdf import PdfReader
        doc = PdfReader(path)
        if doc.is_encrypted:
            raise ValueError("加密或限制复制的 PDF 不作提取")
        if len(doc.pages) > 500:
            raise ValueError("一次最多处理 500 页")
        for n, page in enumerate(doc.pages, 1):
            text = page.extract_text() or ''
            if len(text.strip()) < 10 and ocr:
                image = subprocess.run(
                    ['pdftoppm', '-singlefile', '-png', '-scale-to', '1900', '-f', str(n),
                     '-l', str(n), str(path)], timeout=30, capture_output=True, check=True)
                yield n, "OCR", recognize(image.stdout)
            else:
                yield n, "文本层", _lines(text)
        return
    if path.stat().st_size > 16_000_000:
        raise ValueError("请将非 PDF 资料拆分到 16MB 以下")
    if suffix in ('.png', '.jpg', '.jpeg') and ocr:
        yield 1, 'OCR', recognize(path.read_bytes())
        return
    if suffix == '.docx':
        with ZipFile(path) as z:
            if z.getinfo('word/document.xml').file_size > 16_000_000:
                raise ValueError("文档过大")
            xml = ElementTree.fromstring(z.read('word/document.xml'))
        w = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
        text = '\n'.join(''.join(t.text or '' for t in p.iter(w+'t')) for p in xml.iter(w+'p'))
    elif suffix in ('.txt', '.md'):
        text = path.read_text('utf-8-sig')
    else:
        raise ValueError("不支持此类型，图片须启用 --ocr")
    n, method, lines = 1, '文本层', []
    for line in text.splitlines():
        page = PAGE.fullmatch(line.lstrip(' #'))
        if page:
            if lines:
                yield n, method, lines
            number = int(page[1] or page[2])
            if number < n:
                raise ValueError("页序倒退，请逐册整理来源文件")
            n, method, lines = number, ('OCR' if 'OCR' in line else '文本层'), []
        else:
            lines.append((line, None))
    yield n, method, lines


def structure(book, pages):
    """Conservative single-column bilingual entries only. Never guess translations."""
    units, ids = {}, set()
    unit, lesson, skipped = None, '', 0
    for page, method, rows in pages:
        book['pages'] = page
        if method == 'OCR':
            book['method'] = method
        for line, confidence in rows:
            line = line.strip(' #|\t')
            heading = UNIT.fullmatch(line)
            if heading:
                key = 'u'+heading[1]
                unit = units.setdefault(key, dict(id=key, title=heading[2] or line, items=[]))
                lesson = "单元选读"
                continue
            if LESSON.fullmatch(line):
                lesson = line
                continue
            row = ROW.fullmatch(line)
            if not row or not unit:
                skipped += bool(line)
                continue
            en, zh = row[1].strip(), row[2].strip()
            kind = "sentence" if en[-1] in '.?!' else ("phrase" if ' ' in en else 'word')
            key = '|'.join([book['id'], unit['id'], kind, en.casefold(), zh])
            item_id = hashlib.sha256(key.encode()).hexdigest()[:24]
            if item_id not in ids:
                unit['items'].append(dict(id=item_id, en=en, zh=zh, page=page, kind=kind,
                                          zhSource='教材', lesson=lesson, confidence=confidence))
                ids.add(item_id)
    book['units'] = [u for u in units.values() if u['items']]
    print(f"提取 {len(ids)} 条。跳过 {skipped} 行及 {len(units)-len(book['units'])} 个空单元，请对照原件核查。", file=sys.stderr)
    if not ids:
        raise ValueError("未找到单元内成对的中英文，请使用结构化 JSON 或整理成双语表")
    return book


def prepare(path, root, metadata, ocr=False):
    name = path.resolve().relative_to(root.resolve()).as_posix()
    key = digest(path)
    matched = dict(known()).get(key)
    if path.suffix.lower() == ".json" or matched:
        book = json.loads((matched or path).read_text('utf-8-sig'))
        if matched:
            book["source"] = name
    else:
        book = dict(source=name, sourceHash=key, method='文本层', **metadata)
        structure(book, extract(path, ocr))
    catalog.validate(book)
    return book


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("scan")
    preparer = commands.add_parser("prepare")
    preparer.add_argument("path", type=Path)
    preparer.add_argument("--out", type=Path, required=True)
    keys = "id title grade volume edition publisher".split()
    for field in keys:
        preparer.add_argument("--"+field, type=int if field == "grade" else str)
    preparer.add_argument("--ocr", action="store_true")
    resource = commands.add_parser("media")
    resource.add_argument("book_id")
    resource.add_argument("path", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "scan":
            for name, key, status in scan(SOURCES):
                print(name, key, status, sep="\t")
        elif args.command == "media":
            print(attach(args.path, args.book_id))
        else:
            book = prepare(args.path, SOURCES, {key: getattr(args,key) for key in keys}, args.ocr)
            write_once(args.out, json.dumps(book, ensure_ascii=False, indent=2).encode())
            print(f"已生成草稿 {book['id']}，请核对后导入。")
    except Exception as error:
        parser.exit(2, f"未完成 · {error}\n")


if __name__ == '__main__':
    main()
