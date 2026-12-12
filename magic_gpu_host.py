"""Run on the approved home GPU machine. Serve only fixed painting operations."""
import argparse
import os
from pathlib import Path
import socketserver
import threading

import magic_diffusion as diffusion
import magic_gpu_link as link
import magic_providers as providers


def require(condition):
    if not condition:
        raise providers.Unavailable()


def dispatch(payload, directory):
    op = payload.get("op")
    if op == "ready":
        require(set(payload) == {"op"})
        tags = providers.request(11434, "/api/tags", limit=512_000, timeout=2)
        require(any(isinstance(m, dict) and m.get("name") == providers.MODEL for m in tags.get("models", [])))
        return dict(status="ok", vision=providers.MODEL, model=diffusion.MODEL)
    style = payload.get("style")
    require(isinstance(style, str) and style in providers.STYLES)
    if op == "vision":
        require(set(payload) == {"op", "style", "check_only", "release", "image"})
        check, release = payload["check_only"], payload["release"]
        require(type(check) is bool and type(release) is bool)
        raw = link._png(link.unpack_image(payload["image"], 640), 640)
        tokens = {}
        result = providers.understand(raw, tokens, check_only=check, style=style, release=release)
        return dict(status="ok", result=link.vision_result(result, check), tokens=link.token_counts(tokens))
    if op == "generate":
        require(set(payload) == {"op", "style", "strength", "plan", "model", "image"})
        require(payload["model"] == diffusion.MODEL)
        strength = payload["strength"]
        require(isinstance(strength, str) and strength in providers.STRENGTHS)
        plan = link._subject(payload["plan"])
        require(plan == payload["plan"])
        source = link.unpack_image(payload["image"], 768)
        result = diffusion.generate(directory, source, style, strength, plan)
        require(result.size == source.size)
        return dict(status="ok", image=link.pack_image(result, 768))
    raise providers.Unavailable()


class Handler(socketserver.BaseRequestHandler):
    def handle(self):
        sock, key = self.request, self.server.key
        sock.settimeout(12)
        session = link.accept(sock, key)
        command = link.receive_frame(sock, key, b"in" + session)
        reply = {"status": "unavailable"}
        if self.server.slot.acquire(blocking=False):
            try:
                reply = dispatch(command, self.server.directory)
            except providers.Rejected:
                reply = {"status": "rejected"}
            except Exception:
                # No tracebacks, drawings or model replies on the wire or in logs.
                pass
            finally:
                self.server.slot.release()
        link.send_frame(sock, key, b"out" + session, reply)


class HomeServer(socketserver.ThreadingTCPServer):
    daemon_threads = True

    def __init__(self, key, directory):
        self.key = key
        self.directory = directory
        self.slot = threading.Lock()
        super().__init__(link.ADDRESS, Handler)

    def handle_error(self, request, client_address):
        # Peer disconnected, handshake failed or malformed frame.
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--key-file", required=True, type=Path)
    args = parser.parse_args()
    if link.enabled():
        parser.error("Do not enable the cloud client on the GPU host.")
    if providers.checkpoint() != diffusion.MODEL:
        parser.error("Provide the pinned local SD 1.5 model and its verified directory.")
    key = link.key_file(args.key_file)
    directory = diffusion.verify(os.environ["MATHATLAS_MAGIC_DIFFUSERS"])
    import torch
    if not torch.cuda.is_available():
        parser.error("The local CUDA runtime is unavailable.")
    with HomeServer(key, directory) as server:
        print("Paintbrush GPU host listening on loopback.", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
