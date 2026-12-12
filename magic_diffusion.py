"""Fixed inventory for the isolated, offline SD 1.5 evaluation worker."""
import hashlib
from pathlib import Path

REVISION = "451f4fe16113bff5a5d2269ed5ad43b0592e9a14"
REPO = "stable-diffusion-v1-5/stable-diffusion-v1-5"
HASHES = {
    "feature_extractor/preprocessor_config.json": "2a1da83b5e1032aaeef397552ddb408dca0d8cd1dc58f61bf6abf38d6f33a0a2",
    "model_index.json": "e2f6f22e274374010aec30c79eb2d6e53fff4a36ac0225523a92cb2d41a83347",
    "safety_checker/config.json": "5dd77a06cbd9b155060bd58deb81ffd1aafc1c6d7970acac674c1128bd4edfe2",
    "scheduler/scheduler_config.json": "699cce92eb7c122e2eb7dfdea78e6187fda76a5ed4a8e42319b85610e620e091",
    "text_encoder/config.json": "845df614cb9327ae7bbea027316246fae917827407da6df13572e41b5f93b4cc",
    "tokenizer/special_tokens_map.json": "c4864a9376a8401918425bed71fc14fc0e81f9b59ec45c1cf96cccb2df508eac",
    "tokenizer/merges.txt": "9fd691f7c8039210e0fced15865466c65820d09b63988b0174bfe25de299051a",
    "tokenizer/tokenizer_config.json": "00439066fcba73de57644cf41e4e3b9f2dbb09d7f3fc2005898ba52399045882",
    "tokenizer/vocab.json": "e089ad92ba36837a0d31433e555c8f45fe601ab5c221d4f607ded32d9f7a4349",
    "unet/config.json": "78f474de6bab3d893868f37be97b636ae65c0df3073ed3256ca458ff599b5f96",
    "vae/config.json": "786a7d21647ddea6a04b9675c03d3cb45e90a2f3c6da5fbda2c54ade040036de",
    "unet/diffusion_pytorch_model.fp16.safetensors": "c83908253f9a64d08c25fc90874c9c8aef9a329ce1ca5fb909d73b0c83d1ea21",
    "safety_checker/model.fp16.safetensors": "08902f19b1cfebd7c989f152fc0507bef6898c706a91d666509383122324b511",
    "text_encoder/model.fp16.safetensors": "77795e2023adcf39bc29a884661950380bd093cf0750a966d473d1718dc9ef4e",
    "vae/diffusion_pytorch_model.fp16.safetensors": "4fbcf0ebe55a0984f5a5e00d8c4521d52359af7229bb4d81890039d2aa16dd7c",
}
UNET = HASHES["unet/diffusion_pytorch_model.fp16.safetensors"][:10]
MODEL = f"sd15-{REVISION[:12]}-{UNET}-v2"


def checksum(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def verify(directory):
    root = Path(directory).resolve(strict=True)
    for path in root.rglob("*"):
        name = path.relative_to(root).as_posix()
        if path.is_symlink() or (path.is_file() and name not in HASHES and name != "README.md"):
            raise ValueError("模型目录含清单外文件。")
    for name, expected in HASHES.items():
        path = root / name
        if not path.resolve(strict=True).is_relative_to(root) or checksum(path) != expected:
            raise ValueError("模型文件校验失败 " + name)
    return root


# Only bounded visual categories are translated into model input. Never append
# labels, filenames, OCR text, arbitrary descriptions or user instructions.
SUBJECTS = {
    "小猫":"a kitten", "小狗":"a puppy", "兔子":"a bunny", "小鸟":"a little bird",
    "小鱼":"a little fish", "熊猫":"a panda", "小熊":"a teddy bear", "恐龙":"a baby dinosaur",
    "蝴蝶":"a butterfly", "花朵":"a flower", "大树":"a tree", "乌龟":"a turtle",
    "汽车":"a car", "公交车":"a bus", "飞机":"an airplane", "火箭":"a rocket",
    "火车":"a train", "轮船":"a boat", "自行车":"a bicycle", "飞船":"a spaceship",
    "房子":"a small house", "城堡":"a castle", "高楼":"a building", "机器人":"a toy robot",
    "小猪":"a piglet", "大象":"an elephant", "鲸鱼":"a whale", "彩虹":"a rainbow",
    "星星":"a star", "太阳":"sunshine", "月亮":"the moon", "风景":"a landscape",
    "龙":"a friendly dragon", "幻想伙伴":"a friendly imaginary creature",
}
STYLES = {
    "hand":"colorful crayon illustration, wax pastel, hand drawn outlines on white paper",
    "cartoon":"charming cartoon, vivid flat colors, clean expressive outlines, cel shading",
    "book":"gentle picture book illustration, gouache, soft brush marks, cheerful pastel colors",
    "watercolor":"delicate watercolor washes, fine ink contours, textured white watercolor paper",
}
NEGATIVE = ("photograph, photorealistic, people, faces of people, mature content, nudity, "
            "violence, scary, disturbing, gore, signature, letters, text, watermark, extra objects")
STRENGTHS = {"light": .32, "creative": .60, "bold": .74}
STEPS = 22


def prompt(style, plan):
    subject = "a playful drawing"
    if plan and not plan.get("uncertain"):
        subject = SUBJECTS.get(plan.get("guess"), subject)
    return f"{STYLES[style]}, {subject}, simple shapes, friendly, whimsical, clean background"


def canvas(source):
    from PIL import Image, ImageOps
    # Preserve portrait/landscape proportions and crop only the added margin.
    sketch = ImageOps.contain(source.convert("RGB"), (512, 512), method=Image.Resampling.LANCZOS)
    w, h = sketch.size
    x, y = (512 - w) // 2, (512 - h) // 2
    frame = Image.new("RGB", (512, 512), "white")
    frame.paste(sketch, (x, y))
    return frame, (x, y, x + w, y + h)


class DiffusionWorker:
    def __init__(self, directory):
        import os
        # No hub lookups, remote custom code, auto-update or device fallback.
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
        os.environ["TRANSFORMERS_OFFLINE"] = "1"
        os.environ["TOKENIZERS_PARALLELISM"] = "false"
        directory = verify(directory)
        import torch
        from diffusers import StableDiffusionImg2ImgPipeline, DPMSolverMultistepScheduler
        if not torch.cuda.is_available():
            raise RuntimeError("无法使用本机 CUDA，已停止重绘。")
        self.torch = torch
        self.pipe = StableDiffusionImg2ImgPipeline.from_pretrained(
            str(directory), torch_dtype=torch.float16, variant="fp16", use_safetensors=True,
            local_files_only=True, low_cpu_mem_usage=True)
        if self.pipe.safety_checker is None or self.pipe.feature_extractor is None:
            raise RuntimeError("缺少模型安全检查。")
        self.pipe.scheduler = DPMSolverMultistepScheduler.from_config(
            self.pipe.scheduler.config, algorithm_type="dpmsolver++", solver_order=2)
        self.pipe.set_progress_bar_config(disable=True)

    def render(self, source, style, strength, plan):
        from PIL import Image
        from magic_providers import Rejected
        torch = self.torch
        frame, region = canvas(source)
        seed = int.from_bytes(hashlib.sha256(frame.tobytes()+style.encode()).digest()[:4], "big")
        torch.cuda.reset_peak_memory_stats()
        try:
            with torch.inference_mode():
                self.pipe.to("cuda")
                outcome = self.pipe(
                    prompt=prompt(style, plan), negative_prompt=NEGATIVE,
                    image=frame, strength=STRENGTHS[strength], guidance_scale=6.5,
                    num_inference_steps=STEPS, generator=torch.Generator(device="cpu").manual_seed(seed))
                if (outcome.nsfw_content_detected is None or len(outcome.nsfw_content_detected) != 1
                        or bool(outcome.nsfw_content_detected[0]) or len(outcome.images) != 1):
                    raise Rejected()
                generated = outcome.images[0]
                if generated.size != (512, 512) or generated.tobytes() == frame.tobytes():
                    raise ValueError("图生图没有生成新画面。")
                return generated.crop(region).resize(source.size, Image.Resampling.LANCZOS)
        finally:
            # The same small GPU is used by the household vision service.
            if not batch_mode:
                for component in self.pipe.components.values():
                    if isinstance(component, torch.nn.Module):
                        component.cpu()
                torch.cuda.empty_cache()


_worker = None
# Enabled only in the dedicated one-process synthetic batch CLI, which exits
# before the vision model checks the outputs. Never enabled in family tasks.
batch_mode = False


def generate(directory, source, style, strength, plan):
    global _worker
    if _worker is None:
        _worker = DiffusionWorker(directory)
    return _worker.render(source, style, strength, plan)
