from unittest.mock import AsyncMock

import pytest

from ugo.conversation.attachments import turn_input
from ugo.conversation.regia import with_regia
from ugo.engines.codex import catalog as codex_catalog
from ugo.engines.codex.catalog import Catalog, thread_summary
from ugo.engines.codex.client import Codex

IMAGE = {"path": "/u/.ugo/uploads/20261029-101500-0a1b2c3d/schema.png", "kind": "image"}
NOTES = {"path": "/u/.ugo/uploads/20261029-101501-9f8e7d6c/note 1.md", "kind": "file"}


async def test_project_pagination_returns_only_picker_fields():
    codex = AsyncMock()
    codex.call.side_effect = [
        {
            "data": [{"id": "a", "name": "A", "roots": [], "metadata": {"private": "data"}}],
            "nextCursor": "next",
        },
        {"data": [{"id": "b", "name": "B", "roots": [{"path": "/tmp"}]}], "nextCursor": None},
    ]
    projects = await Catalog(codex).projects()
    assert [p["id"] for p in projects] == ["a", "b"]
    assert "metadata" not in projects[0]
    assert codex.call.await_args.args[1]["cursor"] == "next"


async def test_thread_filter_and_cursor_are_forwarded_to_current_api():
    codex = AsyncMock()
    codex.call.return_value = {"data": [], "nextCursor": "next"}
    page = await Catalog(codex).threads(search="voce", cursor="opaque")
    params = codex.call.await_args.args[1]
    assert "projectId" not in params
    assert params["searchTerm"] == "voce" and params["cursor"] == "opaque"
    assert page == {"data": [], "nextCursor": "next"}
    await Catalog(codex).threads()
    assert "projectId" not in codex.call.await_args.args[1]


async def test_history_preserves_partial_messages_and_opaque_pagination():
    codex = AsyncMock()
    codex.call.return_value = {
        "data": [
            {"item": {"id": "answer", "type": "agentMessage", "text": "Parziale"}},
            {"item": {"id": "tool", "type": "commandExecution"}},
            {"item": {"id": "user", "type": "userMessage", "content": []}},
        ],
        "nextCursor": "older",
    }
    result = await Catalog(codex).history("thread", "cursor")
    assert [item["id"] for item in result["items"]] == ["user", "answer"]
    assert result["nextCursor"] == "older"
    assert codex.call.await_args.args == (
        "thread/items/list",
        {
            "threadId": "thread",
            "cursor": "cursor",
            "limit": 50,
            "sortDirection": "desc",
        },
    )


async def test_resume_does_not_override_saved_directory_or_instructions():
    codex = Codex()
    codex.call = AsyncMock()
    await codex.open_thread("terra", "/wrong-directory", "existing")
    codex.call.assert_awaited_once_with(
        "thread/resume", {"threadId": "existing", "excludeTurns": True}
    )


async def test_history_shows_user_messages_without_the_regia():
    codex = AsyncMock()
    codex.call.return_value = {
        "data": [
            {"item": {"id": "answer", "type": "agentMessage", "text": "[[open a.py]] Eccolo."}},
            {
                "item": {
                    "id": "user",
                    "type": "userMessage",
                    "content": [
                        {"type": "text", "text": with_regia("Mostrami a.py"), "text_elements": []},
                        {"type": "image", "url": "https://example.com/a.png"},
                    ],
                }
            },
        ],
        "nextCursor": None,
    }
    user, answer = (await Catalog(codex).history("thread"))["items"]
    assert user["content"][0]["text"] == "Mostrami a.py"
    assert user["content"][1] == {"type": "image", "url": "https://example.com/a.png"}
    assert answer["text"] == "[[open a.py]] Eccolo."


def test_untitled_conversation_is_named_after_the_user_words_not_the_regia():
    thread = {
        "id": "t",
        "name": None,
        "preview": with_regia("Spiegami il contratto"),
        "cwd": "/tmp",
        "projectId": None,
        "updatedAt": 1,
        "status": {"type": "idle"},
    }
    assert thread_summary(thread)["name"] == "Spiegami il contratto"


async def test_history_lists_attachments_apart_from_the_text():
    codex = AsyncMock()
    sent = turn_input("Guarda questi", [IMAGE, NOTES])
    codex.call.return_value = {
        "data": [{"item": {"id": "user", "type": "userMessage", "content": sent}}],
        "nextCursor": None,
    }
    [user] = (await Catalog(codex).history("thread"))["items"]
    assert user["content"][0]["text"] == "Guarda questi"
    assert user["content"][1] == {"type": "localImage", "path": IMAGE["path"]}
    assert user["files"] == [
        {"path": IMAGE["path"], "name": "schema.png"},
        {"path": NOTES["path"], "name": "note 1.md"},
    ]


def test_conversation_title_hides_the_attachments():
    thread = {
        "id": "t",
        "name": None,
        "preview": turn_input("Riassumi il verbale", [NOTES])[0]["text"],
        "cwd": "/tmp",
        "projectId": None,
        "updatedAt": 1,
        "status": {"type": "idle"},
    }
    assert thread_summary(thread)["name"] == "Riassumi il verbale"


def listed_thread(key, timestamp, project_id=None, cwd="/repo/ugo"):
    return {
        "id": key, "name": key, "preview": "", "cwd": cwd,
        "projectId": project_id, "updatedAt": timestamp, "status": {"type": "idle"},
    }


async def test_project_threads_merge_assigned_and_unassigned_roots_without_reassigning():
    rows = [
        listed_thread("assigned", 9, "p", "/outside/project/roots"),
        listed_thread("older", 8),
        listed_thread("second-root", 7, cwd="/repo/lib"),
        listed_thread("other-project", 6, "other"),
        listed_thread("nested-folder", 5, cwd="/repo/ugo/child"),
        listed_thread("unrelated", 4, cwd="/elsewhere"),
    ]
    codex = AsyncMock()

    def call(method, params):
        if method == "project/read":
            return {"project": {"id": "p", "roots": [{"path": "/repo/ugo"}, {"path": "/repo/lib"}]}}
        assert method == "thread/list"
        assert params["searchTerm"] == "fix" and params["useStateDbOnly"] is True
        return {
            "data": [t for t in rows if t["projectId"] == params["projectId"]
                     and ("cwd" not in params or t["cwd"] in params["cwd"])],
            "nextCursor": None,
        }

    codex.call.side_effect = call
    page = await Catalog(codex).threads(project_id="p", search="fix")
    assert [t["id"] for t in page["data"]] == ["assigned", "older", "second-root"]
    assert [t["projectId"] for t in page["data"]] == ["p", None, None]
    assert page["nextCursor"] is None
    calls = [c.args[1] for c in codex.call.await_args_list if c.args[0] == "thread/list"]
    assert {"projectId": None, "cwd": ["/repo/ugo", "/repo/lib"]}.items() <= calls[1].items()
    assert {c.args[0] for c in codex.call.await_args_list} == {"project/read", "thread/list"}


async def test_project_thread_pagination_keeps_both_streams_and_supports_retry(monkeypatch):
    monkeypatch.setattr(codex_catalog, "PAGE", 2)
    codex = AsyncMock()
    streams = {
        ("p", None): ([listed_thread("a9", 9, "p"), listed_thread("a5", 5, "p")], "assigned-next"),
        ("p", "assigned-next"): ([listed_thread("a1", 1, "p")], None),
        (None, None): ([], "empty-next"),
        (None, "empty-next"): ([listed_thread("b8", 8), listed_thread("b6", 6)], "legacy-next"),
        (None, "legacy-next"): ([listed_thread("b4", 4)], None),
    }

    def call(method, params):
        if method == "project/read":
            return {"project": {"roots": [{"path": "/repo/ugo"}]}}
        data, cursor = streams[params["projectId"], params["cursor"]]
        return {"data": data, "nextCursor": cursor}

    codex.call.side_effect = call
    catalog = Catalog(codex)
    first = await catalog.threads(project_id="p")
    assert [t["id"] for t in first["data"]] == ["a9", "b8"]
    second = await catalog.threads(project_id="p", cursor=first["nextCursor"])
    retry = await catalog.threads(project_id="p", cursor=first["nextCursor"])
    assert [t["id"] for t in second["data"]] == ["b6", "a5"]
    assert retry["data"] == second["data"]
    third = await catalog.threads(project_id="p", cursor=second["nextCursor"])
    assert [t["id"] for t in third["data"]] == ["b4", "a1"]
    assert third["nextCursor"] is None
    for params in ({"project_id": "other"}, {"project_id": "p", "search": "changed"}):
        with pytest.raises(ValueError, match="scaduto"):
            await catalog.threads(**params, cursor=first["nextCursor"])


async def test_project_without_roots_does_not_search_all_unassigned_threads():
    codex = AsyncMock()
    codex.call.side_effect = [{"project": {"roots": []}}, {"data": [], "nextCursor": None}]
    assert (await Catalog(codex).threads(project_id="p"))["data"] == []
    assert codex.call.await_count == 2
    assert codex.call.await_args.args[1]["projectId"] == "p"
