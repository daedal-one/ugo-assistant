import json
import sys
from types import SimpleNamespace

import numpy as np
import pytest
import soundfile as sf

from ugo.voice.engine import VoiceEngine
from ugo.voice.omnivoice import OmniSynthesizer, SynthesisCancelled
from ugo.voice.settings import VoiceSettings


def test_stream_preserves_native_audio_rate_and_pitch(monkeypatch):
    engine = VoiceEngine()
    audio = np.sin(2 * np.pi * 440 * np.arange(24000) / 24000).astype('float32') * 0.2
    monkeypatch.setattr(engine, 'generate', lambda text, settings, cancelled, **kwargs: audio)
    chunks = []
    engine.speak('test', VoiceSettings(speed=1).model_dump(), chunks.append, lambda: False)
    result = np.frombuffer(b''.join(chunks), dtype='<f4')
    assert abs(len(result) - 24000) < 64
    assert np.isfinite(result).all()
    frequency = np.argmax(abs(np.fft.rfft(result))) * 24000 / len(result)
    assert abs(frequency - 440) < 2


def test_engine_prepares_spoken_forms_before_synthesis(monkeypatch):
    engine = VoiceEngine()
    received = []

    def generate(text, settings, cancelled, **kwargs):
        received.append(text)
        return np.zeros(2400)

    monkeypatch.setattr(engine, 'generate', generate)
    engine.speak('Il 30/10/2026 costa 3,5 €.', VoiceSettings().model_dump(), lambda _: None,
                 lambda: False)
    assert received == ['Il trenta ottobre duemilaventisei costa tre euro e cinquanta centesimi.']


@pytest.mark.parametrize(
    'model,vocal_tags,spoken',
    [
        ('omnivoice', True, 'Ah [sigh] purtroppo [laughter] è fallito.'),
        ('omnivoice', False, 'Ah purtroppo è fallito.'),
        ('qwen-1.7b', True, 'Ah purtroppo è fallito.'),
    ],
)
def test_only_the_accurate_voice_with_sounds_on_hears_vocal_tags(
    monkeypatch, model, vocal_tags, spoken
):
    engine = VoiceEngine()
    received = []

    def pcm(text, *args, **kwargs):
        received.append(text)
        yield from ()

    monkeypatch.setattr(engine, 'pcm', pcm)
    settings = VoiceSettings(model=model, vocal_tags=vocal_tags).model_dump()
    engine.speak('Ah [sospiro] purtroppo [risata] è fallito.', settings, lambda _: None,
                 lambda: False)
    assert received == [spoken]


def test_a_reply_made_only_of_a_sound_is_not_synthesized(monkeypatch):
    engine = VoiceEngine()
    monkeypatch.setattr(engine, 'pcm', lambda *a, **k: pytest.fail('nessun audio da generare'))
    engine.speak('[risata]', VoiceSettings().model_dump(), lambda _: None, lambda: False)


def test_the_fast_voice_streams_qwen_chunks_and_never_loads_omnivoice(
    bundled_voices, monkeypatch
):
    engine = VoiceEngine()
    chunks = [np.full(1200, 0.1, dtype='float32'), np.full(800, -0.2, dtype='float32')]
    asked = []

    def stream(text, folder, cancelled):
        asked.append((text, folder.name))
        yield from chunks

    monkeypatch.setattr(engine.qwen, 'stream', stream)
    monkeypatch.setattr(engine, 'generate', lambda *a, **k: pytest.fail('OmniVoice non serve'))
    settings = VoiceSettings(model='qwen-1.7b', profile='lia').model_dump()
    out = list(engine.pcm('Ciao.', settings, lambda: False))
    assert asked == [('Ciao.', 'lia')]
    assert np.frombuffer(b''.join(out), dtype='<f4').tolist() == np.concatenate(chunks).tolist()


@pytest.fixture
def clone(tmp_path, monkeypatch):
    class Prompt:
        def save(self, path):
            from pathlib import Path

            Path(path).write_text('cached prompt')

        @classmethod
        def load(cls, path):
            return cls()

    monkeypatch.setitem(sys.modules, 'omnivoice.models.omnivoice', SimpleNamespace(
        VoiceClonePrompt=Prompt, OmniVoiceGenerationConfig=SimpleNamespace,
    ))
    sf.write(tmp_path / 'reference.wav', np.sin(np.arange(24000) * 0.05) * 0.1, 24000)
    (tmp_path / 'profile.json').write_text(json.dumps({'ref_text': 'Ho comprato 3 libri.'}))
    calls = []

    def prepare(**options):
        calls.append(options)
        return Prompt()

    synth = OmniSynthesizer()
    synth.model = SimpleNamespace(create_voice_clone_prompt=prepare)
    return synth, tmp_path, calls


def test_prompt_cache_tracks_audio_transcript_and_revision(clone, monkeypatch):
    from ugo.voice import omnivoice as module

    synth, folder, calls = clone
    first = synth.prepare(folder)
    assert synth.prepare(folder) is first
    synth.prompts.clear()
    synth.prepare(folder)  # Persisted cache survives worker restarts.
    assert len(calls) == 1
    assert calls[0]['ref_text'] == 'Ho comprato 3 libri.'
    assert calls[0]['preprocess_prompt'] is False
    assert '/.prepared/' in calls[0]['ref_audio']
    assert sf.info(calls[0]['ref_audio']).samplerate == 24000
    (folder / 'profile.json').write_text(json.dumps({'ref_text': 'Ho comprato tre libri.'}))
    synth.prepare(folder)
    assert len(calls) == 2
    sf.write(folder / 'reference.wav', np.sin(np.arange(24000) * 0.08) * 0.1, 24000)
    synth.prepare(folder)
    assert len(calls) == 3
    monkeypatch.setattr(module, 'MODEL_REVISION', 'new revision')
    synth.prepare(folder)
    assert len(calls) == 4


def test_cancel_stops_at_next_model_step_and_removes_hook(clone):
    synth, folder, _ = clone
    stopped = False
    removed, hooks = [], []

    def register(hook):
        hooks.append(hook)
        return SimpleNamespace(remove=lambda: removed.append(True))

    def generate(**options):
        nonlocal stopped
        assert options['language'] == 'it'
        assert options['generation_config'].num_step == 32
        assert options['generation_config'].class_temperature == 0
        hooks[0]()
        stopped = True
        hooks[0]()
        pytest.fail('Cancelled generation must not finish')

    synth.model.register_forward_pre_hook = register
    synth.model.generate = generate
    with pytest.raises(SynthesisCancelled):
        synth.generate('Ciao.', folder, lambda: stopped)
    assert removed == [True]


def test_already_cancelled_request_does_not_encode_a_prompt(clone):
    synth, folder, calls = clone
    with pytest.raises(SynthesisCancelled):
        synth.generate('Ciao.', folder, lambda: True)
    assert not calls


def test_cancelled_synthesis_does_not_publish_audio(monkeypatch):
    engine = VoiceEngine()

    def generate(*args, **kwargs):
        raise SynthesisCancelled()

    monkeypatch.setattr(engine, 'generate', generate)
    assert list(engine.pcm('Ciao.', VoiceSettings().model_dump(), lambda: False)) == []


def test_engine_passes_first_sentence_and_playback_speed_to_the_synthesizer(monkeypatch, tmp_path):
    from ugo.voice import engine as module

    engine = VoiceEngine()
    received = []
    monkeypatch.setattr(module, 'profile_path', lambda _: tmp_path)

    def generate(text, folder, cancelled, **options):
        received.append((text, folder, options))
        return np.zeros(2400)

    monkeypatch.setattr(engine.synthesizer, 'generate', generate)
    engine.speak('Ciao.', VoiceSettings(speed=1.25).model_dump(), lambda _: None,
                 lambda: False, first=True)
    assert received == [('Ciao.', tmp_path, {'first': True, 'speed': 1.25, 'replay': False})]
    engine.speak('Ciao.', VoiceSettings(speed=.9, pitch=1).model_dump(), lambda _: None,
                 lambda: False, first=True, replay=True)
    assert received[-1] == ('Ciao.', tmp_path, {'first': True, 'speed': .9, 'replay': True})
