"""Install pinned Hanzi Writer data in a local directory for offline writing practice."""
import argparse
import base64
import hashlib
import io
from pathlib import Path
import tarfile
from urllib.request import urlopen

URL="https://registry.npmjs.org/hanzi-writer-data/-/hanzi-writer-data-2.0.1.tgz"
DIGEST="nbQwM+MaryGoq7pBMIZLCd3lFq03nXuJuwku1+6UbjL58uU+9OULVcMkoNvNuJSoIV7f1bbPRfD4D/LQa5S7qg=="


def install(path,raw=None):
    path.mkdir(parents=True,exist_ok=True)
    if raw is None:
        with urlopen(URL,timeout=90) as r: raw=r.read()
    if base64.b64encode(hashlib.sha512(raw).digest()).decode()!=DIGEST:
        raise ValueError("Unexpected archive digest")
    with tarfile.open(fileobj=io.BytesIO(raw),mode="r:gz") as arc:
        for m in arc:
            parts=m.name.split("/")
            if len(parts)!=2 or parts[0]!="package" or not m.isfile(): continue
            name=parts[1]
            if (len(name)==6 and name.endswith(".json") and name[0].isalpha()) or name.upper().startswith(("LICENSE","COPYING","README","NOTICE","ARPHIC")):
                (path/name).write_bytes(arc.extractfile(m).read())
    print(len(list(path.glob("*.json"))),"character files",path)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path)
    install(parser.parse_args().directory)
