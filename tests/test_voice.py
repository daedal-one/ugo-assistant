import json
import shutil

import pytest
from pydantic import ValidationError

from ugo.voice import settings as voice


def test_fresh_install_default_uses_a_bundled_voice_profile(bundled_voices):
    settings = voice.load_settings()
    profile = voice.profile_path(settings.profile)

    assert settings.profile in {item["id"] for item in voice.catalog()}
    assert {item["id"] for item in voice.catalog()} == {"lia", "ugo"}
    assert json.loads((profile / "profile.json").read_text())["model"] == voice.MODELS[
        settings.model
    ]

def test_settings_persist_and_reject_voices_outside_the_repository(tmp_path, bundled_voices):
    # A profile installed by hand stays on disk but Ugo does not offer it.
    shutil.copytree(tmp_path / "voices" / "lia", tmp_path / "voices" / "chosen")
    settings = voice.VoiceSettings(
        model="qwen-1.7b", profile="lia", speed=0.9, pitch=-1, vocal_tags=True
    )
    voice.save_settings(settings)
    assert voice.load_settings() == settings
    for profile in ["../outside", "chosen"]:
        with pytest.raises(ValueError):
            voice.save_settings(voice.VoiceSettings(profile=profile))
    assert voice.load_settings() == settings
    assert [item["id"] for item in voice.catalog()] == ["lia", "ugo"]


@pytest.mark.parametrize(
    "field,value", [("speed", 0), ("pitch", 4), ("speed", float("nan")), ("model", "unknown")]
)
def test_settings_reject_invalid_values(field, value):
    with pytest.raises(ValidationError):
        voice.VoiceSettings(**{field: value})


@pytest.mark.parametrize(
    "field,value",
    [
        ("top_k", -1),
        ("top_k", 1.5),
        ("top_p", 0),
        ("top_p", 1.1),
        ("repetition_penalty", 1.4),
        ("kokoro_voice", "unknown"),
        ("instructions", "x" * 1001),
    ],
)
def test_removed_engine_controls_are_rejected(field, value):
    with pytest.raises(ValidationError):
        voice.VoiceSettings(**{field: value})


@pytest.mark.parametrize("model", ["qwen-1.7b", "omnivoice"])
def test_a_voice_outside_the_repository_falls_back_to_the_default(tmp_path, monkeypatch, model):
    monkeypatch.setattr(voice, "ROOT", tmp_path)
    path = tmp_path / "voice-settings.json"
    path.write_text(json.dumps({"model": model, "profile": "custom"}))
    assert voice.load_settings().profile == voice.VoiceSettings().profile


@pytest.mark.parametrize(
    "model,vocal_tags,sounds",
    [("omnivoice", True, True), ("omnivoice", False, False), ("qwen-1.7b", True, False)],
)
def test_vocal_sounds_are_allowed_only_with_the_accurate_voice(model, vocal_tags, sounds):
    assert voice.VoiceSettings(model=model, vocal_tags=vocal_tags).sounds() is sounds


def test_omnivoice_settings_do_not_reset_effects_on_reload(tmp_path, monkeypatch):
    monkeypatch.setattr(voice, "ROOT", tmp_path)
    settings = voice.VoiceSettings(speed=.9, pitch=-1, denoise="light")
    (tmp_path / "voice-settings.json").write_text(settings.model_dump_json())
    assert voice.load_settings() == settings


def test_install_copies_bundled_profiles_preserves_local_files_and_is_repeatable(
    tmp_path, bundled_voices,
):
    from scripts.install_voices import install_profiles

    root = tmp_path / "fresh"
    voices = root / "voices"
    for name in ["custom", "lia"]:
        path = voices / name
        path.mkdir(parents=True)
        (path / "profile.json").write_text("user-edited metadata")
        (path / "sample.mp3").write_bytes(b"saved audition")

    install_profiles(bundled_voices, root)

    for name in ["custom", "lia"]:
        assert (voices / name / "profile.json").read_text() == "user-edited metadata"
        assert (voices / name / "sample.mp3").read_bytes() == b"saved audition"
    assert (voices / "lia" / "reference.wav").is_file()
    assert (voices / "ugo" / "reference.wav").is_file()
    install_profiles(bundled_voices, root)
    assert sorted(p.name for p in voices.iterdir()) == ["custom", "lia", "ugo"]


def test_voice_api_serves_omnivoice_and_rejects_stale_engine_controls(bundled_voices):
    from fastapi.testclient import TestClient

    from ugo.server import app

    client = TestClient(app, base_url="http://127.0.0.1:8792")
    response = client.get("/api/voice")
    assert response.status_code == 200
    settings = response.json()["settings"]
    assert settings == voice.VoiceSettings().model_dump()
    assert {model["id"] for model in response.json()["models"]} == {"omnivoice", "qwen-1.7b"}
    assert set(settings) == {"model", "profile", "speed", "pitch", "denoise", "vocal_tags"}
    names = [p["name"] for p in response.json()["profiles"]]
    assert names == ["Maestra Lia", "UGO"]
    settings.update(model="qwen-1.7b", profile="lia", speed=.95)
    assert client.put("/api/voice", json=settings).status_code == 200
    assert client.get("/api/voice").json()["settings"] == settings
    assert client.put("/api/voice", json={**settings, "model": "lfm3"}).status_code == 422
    assert client.put("/api/voice", json={**settings, "temperature": .8}).status_code == 422
    assert voice.load_settings().model_dump() == settings
