"""Bounded sentence audio, retained across playback and upgraded during idle time."""

from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .pacing import MAX_STEPS


@dataclass
class SentenceAudio:
    text: str
    folder: Path
    audio: np.ndarray
    steps: int
    refine_failed: bool = False


class SentenceCache:
    def __init__(self, max_bytes=128 * 1024 * 1024, max_entries=256):
        self.max_bytes = max_bytes
        self.max_entries = max_entries
        self.entries = OrderedDict()
        self.nbytes = 0

    def get(self, key):
        if entry := self.entries.get(key):
            self.entries.move_to_end(key)
            return entry
        return None

    def discard(self, key):
        if entry := self.entries.pop(key, None):
            self.nbytes -= entry.audio.nbytes

    def put(self, key, text, folder, audio, steps):
        if audio.size * np.dtype(np.float32).itemsize > self.max_bytes or self.max_entries < 1:
            return False
        previous = self.entries.get(key)
        if previous and previous.steps > steps:
            return True
        # Own the buffer: a small view must not pin a larger generation allocation.
        audio = np.array(audio, dtype=np.float32, copy=True).reshape(-1)
        audio.flags.writeable = False
        if previous:
            self.nbytes -= previous.audio.nbytes
        # Assignment preserves an existing entry's playback recency during refinement.
        self.entries[key] = SentenceAudio(text, folder, audio, steps)
        self.nbytes += audio.nbytes
        while self.nbytes > self.max_bytes or len(self.entries) > self.max_entries:
            self.discard(next(iter(self.entries)))
        return key in self.entries

    def pending(self):
        return next(((key, entry) for key, entry in self.entries.items()
                     if entry.steps < MAX_STEPS and not entry.refine_failed), None)
