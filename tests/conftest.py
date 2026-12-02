import io
import json
import shutil
import wave

import pytest

from ugo import avatars
from ugo.voice import settings as voices


@pytest.fixture
def wav():
    """A tenth of a second of silence: enough for a valid voice reference."""
    data = io.BytesIO()
    with wave.open(data, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(24000)
        out.writeframes(b"\0\0" * 2400)
    return data.getvalue()


@pytest.fixture
def bundled_voices(tmp_path, monkeypatch, wav):
    """Two fictional voices, shipped by the repository and already installed in ROOT/voices."""
    source = tmp_path / "repo-voices"
    for name, title in (("lia", "Maestra Lia"), ("ugo", "UGO")):
        folder = source / name
        folder.mkdir(parents=True)
        (folder / "profile.json").write_text(json.dumps({
            "model": voices.MODEL_ID, "title": title, "ref_text": "Ciao.", "language": "it",
        }))
        (folder / "reference.wav").write_bytes(wav)
    shutil.copytree(source, tmp_path / "voices")
    monkeypatch.setattr(voices, "BUNDLED", source)
    monkeypatch.setattr(voices, "ROOT", tmp_path)
    monkeypatch.setattr(voices, "DEFAULT_PROFILE", "ugo")
    return source


@pytest.fixture
def bundled_avatars(tmp_path, monkeypatch, bundled_voices):
    """The fictional avatars that speak with the fictional voices."""
    folder = tmp_path / "repo-avatars"
    (folder / "assets").mkdir(parents=True)
    (folder / "assets" / "ugo.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    (folder / "assets" / "lia.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    (folder / "assets" / "tema.mp3").write_bytes(b"ID3")
    manifests = {
        "ugo": {
            "id": "ugo", "name": "Ugo", "welcome": ["A disposizione.", "Mi dica pure."],
            "appearance": {"portrait": "ugo.png"},
            "voice": {"model": "omnivoice", "profile": "ugo", "speed": 0.9},
        },
        "lia": {
            "id": "lia", "name": "Maestra Lia", "welcome": ["Buongiorno.", "Oggi impariamo."],
            "composer_placeholder": "Oppure scriva a Maestra Lia…",
            "appearance": {"portrait": "lia.png"},
            "voice": {"model": "omnivoice", "profile": "lia", "speed": 1.0},
            "music": {"asset": "tema.mp3"},
        },
    }
    for name, manifest in manifests.items():
        (folder / f"{name}.json").write_text(json.dumps({"version": 1, **manifest}))
    monkeypatch.setattr(avatars, "BUNDLED", folder)
    monkeypatch.setattr(avatars, "DATA", tmp_path)
    return folder
