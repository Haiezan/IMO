"""Build and verify a family release from Git objects without touching a live site."""
import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {".js",".css",".html",".json",".webp",".svg",".png",".webmanifest",".pdf",".mp3"}
TOOLS = {"basic_answers.cjs","flag_catalog.cjs","bank_index.py","chinese_offline_models.py","chinese_strokes.py","backup_family.py",
         "install_chinese_units.py","migrate_chinese.py"}


def program(name):
    path=PurePosixPath(name)
    if (path.is_absolute() or "\\" in name or ":" in name or path.as_posix()!=name or
            any(part.startswith(".") for part in path.parts)):
        return False
    if path.parts[:2]==("dist","client"):
        return path.suffix in ASSETS
    if path.parent==PurePosixPath("tools"):
        return path.name in TOOLS
    if path.parent==PurePosixPath("english_data"):
        return path.suffix==".json"
    return len(path.parts)==1 and (path.name in ("admin.html","login.html","recognize-ink.ps1","host-speech.ps1")
        or (path.suffix==".py" and not path.name.startswith("test_"))
        or (path.suffix==".json" and path.name.startswith(("chinese_","english_","skyline_"))))


def git(*args):
    return subprocess.check_output(["git",*args], cwd=ROOT)


def commit(rev):
    return git("rev-parse","--verify","--end-of-options",rev+"^{commit}").decode().strip()


def files(rev):
    args=["archive","--format=zip",rev,"--","dist/client","english_data","tools",
          ":(top,glob)*.py",":(top,glob)*.json","admin.html","login.html",":(top,glob)*.ps1"]
    with ZipFile(io.BytesIO(git(*args))) as z:
        return {f.filename:z.read(f) for f in z.infolist() if not f.is_dir() and program(f.filename)}


def sha(data):
    return hashlib.sha256(data).hexdigest() if data is not None else None


def build(target, rev="HEAD", base=None):
    rev=commit(rev)
    base=commit(base) if base else None
    before=files(base) if base else {}
    after=files(rev)
    if before.keys()-after.keys():
        raise ValueError("发布包含删除，请单独审核移除清单。")
    if not {"lan.py","admin.html","dist/client/index.html","dist/client/bank.js"}<=after.keys():
        raise ValueError("应用文件不完整。")
    changes={k:dict(before=sha(before.get(k)),after=sha(v)) for k,v in sorted(after.items()) if before.get(k)!=v}
    result=dict(commit=rev,base=base,files=changes)
    with ZipFile(target,"x",compression=ZIP_DEFLATED) as z:
        z.writestr("manifest.json",json.dumps(result,ensure_ascii=False,sort_keys=True,indent=2))
        for name in changes:
            z.writestr("candidate/"+name,after[name])
    return result


def verify(target, site=None, prior=False):
    with ZipFile(target) as z:
        manifest=json.loads(z.read("manifest.json"))
        if prior and (not manifest.get("base") or site is None):
            raise ValueError("核对发布前版本需要增量包和站点目录。")
        expected={"manifest.json"}
        problems=[]
        for name,pair in manifest["files"].items():
            if not program(name):
                raise ValueError("清单包含非程序路径。")
            entry="candidate/"+name
            expected.add(entry)
            if sha(z.read(entry))!=pair["after"]:
                problems.append(entry)
            if site is not None:
                live=(site/name).resolve()
                if not live.is_relative_to(site.resolve()):
                    raise ValueError("文件超出站点目录。")
                if sha(live.read_bytes() if live.is_file() else None)!=pair["before" if prior else "after"]:
                    problems.append(name)
        if sorted(z.namelist())!=sorted(expected):
            raise ValueError("包内文件与清单不一致。")
        if problems:
            raise ValueError("发现版本差异，请先核对站点专有改动并重新验收候选版\n"+"\n".join(problems))
    return manifest


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    commands=cli.add_subparsers(dest="action",required=True)
    make=commands.add_parser("build")
    make.add_argument("package",type=Path)
    make.add_argument("--base")
    make.add_argument("--rev",default="HEAD")
    check=commands.add_parser("verify")
    check.add_argument("package",type=Path)
    check.add_argument("--site",type=Path)
    check.add_argument("--before",action="store_true")
    args=cli.parse_args()
    if args.action=="build":
        build(args.package,args.rev,args.base)
        report=verify(args.package)
    else:
        report=verify(args.package,args.site,args.before)
    print(report["commit"],len(report["files"]),"files",sha(args.package.read_bytes()))


if __name__=="__main__":
    main()
