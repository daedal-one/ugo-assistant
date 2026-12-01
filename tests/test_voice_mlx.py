import json
import sys
from types import ModuleType, SimpleNamespace

import numpy as np
import pytest
import soundfile as sf

from ugo.voice import omnivoice_mlx as module
from ugo.voice import settings
from ugo.voice.omnivoice import OmniSynthesizer, SynthesisCancelled, create_synthesizer


@pytest.mark.parametrize("system,machine,mlx", [
    ("Darwin", "arm64", True), ("Darwin", "x86_64", False), ("Linux", "aarch64", False),
])
def test_runtime_uses_requested_checkpoint_only_on_apple_silicon(monkeypatch, system, machine, mlx):
    monkeypatch.setattr(settings.platform, "system", lambda: system)
    monkeypatch.setattr(settings.platform, "machine", lambda: machine)
    synth = create_synthesizer()
    assert isinstance(synth, module.MlxOmniSynthesizer if mlx else OmniSynthesizer)
    assert (synth.model_id, synth.revision) == settings.runtime_model()


@pytest.fixture
def clone(tmp_path, monkeypatch):
    core = SimpleNamespace(array=np.asarray)
    mlx = ModuleType("mlx")
    mlx.core = core
    monkeypatch.setitem(sys.modules, "mlx", mlx)
    monkeypatch.setitem(sys.modules, "mlx.core", core)
    sf.write(tmp_path / "reference.wav", np.sin(np.arange(24000) * .05) * .1, 24000)
    (tmp_path / "profile.json").write_text(json.dumps({"ref_text": "Una voce di prova."}))
    encoded = []

    def encode(audio):
        encoded.append(audio)
        return np.zeros((1, audio.shape[1] // 960, 8), dtype=np.int32)

    synth = module.MlxOmniSynthesizer()
    synth.model = SimpleNamespace(audio_tokenizer=SimpleNamespace(
        config=SimpleNamespace(acoustic_hop=960), encode=encode,
    ))
    return synth, tmp_path, encoded


def test_native_prompt_cache_survives_restart_and_tracks_transcript_and_recording(clone):
    synth, folder, encoded = clone
    first = synth.prepare(folder)
    assert synth.prepare(folder) is first
    assert encoded[0].shape[1] % 960 == 0
    synth.prompts.clear()
    assert np.array_equal(synth.prepare(folder)[0], first[0])
    assert len(encoded) == 1
    (folder / "profile.json").write_text(json.dumps({"ref_text": "Una frase corretta."}))
    assert synth.prepare(folder)[1] == "Una frase corretta."
    sf.write(folder / "reference.wav", np.sin(np.arange(24000) * .08) * .1, 24000)
    synth.prepare(folder)
    assert len(encoded) == 3


def test_cancelled_mlx_request_does_not_prepare_a_prompt(clone):
    synth, folder, encoded = clone
    with pytest.raises(SynthesisCancelled):
        synth.generate("Ciao.", folder, lambda: True)
    assert not encoded


def test_mlx_preserves_reference_pacing_and_resets_cancellation_after_failure(clone, monkeypatch):
    synth, folder, _ = clone
    monkeypatch.setitem(sys.modules, "omnivoice.utils.audio", SimpleNamespace(
        fade_and_pad_audio=lambda x, **kw: x, remove_silence=lambda x, *a, **kw: x,
    ))
    estimates = []

    def estimate(*args):
        estimates.append(args)
        return 100

    monkeypatch.setitem(sys.modules, "omnivoice.utils.duration", SimpleNamespace(
        RuleDurationEstimator=lambda: SimpleNamespace(estimate_duration=estimate),
    ))
    stopped = False

    def generate(**options):
        nonlocal stopped
        assert options["language"] == "it" and options["num_steps"] == 8
        assert np.ceil(options["duration_s"] * 25) == 100
        stopped = True
        module.check_cancelled(synth.model.cancelled)
        yield SimpleNamespace(audio=np.zeros(24000))

    synth.model.generate = generate
    with pytest.raises(SynthesisCancelled):
        synth.generate("Ciao.", folder, lambda: stopped)
    assert not synth.model.cancelled()
    assert estimates[0][:2] == ("Ciao.", "Una voce di prova.")
    assert synth.pacing[folder.resolve()].average_cost is None


def test_mlx_learns_only_successful_audio_and_keeps_voice_estimates_separate(clone, monkeypatch):
    synth, folder, _ = clone
    monkeypatch.setitem(sys.modules, "omnivoice.utils.audio", SimpleNamespace(
        fade_and_pad_audio=lambda x, **kw: x, remove_silence=lambda x, *a, **kw: x,
    ))
    monkeypatch.setitem(sys.modules, "omnivoice.utils.duration", SimpleNamespace(
        RuleDurationEstimator=lambda: SimpleNamespace(estimate_duration=lambda *args: 100),
    ))
    monkeypatch.setattr(synth, "prepare", lambda _: (
        np.zeros((25, 8), dtype=np.int32), "Una voce di prova.", .2,
    ))
    clock = iter(range(100))
    monkeypatch.setattr(module.time, "perf_counter", lambda: next(clock))
    choices = []

    def generate(**options):
        assert options["class_temperature"] == 0
        choices.append(options["num_steps"])
        yield SimpleNamespace(audio=np.ones(96000) * .2)

    synth.model.generate = generate
    for index in range(5):
        synth.generate(f"Frase {index}.", folder)
    assert choices == [8, 10, 12, 14, 16]
    synth.generate("Ciao.", folder / "other-voice")
    assert choices[-1] == 8
    assert synth.pacing[folder.resolve()].choose() == 16
    synth.generate("Prima frase.", folder, first=True)
    assert choices[-1] == synth.last_steps == 12
    pacing = synth.pacing[folder.resolve()]
    previous = (pacing.steps, pacing.average_cost, pacing.latest_cost)

    def invalid(**options):
        yield SimpleNamespace(audio=np.full(100, np.nan))

    synth.model.generate = invalid
    with pytest.raises(ValueError):
        synth.generate("Audio non valido.", folder)
    assert (pacing.steps, pacing.average_cost, pacing.latest_cost) == previous


@pytest.fixture
def sentences(clone, monkeypatch):
    synth, folder, _ = clone
    rendered = []

    def render(text, prompt, cancelled, steps):
        module.check_cancelled(cancelled)
        rendered.append((text, steps))
        return np.full(24000, steps / 100, dtype=np.float32)

    monkeypatch.setattr(synth, "_render", render)
    return synth, folder, rendered


def test_sentence_cache_survives_other_playback_and_refines_to_instant_16_step_replay(sentences):
    synth, folder, rendered = sentences
    first = synth.generate("Prima.", folder, first=True)
    synth.generate("Seconda.", folder)
    assert np.array_equal(synth.generate("Prima.", folder), first)
    assert len(rendered) == 2
    pacing = synth.pacing[folder.resolve()]
    previous = (pacing.steps, pacing.average_cost, pacing.latest_cost)
    assert synth.refine()
    assert synth.refine()
    assert not synth.refine()
    assert (pacing.steps, pacing.average_cost, pacing.latest_cost) == previous
    assert rendered[-2:] == [("Seconda.", 16), ("Prima.", 16)]
    for text in ("Prima.", "Seconda.", "Prima."):
        audio = synth.generate(text, folder, first=True, replay=True)
        assert np.all(audio == np.float32(.16))
        assert synth.last_steps == 16
    assert len(rendered) == 4


def test_early_or_evicted_replay_gets_native_16_steps_and_never_degrades(sentences):
    synth, folder, rendered = sentences
    synth.generate("Prima.", folder, first=True)
    synth.generate("Prima.", folder, first=True, replay=True)
    synth.generate("Prima.", folder, first=True)
    assert rendered == [("Prima.", 12), ("Prima.", 16)]
    synth.sentences.discard(next(iter(synth.sentences.entries)))
    synth.generate("Prima.", folder, first=True, replay=True)
    assert rendered[-1] == ("Prima.", 16)


def test_cache_tracks_voice_reference_transcript_and_runtime(sentences):
    synth, folder, rendered = sentences
    synth.generate("Prima.", folder, replay=True)
    (folder / "profile.json").write_text(json.dumps({"ref_text": "Un altro riferimento."}))
    synth.generate("Prima.", folder, replay=True)
    sf.write(folder / "reference.wav", np.sin(np.arange(24000) * .08) * .2, 24000)
    synth.generate("Prima.", folder, replay=True)
    synth.revision = "another revision"
    synth.generate("Prima.", folder, replay=True)
    assert len(rendered) == 4


def test_cancelled_refinement_keeps_playable_audio_and_retries(sentences, monkeypatch):
    synth, folder, rendered = sentences
    synth.generate("Prima.", folder, first=True)
    key = next(iter(synth.sentences.entries))
    render = synth._render

    def interrupted(*args):
        raise SynthesisCancelled()

    monkeypatch.setattr(synth, "_render", interrupted)
    assert synth.refine()
    assert synth.sentences.entries[key].steps == 12
    monkeypatch.setattr(synth, "_render", render)
    assert synth.refine()
    synth.generate("Prima.", folder, replay=True)
    assert rendered == [("Prima.", 12), ("Prima.", 16)]


def test_stale_refinement_is_dropped_and_failed_upgrades_preserve_playable_audio(
    sentences, monkeypatch,
):
    synth, folder, _ = sentences
    synth.generate("Vecchia.", folder, first=True)
    (folder / "profile.json").write_text(json.dumps({"ref_text": "Un riferimento aggiornato."}))
    assert synth.refine()
    assert not synth.sentences.entries
    synth.generate("Nuova.", folder, first=True)

    def fail(*args):
        raise ValueError("Codec failure")

    monkeypatch.setattr(synth, "_render", fail)
    with pytest.raises(ValueError, match="Codec failure"):
        synth.refine()
    assert not synth.refine()
    assert len(synth.sentences.entries) == 1
    assert synth.generate("Nuova.", folder, first=True).size == 24000


def test_cancelled_generation_and_cache_hit_do_not_publish_or_learn(sentences):
    synth, folder, rendered = sentences
    synth.generate("Prima.", folder, first=True)
    pacing = synth.pacing[folder.resolve()]
    previous = (pacing.steps, pacing.average_cost, pacing.latest_cost)
    with pytest.raises(SynthesisCancelled):
        synth.generate("Prima.", folder, lambda: True, replay=True)
    synth.generate("Prima.", folder)
    assert len(rendered) == 1
    assert (pacing.steps, pacing.average_cost, pacing.latest_cost) == previous


def test_oversized_upgrade_keeps_the_smaller_version_without_an_idle_retry_loop(
    sentences, monkeypatch,
):
    synth, folder, _ = sentences
    synth.generate("Prima.", folder, first=True)
    synth.sentences.max_bytes = 24000 * 4
    monkeypatch.setattr(synth, "_render", lambda *args: np.zeros(25000, dtype=np.float32))
    assert synth.refine()
    assert not synth.refine()
    cached = synth.generate("Prima.", folder)
    assert len(cached) == 24000
    assert synth.sentences.nbytes <= synth.sentences.max_bytes
