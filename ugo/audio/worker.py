import asyncio
import contextlib
import json
import sys


class AudioError(RuntimeError):
    pass


class AudioWorker:
    def __init__(self, kind):
        self.kind = kind
        self.process = None
        self.reader = None
        self.serial = 0
        self.pending = {}
        self.streams = {}
        self.ready = None

    async def start(self):
        self.ready = asyncio.get_running_loop().create_future()
        self.process = await asyncio.create_subprocess_exec(
            sys.executable,
            "-m",
            "ugo.audio.process",
            self.kind,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            limit=16 * 1024 * 1024,
        )
        self.reader = asyncio.create_task(self._read())
        await asyncio.wait_for(asyncio.shield(self.ready), 600)

    def _send(self, message):
        if self.process is None or self.process.returncode is not None:
            raise AudioError(f"Il motore {self.kind} non è disponibile. Riavvia Ugo.")
        self.process.stdin.write((json.dumps(message) + "\n").encode())

    async def call(self, **params):
        self.serial += 1
        request_id = self.serial
        future = asyncio.get_running_loop().create_future()
        self.pending[request_id] = future
        try:
            self._send({"id": request_id, **params})
            return await asyncio.wait_for(future, 60)
        except (asyncio.CancelledError, TimeoutError):
            self._send({"method": "cancel", "id": request_id})
            raise
        finally:
            self.pending.pop(request_id, None)

    async def stream(self, **params):
        self.serial += 1
        request_id = self.serial
        queue = asyncio.Queue()
        self.streams[request_id] = queue
        completed = False
        try:
            self._send({"id": request_id, **params})
            while True:
                message = await asyncio.wait_for(queue.get(), 600)
                if "error" in message:
                    raise AudioError(message["error"])
                if message.get("done"):
                    completed = True
                    return
                yield message
        finally:
            self.streams.pop(request_id, None)
            if not completed:
                self._send({"method": "cancel", "id": request_id})

    async def _read(self):
        try:
            while line := await self.process.stdout.readline():
                message = json.loads(line)
                if not self.ready.done():
                    if message.get("ready"):
                        self.ready.set_result(True)
                    elif "error" in message:
                        self.ready.set_exception(AudioError(message["error"]))
                queue = self.streams.get(message.get("id"))
                if queue is not None:
                    queue.put_nowait(message)
                future = self.pending.get(message.get("id"))
                if future is not None and not future.done():
                    if "error" in message:
                        future.set_exception(AudioError(message["error"]))
                    else:
                        future.set_result(message)
        finally:
            error = AudioError(f"Il motore {self.kind} si è fermato. Riavvia Ugo.")
            for queue in self.streams.values():
                queue.put_nowait({"error": str(error)})
            for future in [self.ready, *self.pending.values()]:
                if not future.done():
                    future.set_exception(error)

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
