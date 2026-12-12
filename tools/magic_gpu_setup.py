"""Provision only the pinned SD 1.5 files on an authorized research computer."""
import argparse
from contextlib import closing
from pathlib import Path
import shutil
import sys
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from magic_diffusion import HASHES, MODEL, REPO, REVISION, checksum, verify

CARD = "2079161f9df7524bd9eca5e53ff5911271b8551e0f868b7b5a92b84776df28a3"


def download(root):
    if root == ROOT or root.is_relative_to(ROOT):
        raise ValueError("请将模型存放在仓库以外的私有目录。")
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    for name, digest in {"README.md": CARD, **HASHES}.items():
        path = root / name
        part = path.with_name(path.name + ".incomplete")
        if path.is_symlink() or part.is_symlink() or not path.resolve().is_relative_to(root):
            raise ValueError("模型路径无效。")
        if part.exists():
            # A previous process may have verified its file and then stopped
            # before the rename. Never overwrite an unrelated or active file.
            if not path.exists() and part.is_file() and checksum(part) == digest:
                part.rename(path)
                continue
            raise ValueError(f"发现未完成的下载 {part}。确认其他安装进程已停止后，"
                             "将此文件移到模型目录外，再用 --download 重试。")
        if path.exists():
            if checksum(path) != digest:
                raise ValueError("已有文件与清单不一致，停止安装 " + name)
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        print("Downloading", name, flush=True)
        url = f"https://huggingface.co/{REPO}/resolve/{REVISION}/{name}"
        # Only discard a partial file created by this attempt. If installation
        # itself fails, keep the verified file so a retry can promote it.
        stream = part.open("xb")
        try:
            with stream, closing(urllib.request.urlopen(url, timeout=180)) as response:
                if response.status != 200 or not response.geturl().startswith("https://"):
                    raise OSError("下载未完成。")
                shutil.copyfileobj(response, stream, 1024 * 1024)
            if checksum(part) != digest:
                raise ValueError("文件校验失败，停止安装 " + name)
        except BaseException:
            part.unlink(missing_ok=True)
            raise
        part.rename(path)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("directory", type=Path)
    cli.add_argument("--download", action="store_true",
                     help="仅经主机所有者授权且已核对许可时，才下载固定版本的 2.74 GB 文件。")
    cli.add_argument("--load", action="store_true", help="额外检查专用运行环境、CUDA 和模型管线。")
    opts = cli.parse_args()
    root = opts.directory.resolve()
    if opts.download:
        download(root)
    if opts.load:
        from magic_diffusion import DiffusionWorker
        worker = DiffusionWorker(root)
        print("CUDA", worker.torch.version.cuda, worker.torch.cuda.get_device_name())
    else:
        verify(root)
    print("Verified", MODEL, len(HASHES), "runtime files")


if __name__ == "__main__":
    main()
