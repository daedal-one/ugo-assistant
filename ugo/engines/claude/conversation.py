"""A Claude conversation opened by Ugo: an Agent SDK client on the installed `claude`."""

import asyncio
import json
import shutil

from claude_agent_sdk import (
    ClaudeAgentOptions,
    ClaudeSDKClient,
    PermissionResultAllow,
    PermissionResultDeny,
)
from claude_agent_sdk.types import RateLimitEvent, ResultMessage, StreamEvent

from ...conversation.attachments import message
from ...conversation.instructions import INSTRUCTIONS
from ..base import EngineError, Prompt, Request
from ..images import images
from .subscription import account_problem

INTERRUPTED = {"aborted_streaming", "aborted_tools"}
STOPPED = PermissionResultDeny(message="L'utente ha interrotto il turno.", interrupt=True)


def options(session_id, cwd, existing, model, effort, can_use_tool):
    """The user's `claude` with its own settings; the subscription, never the API key."""
    return ClaudeAgentOptions(
        cli_path=shutil.which("claude"),
        cwd=cwd,
        model=None if model in {None, "default"} else model,
        include_partial_messages=True,
        setting_sources=["user", "project", "local"],
        system_prompt={"type": "preset", "preset": "claude_code", "append": INSTRUCTIONS},
        extra_args={"effort": effort} if effort else {},
        can_use_tool=can_use_tool,
        **({"resume": session_id} if existing else {"session_id": session_id}),
    )


def content(prompt: Prompt):
    text = message(prompt.text, prompt.files, prompt.sounds)
    pictures = images(prompt.files)
    if not pictures:
        return text
    return [{"type": "text", "text": text}] + [
        {"type": "image", "source": {"type": "base64", "media_type": kind, "data": data}}
        for kind, data in pictures
    ]


def user_message(body):
    """Text goes as is; with images the full user message is needed."""
    if isinstance(body, str):
        return body

    async def stream():
        yield {"type": "user", "message": {"role": "user", "content": body},
               "parent_tool_use_id": None}

    return stream()


class ClaudeConversation:
    def __init__(self, session_id, cwd, existing, connect=ClaudeSDKClient, on_usage=None):
        self.id, self.cwd, self.existing = session_id, cwd, existing
        self.connect = connect
        self.client = None
        self.key = None   # (model, reasoning) of the open client
        self.listener = None
        self.finished = None
        self.interrupted = False
        self.on_usage = on_usage

    async def _client(self, model, effort):
        if self.client is not None and self.key == (model, effort):
            return self.client
        if self.client is not None and self.key[1] == effort:
            await self.client.set_model(None if model == "default" else model)
            self.key = (model, effort)
            return self.client
        # Reasoning is chosen when `claude` starts: reopen the same conversation.
        await self.close()
        client = self.connect(options(self.id, self.cwd, self.existing, model, effort, self._ask))
        await client.connect()
        problem = account_problem(((await client.get_server_info()) or {}).get("account"))
        if problem:
            await client.disconnect()
            raise EngineError(problem)
        self.client, self.key = client, (model, effort)
        return client

    async def prompt(self, prompt: Prompt, listener):
        # Registered before any await: an immediate interruption finds it.
        self.listener, self.finished, self.interrupted = listener, asyncio.Event(), False
        try:
            client = await self._client(prompt.model, prompt.effort)
            if self.interrupted:
                return
            await client.query(user_message(await asyncio.to_thread(content, prompt)))
            self.existing = True
            await self._receive(client, listener)
        finally:
            self.listener = None
            self.finished.set()

    async def _receive(self, client, listener):
        block = None   # the text block in progress: message id and index
        message_id = None
        async for item in client.receive_response():
            if isinstance(item, RateLimitEvent):
                if self.on_usage:
                    self.on_usage(item.rate_limit_info)
            elif isinstance(item, StreamEvent):
                if item.parent_tool_use_id is not None:
                    continue   # sub-agents work, only the main agent speaks
                event = item.event
                kind = event.get("type")
                if kind == "message_start":
                    message_id = event["message"]["id"]
                elif kind == "content_block_start":
                    started = event["content_block"]
                    if started["type"] == "text":
                        block = f"{message_id}:{event['index']}"
                    elif started["type"] in {"tool_use", "server_tool_use"}:
                        listener.activity(started.get("name", "tool"))
                elif kind == "content_block_delta" and event["delta"]["type"] == "text_delta":
                    listener.text(block, event["delta"]["text"])
                elif kind == "content_block_stop" and block == f"{message_id}:{event['index']}":
                    listener.message_end(block)
                    block = None
            elif isinstance(item, ResultMessage):
                if item.is_error and item.terminal_reason not in INTERRUPTED:
                    raise EngineError(
                        item.result
                        or "; ".join(item.errors or [])
                        or "Claude non ha completato il turno."
                    )

    async def cancel(self):
        if self.finished is None or self.finished.is_set():
            return
        self.interrupted = True
        if self.client is not None:
            await self.client.interrupt()
        await asyncio.wait_for(self.finished.wait(), 15)

    async def _ask(self, name, data, context):
        """Claude's permissions and questions go through Ugo's card."""
        listener = self.listener
        if listener is None:
            return PermissionResultDeny(message="Il turno è stato interrotto.", interrupt=True)
        if name == "AskUserQuestion":
            questions = [
                {"id": q["question"], "question": q["question"],
                 "options": [{"label": o["label"]} for o in q.get("options", [])]}
                for q in data.get("questions", [])
            ]
            reply = await listener.ask(
                Request("questions", questions=questions)
            )
            if reply.cancelled:
                return STOPPED
            return PermissionResultAllow(updated_input={**data, "answers": reply.answers})
        command = data.get("command")
        reply = await listener.ask(Request(
            "approval",
            command=command,
            cwd=self.cwd,
            reason=context.decision_reason or context.title or context.description,
            details=None if command else json.dumps(data, indent=2, ensure_ascii=False),
        ))
        if reply.cancelled:
            return STOPPED
        if reply.decision == "accept":
            return PermissionResultAllow()
        return PermissionResultDeny(message="L'utente ha rifiutato.")

    async def close(self):
        if self.client is not None:
            client, self.client, self.key = self.client, None, None
            await client.disconnect()
