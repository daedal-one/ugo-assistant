"""Persistent synthesis and streaming PCM effects. No conversation policy here."""

import subprocess
import threading

import numpy as np

from .omnivoice import SAMPLE_RATE, SynthesisCancelled, create_synthesizer
from .qwen import QwenSynthesizer
from .settings import VoiceSettings, profile_path
from .text import normalize_italian
from .vocal import omnivoice_tags, without_tags

FAST = "qwen-1.7b"


class VoiceEngine:
    def __init__(self):
        # OmniVoice and Qwen3-TTS each load on first use.
        self.synthesizer = create_synthesizer()
        self.qwen = QwenSynthesizer()

    def prepare(self, settings):
        folder = profile_path(settings["profile"])
        if settings["model"] == FAST:
            self.qwen.prepare(folder)
        else:
            self.synthesizer.prepare(folder)

    def refine(self, cancelled=lambda: False):
        refine = getattr(self.synthesizer, "refine", None)
        return refine(cancelled) if refine is not None else False

    def generate(self, text, settings, cancelled, *, first=False, replay=False):
        return self.synthesizer.generate(
            text, profile_path(settings["profile"]), cancelled,
            first=first, speed=settings["speed"], replay=replay,
        )

    def pcm(self, text, settings, cancelled, *, first=False, replay=False):
        if settings["model"] == FAST:
            for audio in self.qwen.stream(text, profile_path(settings["profile"]), cancelled):
                yield np.clip(audio, -1, 1).astype("<f4").tobytes()
            return
        try:
            audio = self.generate(text, settings, cancelled, first=first, replay=replay)
        except SynthesisCancelled:
            return
        for start in range(0, len(audio), 4096):
            if cancelled():
                return
            yield np.clip(audio[start : start + 4096], -1, 1).astype("<f4").tobytes()

    def speak(self, text, settings, publish, cancelled, *, first=False, replay=False):
        text = normalize_italian(text)
        # Only OmniVoice performs sounds, and only if the user turned them on.
        sounds = VoiceSettings.model_validate(settings).sounds()
        text = omnivoice_tags(text) if sounds else without_tags(text)
        if not text:
            return
        ratio = 2 ** (settings["pitch"] / 12)
        rate = round(24000 * ratio)
        effect = f"asetrate={rate},aresample=24000,atempo={settings['speed'] / (rate / 24000)}"
        if settings["denoise"] != "off":
            reduction = 8 if settings["denoise"] == "light" else 16
            effect += f",afftdn=nr={reduction}:nf=-40:tn=1"
        source = self.pcm(text, settings, cancelled, first=first, replay=replay)
        input_options = ["-f", "f32le", "-ar", str(SAMPLE_RATE), "-ac", "1"]
        effect = "aresample=24000," + effect
        process = subprocess.Popen(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                *input_options,
                "-probesize",
                "32",
                "-analyzeduration",
                "0",
                "-i",
                "pipe:0",
                "-af",
                effect,
                "-ar",
                "24000",
                "-ac",
                "1",
                "-f",
                "f32le",
                "-flush_packets",
                "1",
                "pipe:1",
            ],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        )

        def read():
            while data := process.stdout.read(4096):
                if not cancelled():
                    publish(data)

        reader = threading.Thread(target=read, daemon=True)
        reader.start()
        try:
            for pcm in source:
                if cancelled():
                    break
                process.stdin.write(pcm)
                process.stdin.flush()
            process.stdin.close()
            if cancelled():
                process.terminate()
            code = process.wait(timeout=10)
            reader.join(timeout=10)
            if code and not cancelled():
                raise RuntimeError(f"Elaborazione vocale fallita: ffmpeg {code}")
        finally:
            source.close()
            if process.poll() is None:
                process.kill()
                process.wait()
            reader.join(timeout=2)
            process.stdout.close()
            if not process.stdin.closed:
                process.stdin.close()
