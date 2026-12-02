"""Voice preferences and local reference catalog, shared by UI and audio worker."""

import json
import platform
from pathlib import Path
from typing import Literal

import soundfile as sf
from pydantic import BaseModel, ConfigDict, Field

ROOT = Path(__file__).resolve().parents[2] / ".ugo"
# The voices Ugo offers: the repository's, installed in ROOT/voices.
BUNDLED = Path(__file__).resolve().parents[2] / "voices"
MODEL_ID = "k2-fsa/OmniVoice"
MODEL_REVISION = "c5fdb5ccb189668d56333f77ba2629f4cd7535f4"
MODEL_FILES = ["*.json", "*.safetensors", "*.jinja", "audio_tokenizer/LICENSE"]
MLX_MODEL_ID = "lightsofapollo/omnivoice-mlx-q4-g64"
MLX_MODEL_REVISION = "c2c7cf4d7d783389c51d329973c6011636ab6f30"
MODELS = {"omnivoice": MODEL_ID}
# The alternative model, with streaming audio.
QWEN_MODEL_ID = "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-4bit"


def uses_mlx():
    return platform.system() == "Darwin" and platform.machine() == "arm64"


def runtime_model():
    if uses_mlx():
        return MLX_MODEL_ID, MLX_MODEL_REVISION
    return MODEL_ID, MODEL_REVISION


def download_model():
    from huggingface_hub import snapshot_download

    model, revision = runtime_model()
    # Keep the Apple Silicon checkpoint on the workspace disk: memory-mapped
    # GPU weights must not wait on a removable Hugging Face cache during inference.
    directory = ROOT / "models" / "omnivoice-mlx-q4-g64" if uses_mlx() else None
    return snapshot_download(
        model, revision=revision, allow_patterns=MODEL_FILES, local_dir=directory,
    )


DEFAULT_PROFILE = "fantozzi-omnivoice"


class VoiceSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    model: Literal["qwen-1.7b", "omnivoice"] = "omnivoice"
    denoise: Literal["off", "light", "strong"] = "off"
    profile: str = Field(default_factory=lambda: DEFAULT_PROFILE)
    speed: float = Field(default=0.9, ge=0.75, le=1.25)
    pitch: float = Field(default=0, ge=-3, le=3)
    # The model may write sounds like [risata] or [sospiro]; when off, the regia forbids them.
    vocal_tags: bool = False

    def sounds(self):
        """The regia allows sounds only where they can be heard: with OmniVoice."""
        return self.vocal_tags and self.model == "omnivoice"


def profile_path(name):
    root = (ROOT / "voices").resolve()
    path = (root / name).resolve()
    if not path.is_relative_to(root) or not (path / "profile.json").is_file():
        raise ValueError("Il profilo vocale non è disponibile.")
    if not (path / "reference.wav").is_file():
        raise ValueError("Manca la registrazione del profilo vocale.")
    return path


def load_settings():
    path = ROOT / "voice-settings.json"
    if not path.exists():
        return VoiceSettings()
    stored = json.loads(path.read_text())
    # Ugo offers only the repository's voices: any other choice falls back to the default voice.
    if stored.get("profile") not in bundled():
        stored.pop("profile", None)
    return VoiceSettings.model_validate(stored)


def save_settings(settings):
    if settings.profile not in bundled():
        raise ValueError("Il profilo vocale non è disponibile.")
    path = profile_path(settings.profile)
    if not json.loads((path / "profile.json").read_text()).get("ref_text", "").strip():
        raise ValueError("Manca la trascrizione del riferimento vocale.")
    ROOT.mkdir(exist_ok=True)
    path = ROOT / "voice-settings.json"
    temporary = path.with_suffix(".tmp")
    temporary.write_text(settings.model_dump_json(indent=2))
    temporary.replace(path)


def bundled():
    return sorted(path.parent.name for path in BUNDLED.glob("*/profile.json"))


def catalog():
    root = ROOT / "voices"
    return [
        {
            "duration": sf.info(root / name / "reference.wav").duration,
            "id": name,
            "name": json.loads((root / name / "profile.json").read_text())["title"],
        }
        for name in bundled()
        if (root / name / "profile.json").is_file() and (root / name / "reference.wav").is_file()
    ]
