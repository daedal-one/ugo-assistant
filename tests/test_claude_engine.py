"""The Claude adapter with a fake Agent SDK client: events like those observed live."""

import asyncio
from types import SimpleNamespace

import pytest
from claude_agent_sdk.types import ResultMessage, StreamEvent

from ugo.conversation.instructions import INSTRUCTIONS
from ugo.conversation.regia import with_regia
from ugo.engines.base import EngineError, Prompt, Reply
from ugo.engines.claude import catalog
from ugo.engines.claude.conversation import ClaudeConversation

TEAM = {"apiProvider": "firstParty", "subscriptionType": "Claude Team"}


def event(kind, **data):
    return StreamEvent(uuid="u", session_id="s", event={"type": kind, **data})


def result(error=False, reason="completed", text=None):
    return ResultMessage(
        subtype="error_during_execution" if error else "success", duration_ms=1, duration_api_ms=1,
        is_error=error, num_turns=1, session_id="s", result=text, terminal_reason=reason,
    )


class FakeClient:
    made = []
    queried = None   # clients that received a message, in order

    def __init__(self, options, account=TEAM):
        self.options, self.account = options, account
        self.queries, self.model = [], None
        self.stream = asyncio.Queue()
        self.interrupted = self.disconnected = False
        FakeClient.made.append(self)

    async def connect(self):
        pass

    async def get_server_info(self):
        return {"account": self.account}

    async def query(self, prompt):
        self.queries.append(prompt)
        FakeClient.queried.put_nowait(self)

    async def receive_response(self):
        while True:
            item = await self.stream.get()
            yield item
            if isinstance(item, ResultMessage):
                return

    async def interrupt(self):
        self.interrupted = True
        self.stream.put_nowait(result(error=True, reason="aborted_streaming"))

    async def set_model(self, model):
        self.model = model

    async def disconnect(self):
        self.disconnected = True


class Listener:
    def __init__(self, reply=None):
        self.seen, self.asked, self.reply = [], [], reply

    def text(self, message_id, delta):
        self.seen.append(("text", message_id, delta))

    def message_end(self, message_id):
        self.seen.append(("end", message_id))

    def activity(self, kind):
        self.seen.append(("activity", kind))

    def warn(self, message):
        self.seen.append(("warn", message))

    async def ask(self, request):
        self.asked.append(request)
        return self.reply


@pytest.fixture(autouse=True)
def clients():
    FakeClient.made.clear()
    FakeClient.queried = asyncio.Queue()
    yield FakeClient.made


async def until_queried(clients):
    return await FakeClient.queried.get()


async def test_reply_streams_text_tools_and_message_ends(clients):
    conversation = ClaudeConversation("s1", "/tmp/progetto", False, FakeClient)
    listener = Listener()
    prompt = Prompt("Ciao", model="sonnet", effort="low")
    turn = asyncio.create_task(conversation.prompt(prompt, listener))
    client = await until_queried(clients)
    for item in [
        event("message_start", message={"id": "m1"}),
        event("content_block_start", index=0, content_block={"type": "text"}),
        event("content_block_delta", index=0, delta={"type": "text_delta", "text": "Ciao. "}),
        StreamEvent(uuid="u", session_id="s", parent_tool_use_id="sub",
                    event={"type": "content_block_delta", "index": 0,
                           "delta": {"type": "text_delta", "text": "del sotto-agente"}}),
        event("content_block_delta", index=0, delta={"type": "text_delta", "text": "Come va?"}),
        event("content_block_stop", index=0),
        event("content_block_start", index=1, content_block={"type": "tool_use", "name": "Bash"}),
        result(),
    ]:
        client.stream.put_nowait(item)
    await turn
    assert listener.seen == [
        ("text", "m1:0", "Ciao. "), ("text", "m1:0", "Come va?"), ("end", "m1:0"),
        ("activity", "Bash"),
    ]
    assert client.queries == [with_regia("Ciao")]
    options = client.options
    assert options.session_id == "s1" and options.resume is None
    assert options.cwd == "/tmp/progetto" and options.model == "sonnet"
    assert options.extra_args == {"effort": "low"}
    assert options.setting_sources == ["user", "project", "local"]
    assert options.system_prompt["append"] == INSTRUCTIONS
    assert "ANTHROPIC_API_KEY" not in options.env


async def test_session_without_subscription_never_receives_the_message(clients):
    def connect(options):
        return FakeClient(options, account={"apiProvider": "firstParty"})

    conversation = ClaudeConversation("s1", "/tmp", True, connect)
    with pytest.raises(EngineError, match="abbonamento"):
        await conversation.prompt(Prompt("Ciao"), Listener())
    assert clients[-1].queries == [] and clients[-1].disconnected


async def test_failed_turn_is_an_engine_error_but_an_interruption_is_not(clients):
    conversation = ClaudeConversation("s1", "/tmp", True, FakeClient)
    turn = asyncio.create_task(conversation.prompt(Prompt("Ciao"), Listener()))
    (await until_queried(clients)).stream.put_nowait(result(error=True, reason=None, text="Limite"))
    with pytest.raises(EngineError, match="Limite"):
        await turn

    turn = asyncio.create_task(conversation.prompt(Prompt("Lungo"), Listener()))
    await until_queried(clients)
    await conversation.cancel()
    await turn
    assert clients[-1].interrupted


async def test_resumed_conversation_and_changes_of_model_and_effort(clients):
    conversation = ClaudeConversation("s1", "/tmp", True, FakeClient)
    for model, effort in [("sonnet", "low"), ("opus", "low"), ("opus", "high")]:
        prompt = Prompt("Ciao", model=model, effort=effort)
        turn = asyncio.create_task(conversation.prompt(prompt, Listener()))
        (await until_queried(clients)).stream.put_nowait(result())
        await turn
    # The model changes on the same client; the reasoning level reopens the same conversation.
    assert len(clients) == 2
    assert clients[0].model == "opus" and clients[0].disconnected
    assert clients[1].options.resume == "s1" and clients[1].options.extra_args == {"effort": "high"}


async def test_permissions_and_questions_go_through_the_request_card():
    conversation = ClaudeConversation("s1", "/tmp/progetto", True, FakeClient)
    context = SimpleNamespace(title=None, display_name="Bash", description="Elenca i file",
                              decision_reason=None)

    conversation.listener = Listener(Reply(decision="accept"))
    allowed = await conversation._ask("Bash", {"command": "ls"}, context)
    request = conversation.listener.asked[0]
    assert allowed.behavior == "allow"
    assert (request.kind, request.command, request.cwd, request.reason) == (
        "approval", "ls", "/tmp/progetto", "Elenca i file"
    )

    conversation.listener = Listener(Reply(decision="decline"))
    assert (await conversation._ask("Bash", {"command": "rm a"}, context)).behavior == "deny"

    question = {"question": "Rosso o blu?", "header": "Colore",
                "options": [{"label": "Rosso"}, {"label": "Blu"}], "multiSelect": False}
    conversation.listener = Listener(Reply(answers={"Rosso o blu?": "Blu"}))
    answered = await conversation._ask("AskUserQuestion", {"questions": [question]}, context)
    assert conversation.listener.asked[0].questions == [
        {"id": "Rosso o blu?", "question": "Rosso o blu?",
         "options": [{"label": "Rosso"}, {"label": "Blu"}]}
    ]
    assert answered.updated_input["answers"] == {"Rosso o blu?": "Blu"}

    conversation.listener = Listener(Reply(cancelled=True))
    stopped = await conversation._ask("Bash", {"command": "ls"}, context)
    assert stopped.behavior == "deny" and stopped.interrupt


def message(kind, content, uuid):
    return SimpleNamespace(type=kind, uuid=uuid, message={"content": content})


def test_history_hides_regia_attachments_tool_results_and_interruptions():
    text = with_regia("Guarda\n\n<allegati>\n- /tmp/a.png\n</allegati>")
    page = catalog.history([
        message("user", text, "1"),
        message("assistant", [{"type": "thinking"}, {"type": "text", "text": "Vedo."}], "2"),
        message("user", [{"type": "tool_result", "content": "ok"}], "3"),
        message("assistant", [{"type": "tool_use"}], "4"),
        message("user", [{"type": "text", "text": "[Request interrupted by user]"}], "5"),
    ], None)
    assert page["items"] == [
        {"id": "1", "type": "userMessage", "content": [{"type": "text", "text": "Guarda"}],
         "files": [{"path": "/tmp/a.png", "name": "a.png"}]},
        {"id": "2", "type": "agentMessage", "text": "Vedo."},
    ]
    info = SimpleNamespace(session_id="s", custom_title=None, summary=with_regia("Ciao"),
                           cwd="/tmp/p", last_modified=1_700_000_000_123)
    assert catalog.thread_summary(info)["name"] == "Ciao"
    assert catalog.thread_summary(info)["updatedAt"] == 1_700_000_000
