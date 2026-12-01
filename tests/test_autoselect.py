"""Routing decisions, capability boundaries and the budget actually sent to native engines."""

import asyncio
import json
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi.testclient import TestClient

from ugo.autoselect.capabilities import LOCAL
from ugo.autoselect.effort import choose_effort
from ugo.autoselect.router import policy
from ugo.autoselect.tasks import classify
from ugo.autoselect.usage import Usage, claude_usage, codex_usage
from ugo.conversation.session import Session
from ugo.engines.base import EngineError, Status
from ugo.engines.registry import Engines


def model(levels=("high", "low", "medium", "minimal")):
    return {"model": "native-default", "displayName": "Native", "isDefault": True,
            "supportedReasoningEfforts": [{"reasoningEffort": e} for e in levels]}


class Harness:
    def __init__(self, name, caps=LOCAL):
        self.id = self.title = name
        self.status = Status(True, None, "subscription")
        self.models = [model()]
        self.routing_capabilities = set(caps)
        self.usage = Usage()
        self.refresh_usage = AsyncMock()
        self.create = AsyncMock(return_value=name + "-thread")
        self.prompt = AsyncMock()
        self.cancel = AsyncMock()


@pytest.fixture
def engines(monkeypatch):
    monkeypatch.delenv("UGO_AUTOSELECT_PROFILES", raising=False)
    return Engines([Harness("codex"), Harness("claude"), Harness("copilot")])


@pytest.mark.parametrize(("text", "family"), [
    ("Ciao, come stai?", "general_assistance"),
    ("Cerca online gli orari del museo", "web_lookup"),
    ("Search online for recent papers", "web_lookup"),
    ("Research alternatives for storing archival footage", "research_synthesis"),
    ("Scrivi una poesia", "creative_writing"),
    ("Write a video script", "creative_writing"),
    ("Traduci questa email", "translation"),
    ("Riassumi questo articolo", "summarize"),
    ("Compare video editing tools", "product_comparison"),
    ("Find the best moments in this video", "video_understanding"),
    ("Trim this video to 30 seconds", "video_file_edit"),
    ("Taglia la sequenza nel progetto Premiere", "video_app_edit"),
    ("Generate a five-second video", "video_generation"),
    ("Modifica la traccia in Ableton Live", "music_daw"),
    ("Transcribe this recording", "audio_transcription"),
    ("Create an Italian voiceover", "speech_generation"),
    ("Normalize this podcast audio", "audio_edit"),
    ("Remove the background from this image", "image_editing"),
    ("Create a new image", "image_generation"),
    ("Describe this screenshot", "image_understanding"),
    ("Create a ten-slide presentation", "presentation_authoring"),
    ("Repair these spreadsheet formulas", "spreadsheet_work"),
    ("Deduplicate these CSVs", "data_transform"),
    ("Analyze this dataset", "data_analysis"),
    ("Create GitHub issues for the release", "github_admin"),
    ("Aggiorna i record nel CRM", "connected_app_update"),
    ("Remind me every Friday", "workflow_automation"),
    ("Fill this web form", "browser_workflow"),
    ("Book a table for two", "browser_workflow"),
    ("Write regression tests for this endpoint", "write_tests"),
    ("Refactor this module", "refactor"),
    ("Fix this typo in the code", "fix"),
    ("Explain how this repository works", "investigate"),
    ("Implement image upload support", "implement"),
    ("Fix the video playback bug in the code", "fix"),
    ("Summarize this book", "summarize"),
    ("Explain how Premiere works", "explain_tutor"),
    (";;;", "general_assistance"),
])
def test_operation_not_subject_determines_family(text, family):
    task = classify(text)
    assert task.family == family
    assert task.family in policy()["families"]


def test_mixed_work_collects_every_required_step():
    task = classify("Search online then update the records in Notion")
    assert task.families == {"web_lookup", "connected_app_update"}
    assert task.services == {"notion"}
    task = classify("Edit the video in Premiere then summarize the changes")
    assert task.family == "video_app_edit"
    assert task.families == {"video_app_edit", "summarize"}
    assert task.apps == {"premiere"}
    task = classify("What is selected in Premiere?")
    assert task.apps == {"premiere"}
    assert "target_app.read" in task.extra


@pytest.mark.parametrize("text", [
    "Fix a typo", "Create a report", "Search online", "Trim this video", "Write tests",
    "Summarize this: " + "lots of ordinary content " * 500,
])
def test_ordinary_work_stays_at_the_minimum(text):
    assert classify(text).effort == "low"
    assert choose_effort(model(), classify(text).effort) == "minimal"


def test_depth_requires_specific_evidence_and_does_not_stick():
    assert classify("Design a distributed architecture with concurrency").effort == "medium"
    assert classify("Ragiona a fondo su questa proposta").effort == "high"
    assert classify("A quick explanation of distributed architecture").effort == "low"
    assert choose_effort(model(["high", "none", "low"]), "low") == "none"
    assert choose_effort(model(["low", "high"]), "medium") == "low"
    assert choose_effort(model([]), "high") is None


async def test_task_tiers_win_over_previous_engine(engines):
    chosen, decision = await engines.autoselect.choose(
        "Write regression tests", [], "/tmp", engines.all["codex"],
    )
    assert chosen.id == "claude"
    assert decision["effort"] == "minimal"
    assert decision["family"] == "write_tests"
    assert decision["confidence"] == "medium"
    assert chosen.create.await_count == 0  # selection itself never creates native conversations


async def test_unavailable_and_exhausted_harnesses_are_filtered(engines):
    engines.all["claude"].usage = Usage("exhausted", 0, time.time() + 3600, time.time())
    engines.all["copilot"].status.available = False
    chosen, _ = await engines.autoselect.choose("Write tests", [], "/tmp", engines.all["claude"])
    assert chosen.id == "codex"


async def test_unknown_quota_does_not_mean_zero_or_infinity(engines):
    engines.all["codex"].usage = Usage("available", .05, None, time.time())
    chosen, decision = await engines.autoselect.choose("Hello", [], "/tmp", engines.all["claude"])
    assert chosen.id == "claude"
    assert decision["usage"]["state"] == "unknown"
    engines.all["claude"].usage = Usage("available", .8, None, time.time())
    chosen, _ = await engines.autoselect.choose("Hello", [], "/tmp", engines.all["codex"])
    assert chosen.id == "claude"


async def test_existing_native_conversation_never_changes_harness(engines):
    chosen, decision = await engines.autoselect.choose(
        "Write tests", [], "/tmp", engines.all["codex"], pinned=True,
    )
    assert chosen.id == "codex" and decision["continuity"]
    engines.all["codex"].usage = Usage("exhausted", 0, time.time() + 60, time.time())
    with pytest.raises(EngineError, match="conversazione resta"):
        await engines.autoselect.choose("Write tests", [], "/tmp", chosen, pinned=True)


def local_profile(monkeypatch, tmp_path, caps, apps=(), services=()):
    path = tmp_path / "routing.json"
    path.write_text(json.dumps({"version": 1, "engines": {"codex": {
        "workspaces": [str(tmp_path)], "capabilities": list(caps),
        "apps": list(apps), "services": list(services),
    }}}))
    monkeypatch.setenv("UGO_AUTOSELECT_PROFILES", str(path))


async def test_named_app_and_workspace_are_hard_constraints(engines, monkeypatch, tmp_path):
    caps = {"video.inspect", "video.process", "video.verify"}
    local_profile(monkeypatch, tmp_path, caps)
    current = engines.all["codex"]
    chosen, _ = await engines.autoselect.choose("Trim this video", [], str(tmp_path), current)
    assert chosen is current
    with pytest.raises(EngineError, match="Premiere|premiere"):
        await engines.autoselect.choose("Trim the Premiere sequence", [], str(tmp_path), current)
    caps |= {"target_app.read", "target_app.edit", "target_app.verify"}
    local_profile(monkeypatch, tmp_path, caps, apps=["premiere"])
    assert (await engines.autoselect.choose(
        "Trim the Premiere sequence", [], str(tmp_path), current,
    ))[0] is current
    with pytest.raises(EngineError):
        await engines.autoselect.choose("Trim the Premiere sequence", [], "/elsewhere", current)


async def test_mixed_action_does_not_escape_the_capability_filter(engines, monkeypatch, tmp_path):
    local_profile(monkeypatch, tmp_path, {"web.search", "web.read"})
    with pytest.raises(EngineError, match="notion"):
        await engines.autoselect.choose("Search online then update Notion", [], str(tmp_path),
                                       engines.all["codex"])


async def test_malformed_profile_fails_visibly(engines, monkeypatch, tmp_path):
    path = tmp_path / "bad.json"
    path.write_text('{"version":1,"engines":{"codex":{"capabilities":["magic"]}}}')
    monkeypatch.setenv("UGO_AUTOSELECT_PROFILES", str(path))
    with pytest.raises(EngineError, match="Profili"):
        await engines.autoselect.choose("Hello", [], "/tmp", engines.all["codex"])


def test_quota_windows_reset_and_unrelated_buckets_do_not_block():
    now = time.time()
    data = {"rateLimits": {"limitId": "codex", "primary": {"usedPercent": 100,
                                                          "resetsAt": now + 3600}}}
    usage = codex_usage(data)
    usage.observed_at -= 300
    assert usage.current().state == "exhausted"
    usage.resets_at = now - 1
    assert usage.current().state == "unknown"
    data["rateLimits"]["limitId"] = "another_model"
    assert codex_usage(data).state == "unknown"


def test_quota_reset_belongs_to_the_limiting_window():
    now = time.time()
    usage = codex_usage({"rateLimits": {
        "primary": {"usedPercent": 10, "resetsAt": now + 100},
        "secondary": {"usedPercent": 100, "resetsAt": now + 1000},
    }})
    assert usage.state == "exhausted"
    assert usage.resets_at == now + 1000
    usage = codex_usage({"rateLimits": {
        "primary": {"usedPercent": 100, "resetsAt": now - 1},
        "secondary": {"usedPercent": 100, "resetsAt": now + 1000},
    }})
    assert usage.state == "exhausted"
    info = SimpleNamespace(status="allowed_warning", utilization=1, resets_at=now + 100)
    assert claude_usage(info).state == "exhausted"


async def test_session_routes_speech_before_creation_and_preserves_followups(engines, monkeypatch):
    monkeypatch.setattr("ugo.conversation.session.selected_voice", lambda: {})
    monkeypatch.setattr("ugo.conversation.session.VoiceSettings", SimpleNamespace(
        model_validate=lambda _: SimpleNamespace(sounds=lambda: False)))
    sent = []
    async def send(event):
        sent.append(event)
    session = Session(engines.all["codex"], AsyncMock(), Mock(), send, "/tmp", engines)
    session._respond = AsyncMock(side_effect=lambda turn: turn.task)
    session.stt.call.return_value = {"text": "Write regression tests", "elapsedMs": 1}
    await session.begin(1)
    await session.submit(1, audio="pcm")
    await session.reply
    await session.turn.task
    assert session.engine.id == "claude"
    assert engines.all["claude"].create.call_args.args[0] == "/tmp"
    assert engines.all["codex"].create.await_count == 0
    prompt = session.engine.prompt.call_args.args[1]
    assert prompt.effort == "minimal"
    await session.begin(2)
    await session.submit(2, text="Ragiona a fondo sul risultato")
    await session.reply
    await session.turn.task
    assert session.engine.prompt.call_args.args[1].effort == "high"
    await session.begin(3)
    await session.submit(3, text="Grazie")
    await session.reply
    await session.turn.task
    assert session.engine.prompt.call_args.args[1].effort == "minimal"
    assert session.engine.create.await_count == 1
    assert any(e["type"] == "engine" and e["mode"] == "auto" for e in sent)
    await session.close()


async def test_cancel_during_routing_never_starts_a_native_task(engines):
    entered = asyncio.Event()
    async def slow():
        entered.set()
        await asyncio.Event().wait()
    engines.all["codex"].refresh_usage.side_effect = slow
    session = Session(engines.all["codex"], Mock(), Mock(), AsyncMock(), "/tmp", engines)
    await session.begin(1)
    await session.submit(1, text="Hello", voice={"test": True})
    await entered.wait()
    await session.begin(2)
    with pytest.raises(asyncio.CancelledError):
        await session.reply
    assert all(e.create.await_count == 0 for e in engines.all.values())
    await session.close()


async def test_manual_choice_during_preflight_wins_over_the_pending_auto_decision(engines):
    entered, release = asyncio.Event(), asyncio.Event()
    async def slow():
        entered.set()
        await release.wait()
    current = engines.all["codex"]
    current.refresh_usage.side_effect = slow
    session = Session(current, Mock(), Mock(), AsyncMock(), "/tmp", engines)
    pending = asyncio.create_task(session._autoselect(0, "Write regression tests", []))
    await entered.wait()
    session.configure("native-default", "high")
    release.set()
    await pending
    assert session.engine is current
    assert session.selection_mode == "manual"
    assert session.effort == "high"
    assert session.selection is None


def test_socket_auto_manual_and_new_task_roundtrip(engines, monkeypatch, tmp_path):
    from ugo.runtime import runtime
    from ugo.server import app

    for name, value in {"ready": True, "session": None, "engines": engines,
                        "cwd": str(tmp_path), "stt": Mock(), "tts": Mock()}.items():
        monkeypatch.setattr(runtime, name, value)
    monkeypatch.setattr("ugo.conversation.session.selected_voice", lambda: {})
    monkeypatch.setattr("ugo.conversation.session.VoiceSettings", SimpleNamespace(
        model_validate=lambda _: SimpleNamespace(sounds=lambda: False)))
    client = TestClient(app, base_url="http://127.0.0.1:8792")
    with client.websocket_connect(
        "ws://127.0.0.1:8792/ws", headers={"origin": "http://127.0.0.1:8792"},
    ) as ws:
        def until(kind):
            events = []
            for _ in range(20):
                event = ws.receive_json()
                assert event["type"] != "error", event
                events.append(event)
                if event["type"] == kind:
                    return events
            pytest.fail(f"No {kind} event")

        assert ws.receive_json()["type"] == "hello"
        ws.send_json({"type": "open", "engine": "codex"})
        opened = until("opened")
        assert opened[0]["type"] == "engine"
        assert opened[0]["mode"] == "auto"
        ws.send_json({"type": "begin", "generation": 1})
        ws.send_json({"type": "text", "generation": 1, "text": "Write regression tests"})
        events = until("complete")
        decision = next(e for e in events if e["type"] == "engine")
        assert decision["engine"] == "claude"
        assert decision["effort"] == "minimal"
        thread_index = next(i for i, e in enumerate(events) if e["type"] == "thread")
        assert events.index(decision) < thread_index
        ws.send_json({"type": "selection", "mode": "manual"})
        assert until("engine")[-1]["restoreManual"] is True
        ws.send_json({"type": "configure", "model": "native-default", "effort": "high"})
        assert until("configured")[-1]["mode"] == "manual"
        ws.send_json({"type": "selection", "mode": "auto"})
        automatic = until("engine")[-1]
        assert automatic["effort"] == "minimal"
        assert automatic["restoreManual"] is False
        ws.send_json({"type": "new", "generation": 2})
        assert until("context")[-1]["id"] is None
