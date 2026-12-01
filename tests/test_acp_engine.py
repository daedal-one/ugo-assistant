"""The ACP adapter against a real ACP agent (tests/acp_agent.py), over the SDK's stdio."""

import asyncio
import sys
from pathlib import Path

import pytest

from ugo.engines.acp.engine import AcpEngine
from ugo.engines.base import Prompt, Reply

AGENT = Path(__file__).with_name("acp_agent.py")


class FakeAgentEngine(AcpEngine):
    id = "prova"
    title = "Agente di prova"
    command = (sys.executable, str(AGENT))
    account = "Abbonamento di prova"


class Listener:
    def __init__(self, reply=None):
        self.seen, self.asked, self.reply = [], [], reply
        self.writing = asyncio.Event()

    def text(self, message_id, delta):
        self.seen.append(("text", delta))
        self.writing.set()

    def message_end(self, message_id):
        self.seen.append(("end",))

    def activity(self, kind):
        self.seen.append(("activity", kind))

    def warn(self, message):
        self.seen.append(("warn", message))

    async def ask(self, request):
        self.asked.append(request)
        return self.reply


@pytest.fixture
async def engine():
    engine = FakeAgentEngine()
    await engine.start()
    yield engine
    await engine.close()


async def test_missing_binary_is_reported_not_raised():
    engine = FakeAgentEngine()
    engine.command = ("ugo-agente-che-non-esiste",)
    await engine.start()
    assert not engine.status.available
    assert "non è installato" in engine.status.reason


async def test_a_conversation_streams_and_closes_its_message(engine, tmp_path):
    assert engine.status.available and engine.status.account == "Abbonamento di prova"
    thread_id = await engine.create(str(tmp_path), None, "default")
    listener = Listener()
    await engine.prompt(thread_id, Prompt("ciao"), listener)
    assert listener.seen == [("text", "Ciao. "), ("text", "Come va?"), ("end",)]


async def test_advertised_high_default_is_lowered_before_prompt(engine, tmp_path):
    thread = await engine.create(str(tmp_path), None, None)
    listener = Listener()
    await engine.prompt(thread, Prompt("configuration"), listener)
    assert ("text", "auto / low") in listener.seen


async def test_manual_model_and_effort_reach_the_acp_agent(engine, tmp_path):
    thread = await engine.create(str(tmp_path), None, None)
    listener = Listener()
    await engine.prompt(thread, Prompt("configuration", model="grande", effort="high"), listener)
    assert ("text", "grande / high") in listener.seen


async def test_permission_is_asked_and_the_answer_reaches_the_agent(engine, tmp_path):
    thread_id = await engine.create(str(tmp_path), None, None)
    for reply, outcome in [(Reply(decision="accept"), "si"), (Reply(decision="decline"), "no"),
                           (Reply(cancelled=True), "cancelled")]:
        listener = Listener(reply)
        await engine.prompt(thread_id, Prompt("permesso"), listener)
        assert listener.asked[0].command == "rm a.txt"
        assert listener.seen[0] == ("activity", "execute")
        assert ("text", f"Esito: {outcome}.") in listener.seen


async def test_cancel_stops_the_turn(engine, tmp_path):
    thread_id = await engine.create(str(tmp_path), None, None)
    listener = Listener()
    turn = asyncio.create_task(engine.prompt(thread_id, Prompt("lungo"), listener))
    await listener.writing.wait()
    await engine.cancel(thread_id)
    await asyncio.wait_for(turn, 5)
    assert listener.seen == [("text", "Comincio. "), ("end",)]


async def test_images_reach_the_agent(engine, tmp_path):
    picture = tmp_path / "a.png"
    picture.write_bytes(b"\x89PNG\r\n\x1a\n")
    thread_id = await engine.create(str(tmp_path), None, None)
    listener = Listener()
    files = [{"path": str(picture), "name": "a.png", "kind": "image"}]
    await engine.prompt(thread_id, Prompt("immagine", files), listener)
    assert ("text", "Immagini: 1.") in listener.seen


async def test_catalog_lists_folders_threads_and_history_without_regia(engine):
    assert {"id": "/tmp/progetto", "name": "progetto", "roots": [{"path": "/tmp/progetto"}]} in (
        await engine.projects()
    )
    threads = await engine.threads(project_id="/tmp/progetto", search="vecchia")
    assert [t["name"] for t in threads["data"]] == ["Vecchia domanda"]
    history = await engine.history("old")
    assert [(i["type"], i.get("text") or i["content"][0]["text"]) for i in history["items"]] == [
        ("userMessage", "Vecchia domanda"), ("agentMessage", "Vecchia risposta"),
    ]
    assert (await engine.open("old"))["cwd"] == "/tmp/progetto"



def offered(engine):
    return [(m["model"], m["displayName"], m["isDefault"],
             [e["reasoningEffort"] for e in m["supportedReasoningEfforts"]]) for m in engine.models]


async def test_models_come_from_the_session_options_without_creating_sessions(engine, tmp_path):
    # ACP options belong to a session: at startup Ugo does not open one just to read them.
    assert [m["model"] for m in engine.models] == ["default"]
    assert [t["id"] for t in (await engine.threads())["data"]] == ["old"]
    await engine.create(str(tmp_path), None, "default")
    levels = ["low", "medium", "high"]
    assert offered(engine) == [
        ("auto", "Auto", True, levels), ("grande", "Modello grande", False, levels),
    ]


async def test_the_chosen_model_and_effort_are_set_before_the_message(engine, tmp_path):
    thread_id = await engine.create(str(tmp_path), None, None)
    listener = Listener()
    await engine.prompt(thread_id, Prompt("modello", model="grande", effort="high"), listener)
    assert ("text", "Modello grande, ragionamento high.") in listener.seen
    assert [m["model"] for m in engine.models if m["isDefault"]] == ["grande"]

    # A model the agent does not list is not forced: the agent keeps its own.
    listener = Listener()
    await engine.prompt(thread_id, Prompt("modello", model="default", effort="low"), listener)
    assert ("text", "Modello grande, ragionamento low.") in listener.seen


async def test_options_follow_the_agent_updates_and_a_reopened_conversation(engine, tmp_path):
    thread_id = await engine.create(str(tmp_path), None, None)
    await engine.prompt(thread_id, Prompt("cambia"), Listener())
    assert [m["model"] for m in engine.models] == ["auto", "grande", "nuovo"]
    await engine.open("old")
    assert [m["model"] for m in engine.models] == ["auto", "grande"]
