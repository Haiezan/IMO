"""Provision local speech and stroke data. No student data leaves the machine."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import tempfile
import os

import requests
from chinese_strokes import install, URL


def chunks(url,total):
    size=1024*1024
    def one(start):
        end=min(total,start+size)-1
        for attempt in range(3):
            try:
                # Some mirror caches do not vary their cached response by Range.
                r=requests.get(url+"?chunk="+str(start),headers={"Range":f"bytes={start}-{end}"},timeout=(12,60))
                r.raise_for_status()
                if r.status_code!=206 or len(r.content)!=end-start+1: raise ValueError("Unexpected download range")
                return r.content
            except (requests.RequestException,ValueError):
                if attempt==2: raise
    with ThreadPoolExecutor(6) as pool:
        yield from pool.map(one,range(0,total,size))


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory",type=Path);p.add_argument("kind",choices=["speech","strokes"])
    arg=p.parse_args()
    if arg.kind=="strokes":
        return install(arg.directory,b"".join(chunks(URL,13484680)))
    root=arg.directory;root.mkdir(parents=True,exist_ok=True)
    url="https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07/"
    if (root/"model.int8.onnx").is_file() and (root/"tokens.txt").is_file():
        with (root/"model.int8.onnx").open("rb") as installed:
            if hashlib.file_digest(installed,"sha256").hexdigest()=="c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51":
                print("Offline Mandarin model already installed");return
    for name in ("tokens.txt","LICENSE","README.md"):
        r=requests.get(url+name,timeout=45);r.raise_for_status();(root/name).write_bytes(r.content)
    with tempfile.NamedTemporaryFile(dir=root,delete=False) as f:
        path=Path(f.name)
        try:
            h=hashlib.sha256()
            for data in chunks(url+"model.int8.onnx",239233841): f.write(data);h.update(data)
            if h.hexdigest()!="c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51": raise ValueError("Model checksum mismatch")
            f.close();os.replace(path,root/"model.int8.onnx")
        finally:
            f.close();path.unlink(missing_ok=True)
    print("Installed offline Mandarin transcription",root)


if __name__=="__main__": main()
