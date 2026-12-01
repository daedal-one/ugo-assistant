"""Voice model descriptions and local download sizes, without loading or downloading weights."""

import re
from pathlib import Path

from huggingface_hub.constants import HF_HUB_CACHE

from . import settings


def cached_snapshot(model_id, revision=None):
    root = Path(HF_HUB_CACHE) / ("models--" + model_id.replace("/", "--"))
    if revision is None:
        try:
            revision = (root / "refs" / "main").read_text().strip()
        except OSError:
            return None
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        return None
    return root / "snapshots" / revision


def downloaded_bytes(folder, codec):
    if folder is None:
        return None
    try:
        if not any(folder.glob("*.safetensors")) or not (folder / codec).is_file():
            return None
        return sum(
            path.stat().st_size for path in folder.rglob("*")
            if ".cache" not in path.relative_to(folder).parts and path.is_file()
        )
    except OSError:
        # A removable cache disk or an incomplete download must not break preferences.
        return None


def model_catalog():
    mlx = settings.uses_mlx()
    omni = (
        settings.ROOT / "models" / "omnivoice-mlx-q4-g64" if mlx
        else cached_snapshot(settings.MODEL_ID, settings.MODEL_REVISION)
    )
    qwen = cached_snapshot(settings.QWEN_MODEL_ID)
    return [
        {
            "id": "omnivoice",
            "parameters": "0,6B (backbone Qwen3)",
            "format": "MLX / Safetensors" if mlx else "PyTorch / Safetensors",
            "quantization": "4 bit, gruppi 64 · codec BF16" if mlx else "Non quantizzato",
            "downloadedBytes": downloaded_bytes(omni, "audio_tokenizer/model.safetensors"),
        },
        {
            "id": "qwen-1.7b",
            "parameters": "1,7B (modello Base)",
            "format": "MLX / Safetensors",
            "quantization": "4 bit, gruppi 64 · codec FP32",
            "downloadedBytes": downloaded_bytes(qwen, "speech_tokenizer/model.safetensors"),
        },
    ]
