from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from ugo import projects, server
from ugo.engines.base import EngineError
from ugo.projects import Projects
from ugo.runtime import runtime


def project(key, name, *roots):
    return {"id": key, "name": name, "roots": [{"path": path} for path in roots]}


def thread(key, timestamp):
    return {
        "id": key,
        "name": key,
        "cwd": "/repo/ugo",
        "projectId": "c1",
        "updatedAt": timestamp,
        "status": {"type": "idle"},
    }


@pytest.fixture
def catalog(tmp_path, monkeypatch):
    monkeypatch.setattr(projects, "DATA", tmp_path / "projects.json")
    codex = SimpleNamespace(
        id="codex",
        title="Codex",
        projects=AsyncMock(
            return_value=[
                project("c1", "Ugo", "/repo/ugo", "/repo/lib"),
                project("c2", "Demo", "/repo/lib"),
            ]
        ),
        threads=AsyncMock(return_value={"data": [], "nextCursor": None}),
    )
    claude = SimpleNamespace(
        id="claude",
        title="Claude",
        projects=AsyncMock(
            return_value=[
                project("/repo/ugo", "Ugo", "/repo/ugo"),
                project("/repo/lib", "Library", "/repo/lib"),
                project("elsewhere", "Ugo", "/other/ugo"),
            ]
        ),
        threads=AsyncMock(return_value={"data": [], "nextCursor": None}),
    )
    engines = {e.id: e for e in [codex, claude]}
    registry = SimpleNamespace(available=lambda: list(engines.values()), get=lambda k: engines[k])
    return Projects(registry), codex, claude, engines


async def test_shared_roots_and_names_only_suggest_never_merge(catalog):
    common, _, _, _ = catalog
    data = await common.catalog()
    assert len(data["data"]) == 5
    assert all(not p["grouped"] for p in data["data"])
    suggestions = data["suggestions"]
    assert {s["reason"] for s in suggestions} == {"Stesso nome", "Cartella condivisa"}
    assert all(len(s["members"]) == 2 for s in suggestions)
    assert projects.read_groups() == []


async def test_explicit_groups_persist_many_to_many_and_dissolve_without_native_writes(catalog):
    common, codex, claude, engines = catalog
    first = await common.save(None, "UgoProxy", ["codex:c1", "claude:/repo/ugo"])
    second = await common.save(None, "Ricerca", ["codex:c1", "codex:c2"])
    data = await Projects(common.engines).catalog()
    assert len([p for p in data["data"] if p["grouped"]]) == 2
    assert next(p for p in data["data"] if p["id"] == first)["roots"] == [
        {"path": "/repo/ugo"},
        {"path": "/repo/lib"},
    ]
    await common.save(first, "Ugo", ["codex:c1", "claude:/repo/ugo"])
    # Offline sources remain visible and editable, then recover their live metadata.
    engines.pop("claude")
    data = await common.catalog()
    group = next(p for p in data["data"] if p["id"] == first)
    assert group["members"][1]["available"] is False
    await common.save(first, "Ugo offline", ["codex:c1", "claude:/repo/ugo"])
    assert "non disponibile" in (await common.threads(project_id=first))["warnings"][0]
    engines["claude"] = claude
    common.delete(first)
    common.delete(second)
    assert len((await common.catalog())["data"]) == 5
    codex.threads.assert_awaited_once_with(project_id="c1", search="", cursor=None)
    assert projects.read_groups() == []


async def test_group_lists_native_project_ids_not_shared_folder_matches(catalog):
    common, codex, claude, _ = catalog
    group_id = await common.save(None, "Ugo", ["codex:c1", "claude:/repo/ugo"])
    codex.threads.return_value = {"data": [thread("same-id", 10)], "nextCursor": None}
    claude.threads.return_value = {"data": [thread("same-id", 20)], "nextCursor": None}
    page = await common.threads(project_id=group_id, search="fix")
    assert [(t["engine"], t["id"]) for t in page["data"]] == [
        ("claude", "same-id"),
        ("codex", "same-id"),
    ]
    codex.threads.assert_awaited_once_with(project_id="c1", search="fix", cursor=None)
    claude.threads.assert_awaited_once_with(project_id="/repo/ugo", search="fix", cursor=None)


async def test_global_pagination_merges_buffers_and_retry_does_not_skip(catalog, monkeypatch):
    common, codex, claude, _ = catalog
    monkeypatch.setattr(projects, "PAGE", 2)
    pages = {
        None: {"data": [thread("c9", 9), thread("c7", 7)], "nextCursor": "next"},
        "next": {"data": [thread("c5", 5)], "nextCursor": None},
    }
    codex.threads.side_effect = lambda **kw: pages[kw["cursor"]]
    claude.threads.return_value = {"data": [thread("a8", 8), thread("a6", 6)], "nextCursor": None}
    first = await common.threads()
    assert [t["id"] for t in first["data"]] == ["c9", "a8"]
    second = await common.threads(cursor=first["nextCursor"])
    retry = await common.threads(cursor=first["nextCursor"])
    assert second["data"] == retry["data"]
    assert [t["id"] for t in second["data"]] == ["c7", "a6"]
    third = await common.threads(cursor=second["nextCursor"])
    assert [t["id"] for t in third["data"]] == ["c5"]
    assert third["nextCursor"] is None
    with pytest.raises(ValueError):
        await common.threads(search="other", cursor=first["nextCursor"])


async def test_empty_search_pages_and_provider_failure_leave_other_engines_usable(catalog):
    common, codex, claude, _ = catalog
    codex.threads.side_effect = [
        {"data": [], "nextCursor": "more"},
        {"data": [thread("match", 3)], "nextCursor": None},
    ]
    claude.threads.side_effect = EngineError("offline")
    page = await common.threads(search="match")
    assert [t["id"] for t in page["data"]] == ["match"]
    assert "offline" in page["warnings"][0]
    assert page["nextCursor"] is None
    claude.projects.side_effect = EngineError("offline")
    assert (await common.catalog())["warnings"]


def test_group_api_validates_and_reads_back_saved_state(catalog, monkeypatch):
    common, _, _, _ = catalog
    monkeypatch.setattr(runtime, "projects", common)
    client = TestClient(server.app, base_url="http://127.0.0.1")
    assert len(client.get("/api/catalog").json()["data"]) == 5
    assert (
        client.post("/api/catalog/groups", json={"name": " ", "members": ["codex:c1"]}).status_code
        == 400
    )
    assert (
        client.post("/api/catalog/groups", json={"name": "X", "members": ["fake"]}).status_code
        == 400
    )
    response = client.post(
        "/api/catalog/groups",
        json={"name": "UgoProxy", "members": ["codex:c1", "claude:/repo/ugo"]},
    )
    assert response.status_code == 200
    group_id = response.json()["id"]
    saved = client.get("/api/catalog").json()["data"][0]
    assert saved["id"] == group_id and saved["name"] == "UgoProxy"
    assert (
        client.put(
            f"/api/catalog/groups/{group_id}", json={"name": "Ugo", "members": ["codex:c1"]}
        ).status_code
        == 200
    )
    assert client.delete(f"/api/catalog/groups/{group_id}").status_code == 200
    assert len(client.get("/api/catalog").json()["data"]) == 5
    assert client.get("/api/catalog/threads?cursor=invalid").status_code == 400


async def test_auto_choices_keep_native_ids_and_exclude_ambiguous_members(catalog):
    common, _, _, _ = catalog
    group_id = await common.save(None, "Ugo", ["codex:c1", "claude:/repo/ugo"])
    assert await common.choices(group_id, "codex", "c1", "/repo/ugo") == {
        "codex": "c1",
        "claude": "/repo/ugo",
    }
    with pytest.raises(ValueError):
        await common.choices(group_id, "codex", "c2", "/repo/lib")
    # Two Codex projects share this root: retain the user's explicit Codex choice.
    group_id = await common.save(None, "Shared", ["codex:c1", "codex:c2", "claude:/repo/lib"])
    assert await common.choices(group_id, "claude", "/repo/lib", "/repo/lib") == {
        "claude": "/repo/lib"
    }
    assert await common.choices(group_id, "codex", "c2", "/repo/lib") == {
        "codex": "c2",
        "claude": "/repo/lib",
    }


def test_cross_engine_socket_resume_failure_and_group_creation(catalog, monkeypatch, tmp_path):
    from ugo.engines.base import Status
    from ugo.engines.registry import Engines

    common, codex, claude, _ = catalog
    for engine in (codex, claude):
        summary = {**thread("same", 1), "cwd": str(tmp_path), "projectId": engine.id + "-project"}
        engine.status = Status(True, None, "subscription")
        engine.models = [
            {
                "model": "default",
                "isDefault": True,
                "supportedReasoningEfforts": [{"reasoningEffort": "low"}],
            }
        ]
        engine.thread = AsyncMock(return_value=summary)
        engine.history = AsyncMock(return_value={"items": [], "nextCursor": None})
        engine.open = AsyncMock(return_value=summary)
        engine.project = AsyncMock(
            return_value=project(engine.id + "-project", "Ugo", str(tmp_path))
        )
    registry = Engines([codex, claude])
    monkeypatch.setattr(runtime, "engines", registry)
    monkeypatch.setattr(runtime, "projects", common)
    monkeypatch.setattr(runtime, "ready", True)
    monkeypatch.setattr(runtime, "session", None)
    monkeypatch.setattr(runtime, "cwd", str(tmp_path))
    monkeypatch.setattr(
        common, "choices", AsyncMock(return_value={"codex": "c1", "claude": "/repo/ugo"})
    )
    client = TestClient(server.app, base_url="http://127.0.0.1:8792")
    with client.websocket_connect(
        "ws://127.0.0.1:8792/ws", headers={"origin": "http://127.0.0.1:8792"}
    ) as ws:

        def until(kind):
            events = []
            for _ in range(20):
                event = ws.receive_json()
                assert event["type"] != "error", event
                events.append(event)
                if event["type"] == kind:
                    return events
            pytest.fail(f"Missing {kind}")

        assert ws.receive_json()["type"] == "hello"
        ws.send_json({"type": "open", "engine": "codex", "threadId": "same"})
        until("opened")
        ws.send_json({"type": "select", "engine": "claude", "threadId": "same", "generation": 1})
        events = until("context")
        assert next(e for e in events if e["type"] == "engine")["engine"] == "claude"
        assert events[-1]["id"] == "same"
        assert runtime.session.engine is claude
        codex.open.assert_awaited_once_with("same")
        claude.open.assert_awaited_once_with("same")
        until("engine")
        # Failure after switching engines restores both the old session and browser namespace.
        codex.open.side_effect = EngineError("Cannot resume")
        ws.send_json({"type": "select", "engine": "codex", "threadId": "bad", "generation": 2})
        events = until("selection_failed")
        assert runtime.session.engine is claude
        assert runtime.session.thread_id == "same"
        assert [e["engine"] for e in events if e["type"] == "engine"] == ["codex", "claude"]
        ws.send_json(
            {
                "type": "select",
                "engine": "codex",
                "projectId": "codex-project",
                "groupId": "group",
                "cwd": str(tmp_path),
                "generation": 3,
            }
        )
        until("context")
        assert runtime.session.project_choices == {"codex": "c1", "claude": "/repo/ugo"}


async def test_auto_switch_keeps_the_groups_native_project_id(catalog):
    from ugo.conversation.session import Session
    from ugo.engines.base import Status

    _, codex, claude, _ = catalog
    for engine in (codex, claude):
        engine.status = Status(True, None, "subscription")
        engine.models = [
            {
                "model": "native",
                "isDefault": True,
                "supportedReasoningEfforts": [{"reasoningEffort": "low"}],
            }
        ]
    decision = {"model": "native", "effort": "low"}
    choose = AsyncMock(return_value=(claude, decision))
    engines = SimpleNamespace(autoselect=SimpleNamespace(choose=choose))
    sent = AsyncMock()
    session = Session(codex, AsyncMock(), AsyncMock(), sent, "/repo/ugo", engines=engines)
    session.project_choices = {"codex": "c1", "claude": "/repo/ugo"}
    session.project_id = "c1"
    await session._autoselect(0, "Scrivi una poesia", [])
    assert session.engine is claude
    assert session.project_id == "/repo/ugo"
    assert choose.await_args.kwargs["allowed_engines"] == {"codex", "claude"}
    assert sent.await_args.args[0]["engine"] == "claude"


async def test_accept_all_suggestions_is_atomic_pairwise_and_retryable(catalog, monkeypatch):
    common, codex, claude, _ = catalog
    suggestions = (await common.catalog())["suggestions"]
    write = projects.write_groups
    writes = []

    def record(groups):
        writes.append(groups)
        write(groups)

    monkeypatch.setattr(projects, "write_groups", record)
    codex.projects.reset_mock()
    claude.projects.reset_mock()
    result = await common.accept_suggestions(suggestions + suggestions[:1])
    assert result["created"] == len(suggestions)
    assert len(writes) == 1
    assert len(projects.read_groups()) == len(suggestions)
    assert all(len(g["members"]) == 2 for g in projects.read_groups())
    codex.projects.assert_awaited_once()
    claude.projects.assert_awaited_once()
    assert (await common.catalog())["suggestions"] == []
    assert (await common.accept_suggestions(suggestions))["created"] == 0
    assert len(writes) == 1


async def test_accept_suggestions_rejects_stale_batch_without_partial_save(catalog):
    common, _, _, _ = catalog
    suggestions = (await common.catalog())["suggestions"]
    with pytest.raises(ValueError, match="suggerimenti sono cambiati"):
        await common.accept_suggestions(
            suggestions[:1] + [{"name": "Invalid", "members": ["codex:c1", "claude:gone"]}]
        )
    assert projects.read_groups() == []


async def test_accept_suggestions_preserves_existing_groups_and_only_accepts_requested(catalog):
    common, _, _, _ = catalog
    suggestions = (await common.catalog())["suggestions"]
    existing = await common.save(None, "Personal name", suggestions[0]["members"])
    result = await common.accept_suggestions(suggestions[:2])
    assert result["created"] == 1
    saved = projects.read_groups()
    assert len(saved) == 2
    assert next(g for g in saved if g["id"] == existing)["name"] == "Personal name"
    assert len((await common.catalog())["suggestions"]) == len(suggestions) - 2


def test_accept_suggestions_api_validates_and_retries(catalog, monkeypatch):
    common, _, _, _ = catalog
    monkeypatch.setattr(runtime, "projects", common)
    client = TestClient(server.app, base_url="http://127.0.0.1")
    suggestions = client.get("/api/catalog").json()["suggestions"]
    endpoint = "/api/catalog/groups/suggestions"
    assert client.post(endpoint, json={"suggestions": []}).status_code == 422
    bad = client.post(endpoint, json={"suggestions": [{"members": ["fake", "other"]}]})
    assert bad.status_code == 400
    response = client.post(endpoint, json={"suggestions": suggestions})
    assert response.status_code == 200
    assert response.json()["created"] == len(suggestions)
    assert client.post(endpoint, json={"suggestions": suggestions}).json()["created"] == 0
    assert client.get("/api/catalog").json()["suggestions"] == []
