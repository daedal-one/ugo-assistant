from pathlib import Path

import numpy as np

from ugo.voice.cache import SentenceCache


def store(cache, key, *, samples=4, steps=12):
    cache.put(key, key, Path("voice"), np.ones(samples, dtype=np.float32), steps)


def test_lru_eviction_keeps_recently_replayed_sentences_within_memory_budget():
    cache = SentenceCache(max_bytes=32)
    store(cache, "first")
    store(cache, "second")
    assert cache.get("first") is not None
    store(cache, "third")
    assert cache.get("second") is None
    assert set(cache.entries) == {"first", "third"}
    store(cache, "large", samples=8)
    assert list(cache.entries) == ["large"]
    assert cache.nbytes == 32
    store(cache, "too large", samples=9)
    assert list(cache.entries) == ["large"]


def test_entry_limit_and_upgrades_do_not_leak_space_or_downgrade_audio():
    cache = SentenceCache(max_entries=2)
    store(cache, "first")
    store(cache, "first", samples=8, steps=16)
    assert cache.nbytes == 32
    store(cache, "first", samples=4, steps=8)
    assert cache.get("first").steps == 16
    assert cache.nbytes == 32
    store(cache, "second")
    store(cache, "third")
    assert list(cache.entries) == ["second", "third"]
    assert cache.nbytes == 32
    cache.discard("second")
    cache.discard("second")
    assert cache.nbytes == 16


def test_cache_owns_audio_and_only_queues_sentences_below_native_quality():
    cache = SentenceCache()
    audio = np.ones(100, dtype=np.float32)
    cache.put("first", "Prima.", Path("voice"), audio[:4], 12)
    audio[:] = 0
    assert np.all(cache.get("first").audio == 1)
    assert not cache.get("first").audio.flags.writeable
    assert cache.nbytes == 16
    assert cache.pending()[0] == "first"
    store(cache, "first", steps=16)
    assert cache.pending() is None


def test_background_upgrades_preserve_playback_recency_for_eviction():
    cache = SentenceCache(max_entries=2)
    store(cache, "old")
    store(cache, "recent")
    store(cache, "old", steps=16)
    store(cache, "new")
    assert list(cache.entries) == ["recent", "new"]
