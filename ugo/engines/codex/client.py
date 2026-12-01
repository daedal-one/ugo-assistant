"""The installed Codex app-server owns authentication and conversation history."""

import asyncio
import contextlib
import json
import logging
import os
from pathlib import Path

from ...conversation.instructions import INSTRUCTIONS
from ..base import EngineError

logger = logging.getLogger(__name__)


class CodexError(EngineError):
    pass


class CodexRpcError(CodexError):
    """The server explicitly rejected a request; the transport itself is still available."""


class Codex:
    def __init__(self):
        self.process = None
        self.reader = None
        self.serial = 0
        self.pending = {}
        self.events = asyncio.Queue()

    async def start(self):
        # Projects and history are always those of the user's Codex in ~/.codex, whatever
        # terminal launches Ugo: an inherited CODEX_HOME would show a different Codex.
        home = str(Path.home() / ".codex")
        self.process = await asyncio.create_subprocess_exec(
            "codex",
            "app-server",
            env={**os.environ, "CODEX_HOME": home},
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            limit=4 * 1024 * 1024,
        )
        self.reader = asyncio.create_task(self._read())
        await self.call(
            "initialize",
            {
                "clientInfo": {"name": "ugo", "version": "0.1.0"},
                "capabilities": {"experimentalApi": True},
            },
        )
        self.send({"method": "initialized", "params": {}})

    def send(self, message):
        if self.process is None or self.process.returncode is not None:
            raise CodexError("La connessione a Codex è terminata. Riavvia Ugo.")
        self.process.stdin.write((json.dumps(message) + "\n").encode())

    async def call(self, method, params):
        self.serial += 1
        request_id = self.serial
        future = asyncio.get_running_loop().create_future()
        self.pending[request_id] = future
        try:
            self.send({"id": request_id, "method": method, "params": params})
            return await asyncio.wait_for(future, 30)
        finally:
            self.pending.pop(request_id, None)

    async def _read(self):
        try:
            while line := await self.process.stdout.readline():
                message = json.loads(line)
                if "method" in message:
                    self.events.put_nowait(message)
                elif message.get("id") in self.pending:
                    future = self.pending[message["id"]]
                    if future.done():
                        continue
                    if "error" in message:
                        future.set_exception(CodexRpcError(message["error"]["message"]))
                    else:
                        future.set_result(message["result"])
        except (OSError, ValueError) as exc:
            logger.exception("Codex protocol failed")
            self.events.put_nowait({"method": "connection/error", "params": {"message": str(exc)}})
        finally:
            error = CodexError("Codex si è disconnesso. Riavvia la conversazione.")
            for future in self.pending.values():
                if not future.done():
                    future.set_exception(error)
            self.events.put_nowait(
                {
                    "method": "connection/error",
                    "params": {
                        "message": str(error),
                    },
                }
            )

    async def open_thread(self, model, cwd, thread_id=None, project_id=None):
        if thread_id:
            # Preserve the existing thread's directory, instructions and configuration.
            return await self.call(
                "thread/resume",
                {
                    "threadId": thread_id,
                    "excludeTurns": True,
                },
            )
        params = {
            "model": model,
            "cwd": cwd,
            "developerInstructions": INSTRUCTIONS,
            "projectId": project_id,
        }
        return await self.call("thread/start", params)

    async def close(self):
        if self.process is not None and self.process.returncode is None:
            self.process.terminate()
            try:
                await asyncio.wait_for(self.process.wait(), 3)
            except TimeoutError:
                self.process.kill()
                await self.process.wait()
        if self.reader is not None:
            self.reader.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.reader
