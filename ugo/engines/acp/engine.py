"""An agent that speaks the Agent Client Protocol behind the engine contract.

Ugo starts the installed binary as a child process (stdio, NDJSON) and introduces itself as "ugo":
the binary uses its own login and settings. Concrete agents (Copilot) choose command,
name and environment.
"""

import asyncio
import contextlib
import json
import logging
import os
import shutil
from dataclasses import dataclass, field
from datetime import datetime

import acp
from acp.schema import (
    AgentMessageChunk,
    AllowedOutcome,
    ConfigOptionUpdate,
    DeniedOutcome,
    Implementation,
    RequestPermissionResponse,
    ToolCallStart,
    UserMessageChunk,
)

from ...autoselect.effort import choose_effort
from ...conversation.attachments import message
from .. import folders
from ..base import Engine, EngineError, Prompt, Request, Status
from ..images import images

logger = logging.getLogger(__name__)

DEFAULT_MODEL = {
    "model": "default",
    "displayName": "Predefinito",
    "isDefault": True,
    "supportedReasoningEfforts": [],
}


def choices(option):
    """The entries of a choice option, even when the agent groups them."""
    if option is None:
        return []
    return [v for item in option.options for v in getattr(item, "options", None) or [item]]


def models_of(options):
    """Models in the browser's shape: from the "model" option, with the "thought_level" levels."""
    model = options.get("model")
    levels = choices(options.get("thought_level"))
    efforts = [{"reasoningEffort": v.value, "description": v.name} for v in levels]
    if model is None:
        return [{**DEFAULT_MODEL, "supportedReasoningEfforts": efforts}]
    seen = {}
    for v in choices(model):
        seen.setdefault(v.value, v)   # Copilot Free declares "auto" twice
    return [{
        "model": value, "displayName": v.name, "description": v.description,
        "isDefault": value == model.current_value, "supportedReasoningEfforts": efforts,
    } for value, v in seen.items()]


@dataclass
class AcpTurn:
    session_id: str
    listener: object
    block: str | None = None   # the agent message being written
    count: int = 0
    cancelled: bool = False
    finished: asyncio.Event = field(default_factory=asyncio.Event)

    def text(self, message_id, text):
        block = message_id or self.block or f"{self.session_id}:{self.count}"
        if block != self.block:
            self.end()
            self.block = block
        self.listener.text(block, text)

    def end(self):
        if self.block is not None:
            self.listener.message_end(self.block)
            self.block = None
            self.count += 1


class Replay:
    """The history the agent sends back when a conversation is loaded."""

    def __init__(self, session_id):
        self.session_id, self.items = session_id, []

    def add(self, kind, text):
        last = self.items[-1] if self.items else None
        if last is not None and last[0] == kind:
            last[1] += text
        else:
            self.items.append([kind, text])

    def history(self):
        return [
            folders.user_item(f"{self.session_id}:{i}", text) if kind == "user"
            else folders.agent_item(f"{self.session_id}:{i}", text)
            for i, (kind, text) in enumerate(self.items)
        ]


class UgoClient:
    """The ACP client side: updates and permissions go to the current turn or history replay."""

    def __init__(self, engine):
        self.engine = engine

    async def session_update(self, session_id, update, **kwargs):
        engine = self.engine
        if isinstance(update, ConfigOptionUpdate):
            if session_id == engine.loaded:
                engine._configuration(update.config_options)
            return
        replay, turn = engine.replay, engine.turn
        text = getattr(getattr(update, "content", None), "text", None)
        if replay is not None and replay.session_id == session_id:
            if isinstance(update, UserMessageChunk) and text:
                replay.add("user", text)
            elif isinstance(update, AgentMessageChunk) and text:
                replay.add("agent", text)
            return
        if turn is None or turn.session_id != session_id or turn.finished.is_set():
            return
        if isinstance(update, AgentMessageChunk) and text:
            turn.text(update.message_id, text)
        elif isinstance(update, ToolCallStart):
            turn.end()
            turn.listener.activity(update.kind or "tool")

    async def request_permission(self, session_id, tool_call, options, **kwargs):
        turn = self.engine.turn
        if turn is None or turn.session_id != session_id or turn.finished.is_set():
            return RequestPermissionResponse(outcome=DeniedOutcome(outcome="cancelled"))
        data = tool_call.raw_input
        command = data.get("command") if isinstance(data, dict) else None
        reply = await turn.listener.ask(Request(
            "approval",
            command=command,
            reason=tool_call.title,
            details=None if command or tool_call.raw_input is None
            else json.dumps(tool_call.raw_input, indent=2, ensure_ascii=False),
        ))
        wanted = {
            "accept": ("allow_once", "allow_always"),
            "decline": ("reject_once", "reject_always"),
        }
        for kind in wanted.get(reply.decision, ()) if not reply.cancelled else ():
            option = next((o for o in options if o.kind == kind), None)
            if option is not None:
                return RequestPermissionResponse(
                    outcome=AllowedOutcome(option_id=option.option_id, outcome="selected")
                )
        return RequestPermissionResponse(outcome=DeniedOutcome(outcome="cancelled"))


class AcpEngine(Engine):
    command: tuple[str, ...] = ()
    account = ""

    def __init__(self):
        super().__init__()
        self.stack = contextlib.AsyncExitStack()
        self.conn = None
        self.capabilities = None
        self.turn: AcpTurn | None = None
        self.replay: Replay | None = None
        self.loaded = None   # the conversation loaded in the agent
        self.known = {}      # id -> summary, from the lists already read
        self.history_items = []
        self.config_options = []

    def environment(self):
        """The process environment: Ugo's, minus whatever the concrete agent excludes."""
        return dict(os.environ)

    async def start(self):
        try:
            if shutil.which(self.command[0]) is None:
                raise EngineError(f"{self.title} non è installato.")
            self.conn, _ = await self.stack.enter_async_context(acp.spawn_agent_process(
                UgoClient(self), *self.command, env=self.environment(),
                transport_kwargs={"limit": 4 * 1024 * 1024},
            ))
            init = await asyncio.wait_for(self.conn.initialize(
                protocol_version=acp.PROTOCOL_VERSION,
                client_info=Implementation(name="ugo", title="Ugo", version="0.1.0"),
            ), 60)
            self.capabilities = init.agent_capabilities
            prompt_caps = self.capabilities.prompt_capabilities
            if prompt_caps and prompt_caps.image:
                self.routing_capabilities.add("image.inspect")
            self.models = [DEFAULT_MODEL]
            self.status = Status(True, None, self.account)
        except EngineError as exc:
            self.unavailable(exc, logger)
        except Exception as exc:  # Startup: the reason stays visible, other engines keep running.
            logger.exception("%s non disponibile", self.title)
            self.status = Status(False, str(exc))

    async def close(self):
        await self.stack.aclose()

    async def _call(self, request):
        try:
            return await request
        except Exception as exc:  # Protocol boundary: the rejection becomes readable.
            raise EngineError(f"{self.title}: {exc}") from exc

    def _summary(self, info):
        summary = {
            "id": info.session_id,
            "name": folders.name(info.title),
            "cwd": info.cwd,
            "projectId": info.cwd,
            "updatedAt": int(datetime.fromisoformat(info.updated_at).timestamp())
            if info.updated_at else 0,
            "status": {"type": "idle"},
        }
        self.known[info.session_id] = summary
        return summary

    def _lists(self):
        caps = self.capabilities and self.capabilities.session_capabilities
        return caps is not None and caps.list is not None

    async def threads(self, *, project_id=None, search="", cursor=None):
        if not self._lists():
            return {"data": [], "nextCursor": None}
        page = await self._call(self.conn.list_sessions(cwd=project_id, cursor=cursor))
        found = [self._summary(info) for info in page.sessions]
        if search:
            found = [t for t in found if search.casefold() in t["name"].casefold()]
        return {"data": found, "nextCursor": page.next_cursor}

    async def projects(self):
        cwds, cursor = {}, None
        while self._lists():
            page = await self.threads(cursor=cursor)
            for thread in page["data"]:
                cwds.setdefault(thread["cwd"], folders.project(thread["cwd"]))
            cursor = page["nextCursor"]
            if cursor is None:
                break
        return list(cwds.values())

    async def project(self, project_id):
        return folders.project(project_id)

    async def thread(self, thread_id):
        cursor = None
        while thread_id not in self.known and self._lists():
            cursor = (await self.threads(cursor=cursor))["nextCursor"]
            if cursor is None:
                break
        if thread_id not in self.known:
            raise EngineError(f"Questa conversazione di {self.title} non esiste più.")
        return self.known[thread_id]

    async def history(self, thread_id, cursor=None):
        """Loading the conversation makes the agent resend all of its messages."""
        if cursor is None:
            await self._load(thread_id, collect=True)
        return folders.history_page(self.history_items, cursor)

    async def _load(self, thread_id, collect=False):
        summary = await self.thread(thread_id)
        if not (self.capabilities and self.capabilities.load_session):
            raise EngineError(f"{self.title} non sa riaprire le conversazioni.")
        self.replay = Replay(thread_id) if collect else None
        try:
            loaded = await self._call(self.conn.load_session(
                cwd=summary["cwd"], session_id=thread_id, mcp_servers=[]
            ))
            self._configuration(loaded.config_options or [] if loaded else [])
            if collect:
                self.history_items = self.replay.history()
        finally:
            self.replay = None
        self.loaded = thread_id
        return summary

    async def open(self, thread_id):
        if self.loaded == thread_id:
            return await self.thread(thread_id)
        return await self._load(thread_id)

    async def create(self, cwd, project_id, model):
        session = await self._call(self.conn.new_session(cwd=cwd, mcp_servers=[]))
        self.loaded = session.session_id
        self._configuration(session.config_options or [])
        return session.session_id

    def _option(self, category, aliases):
        return next((o for o in self.config_options if o.type == "select" and
                     (o.category == category or o.id in aliases)), None)

    def _configuration(self, options):
        self.config_options = list(options)
        model = self._option("model", {"model"})
        effort = self._option("thought_level", {"reasoning_effort", "reasoning-effort", "effort"})
        self.models = models_of({"model": model, "thought_level": effort})

    async def configure_prompt(self, thread_id, prompt):
        model = self._option("model", {"model"})
        if (model and prompt.model in {v.value for v in choices(model)}
                and prompt.model != model.current_value):
            result = await self._call(self.conn.set_config_option(
                session_id=thread_id, config_id=model.id, value=prompt.model,
            ))
            self._configuration(result.config_options)
        effort = self._option("thought_level", {"reasoning_effort", "reasoning-effort", "effort"})
        if effort:
            # A new ACP session may reveal its efforts only after creation. Never leave
            # an advertised high default in place just because discovery was late.
            chosen = prompt.effort or choose_effort(self.models[0])
            if chosen not in {v.value for v in choices(effort)}:
                raise EngineError("Questo livello di ragionamento non è disponibile in Copilot.")
            if chosen != effort.current_value:
                result = await self._call(self.conn.set_config_option(
                    session_id=thread_id, config_id=effort.id, value=chosen,
                ))
                self._configuration(result.config_options)

    async def prompt(self, thread_id, prompt: Prompt, listener):
        # Registered before any await: an immediate interruption finds it.
        turn = self.turn = AcpTurn(thread_id, listener)
        try:
            await self.configure_prompt(thread_id, prompt)
            if turn.cancelled:
                return
            blocks = [acp.text_block(message(prompt.text, prompt.files, prompt.sounds))]
            caps = self.capabilities.prompt_capabilities
            if caps is not None and caps.image:
                pictures = await asyncio.to_thread(images, prompt.files)
                blocks += [acp.image_block(data, kind) for kind, data in pictures]
            await self._call(self.conn.prompt(session_id=thread_id, prompt=blocks))
            turn.end()
        finally:
            turn.finished.set()

    async def cancel(self, thread_id):
        turn = self.turn
        if turn is None or turn.session_id != thread_id or turn.finished.is_set():
            return
        turn.cancelled = True
        await self._call(self.conn.cancel(session_id=thread_id))
        await asyncio.wait_for(turn.finished.wait(), 15)
