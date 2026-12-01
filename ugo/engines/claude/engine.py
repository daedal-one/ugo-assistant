"""Claude behind the engine contract: the installed Claude Code, with the Claude subscription."""

import asyncio
import json
import logging
import shutil
import uuid
from pathlib import Path

from claude_agent_sdk import ClaudeSDKClient, get_session_info, get_session_messages, list_sessions

from ...autoselect.capabilities import LOCAL
from ...autoselect.usage import claude_usage
from .. import folders
from ..base import Engine, EngineError, Status
from . import catalog
from .conversation import ClaudeConversation, options
from .subscription import account_problem, drop_billing, status_problem

logger = logging.getLogger(__name__)


def model(entry):
    return {
        "model": entry["value"],
        "displayName": entry.get("displayName") or entry["value"],
        "description": entry.get("description"),
        "isDefault": entry["value"] == "default",
        "supportedReasoningEfforts": [
            {"reasoningEffort": level} for level in entry.get("supportedEffortLevels") or []
        ],
    }


class ClaudeEngine(Engine):
    id = "claude"
    title = "Claude"

    def __init__(self, connect=ClaudeSDKClient):
        super().__init__()
        self.connect = connect
        self.conversation: ClaudeConversation | None = None
        self.routing_capabilities = LOCAL | {"image.inspect", "document.read"}
        self.usage_windows = {}

    def observe_usage(self, info):
        # A model-specific quota cannot rank the harness's unknown/default alias.
        if info.rate_limit_type not in {None, "five_hour", "seven_day"}:
            return
        self.usage_windows[info.rate_limit_type] = claude_usage(info)
        windows = [w.current() for w in self.usage_windows.values()]
        self.usage = min(windows, key=lambda w: (
            w.state != "exhausted", w.remaining if w.remaining is not None else 1,
        ))

    async def start(self):
        try:
            if shutil.which("claude") is None:
                raise EngineError("Claude Code non è installato.")
            if removed := drop_billing():
                logger.info("Claude userà l'abbonamento: tolte da Ugo %s", ", ".join(removed))
            process = await asyncio.create_subprocess_exec(
                "claude", "auth", "status", "--json",
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
            )
            out, _ = await asyncio.wait_for(process.communicate(), 30)
            if problem := status_problem(json.loads(out or b"{}")):
                raise EngineError(problem)
            # Connection only: `claude` reports models and account without opening a conversation.
            client = self.connect(options(None, str(Path.home()), False, None, None, None))
            await client.connect()
            try:
                info = await client.get_server_info() or {}
            finally:
                await client.disconnect()
            if problem := account_problem(info.get("account")):
                raise EngineError(problem)
            self.models = [model(m) for m in info.get("models", [])]
            names = {t if isinstance(t, str) else t.get("name") for t in info.get("tools", [])}
            if "WebSearch" in names:
                self.routing_capabilities.add("web.search")
            if "WebFetch" in names:
                self.routing_capabilities.add("web.read")
            self.status = Status(True, None, f"abbonamento {info['account']['subscriptionType']}")
        except EngineError as exc:
            self.unavailable(exc, logger)
        except Exception as exc:  # Startup: the reason stays visible, other engines keep running.
            logger.exception("%s non disponibile", self.title)
            self.status = Status(False, str(exc))

    async def close(self):
        if self.conversation is not None:
            await self.conversation.close()

    async def projects(self):
        return catalog.projects(await asyncio.to_thread(list_sessions))

    async def project(self, project_id):
        return folders.project(project_id)

    async def threads(self, *, project_id=None, search="", cursor=None):
        sessions = await asyncio.to_thread(list_sessions, project_id)
        if project_id:
            sessions = [s for s in sessions if s.cwd == project_id]
        return catalog.page(sessions, search, cursor)

    async def thread(self, thread_id):
        info = await asyncio.to_thread(get_session_info, thread_id)
        if info is None:
            raise EngineError("Questa conversazione di Claude non esiste più.")
        return catalog.thread_summary(info)

    async def history(self, thread_id, cursor=None):
        messages = await asyncio.to_thread(get_session_messages, thread_id)
        return catalog.history(messages, cursor)

    # Only one conversation open at a time, like Ugo's session.

    async def _switch(self, conversation):
        if self.conversation is not None:
            await self.conversation.close()
        self.conversation = conversation

    async def open(self, thread_id):
        summary = await self.thread(thread_id)
        await self._switch(ClaudeConversation(
            thread_id, summary["cwd"], True, self.connect, self.observe_usage,
        ))
        return summary

    async def create(self, cwd, project_id, model):
        thread_id = str(uuid.uuid4())
        await self._switch(ClaudeConversation(
            thread_id, cwd, False, self.connect, self.observe_usage,
        ))
        return thread_id

    def _current(self, thread_id):
        if self.conversation is None or self.conversation.id != thread_id:
            raise EngineError("Questa conversazione di Claude non è aperta.")
        return self.conversation

    async def prompt(self, thread_id, prompt, listener):
        await self._current(thread_id).prompt(prompt, listener)

    async def cancel(self, thread_id):
        await self._current(thread_id).cancel()
