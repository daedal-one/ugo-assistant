import os
import socket
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi.testclient import TestClient

from ugo import server
from ugo.conversation.regia import with_regia
from ugo.engines.base import Status
from ugo.engines.codex.engine import CodexEngine
from ugo.routes import files, web
from ugo.runtime import runtime

CSP = "script-src 'none'; frame-ancestors 'self'"
DNS = {
    "example.com": "93.184.216.34",
    "intranet.example": "10.0.0.5",
    "localhost": "127.0.0.1",
    "127.0.0.1": "127.0.0.1",
    "::1": "::1",
    "metadata.example": "169.254.169.254",
}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(runtime, "cwd", str(tmp_path))
    monkeypatch.setattr(runtime, "session", None)
    return TestClient(server.app, base_url="http://127.0.0.1:8792")


@pytest.fixture
def pages(monkeypatch):
    """Pages served by a fake internet: every request is recorded, nothing leaves the test."""
    pages, requested = {}, []

    def handler(request):
        requested.append(str(request.url))
        return pages[str(request.url)]

    def resolve(host, *args):
        family = socket.AF_INET6 if ":" in DNS[host] else socket.AF_INET
        return [(family, socket.SOCK_STREAM, 6, "", (DNS[host], 0))]

    real = httpx.AsyncClient
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw)
    )
    monkeypatch.setattr(socket, "getaddrinfo", resolve)
    return pages, requested


def test_history_endpoint_hides_the_regia(client, monkeypatch):
    codex = AsyncMock()
    codex.call.return_value = {
        "data": [
            {
                "item": {
                    "id": "user",
                    "type": "userMessage",
                    "content": [{"type": "text", "text": with_regia("Ciao")}],
                }
            }
        ],
        "nextCursor": None,
    }
    engine = CodexEngine(codex)
    engine.status = Status(True, None, "Abbonamento ChatGPT")
    monkeypatch.setitem(runtime.engines.all, "codex", engine)
    items = client.get("/api/threads/thread/history?engine=codex").json()["items"]
    assert items[0]["content"][0]["text"] == "Ciao"


def test_file_comes_from_the_conversation_folder(client, tmp_path, monkeypatch):
    folder = tmp_path / "thread"
    (folder / "src").mkdir(parents=True)
    (folder / "src" / "notes.md").write_text("# Titolo")
    monkeypatch.setattr(runtime, "session", SimpleNamespace(cwd=str(folder)))
    response = client.get("/api/file", params={"path": "src/notes.md"})
    assert response.status_code == 200 and response.text == "# Titolo"
    assert response.headers["content-type"].startswith("text/markdown")
    assert client.get("/api/file", params={"path": "src/missing.md"}).status_code == 404
    assert client.get("/api/file", params={"path": "src"}).status_code == 404


def test_file_without_a_conversation_comes_from_the_workspace(client, tmp_path):
    (tmp_path / "chart.png").write_bytes(b"\x89PNG")
    response = client.get("/api/file", params={"path": "chart.png"})
    assert response.headers["content-type"] == "image/png"
    assert response.content == b"\x89PNG"


@pytest.mark.parametrize("relative", [True, False])
@pytest.mark.parametrize("path", ["../altro/nota.txt", "link/nota.txt", "{abs}"])
def test_file_outside_the_folder_is_shown(client, tmp_path, monkeypatch, path, relative):
    outside, folder = tmp_path / "altro", tmp_path / "work"
    outside.mkdir()
    folder.mkdir()
    (outside / "nota.txt").write_text("fuori dalla cartella")
    (folder / "link").symlink_to(outside)
    monkeypatch.setattr(runtime, "cwd", str(folder))
    path = path.format(abs=outside / "nota.txt") if relative else str(outside / "nota.txt")
    response = client.get("/api/file", params={"path": path})
    assert response.status_code == 200
    assert response.text == "fuori dalla cartella"


def test_file_path_with_home(client, tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    (tmp_path / "appunti.md").write_text("# Appunti")
    response = client.get("/api/file", params={"path": "~/appunti.md"})
    assert response.text == "# Appunti"


def test_symlink_inside_the_folder_still_works(client, tmp_path):
    (tmp_path / "real.txt").write_text("dentro")
    (tmp_path / "alias.txt").symlink_to(tmp_path / "real.txt")
    assert client.get("/api/file", params={"path": "alias.txt"}).text == "dentro"


def test_office_file_is_converted_once_per_version(client, tmp_path, monkeypatch):
    tools = tmp_path / "bin"
    tools.mkdir()
    soffice = tools / "soffice"
    soffice.write_text(
        "#!/bin/sh\n"
        'echo run >> "$(dirname "$0")/runs"\n'
        'while [ "$1" != "--outdir" ]; do shift; done\n'
        'name=$(basename "$3")\n'
        "printf '%%PDF-prova' > \"$2/${name%.*}.pdf\"\n"
    )
    soffice.chmod(0o755)
    monkeypatch.setenv("PATH", f"{tools}:{os.environ['PATH']}")
    monkeypatch.setattr(files, "CACHE", tmp_path / "cache")
    deck = tmp_path / "deck.pptx"
    deck.write_bytes(b"pptx")
    for _ in range(2):
        response = client.get("/api/file", params={"path": "deck.pptx", "as": "pdf"})
        assert response.headers["content-type"] == "application/pdf"
        assert response.content == b"%PDF-prova"
    assert (tools / "runs").read_text().count("run") == 1
    os.utime(deck, ns=(1, 1))
    client.get("/api/file", params={"path": "deck.pptx", "as": "pdf"})
    assert (tools / "runs").read_text().count("run") == 2
    assert client.get("/api/file", params={"path": "deck.pptx"}).content == b"pptx"


@pytest.mark.parametrize(
    "url",
    [
        "file:///etc/passwd",
        "ftp://example.com/file",
        "http://intranet.example/",
        "http://localhost:8792/api/status",
        "http://127.0.0.1:8792/api/status",
        "http://[::1]/",
        "http://metadata.example/latest/",
    ],
)
def test_web_refuses_other_schemes_and_internal_addresses(client, pages, url):
    _, requested = pages
    assert client.get("/api/web", params={"url": url}).status_code == 403
    assert requested == []


def test_web_checks_every_redirect_before_following_it(client, pages):
    served, requested = pages
    served["https://example.com/go"] = httpx.Response(
        302, headers={"location": "http://intranet.example/admin"}
    )
    assert client.get("/api/web", params={"url": "https://example.com/go"}).status_code == 403
    assert requested == ["https://example.com/go"]


def test_web_stops_after_five_redirects(client, pages):
    served, requested = pages
    served["https://example.com/loop"] = httpx.Response(302, headers={"location": "/loop"})
    assert client.get("/api/web", params={"url": "https://example.com/loop"}).status_code == 502
    assert len(requested) == 6


def test_web_page_gets_base_and_no_scripts(client, pages):
    served, _ = pages
    served["https://example.com/a"] = httpx.Response(301, headers={"location": "/docs/"})
    served["https://example.com/docs/"] = httpx.Response(
        200,
        headers={"content-type": "text/html; charset=iso-8859-1"},
        content="<html><HEAD lang='it'><title>Città</title></HEAD></html>".encode("latin-1"),
    )
    response = client.get("/api/web", params={"url": "https://example.com/a"})
    assert response.status_code == 200
    assert response.headers["content-security-policy"] == CSP
    assert response.headers["content-type"] == "text/html; charset=iso-8859-1"
    assert response.content == (
        "<html><HEAD lang='it'><base href=\"https://example.com/docs/\">"
        "<title>Città</title></HEAD></html>"
    ).encode("latin-1")


def test_web_page_without_head_gets_one(client, pages):
    served, _ = pages
    served["https://example.com/?q=a&b=c"] = httpx.Response(
        200, headers={"content-type": "text/html"}, content=b"<!DOCTYPE html>\n<p>Ciao</p>"
    )
    response = client.get("/api/web", params={"url": "https://example.com/?q=a&b=c"})
    assert response.text == (
        '<!DOCTYPE html>\n<head><base href="https://example.com/?q=a&amp;b=c"></head><p>Ciao</p>'
    )


def test_other_web_content_passes_through(client, pages):
    served, _ = pages
    served["https://example.com/report.pdf"] = httpx.Response(
        200, headers={"content-type": "application/pdf"}, content=b"%PDF-1.7"
    )
    response = client.get("/api/web", params={"url": "https://example.com/report.pdf"})
    assert response.headers["content-type"] == "application/pdf"
    assert response.content == b"%PDF-1.7"
    assert response.headers["content-security-policy"] == web.CSP


def test_new_routes_keep_the_local_host_check(pages):
    remote = TestClient(server.app, base_url="http://evil.example")
    assert remote.get("/api/web", params={"url": "https://example.com/"}).status_code == 403
    assert remote.get("/api/file", params={"path": "README.md"}).status_code == 403
