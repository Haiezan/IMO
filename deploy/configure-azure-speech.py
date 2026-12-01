#!/usr/bin/python3
"""Enable the Azure Xiaoxiao voice for the MathAtlas systemd service."""
import fcntl
import getpass
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import NamedTemporaryFile
from urllib.error import HTTPError
from urllib.request import Request, urlopen


CREDENTIAL = Path("/etc/mathatlas/azure-speech.json")
DROP_IN = Path("/etc/systemd/system/mathatlas.service.d/azure-speech.conf")
UNIT_CONFIG = f"[Service]\nLoadCredential=azure-speech.json:{CREDENTIAL}\n".encode()


def verify_xiaoxiao(region, key):
    """Validate the chosen voice with a short generic sentence before changing the service."""
    ssml = ('<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-CN">'
            '<voice name="zh-CN-XiaoxiaoNeural">欢迎试听晓晓。</voice></speak>')
    request = Request(f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1",
                      data=ssml.encode(), headers={"Ocp-Apim-Subscription-Key": key,
                      "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "raw-22050hz-16bit-mono-pcm"})
    try:
        with urlopen(request, timeout=15) as response:
            audio = response.read()
    except HTTPError as exc:
        exc.close()
        raise ValueError(f"微软返回 HTTP {exc.code}。请核对语音资源的区域、密钥和可用额度。") from None
    except (OSError, HTTPException) as exc:
        raise ValueError("连接微软语音服务失败，请检查网络和区域后重试。") from exc
    if len(audio) < 2048 or len(audio) % 2 or not any(audio):
        raise ValueError("微软未返回有效的晓晓音频，请检查语音资源后重试。")


def write_atomic(path, data, mode=0o600):
    with NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        staged = Path(temp.name)
        try:
            temp.write(data)
            temp.flush()
            os.fchmod(temp.fileno(), mode)
            os.fsync(temp.fileno())
            os.replace(staged, path)
        finally:
            staged.unlink(missing_ok=True)


def apply_config(region, key):
    CREDENTIAL.parent.mkdir(mode=0o750, parents=True, exist_ok=True)
    DROP_IN.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
    # Serialize concurrent key rotations, including the systemd restart.
    directory = os.open(CREDENTIAL.parent, os.O_RDONLY)
    try:
        fcntl.flock(directory, fcntl.LOCK_EX)
        former = CREDENTIAL.read_bytes() if CREDENTIAL.exists() else None
        existing_unit = DROP_IN.exists()
        if existing_unit and DROP_IN.read_bytes() != UNIT_CONFIG:
            raise ValueError(f"请先核对已有的自定义服务配置 {DROP_IN}。")
        try:
            write_atomic(CREDENTIAL, json.dumps({"region": region, "key": key}).encode())
            if not existing_unit:
                write_atomic(DROP_IN, UNIT_CONFIG, 0o644)
            subprocess.run(["systemctl", "daemon-reload"], check=True)
            subprocess.run(["systemctl", "restart", "mathatlas.service"], check=True)
        except BaseException:
            if former is None:
                CREDENTIAL.unlink(missing_ok=True)
            else:
                write_atomic(CREDENTIAL, former)
            if not existing_unit:
                DROP_IN.unlink(missing_ok=True)
            subprocess.run(["systemctl", "daemon-reload"], check=True)
            subprocess.run(["systemctl", "restart", "mathatlas.service"], check=True)
            raise
    finally:
        os.close(directory)


def main():
    if "--help" in sys.argv:
        print("交互配置 Azure 全球版语音服务。程序验证晓晓音色后保存凭据并重启 mathatlas。")
        return
    if os.geteuid() != 0 or not sys.stdin.isatty():
        raise SystemExit("请通过带终端的管理员 SSH 会话运行此命令（ssh -t）。")
    print("请从 Azure 语音资源的「密钥和终结点」复制区域和密钥。将用“欢迎试听晓晓。”验证合成。")
    region = input("区域代码（East Asia 填 eastasia）：").strip().lower()
    if not re.fullmatch(r"[a-z][a-z0-9-]{0,62}", region):
        raise SystemExit("请输入 Azure 资源显示的区域代码。")
    key = getpass.getpass("语音资源密钥（粘贴后按回车，屏幕不会显示字符）：").strip()
    if not re.fullmatch(r"[!-~]+", key):
        raise SystemExit("密钥为空或包含无效字符。")
    try:
        verify_xiaoxiao(region, key)
        apply_config(region, key)
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        raise SystemExit(f"配置未完成。{exc}") from None
    print("晓晓合成验证通过。请刷新练习页，在「音色 → 中文音色」选择「晓晓（微软 Azure）」并试听。")


if __name__ == "__main__":
    main()
