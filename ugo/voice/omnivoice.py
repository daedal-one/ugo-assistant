"""Pinned OmniVoice runtime and reusable, content-addressed cloning prompts."""

import hashlib
import json
import os
import tempfile
from collections import OrderedDict

import numpy as np

from .reference import prepared_reference
from .settings import MODEL_FILES, MODEL_ID, MODEL_REVISION

SAMPLE_RATE = 24000
PROMPT_VERSION = "omnivoice-0.2.1-prompt-v1"


class SynthesisCancelled(Exception):
    """Stop a cancelled request between native diffusion steps."""


class OmniSynthesizer:
    model_id = MODEL_ID
    revision = MODEL_REVISION
    last_steps = 32

    def __init__(self):
        self.model = None
        self.prompts = OrderedDict()

    def set_seed(self, seed):
        import torch

        torch.manual_seed(seed)

    def load(self):
        if self.model is not None:
            return
        os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
        import torch
        from huggingface_hub import snapshot_download
        from omnivoice import OmniVoice

        torch.set_num_threads(6)
        device = "mps" if torch.backends.mps.is_available() else "cpu"
        snapshot = snapshot_download(
            MODEL_ID, revision=MODEL_REVISION, allow_patterns=MODEL_FILES
        )
        model = OmniVoice.from_pretrained(
            snapshot, device_map=device,
            dtype=torch.float16 if device == "mps" else torch.float32,
        )
        if model.sampling_rate != SAMPLE_RATE:
            raise ValueError(f"Frequenza OmniVoice inattesa: {model.sampling_rate}.")
        self.model = model

    def prepare(self, folder):
        self.load()
        from omnivoice.models.omnivoice import VoiceClonePrompt

        transcript = json.loads((folder / "profile.json").read_text())["ref_text"].strip()
        if not transcript:
            raise ValueError("Manca la trascrizione del riferimento vocale.")
        reference = prepared_reference(folder / "reference.wav")
        digest = hashlib.sha256(reference.read_bytes())
        digest.update(json.dumps([transcript, MODEL_REVISION, PROMPT_VERSION]).encode())
        key = digest.hexdigest()
        if key in self.prompts:
            self.prompts.move_to_end(key)
            return self.prompts[key]
        cache = reference.parent / f"omni-{key}.pt"
        if cache.exists():
            prompt = VoiceClonePrompt.load(str(cache))
        else:
            prompt = self.model.create_voice_clone_prompt(
                ref_audio=str(reference), ref_text=transcript, preprocess_prompt=False,
            )
            with tempfile.NamedTemporaryFile(dir=cache.parent, suffix=".pt", delete=False) as f:
                temporary = type(cache)(f.name)
            try:
                prompt.save(str(temporary))
                temporary.replace(cache)
            finally:
                temporary.unlink(missing_ok=True)
        self.prompts[key] = prompt
        if len(self.prompts) > 4:
            self.prompts.popitem(last=False)
        return prompt

    def generate(self, text, folder, cancelled=lambda: False, *, first=False, speed=1.0,
                 replay=False):
        from omnivoice.models.omnivoice import OmniVoiceGenerationConfig

        def check(*args):
            if cancelled():
                raise SynthesisCancelled()

        check()
        prompt = self.prepare(folder)
        check()
        # OmniVoice returns complete audio, not streaming frames. The app sends
        # complete sentence jobs; this hook keeps interruption responsive during inference.
        hook = self.model.register_forward_pre_hook(check)
        try:
            audio = self.model.generate(
                text=text, language="it", voice_clone_prompt=prompt,
                generation_config=OmniVoiceGenerationConfig(
                    num_step=32, preprocess_prompt=False, class_temperature=0.0,
                ),
            )[0]
        finally:
            hook.remove()
        check()
        audio = np.asarray(audio, dtype=np.float32).reshape(-1)
        if not len(audio) or not np.isfinite(audio).all():
            raise ValueError("OmniVoice non ha restituito audio valido.")
        return audio


def create_synthesizer():
    from .settings import uses_mlx

    if uses_mlx():
        from .omnivoice_mlx import MlxOmniSynthesizer

        return MlxOmniSynthesizer()
    return OmniSynthesizer()
