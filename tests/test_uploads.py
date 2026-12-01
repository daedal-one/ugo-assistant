import re

import pytest
from fastapi.testclient import TestClient

from ugo import server
from ugo.routes import uploads


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(uploads, "UPLOADS", tmp_path / "uploads")
    return TestClient(server.app, base_url="http://127.0.0.1:8792")


def test_upload_is_saved_in_its_own_folder(client, tmp_path):
    response = client.put("/api/upload", params={"name": "foto prova.png"}, content=b"\x89PNG..")
    assert response.status_code == 200
    saved = response.json()
    assert saved["name"] == "foto prova.png" and saved["size"] == 6 and saved["kind"] == "image"
    path = (tmp_path / "uploads").resolve()
    assert re.fullmatch(rf"{path}/\d{{8}}-\d{{6}}-[0-9a-f]{{8}}/foto prova\.png", saved["path"])
    with open(saved["path"], "rb") as file:
        assert file.read() == b"\x89PNG.."
    again = client.put("/api/upload", params={"name": "foto prova.png"}, content=b"altro").json()
    assert again["path"] != saved["path"]


@pytest.mark.parametrize(
    ("name", "kept"),
    [
        ("../../etc/passwd", "passwd"),
        ("cartella\\verbale.pdf", "verbale.pdf"),
        ("/tmp/a.md", "a.md"),
    ],
)
def test_upload_keeps_only_the_file_name(client, tmp_path, name, kept):
    saved = client.put("/api/upload", params={"name": name}, content=b"x").json()
    assert saved["name"] == kept and saved["kind"] == "file"
    assert saved["path"].startswith(str((tmp_path / "uploads").resolve()) + "/")
    assert saved["path"].endswith("/" + kept)


@pytest.mark.parametrize("name", ["..", ".", "", "cartella/.."])
def test_upload_without_a_file_name_is_refused(client, name):
    assert client.put("/api/upload", params={"name": name}, content=b"x").status_code == 400


def test_upload_over_the_limit_is_refused_and_leaves_nothing(client, tmp_path, monkeypatch):
    monkeypatch.setattr(uploads, "LIMIT", 10)
    declared = client.put("/api/upload", params={"name": "a.bin"}, content=b"x" * 11)
    assert declared.status_code == 413 and declared.json()["error"] == "Il file supera i 200 MB."

    def chunks():   # no Content-Length: the limit applies while the body arrives
        yield b"x" * 6
        yield b"x" * 6

    streamed = client.put("/api/upload", params={"name": "b.bin"}, content=chunks())
    assert streamed.status_code == 413
    assert list((tmp_path / "uploads").iterdir()) == []


def test_upload_keeps_the_local_host_check():
    remote = TestClient(server.app, base_url="http://evil.example")
    assert remote.put("/api/upload", params={"name": "a.txt"}, content=b"x").status_code == 403
