import hashlib
import json

import numpy as np
import pytest
import soundfile as sf

from ugo.voice.reference import RATE, prepare_reference, prepared_reference


def tone(seconds, frequency=220, amplitude=0.1):
    return amplitude * np.sin(2 * np.pi * frequency * np.arange(int(RATE * seconds)) / RATE)


def test_cleanup_removes_outer_silence_preserves_pause_and_original(tmp_path):
    source, output = tmp_path / "original.wav", tmp_path / "clean.wav"
    silence = np.zeros(RATE)
    audio = np.concatenate([silence, tone(1), silence, tone(1), silence])
    sf.write(source, np.column_stack([audio, audio]), RATE)
    original = source.read_bytes()
    report = prepare_reference(source, output)
    cleaned, rate = sf.read(output)
    assert rate == RATE and cleaned.ndim == 1
    assert 3.15 < len(cleaned) / rate < 3.4
    assert report["trim_start_seconds"] > 0.7
    assert report["trim_end_seconds"] > 0.7
    assert np.max(np.abs(cleaned[int(1.4 * rate) : int(1.8 * rate)])) < 0.005
    assert np.max(np.abs(cleaned)) <= 10 ** (-1 / 20) + 1 / 32768
    assert source.read_bytes() == original


def test_cleanup_reduces_rumble_and_does_not_change_voice_pitch(tmp_path):
    source, output = tmp_path / "original.wav", tmp_path / "clean.wav"
    sf.write(source, tone(2, 220, 0.2) + tone(2, 20, 0.2), RATE)
    prepare_reference(source, output, denoise=False)
    cleaned, rate = sf.read(output)
    spectrum = abs(np.fft.rfft(cleaned[rate // 2 : rate * 3 // 2]))
    assert np.argmax(spectrum) == 220
    assert spectrum[20] / spectrum[220] < 0.15


@pytest.mark.parametrize("audio", [np.zeros(RATE), np.full(RATE, 0.000001)])
def test_silent_references_are_rejected_without_creating_output(tmp_path, audio):
    source, output = tmp_path / "original.wav", tmp_path / "clean.wav"
    sf.write(source, audio, RATE)
    with pytest.raises(ValueError, match="audio udibile"):
        prepare_reference(source, output)
    assert not output.exists()


def test_prepared_cache_reuses_audio_and_invalidates_changed_content(tmp_path):
    source = tmp_path / "reference.wav"
    sf.write(source, tone(1), RATE)
    first = prepared_reference(source)
    assert json.loads(first.with_suffix(".json").read_text())["version"] == "reference-v1"
    original = hashlib.sha256(source.read_bytes()).hexdigest()
    modified = first.stat().st_mtime_ns
    assert prepared_reference(source) == first
    assert first.stat().st_mtime_ns == modified
    assert hashlib.sha256(source.read_bytes()).hexdigest() == original
    sf.write(source, tone(1, 330), RATE)
    assert prepared_reference(source) != first


def test_cleanup_never_overwrites_a_file(tmp_path):
    source = tmp_path / "original.wav"
    sf.write(source, tone(1), RATE)
    original = source.read_bytes()
    with pytest.raises(FileExistsError):
        prepare_reference(source, source)
    assert source.read_bytes() == original


def test_refinement_keeps_original_and_pairs_crop_with_its_transcript(tmp_path):
    from scripts.voice import VoiceProfile

    source, destination = tmp_path / "source", tmp_path / "short"
    source.mkdir()
    sf.write(source / "reference.wav", tone(4), RATE)
    (source / "profile.json").write_text(json.dumps({"title": "Test", "ref_text": "Long text"}))
    original = (source / "reference.wav").read_bytes()
    VoiceProfile(destination).refine(source, (1, 3), "Una frase completa.")
    assert sf.info(destination / "reference.wav").duration == 2
    profile = json.loads((destination / "profile.json").read_text())
    assert profile["ref_text"] == "Una frase completa."
    assert profile["reference_segment"] == [1, 3]
    assert (source / "reference.wav").read_bytes() == original
    with pytest.raises(FileExistsError):
        VoiceProfile(destination).refine(source, (1, 3), "Una frase completa.")


@pytest.mark.parametrize("span,transcript", [((0, 10), "Ciao"), ((0, 1), " ")])
def test_invalid_refinement_does_not_create_profile(tmp_path, span, transcript):
    from scripts.voice import VoiceProfile

    source, destination = tmp_path / "source", tmp_path / "short"
    source.mkdir()
    sf.write(source / "reference.wav", tone(2), RATE)
    with pytest.raises(ValueError):
        VoiceProfile(destination).refine(source, span, transcript)
    assert not destination.exists()
