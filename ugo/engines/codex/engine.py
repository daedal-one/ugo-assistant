"""Codex behind the engine contract: the installed app-server, with the ChatGPT subscription."""

import asyncio
import contextlib
import json
import logging
from dataclasses import dataclass, field

from ...autoselect.capabilities import LOCAL
from ...autoselect.usage import Usage, codex_usage
from ...conversation.attachments import turn_input
from ..base import (
    Busy,
    Engine,
    EngineError,
    Listener,
    Prompt,
    Reply,
    Request,
    Status,
    UnknownOutcome,
)
from .catalog import Catalog, thread_summary
from .client import Codex, CodexError, CodexRpcError

logger = logging.getLogger(__name__)

# The Codex requests Ugo can show; the others are declined.
APPROVALS = {
    "item/commandExecution/requestApproval",
    "item/fileChange/requestApproval",
    "item/permissions/requestApproval",
}
QUESTIONS = "item/tool/requestUserInput"


@dataclass
class CodexTurn:
    thread_id: str
    listener: Listener
    turn_id: str | None = None
    settled: asyncio.Event = field(default_factory=asyncio.Event)   # turn/start response received
    start_error: str | None = None
    done: asyncio.Event = field(default_factory=asyncio.Event)
    error: str | None = None
    items: dict = field(default_factory=dict)


class CodexEngine(Engine):
    id = "codex"
    title = "Codex"

    def __init__(self, client=None):
        super().__init__()
        self.client = client or Codex()
        self.catalog = Catalog(self.client)
        self.turn: CodexTurn | None = None
        self.reader = None
        self.routing_capabilities = LOCAL | {"image.inspect"}

    async def start(self):
        try:
            await self.client.start()
            account = (await self.client.call("account/read", {}))["account"]
            if account is None:
                raise EngineError("Accedi prima a Codex con il tuo account ChatGPT (codex login).")
            if account["type"] != "chatgpt":
                raise EngineError(
                    "Codex è collegato con una chiave API: Ugo usa solo l'abbonamento ChatGPT "
                    "(codex login)."
                )
            catalog = await self.client.call("model/list", {"limit": 100})
            self.models = [m for m in catalog["data"] if not m["hidden"]]
            self.status = Status(True, None, "abbonamento ChatGPT")
            try:
                config = await asyncio.wait_for(self.client.call("config/read", {}), 2)
                if "config" in config and config["config"].get("web_search") != "disabled":
                    self.routing_capabilities |= {"web.search", "web.read"}
            except (EngineError, TimeoutError):
                pass
        except FileNotFoundError:
            self.unavailable("Codex non è installato.", logger)
        except EngineError as exc:
            self.unavailable(exc, logger)
        except Exception as exc:  # Startup: the reason stays visible, other engines keep running.
            logger.exception("%s non disponibile", self.title)
            self.status = Status(False, str(exc))
        self.listen()

    def listen(self):
        """Routes Codex events to the current turn; tests start it without start()."""
        if self.reader is None:
            self.reader = asyncio.create_task(self._events())

    async def refresh_usage(self):
        try:
            result = await self.client.call("account/rateLimits/read", {})
            self.usage = codex_usage(result)
        except (EngineError, TimeoutError):
            self.usage = Usage()

    async def close(self):
        if self.reader is not None:
            self.reader.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.reader
        await self.client.close()

    async def projects(self):
        return await self.catalog.projects()

    async def project(self, project_id):
        return await self.catalog.project(project_id)

    async def threads(self, *, project_id=None, search="", cursor=None):
        return await self.catalog.threads(project_id=project_id, search=search, cursor=cursor)

    async def thread(self, thread_id):
        return thread_summary(await self.catalog.thread(thread_id))

    async def history(self, thread_id, cursor=None):
        return await self.catalog.history(thread_id, cursor)

    async def open(self, thread_id):
        try:
            result = await self.client.open_thread(None, None, thread_id)
        except CodexRpcError as exc:
            # Codex lets only one process write a conversation: it is released when that
            # process exits.
            if "active writer" not in str(exc):
                raise
            raise Busy(
                "Questa conversazione è aperta in un'altra app di Codex: "
                "chiudi quell'app e riprova."
            ) from exc
        return thread_summary(result["thread"])

    async def create(self, cwd, project_id, model):
        result = await self.client.open_thread(model, cwd, project_id=project_id)
        return result["thread"]["id"]

    async def prompt(self, thread_id, prompt: Prompt, listener):
        turn = self.turn = CodexTurn(thread_id, listener)
        try:
            result = await self.client.call(
                "turn/start",
                {
                    "threadId": thread_id,
                    "input": turn_input(prompt.text, prompt.files, prompt.sounds),
                    "model": prompt.model,
                    "effort": prompt.effort,
                },
            )
        except Exception as exc:
            turn.start_error = str(exc)
            # Rejected before starting: the turn does not exist and must not be closed.
            if isinstance(exc, CodexRpcError) and turn.turn_id is None:
                turn.done.set()
                raise EngineError(str(exc)) from exc
            raise UnknownOutcome(str(exc)) from exc
        finally:
            turn.settled.set()
        turn.turn_id = result["turn"]["id"]
        await turn.done.wait()
        if turn.error:
            raise EngineError(turn.error)

    async def cancel(self, thread_id):
        turn = self.turn
        if turn is None or turn.thread_id != thread_id:
            return
        # The turn/start response may arrive after the user has already interrupted.
        await turn.settled.wait()
        if turn.done.is_set():
            return
        if turn.start_error:
            raise EngineError(turn.start_error)
        try:
            await self.client.call(
                "turn/interrupt", {"threadId": turn.thread_id, "turnId": turn.turn_id}
            )
        except CodexError as exc:
            # Completion can race the interruption: the final event is still needed.
            if "no active turn to interrupt" not in str(exc):
                raise EngineError(str(exc)) from exc
        await asyncio.wait_for(turn.done.wait(), 15)

    async def _events(self):
        while True:
            event = await self.client.events.get()
            kind, params = event["method"], event.get("params", {})
            turn = self.turn
            if kind == "account/rateLimits/updated":
                self.usage = codex_usage(params)
                continue
            if "id" in event:
                self._request(turn, event)
                continue
            if kind == "connection/error":
                self.status = Status(False, params["message"], self.status.account)
                if turn is not None and not turn.done.is_set():
                    turn.error = params["message"]
                    turn.done.set()
                continue
            if turn is None or params.get("threadId") != turn.thread_id:
                continue
            event_turn_id = params.get("turnId")
            if kind in {"turn/started", "turn/completed"}:
                event_turn_id = params["turn"]["id"]
            if kind == "turn/started" and turn.turn_id is None:
                turn.turn_id = event_turn_id
            if event_turn_id != turn.turn_id:
                continue
            if kind == "turn/completed":
                error = params["turn"].get("error")
                if error:
                    turn.error = error["message"]
                turn.done.set()
            elif kind == "item/agentMessage/delta":
                turn.listener.text(params["itemId"], params["delta"])
            elif kind == "item/started":
                item = params["item"]
                turn.items[item["id"]] = item
                if item["type"] != "agentMessage":
                    turn.listener.activity(item["type"])
            elif kind == "item/completed":
                turn.listener.message_end(params["item"]["id"])

    def _request(self, turn, event):
        kind, params = event["method"], event.get("params", {})
        if (
            turn is None
            or turn.done.is_set()
            or params.get("threadId") != turn.thread_id
            or params.get("turnId") != turn.turn_id
        ):
            self._error(event["id"], -32000, "Il turno è stato interrotto.")
            return
        if kind not in APPROVALS and kind != QUESTIONS:
            self._error(event["id"], -32601, f"Richiesta non supportata da Ugo: {kind}")
            turn.listener.warn(f"Codex richiede una funzione non supportata: {kind}")
            return
        asyncio.create_task(self._ask(turn, event))

    async def _ask(self, turn, event):
        item = turn.items.get(event["params"].get("itemId"))
        reply = await turn.listener.ask(request(event, item))
        if reply.cancelled:
            self._error(event["id"], -32000, "L'utente ha interrotto il turno.")
            return
        self.client.send({"id": event["id"], "result": result(event, reply)})

    def _error(self, request_id, code, message):
        self.client.send({"id": request_id, "error": {"code": code, "message": message}})


def request(event, item):
    kind, params = event["method"], event["params"]
    if kind == QUESTIONS:
        return Request("questions", questions=params.get("questions", []))
    item = item or {}
    details = [
        json.dumps(item["changes"], indent=2, ensure_ascii=False) if item.get("changes") else "",
        json.dumps(params["permissions"], indent=2, ensure_ascii=False)
        if params.get("permissions")
        else "",
    ]
    return Request(
        "approval",
        command=params.get("command") or item.get("command"),
        cwd=params.get("cwd"),
        reason=params.get("reason"),
        details="\n".join(d for d in details if d) or None,
    )


def result(event, reply: Reply):
    kind, params = event["method"], event["params"]
    if kind == QUESTIONS:
        return {"answers": {key: {"answers": [value]} for key, value in reply.answers.items()}}
    if kind == "item/permissions/requestApproval":
        return {
            "permissions": params["permissions"] if reply.decision == "accept" else {},
            "scope": "turn",
        }
    return {"decision": reply.decision}
