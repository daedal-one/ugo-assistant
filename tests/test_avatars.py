import json

import pytest
from fastapi.testclient import TestClient

from ugo import avatars, server
from ugo.routes import avatars as routes
from ugo.voice import settings as voices


@pytest.fixture
def client(tmp_path, bundled_avatars, wav):
    folder = tmp_path / "voices" / "my-voice"
    folder.mkdir(parents=True)
    (folder / "profile.json").write_text(json.dumps({"title": "my-voice", "ref_text": "Ciao."}))
    (folder / "reference.wav").write_bytes(wav)
    return TestClient(server.app, base_url="http://127.0.0.1:8792")


def test_first_library_keeps_voice_tuning_and_offers_only_repository_voices(client):
    voices.save_settings(voices.VoiceSettings(profile="lia", speed=0.9, pitch=-1))
    library = client.get("/api/avatars").json()
    assert library["selected"] == "lia"
    selected = next(a for a in library["avatars"] if a["id"] == library["selected"])
    assert selected["voice"]["speed"] == 0.9 and selected["voice"]["pitch"] == -1
    # my-voice is installed by hand: it stays on disk but does not become an avatar.
    assert {a["voice"]["profile"] for a in library["avatars"]} == {"ugo", "lia"}
    assert selected["music"]["asset"] == "tema.mp3"


def test_library_roundtrip_and_effective_voice(client):
    library = client.get("/api/avatars").json()
    library.update(selected="lia", music_enabled=False)
    assert client.put("/api/avatars", json=library).status_code == 200
    assert client.get("/api/avatars").json() == library
    assert avatars.selected_voice()["profile"] == "lia"


@pytest.mark.parametrize("change", [
    lambda lib: lib.update(selected="missing"),
    lambda lib: lib["avatars"].append(lib["avatars"][0]),
    lambda lib: lib["avatars"][0]["appearance"].update(portrait="../outside.png"),
    lambda lib: lib["avatars"][0]["appearance"].update(portrait="tema.mp3"),
    lambda lib: lib["avatars"][0]["voice"].update(profile="../outside"),
    lambda lib: lib["avatars"][0].update(music={"asset": "ugo.png"}),
])
def test_invalid_save_does_not_overwrite_library(client, change):
    library = client.get("/api/avatars").json()
    assert client.put("/api/avatars", json=library).status_code == 200
    change(library)
    assert client.put("/api/avatars", json=library).status_code == 422
    assert client.get("/api/avatars").json() != library


def test_asset_serving_is_confined_and_has_explicit_media_type(client, tmp_path):
    response = client.get("/api/avatar-assets/lia.png")
    assert response.status_code == 200 and response.headers["content-type"] == "image/png"
    folder = tmp_path / "avatar-assets"
    folder.mkdir()
    outside = tmp_path / "secret.png"
    outside.write_bytes(b"not an avatar")
    (folder / "link.png").symlink_to(outside)
    assert client.get("/api/avatar-assets/link.png").status_code == 404
    assert client.get("/api/avatar-assets/missing.mp3").status_code == 404


def test_upload_validates_media_and_can_be_used_in_unsaved_preview(client, tmp_path, wav):
    response = client.put("/api/avatar-assets?name=effect.wav", content=wav)
    assert response.status_code == 200
    asset = response.json()["asset"]
    assert client.get(f"/api/avatar-assets/{asset}").content == wav
    assert not (tmp_path / "avatars.json").exists()
    invalid = client.put("/api/avatar-assets?name=evil.png", content=b"<html>bad</html>")
    assert invalid.status_code == 422
    assert client.put("/api/avatar-assets?name=evil.svg", content=b"<svg/>").status_code == 422
    assert len(list((tmp_path / "avatar-assets").iterdir())) == 1


def test_streamed_upload_limit_cleans_partial_file(client, tmp_path, monkeypatch):
    monkeypatch.setattr(routes, "LIMIT", 10)
    def chunks():
        yield b"x" * 6
        yield b"x" * 6
    assert client.put("/api/avatar-assets?name=big.wav", content=chunks()).status_code == 413
    assert list((tmp_path / "avatar-assets").iterdir()) == []
