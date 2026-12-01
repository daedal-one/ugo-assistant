"""Pinned four-bit OmniVoice on Apple Silicon, with reusable reference tokens."""

import hashlib
import json
import tempfile
import time
from collections import OrderedDict
from pathlib import Path

import numpy as np
import soundfile as sf

from .cache import SentenceCache
from .omnivoice import PROMPT_VERSION, SAMPLE_RATE, SynthesisCancelled
from .pacing import MAX_STEPS, AdaptiveSteps
from .reference import prepared_reference
from .settings import MLX_MODEL_ID, MLX_MODEL_REVISION, MODEL_REVISION, download_model

MLX_PROMPT_VERSION = "omnivoice-mlx-0.6.3-prompt-v1"


def check_cancelled(cancelled):
    if cancelled():
        raise SynthesisCancelled()


class MlxOmniSynthesizer:
    model_id = MLX_MODEL_ID
    revision = MLX_MODEL_REVISION

    def __init__(self):
        self.model = None
        self.prompts = OrderedDict()
        self.pacing = OrderedDict()
        self.sentences = SentenceCache()
        self.last_steps = None

    def set_seed(self, seed):
        import mlx.core as mx

        mx.random.seed(seed)

    def load(self):
        if self.model is not None:
            return
        import mlx.core as mx
        import mlx.nn as nn
        from mlx_audio.tts.models.omnivoice.omnivoice import Model, OmniVoiceConfig

        class InterruptibleModel(Model):
            cancelled = staticmethod(lambda: False)
            fast_forward = None

            def __call__(self, input_ids, audio_mask, attention_mask=None):
                check_cancelled(self.cancelled)
                if self.fast_forward is not None and attention_mask is None:
                    return self.fast_forward(input_ids, audio_mask)
                return super().__call__(input_ids, audio_mask, attention_mask)

        mx.set_cache_limit(1024 * 1024 * 1024)
        snapshot = Path(download_model())
        config = json.loads((snapshot / "config.json").read_text())
        quantization = config["quantization"]
        if quantization != {"group_size": 64, "bits": 4, "mode": "affine"}:
            raise ValueError("Quantizzazione OmniVoice inattesa.")
        model = InterruptibleModel(OmniVoiceConfig.from_dict(config))
        nn.quantize(model, **quantization, class_predicate=lambda _, m: hasattr(m, "to_quantized"))
        weights = model.sanitize(mx.load(str(snapshot / "model.safetensors")))
        model.load_weights(list(weights.items()))
        mx.eval(model.parameters())
        model.post_load_hook(model, snapshot)
        if model.sample_rate != SAMPLE_RATE or model.text_tokenizer is None:
            raise ValueError("Il modello vocale non è stato caricato correttamente.")
        # Keep the cancellation check outside the compiled numerical graph.
        model.fast_forward = mx.compile(lambda ids, mask: Model.__call__(model, ids, mask))
        self.model = model

    def prepare(self, folder):
        self.load()
        transcript = json.loads((folder / "profile.json").read_text())["ref_text"].strip()
        if not transcript:
            raise ValueError("Manca la trascrizione del riferimento vocale.")
        reference = prepared_reference(folder / "reference.wav")
        digest = hashlib.sha256(reference.read_bytes())
        digest.update(json.dumps([transcript, MODEL_REVISION, PROMPT_VERSION]).encode())
        digest.update(json.dumps([MLX_MODEL_REVISION, MLX_PROMPT_VERSION]).encode())
        key = digest.hexdigest()
        if key in self.prompts:
            self.prompts.move_to_end(key)
            return self.prompts[key]
        cache = reference.parent / f"omni-mlx-{key}.npz"
        if cache.is_file():
            with np.load(cache, allow_pickle=False) as data:
                tokens, rms = data["tokens"], float(data["rms"])
        else:
            import mlx.core as mx

            audio, rate = sf.read(reference, dtype="float32")
            if rate != SAMPLE_RATE or audio.ndim != 1:
                raise ValueError("Formato del riferimento vocale non valido.")
            rms = float(np.sqrt(np.mean(audio**2)))
            if 0 < rms < 0.1:
                audio = audio * (0.1 / rms)
            hop = self.model.audio_tokenizer.config.acoustic_hop
            audio = audio[:len(audio) // hop * hop]
            tokens = np.asarray(self.model.audio_tokenizer.encode(
                mx.array(audio)[None, :, None],
            ))[0].astype(np.int32)
        if (tokens.ndim != 2 or tokens.shape[1] != 8 or not len(tokens)
                or not np.issubdtype(tokens.dtype, np.integer)
                or np.any(tokens < 0) or np.any(tokens >= 1024) or not np.isfinite(rms)):
            raise ValueError("Il riferimento vocale codificato non è valido.")
        if not cache.exists():
            with tempfile.NamedTemporaryFile(dir=cache.parent, suffix=".npz", delete=False) as f:
                temporary = Path(f.name)
            try:
                np.savez(temporary, tokens=tokens, rms=rms)
                temporary.replace(cache)
            finally:
                temporary.unlink(missing_ok=True)
        prompt = (tokens, transcript, rms)
        self.prompts[key] = prompt
        if len(self.prompts) > 4:
            self.prompts.popitem(last=False)
        return prompt

    def _sentence_key(self, text, folder, prompt):
        tokens, transcript, rms = prompt
        digest = hashlib.sha256(tokens.tobytes())
        digest.update(json.dumps([
            transcript, rms, self.model_id, self.revision, MLX_PROMPT_VERSION,
        ]).encode())
        return folder.resolve(), digest.digest(), text

    def generate(self, text, folder, cancelled=lambda: False, *, first=False, speed=1.0,
                 replay=False):
        check_cancelled(cancelled)
        started = time.perf_counter()
        prompt = self.prepare(folder)
        check_cancelled(cancelled)
        sentence_key = self._sentence_key(text, folder, prompt)
        cached = self.sentences.get(sentence_key)
        if cached and (not replay or cached.steps >= MAX_STEPS):
            self.last_steps = cached.steps
            return cached.audio
        key = folder.resolve()
        pacing = self.pacing.setdefault(key, AdaptiveSteps())
        self.pacing.move_to_end(key)
        if len(self.pacing) > 4:
            self.pacing.popitem(last=False)
        steps = MAX_STEPS if replay else pacing.choose(first=first, speed=speed)
        self.last_steps = steps
        audio = self._render(text, prompt, cancelled, steps)
        pacing.observe(steps, time.perf_counter() - started, len(audio) / SAMPLE_RATE)
        self.sentences.put(sentence_key, text, key, audio, steps)
        return audio

    def refine(self, cancelled=lambda: False):
        """Render one pending sentence at native 16-step quality on the inference thread."""
        pending = self.sentences.pending()
        if pending is None:
            return False
        key, entry = pending
        try:
            check_cancelled(cancelled)
            prompt = self.prepare(entry.folder)
            if self._sentence_key(entry.text, entry.folder, prompt) != key:
                self.sentences.discard(key)
                return True
            audio = self._render(entry.text, prompt, cancelled, MAX_STEPS)
            if not self.sentences.put(key, entry.text, entry.folder, audio, MAX_STEPS):
                entry.refine_failed = True  # An oversized upgrade must not retry forever.
        except SynthesisCancelled:
            pass  # Keep the playable version and retry when foreground work finishes.
        except Exception:  # Retain playable audio, but do not loop on a failed idle upgrade.
            entry.refine_failed = True
            raise
        return True

    def _render(self, text, prompt, cancelled, steps):
        import mlx.core as mx
        from omnivoice.utils.audio import fade_and_pad_audio, remove_silence
        from omnivoice.utils.duration import RuleDurationEstimator

        tokens, transcript, rms = prompt
        check_cancelled(cancelled)
        estimate = RuleDurationEstimator().estimate_duration(text, transcript, len(tokens))
        target = max(1, int(estimate))
        self.model.cancelled = cancelled
        try:
            result = next(self.model.generate(
                text=text, language="it", ref_text=transcript,
                ref_tokens=mx.array(tokens), num_steps=steps,
                class_temperature=0.0,
                # Upstream's fallback ignores reference pacing; preserve the original
                # OmniVoice duration estimate, rounded to an exact codec frame count.
                duration_s=(target - 1e-6) / 25,
            ))
            audio = np.asarray(result.audio, dtype=np.float32).reshape(1, -1)
        finally:
            self.model.cancelled = lambda: False
        check_cancelled(cancelled)
        if not audio.size or not np.isfinite(audio).all():
            raise ValueError("OmniVoice non ha restituito audio valido.")
        audio = remove_silence(audio, SAMPLE_RATE, mid_sil=500, lead_sil=100, trail_sil=100)
        if rms < 0.1:
            audio = audio * rms / 0.1
        audio = fade_and_pad_audio(
            audio, pad_duration=0.1, fade_duration=0.1, sample_rate=SAMPLE_RATE,
        ).reshape(-1)
        check_cancelled(cancelled)
        return audio
