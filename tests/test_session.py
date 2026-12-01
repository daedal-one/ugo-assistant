import asyncio
from unittest.mock import AsyncMock, Mock

import pytest

from ugo.conversation.regia import BLOCK, with_regia
from ugo.conversation.session import Session
from ugo.engines.base import Request
from ugo.engines.codex.client import CodexError, CodexRpcError
from ugo.engines.codex.engine import CodexEngine

MODELS = [
    {"model": "terra", "isDefault": True, "supportedReasoningEfforts": [{"reasoningEffort": "low"}]}
]


class FakeCodex:
    def __init__(self):
        self.events = asyncio.Queue()
        self.calls = []
        self.started = asyncio.Event()
        self.release_start = asyncio.Event()
        self.release_start.set()
        self.interrupted = asyncio.Event()
        self.serial = 0
        self.send = lambda message: self.calls.append(("answer", message))

    async def open_thread(self, *args, **kwargs):
        return {"thread": {"id": "thread"}}

    async def call(self, method, params):
        self.calls.append((method, params))
        if method == "turn/start":
            self.serial += 1
            turn_id = f"turn-{self.serial}"
            self.started.set()
            self.events.put_nowait(
                {
                    "method": "turn/started",
                    "params": {
                        "threadId": "thread",
                        "turn": {"id": turn_id},
                    },
                }
            )
            await self.release_start.wait()
            return {"turn": {"id": turn_id}}
        if method == "turn/interrupt":
            self.interrupted.set()
            return {}

    def complete(self, turn_id):
        self.events.put_nowait(
            {
                "method": "turn/completed",
                "params": {
                    "threadId": "thread",
                    "turn": {"id": turn_id, "status": "completed"},
                },
            }
        )

    def delta(self, turn_id, text):
        self.events.put_nowait(
            {
                "method": "item/agentMessage/delta",
                "params": {
                    "threadId": "thread",
                    "turnId": turn_id,
                    "itemId": turn_id + "-item",
                    "delta": text,
                },
            }
        )


@pytest.fixture
async def setup(monkeypatch, tmp_path, bundled_avatars):
    # Voices, avatars and preferences come from a fictional folder, not from the user's.
    codex = FakeCodex()
    sent = []

    async def send(message):
        sent.append(message)

    stt = AsyncMock()
    tts = AsyncMock()
    async def stream(**kwargs):
        yield {"audio": "pcm", "sampleRate": 24000, "elapsedMs": 1}
    tts.stream = Mock(side_effect=stream)
    engine = CodexEngine(codex)
    engine.models = MODELS
    engine.listen()
    session = Session(engine, stt, tts, send, "/tmp")
    yield session, codex, stt, tts, sent
    if engine.turn is not None:
        codex.complete(engine.turn.turn_id)
        await asyncio.sleep(0)
    await session.close()
    engine.reader.cancel()


async def drain():
    for _ in range(12):
        await asyncio.sleep(0)


async def test_duplicate_submission_produces_one_codex_turn(setup):
    session, codex, _, _, sent = setup
    await session.begin(1)
    await asyncio.gather(session.submit(1, text="Ciao"), session.submit(1, text="Ciao"))
    await codex.started.wait()
    codex.events.put_nowait(
        {
            "method": "item/started",
            "params": {
                "threadId": "thread",
                "turnId": "turn-1",
                "item": {"id": "user-1", "type": "userMessage"},
            },
        }
    )
    codex.delta("turn-1", "Ciao. Come va?")
    codex.complete("turn-1")
    await session.reply
    assert len([call for call in codex.calls if call[0] == "turn/start"]) == 1
    assert [m["text"] for m in sent if m["type"] == "audio"] == ["Ciao.", "Come va?"]


async def test_interrupt_before_start_reply_waits_terminal_before_next_start(setup):
    session, codex, _, _, sent = setup
    codex.release_start.clear()
    await session.begin(1)
    await session.submit(1, text="Prima domanda")
    await codex.started.wait()
    await session.begin(2)
    await session.submit(2, text="Seconda domanda")
    await drain()
    assert not codex.interrupted.is_set()
    codex.release_start.set()
    await codex.interrupted.wait()
    await drain()
    assert len([c for c in codex.calls if c[0] == "turn/start"]) == 1
    codex.delta("turn-1", "Una risposta ormai vecchia.")
    codex.complete("turn-1")
    await drain()
    assert len([c for c in codex.calls if c[0] == "turn/start"]) == 2
    codex.delta("turn-2", "Risposta nuova.")
    codex.complete("turn-2")
    await session.reply
    assert [m["text"] for m in sent if m["type"] == "audio"] == ["Risposta nuova."]


async def test_new_speech_cancels_uncommitted_transcription(setup):
    session, codex, stt, _, sent = setup
    waiting = asyncio.Event()

    async def transcribe(**kwargs):
        waiting.set()
        await asyncio.Event().wait()

    stt.call.side_effect = transcribe
    await session.begin(1)
    await session.submit(1, audio="part-one")
    await waiting.wait()
    await session.begin(2)
    stt.call.side_effect = None
    stt.call.return_value = {"text": "Prima e seconda parte", "elapsedMs": 5}
    await session.submit(2, audio="combined")
    await codex.started.wait()
    codex.complete("turn-1")
    await session.reply
    assert [m["text"] for m in sent if m["type"] == "user"] == ["Prima e seconda parte"]


async def test_cancel_synthesis_discards_late_audio(setup):
    session, codex, _, tts, sent = setup
    waiting = asyncio.Event()

    async def synthesize(**kwargs):
        waiting.set()
        await asyncio.Event().wait()
        yield {"audio": "late", "sampleRate": 24000, "elapsedMs": 1}

    tts.stream.side_effect = synthesize
    await session.begin(1)
    await session.submit(1, text="Parla")
    await codex.started.wait()
    codex.delta("turn-1", "Una frase. ")
    await waiting.wait()
    codex.complete("turn-1")
    await session.begin(2)
    await drain()
    assert not [m for m in sent if m["type"] == "audio"]


async def test_sentence_starts_while_codex_is_still_streaming(setup):
    session, codex, _, tts, sent = setup
    started, release = asyncio.Event(), asyncio.Event()

    async def synthesize(**kwargs):
        started.set()
        await release.wait()
        yield {"audio": "pcm", "sampleRate": 24000, "elapsedMs": 1}

    tts.stream.side_effect = synthesize
    await session.begin(1)
    await session.submit(1, text="Spiega")
    await codex.started.wait()
    codex.delta("turn-1", "La prima frase. La seconda")
    await asyncio.wait_for(started.wait(), 1)
    assert not session.turn.done.is_set()
    assert tts.stream.call_args.kwargs["text"] == "La prima frase."
    codex.delta("turn-1", " frase.")
    codex.complete("turn-1")
    release.set()
    await session.reply
    assert [m["text"] for m in sent if m["type"] == "audio"] == [
        "La prima frase.", "La seconda frase.",
    ]


async def test_message_end_flushes_final_sentence_before_turn_end_once(setup):
    session, codex, _, tts, sent = setup
    await session.begin(1)
    await session.submit(1, text="Spiega")
    await codex.started.wait()
    codex.delta("turn-1", "Questa frase termina qui.")
    codex.events.put_nowait({
        "method": "item/completed",
        "params": {"threadId": "thread", "turnId": "turn-1",
                   "item": {"id": "turn-1-item", "type": "agentMessage"}},
    })
    await drain()
    assert tts.stream.call_args.kwargs["text"] == "Questa frase termina qui."
    assert not session.turn.done.is_set()
    codex.complete("turn-1")
    await session.reply
    assert tts.stream.call_count == 1
    assert [m["sentenceEnd"] for m in sent if m["type"] == "audio"] == [True]


async def test_generation_runs_ahead_of_delivery_with_a_bounded_ordered_queue(setup):
    session, _, _, tts, sent = setup
    blocked, release = asyncio.Event(), asyncio.Event()

    async def send(message):
        if message["type"] == "audio" and not release.is_set():
            blocked.set()
            await release.wait()
        sent.append(message)

    session.send = send
    sentences = [f"Frase numero {number}." for number in range(10)]
    await session.replay(1, " ".join(sentences))
    await asyncio.wait_for(blocked.wait(), 1)
    await drain()
    # One being sent, two ready, at most one being generated for the bounded queue.
    assert 2 <= tts.stream.call_count <= 4
    assert not [m for m in sent if m["type"] == "audio"]
    release.set()
    await session.reply
    assert [m["text"] for m in sent if m["type"] == "audio"] == sentences
    assert sent[-1]["type"] == "complete"


async def test_cancel_discards_prepared_audio_and_closes_inflight_generation(setup):
    session, _, _, tts, sent = setup
    started, closed = asyncio.Event(), asyncio.Event()
    blocked = asyncio.Event()

    async def synthesize(text, **kwargs):
        if text == "Seconda.":
            try:
                started.set()
                await asyncio.Event().wait()
            finally:
                closed.set()
        yield {"audio": text, "sampleRate": 24000, "elapsedMs": 1}

    async def send(message):
        if message["type"] == "audio" and message["generation"] == 1:
            blocked.set()
            await asyncio.Event().wait()
        sent.append(message)

    tts.stream.side_effect, session.send = synthesize, send
    await session.replay(1, "Prima. Seconda. Terza.")
    await asyncio.wait_for(started.wait(), 1)
    await asyncio.wait_for(blocked.wait(), 1)
    previous = session.reply
    await session.replay(2, "Nuova.")
    with pytest.raises(asyncio.CancelledError):
        await previous
    await session.reply
    assert closed.is_set()
    assert [m["text"] for m in sent if m["type"] == "audio"] == ["Nuova."]
    assert [call.kwargs["text"] for call in tts.stream.call_args_list] == [
        "Prima.", "Seconda.", "Nuova.",
    ]


async def test_synthesis_failure_is_reported_without_waiting_for_codex_to_finish(setup):
    session, codex, _, tts, sent = setup

    async def fail(**kwargs):
        raise RuntimeError("Sintesi fallita")
        yield

    tts.stream.side_effect = fail
    await session.begin(1)
    await session.submit(1, text="Spiega")
    await codex.started.wait()
    codex.delta("turn-1", "Prima frase. ")
    await asyncio.wait_for(session.reply, 1)
    assert not session.turn.done.is_set()
    assert sent[-1]["type"] == "error"
    assert sent[-1]["message"] == "Sintesi fallita"
    assert not [m for m in sent if m["type"] == "complete"]


async def test_preview_uses_the_same_sentence_pipeline(setup):
    session, codex, _, tts, sent = setup
    await session.preview(1)
    await session.reply
    assert codex.calls == []
    assert [call.kwargs["text"] for call in tts.stream.call_args_list] == [
        "Ciao, sono Ugo.", "Dimmi pure a cosa stai pensando.", "Ti ascolto.",
    ]
    assert [m["sentence"] for m in sent if m["type"] == "audio"] == [1, 2, 3]
    assert sent[-1]["type"] == "complete"
    assert all(not call.kwargs["replay"] for call in tts.stream.call_args_list)


async def test_first_spoken_sentence_resets_after_each_reply_and_skips_silent_commands(setup):
    session, _, _, tts, sent = setup

    async def synthesize(first, **kwargs):
        yield {"audio": "pcm", "sampleRate": 24000, "elapsedMs": 1,
               "steps": 8 if first else 10}

    tts.stream.side_effect = synthesize
    for generation in (1, 2):
        await session.replay(generation, "[[close]]\nPrima. Seconda.")
        await session.reply
    assert [call.kwargs["first"] for call in tts.stream.call_args_list] == [
        True, False, True, False,
    ]
    assert [m["steps"] for m in sent if m["type"] == "audio"] == [8, 10, 8, 10]


async def test_model_selection_is_forwarded_without_replacing_the_thread(setup):
    session, codex, _, _, _ = setup
    session.engine.models.append(
        {"model": "sol", "supportedReasoningEfforts": [{"reasoningEffort": "high"}]}
    )
    session.configure("sol", "high")
    await session.begin(1)
    await session.submit(1, text="Ciao")
    await codex.started.wait()
    args = next(p for m, p in codex.calls if m == "turn/start")
    assert args["model"] == "sol" and args["effort"] == "high"
    assert args["input"][0]["text"] == with_regia("Ciao")
    assert "baseInstructions" not in args
    codex.complete("turn-1")
    await session.reply


@pytest.mark.parametrize("model,sounds", [("omnivoice", True), ("qwen-1.7b", False)])
async def test_vocal_sounds_reach_the_regia_only_with_the_accurate_voice(
    setup, tmp_path, model, sounds
):
    session, codex, _, _, _ = setup
    (tmp_path / "voice-settings.json").write_text(f'{{"model": "{model}", "vocal_tags": true}}')
    await session.begin(1)
    await session.submit(1, text="Ciao")
    await codex.started.wait()
    args = next(p for m, p in codex.calls if m == "turn/start")
    assert args["input"][0]["text"] == with_regia("Ciao", sounds=sounds)
    codex.complete("turn-1")
    await session.reply


@pytest.mark.parametrize("source", ["text", "audio"])
async def test_regia_reaches_codex_but_not_the_user_event(setup, source):
    session, codex, stt, _, sent = setup
    stt.call.return_value = {"text": "Dove parte il server?", "elapsedMs": 5}
    await session.begin(1)
    await session.submit(1, **{source: "Dove parte il server?" if source == "text" else "pcm"})
    await codex.started.wait()
    args = next(p for m, p in codex.calls if m == "turn/start")
    assert args["input"][0]["text"] == BLOCK + "\n\nDove parte il server?"
    assert BLOCK.startswith("<ugo>\n") and BLOCK.endswith("\n</ugo>")
    assert '```tabella id=' in args["input"][0]["text"]
    assert [m["text"] for m in sent if m["type"] == "user"] == ["Dove parte il server?"]
    codex.complete("turn-1")
    await session.reply


@pytest.mark.parametrize("source", ["text", "audio"])
async def test_attachments_reach_codex_as_paths_and_images(setup, source):
    session, codex, stt, _, sent = setup
    stt.call.return_value = {"text": "Cosa vedi?", "elapsedMs": 5}
    files = [
        {"path": "/up/1/foto.jpg", "name": "foto.jpg", "kind": "image"},
        {"path": "/up/2/verbale.pdf", "name": "verbale.pdf", "kind": "file"},
    ]
    await session.begin(1)
    await session.submit(1, files=files, **{source: "Cosa vedi?" if source == "text" else "pcm"})
    await codex.started.wait()
    args = next(p for m, p in codex.calls if m == "turn/start")
    assert args["input"] == [
        {
            "type": "text",
            "text": BLOCK
            + "\n\nCosa vedi?\n\n<allegati>\n- /up/1/foto.jpg\n- /up/2/verbale.pdf\n</allegati>",
            "text_elements": [],
        },
        {"type": "localImage", "path": "/up/1/foto.jpg"},
    ]
    [user] = [m for m in sent if m["type"] == "user"]
    assert user["text"] == "Cosa vedi?"
    assert user["files"] == [
        {"path": "/up/1/foto.jpg", "name": "foto.jpg"},
        {"path": "/up/2/verbale.pdf", "name": "verbale.pdf"},
    ]
    codex.complete("turn-1")
    await session.reply


async def test_commands_reach_the_screen_but_not_the_voice(setup):
    session, codex, _, tts, sent = setup
    await session.begin(1)
    await session.submit(1, text="Dove parte il server?")
    await codex.started.wait()
    deltas = [
        "[[open src/ser",
        "ver.ts]] [[focus 10-24]] L'avvio è qui: [[mark 12 load",
        "Config()]] prima legge la *configurazione*. ",
        "[[close]]\n",
        "Vuole che la cambi?",
    ]
    for delta in deltas:
        codex.delta("turn-1", delta)
    codex.complete("turn-1")
    await session.reply
    assert [m["text"] for m in sent if m["type"] == "delta"] == deltas
    assert [call.kwargs["text"] for call in tts.stream.call_args_list] == [
        "L'avvio è qui:",
        "prima legge la configurazione.",
        "Vuole che la cambi?",
    ]
    assert [(m["type"], m["text"]) for m in sent if m["type"] in {"audio", "cues"}] == [
        ("audio", "[[open src/server.ts]] [[focus 10-24]] L'avvio è qui:"),
        ("audio", "[[mark 12 loadConfig()]] prima legge la *configurazione*."),
        ("cues", "[[close]]"),
        ("audio", "Vuole che la cambi?"),
    ]
    assert next(m for m in sent if m["type"] == "cues") == {
        "type": "cues",
        "text": "[[close]]",
        "sentence": 3,
        "generation": 1,
    }


async def test_approval_requires_an_actual_pending_request(setup):
    session, codex, _, _, sent = setup
    await session.begin(1)
    await session.submit(1, text="Comando")
    await codex.started.wait()
    await drain()
    event = {
        "id": 7,
        "method": "item/commandExecution/requestApproval",
        "params": {
            "threadId": "thread",
            "turnId": "turn-1",
            "itemId": "command-1",
        },
    }
    codex.events.put_nowait(event)
    await drain()
    shown = next(m for m in sent if m["type"] == "request")["request"]
    session.answer(shown["id"], decision="decline")
    await drain()
    assert codex.calls[-1] == ("answer", {"id": 7, "result": {"decision": "decline"}})
    with pytest.raises(ValueError):
        session.answer(shown["id"], decision="accept")


async def test_a_request_the_engine_withdraws_leaves_the_screen_and_cannot_be_answered(setup):
    # Claude withdraws a permission (control_cancel_request): the SDK cancels the waiting task.
    session, codex, _, _, sent = setup
    await session.begin(1)
    await session.submit(1, text="Cerca su PyPI")
    await codex.started.wait()
    asking = asyncio.create_task(session.ask(session.turn, Request("approval", details="{}")))
    await drain()
    shown = next(m for m in sent if m["type"] == "request")["request"]
    asking.cancel()
    with pytest.raises(ValueError):
        session.answer(shown["id"], decision="accept")
    await drain()
    assert asking.cancelled()
    assert session.requests == {}
    assert [m["id"] for m in sent if m["type"] == "request_withdrawn"] == [shown["id"]]
    codex.complete("turn-1")
    await session.reply


async def test_a_new_message_right_after_a_withdrawn_request_does_not_break(setup):
    session, codex, _, _, sent = setup
    await session.begin(1)
    await session.submit(1, text="Cerca su PyPI")
    await codex.started.wait()
    asking = asyncio.create_task(session.ask(session.turn, Request("approval", details="{}")))
    await drain()
    asking.cancel()
    await session.begin(2)
    await drain()
    assert asking.cancelled()
    assert session.requests == {}


async def test_late_approval_after_interrupt_cannot_be_accepted(setup):
    session, codex, _, _, sent = setup
    await session.begin(1)
    await session.submit(1, text="Comando")
    await codex.started.wait()
    await session.begin(2)
    codex.events.put_nowait(
        {
            "id": 8,
            "method": "item/commandExecution/requestApproval",
            "params": {"threadId": "thread", "turnId": "turn-1"},
        }
    )
    await drain()
    assert not session.requests
    assert not [m for m in sent if m["type"] == "request"]
    assert any(m == "answer" and p["id"] == 8 and "error" in p for m, p in codex.calls)


async def test_file_approval_includes_the_actual_diff(setup):
    session, codex, _, _, sent = setup
    await session.begin(1)
    await session.submit(1, text="Modifica")
    await codex.started.wait()
    changes = [{"path": "/tmp/example.txt", "diff": "+ciao", "kind": {"type": "add"}}]
    codex.events.put_nowait(
        {
            "method": "item/started",
            "params": {
                "threadId": "thread",
                "turnId": "turn-1",
                "item": {"id": "patch", "type": "fileChange", "changes": changes},
            },
        }
    )
    codex.events.put_nowait(
        {
            "id": 8,
            "method": "item/fileChange/requestApproval",
            "params": {
                "threadId": "thread",
                "turnId": "turn-1",
                "itemId": "patch",
                "reason": None,
            },
        }
    )
    await drain()
    request = next(m for m in sent if m["type"] == "request")["request"]
    assert request["kind"] == "approval"
    assert '"diff": "+ciao"' in request["details"]


async def test_permissions_are_forwarded_and_scoped_to_one_turn(setup):
    session, codex, _, _, sent = setup
    await session.begin(1)
    await session.submit(1, text="Permessi")
    await codex.started.wait()
    permissions = {"network": {"enabled": True}}
    codex.events.put_nowait(
        {
            "id": 9,
            "method": "item/permissions/requestApproval",
            "params": {
                "threadId": "thread",
                "turnId": "turn-1",
                "itemId": "permission",
                "permissions": permissions,
            },
        }
    )
    await drain()
    shown = next(m for m in sent if m["type"] == "request")["request"]
    session.answer(shown["id"], decision="accept")
    await drain()
    assert codex.calls[-1][1]["result"] == {"permissions": permissions, "scope": "turn"}


async def test_completion_racing_interrupt_is_not_an_error(setup):
    session, codex, _, _, sent = setup
    original_call = codex.call

    async def call(method, params):
        if method == "turn/interrupt":
            codex.complete(params["turnId"])
            raise CodexError("no active turn to interrupt")
        return await original_call(method, params)

    codex.call = call
    await session.begin(1)
    await session.submit(1, text="Prima")
    await codex.started.wait()
    await session.begin(2)
    await session.submit(2, text="Dopo")
    await drain()
    assert not [m for m in sent if m["type"] == "error"]
    assert len([c for c in codex.calls if c[0] == "turn/start"]) == 2
    codex.complete("turn-2")
    await session.reply


def stored_thread(thread_id, cwd, project_id=None):
    return {
        "id": thread_id,
        "name": "La chat scelta",
        "preview": "",
        "cwd": str(cwd),
        "projectId": project_id,
        "updatedAt": 100,
        "status": {"type": "idle"},
    }


async def test_resume_uses_original_cwd_and_keeps_history_atomic(setup, tmp_path):
    session, codex, _, _, sent = setup
    thread = stored_thread("chosen", tmp_path, "project")
    session.engine.catalog = AsyncMock()
    session.engine.catalog.thread.return_value = thread
    session.engine.catalog.history.return_value = {
        "items": [{"id": "old", "type": "agentMessage", "text": "Contesto"}],
        "nextCursor": "older",
    }
    codex.open_thread = AsyncMock(return_value={"thread": thread})
    await session.resume("chosen")
    assert session.cwd == str(tmp_path)
    assert (session.thread_id, session.project_id) == ("chosen", "project")
    contexts = [m for m in sent if m["type"] == "context"]
    assert len(contexts) == 1
    assert contexts[0]["items"][0]["text"] == "Contesto"
    assert contexts[0]["nextCursor"] == "older"
    assert not [m for m in sent if m["type"] in {"thread", "history"}]


async def test_failed_resume_preserves_previous_context(setup, tmp_path):
    session, codex, _, _, sent = setup
    session.thread_id, session.project_id = "previous", "previous-project"
    session.engine.catalog = AsyncMock()
    session.engine.catalog.thread.return_value = stored_thread("chosen", tmp_path)
    session.engine.catalog.history.return_value = {"items": [], "nextCursor": None}
    codex.open_thread = AsyncMock(side_effect=CodexError("Resume failed"))
    with pytest.raises(CodexError, match="Resume failed"):
        await session.resume("chosen")
    assert (session.thread_id, session.project_id, session.cwd) == (
        "previous",
        "previous-project",
        "/tmp",
    )
    assert not [m for m in sent if m["type"] == "context"]


async def test_resume_held_by_another_codex_app_says_where(setup, tmp_path):
    session, codex, _, _, _ = setup
    session.engine.catalog = AsyncMock()
    session.engine.catalog.thread.return_value = stored_thread("chosen", tmp_path)
    session.engine.catalog.history.return_value = {"items": [], "nextCursor": None}
    codex.open_thread = AsyncMock(
        side_effect=CodexRpcError("thread chosen already has an active writer")
    )
    with pytest.raises(ValueError, match="aperta in un'altra app"):
        await session.resume("chosen")


async def test_missing_directory_is_not_replaced_by_default_workspace(setup, tmp_path):
    session, codex, _, _, _ = setup
    session.engine.catalog = AsyncMock()
    session.engine.catalog.thread.return_value = stored_thread("chosen", tmp_path / "missing")
    codex.open_thread = AsyncMock()
    with pytest.raises(ValueError, match="non esiste"):
        await session.resume("chosen")
    codex.open_thread.assert_not_called()


async def test_switch_waits_for_terminal_and_discards_old_delta(setup, tmp_path):
    session, codex, _, _, sent = setup
    await session.begin(1)
    await session.submit(1, text="Prima")
    await codex.started.wait()
    session.engine.catalog = AsyncMock()
    session.engine.catalog.project.return_value = {"roots": [{"path": str(tmp_path)}]}
    switch = asyncio.create_task(session.new_thread(2, "project", str(tmp_path)))
    await codex.interrupted.wait()
    assert not switch.done()
    assert session.thread_id == "thread"
    codex.delta("turn-1", "Non deve apparire.")
    codex.complete("turn-1")
    await switch
    assert session.thread_id is None
    assert session.cwd == str(tmp_path)
    assert not [m for m in sent if m["type"] in {"delta", "audio"}]
    assert sent[-1]["type"] == "context" and sent[-1]["items"] == []


async def test_uncertain_interrupt_prevents_context_change(setup):
    session, codex, _, _, sent = setup
    await session.begin(1)
    await session.submit(1, text="Prima")
    await codex.started.wait()
    original = codex.call

    async def fail_interrupt(method, params):
        if method == "turn/interrupt":
            raise CodexError("Disconnected")
        return await original(method, params)

    codex.call = fail_interrupt
    with pytest.raises(ValueError, match="Interruzione non confermata"):
        await session.new_thread(2)
    assert session.thread_id == "thread"
    assert not [m for m in sent if m["type"] == "context"]


async def test_switch_waits_for_pending_thread_creation(setup, tmp_path):
    session, codex, _, _, sent = setup
    entered, release = asyncio.Event(), asyncio.Event()

    async def create(*args, **kwargs):
        entered.set()
        await release.wait()
        return {"thread": {"id": "created"}}

    codex.open_thread = create
    await session.begin(1)
    await session.submit(1, text="Prima")
    await entered.wait()
    switch = asyncio.create_task(session.new_thread(2, cwd=str(tmp_path)))
    await drain()
    assert not switch.done()
    release.set()
    await switch
    assert session.thread_id is None and session.cwd == str(tmp_path)
    assert not [c for c in codex.calls if c[0] == "turn/start"]
    assert sent[-1]["type"] == "context" and sent[-1]["id"] is None


async def test_new_chat_passes_project_and_selected_root_to_codex(setup, tmp_path):
    session, codex, _, _, _ = setup
    session.engine.catalog = AsyncMock()
    session.engine.catalog.project.return_value = {
        "roots": [{"path": "/tmp"}, {"path": str(tmp_path)}]
    }
    codex.open_thread = AsyncMock(return_value={"thread": {"id": "thread"}})
    await session.new_thread(1, "project", str(tmp_path))
    await session.begin(2)
    await session.submit(2, text="Ciao")
    await codex.started.wait()
    codex.open_thread.assert_awaited_once_with("terra", str(tmp_path), project_id="project")
    codex.complete("turn-1")
    await session.reply


async def test_new_chat_rejects_a_root_outside_the_selected_project(setup):
    session, _, _, _, sent = setup
    session.thread_id = "previous"
    session.engine.catalog = AsyncMock()
    session.engine.catalog.project.return_value = {"roots": []}
    with pytest.raises(ValueError, match="cartella del progetto"):
        await session.new_thread(1, "project", "/tmp")
    assert session.thread_id == "previous"
    assert not [m for m in sent if m["type"] == "context"]


async def test_restore_empty_chat_in_unassigned_workspace(setup, tmp_path):
    session, _, _, _, sent = setup
    await session.new_thread(0, cwd=str(tmp_path))
    assert session.cwd == str(tmp_path)
    assert sent[-1]["projectId"] is None


async def test_rejected_start_allows_explicit_new_conversation(setup):
    from ugo.engines.codex.client import CodexRpcError

    session, codex, _, _, sent = setup
    codex.call = AsyncMock(side_effect=CodexRpcError("Invalid model configuration"))
    await session.begin(1)
    await session.submit(1, text="Prima")
    await session.reply
    assert session.turn.done.is_set()
    await session.new_thread(2)
    assert session.thread_id is None
    assert sent[-1]["type"] == "context"
    assert not [m for m in sent if m["type"] == "error" and "Interruzione" in m["message"]]


async def test_uncertain_start_still_prevents_switching(setup):
    session, codex, _, _, sent = setup
    codex.call = AsyncMock(side_effect=TimeoutError("Start outcome unknown"))
    await session.begin(1)
    await session.submit(1, text="Prima")
    await session.reply
    assert not session.turn.done.is_set()
    with pytest.raises(ValueError, match="Interruzione non confermata"):
        await session.new_thread(2)
    assert session.thread_id == "thread"
    assert not [m for m in sent if m["type"] == "context"]


async def test_replay_speaks_an_answer_again_without_codex(setup):
    session, codex, _, tts, sent = setup
    text = "[[open src/server.ts]] [[focus 10-24]] L'avvio è qui. [[close]]\nVuole che la cambi?"
    await session.replay(1, text)
    await session.reply
    assert codex.calls == []
    assert [call.kwargs["text"] for call in tts.stream.call_args_list] == [
        "L'avvio è qui.",
        "Vuole che la cambi?",
    ]
    assert all(call.kwargs["replay"] for call in tts.stream.call_args_list)
    assert [(m["type"], m.get("text"), m.get("sentence"), m["generation"]) for m in sent][-4:] == [
        ("audio", "[[open src/server.ts]] [[focus 10-24]] L'avvio è qui.", 1, 1),
        ("cues", "[[close]]", 2, 1),
        ("audio", "Vuole che la cambi?", 3, 1),
        ("complete", None, None, 1),
    ]


async def test_replay_shares_the_voice_of_a_live_answer_and_stops_it(setup):
    session, codex, _, _, sent = setup
    spoken, speak = [], session._speak

    async def spy(generation, chunks, settings=None, **options):
        spoken.append(generation)
        await speak(generation, chunks, settings, **options)

    session._speak = spy
    await session.begin(1)
    await session.submit(1, text="Ciao")
    await codex.started.wait()
    codex.delta("turn-1", "Una risposta lunga. ")
    await drain()
    await session.replay(2, "Riletta.")
    await codex.interrupted.wait()   # like a new turn: the reply in progress stops
    codex.complete("turn-1")
    await session.reply
    assert spoken == [1, 2]
    replayed = [m["text"] for m in sent if m["type"] == "audio" and m["generation"] == 2]
    assert replayed == ["Riletta."]
    assert len([c for c in codex.calls if c[0] == "turn/start"]) == 1


async def test_turn_voice_is_captured_before_transcription_and_reused_for_all_sentences(setup):
    session, codex, _, tts, sent = setup
    settings = {"model": "omnivoice", "profile": "lia", "speed": 0.9,
                "pitch": -1, "denoise": "off"}
    await session.begin(1)
    await session.submit(1, text="Ciao", voice=settings)
    settings["profile"] = "ugo"
    await codex.started.wait()
    codex.delta("turn-1", "Una frase. ")
    await drain()
    codex.delta("turn-1", "Un'altra frase. ")
    codex.complete("turn-1")
    await session.reply
    assert len(tts.stream.call_args_list) == 2
    assert all(call.kwargs["settings"]["profile"] == "lia"
               for call in tts.stream.call_args_list)
    assert sent[-1]["type"] == "complete"


async def test_models_learned_with_a_new_conversation_reach_the_browser(setup):
    session, codex, _, _, sent = setup
    learned = [{"model": "auto", "displayName": "Auto", "isDefault": True,
                "supportedReasoningEfforts": []}]
    create = session.engine.create

    async def create_and_learn(*args):
        session.engine.models = learned   # like an ACP engine that reads the session options
        return await create(*args)

    session.engine.create = create_and_learn
    await session.begin(1)
    await session.submit(1, text="Ciao")
    await drain()
    engine = [m for m in sent if m["type"] == "engine"]
    assert [(m["models"], m["model"]) for m in engine] == [(learned, "auto")]
    assert engine[0]["mode"] == session.selection_mode
    assert engine[0]["effort"] is None
    assert engine[0]["restoreManual"] is False
    assert session.model == "auto"
    codex.complete("turn-1")
    await session.reply
