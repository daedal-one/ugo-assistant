"""Qwen3-TTS 1.7B: audio arrives in chunks while the sentence is generated."""

import json

import numpy as np

from .reference import prepared_reference
from .settings import QWEN_MODEL_ID

SAMPLE_RATE = 24000
# The settings Ugo used before OmniVoice; with cloning they suit every voice.
SAMPLING = dict(temperature=0.7, top_k=50, top_p=1.0, repetition_penalty=1.5)


class QwenSynthesizer:
    def __init__(self):
        self.model = None

    def load(self):
        if self.model is None:
            from mlx_audio.tts.utils import load_model

            self.model = load_model(QWEN_MODEL_ID)

    def prepare(self, folder):
        self.load()
        prepared_reference(folder / "reference.wav")

    def stream(self, text, folder, cancelled):
        self.load()
        transcript = json.loads((folder / "profile.json").read_text())["ref_text"]
        for chunk in self.model.generate(
            text,
            ref_audio=str(prepared_reference(folder / "reference.wav")),
            ref_text=transcript,
            lang_code="Italian",
            stream=True,
            streaming_interval=0.32,
            max_tokens=600,
            **SAMPLING,
        ):
            if cancelled():
                return
            if chunk.sample_rate != SAMPLE_RATE:
                raise ValueError(f"Frequenza Qwen inattesa: {chunk.sample_rate}.")
            yield np.asarray(chunk.audio, dtype=np.float32).reshape(-1)
