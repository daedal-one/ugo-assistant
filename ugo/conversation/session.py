"""A browser session chooses a harness for a new task and preserves native continuity."""

import asyncio
import contextlib
import logging
from dataclasses import asdict, dataclass, field
from pathlib import Path

from ..autoselect.effort import choose_effort, default_model
from ..avatars import selected_voice
from ..engines.base import Busy, Engine, EngineError, Prompt, Reply, Request, UnknownOutcome
from ..voice.settings import VoiceSettings, load_settings
from .attachments import entry
from .speech import Sentences, spoken

logger = logging.getLogger(__name__)


@dataclass
class Turn:
    generation: int
    thread_id: str
    task: asyncio.Task | None = None
    sent: asyncio.Event = field(default_factory=asyncio.Event)   # the engine has the turn
    done: asyncio.Event = field(default_factory=asyncio.Event)
    messages: asyncio.Queue = field(default_factory=asyncio.Queue)
    stop: asyncio.Task | None = None
    error: str | None = None
    voice: dict | None = None


class TurnListener:
    def __init__(self, session, turn):
        self.session, self.turn = session, turn

    def text(self, message_id, delta):
        self.turn.messages.put_nowait(("delta", message_id, delta))

    def message_end(self, message_id):
        self.turn.messages.put_nowait(("end", message_id))

    def activity(self, kind):
        self.turn.messages.put_nowait(("activity", kind))

    def warn(self, message):
        asyncio.create_task(self.session.emit("error", message=message))

    async def ask(self, request):
        return await self.session.ask(self.turn, request)


class Session:
    def __init__(self, engine: Engine, stt, tts, send, cwd, engines=None):
        self.engine, self.stt, self.tts, self.send = engine, stt, tts, send
        self.workspace = self.cwd = cwd
        model = default_model(engine)
        self.model = model["model"] if model else None
        self.effort = choose_effort(model or {})
        self.engines = engines
        self.selection_mode = "auto" if engines is not None else "manual"
        self.selection_revision = 0
        self.selection = None
        self.thread_id = None
        self.project_id = None
        self.project_choices = None
        self.thread_start = None
        self.generation = 0
        self.submitted = -1
        self.reply = None
        self.turn = None
        self.requests = {}
        self.serial = 0
        self.closed = False
        self.announced = engine.models   # the models the browser knows (socket.use sends them)

    async def emit(self, kind, generation=None, **data):
        if not self.closed and (generation is None or generation == self.generation):
            await self.send({"type": kind, **data, "generation": generation})

    async def _models_changed(self):
        """ACP engines learn models from an open session; only then does the browser get them."""
        if self.engine.models != self.announced:
            model = next((m for m in self.engine.models if m["model"] == self.model), None)
            if model is None:
                model = default_model(self.engine)
                self.model = model["model"] if model else None
                self.effort = choose_effort(model or {})
            elif self.effort not in {
                e["reasoningEffort"] for e in model["supportedReasoningEfforts"]
            }:
                self.effort = choose_effort(model)
            await self.describe_engine()

    def configure(self, model, effort):
        selected = next((m for m in self.engine.models if m["model"] == model), None)
        if selected is None:
            raise ValueError(
                f"Questo modello non è disponibile nel tuo account {self.engine.title}."
            )
        levels = {e["reasoningEffort"] for e in selected["supportedReasoningEfforts"]}
        if levels and effort not in levels:
            raise ValueError("Questo livello di ragionamento non è disponibile per il modello.")
        self.model, self.effort = model, effort if levels else None
        self.selection_revision += 1
        self.selection_mode = "manual"
        self.selection = None

    def configure_selection(self, mode):
        if mode not in {"auto", "manual"}:
            raise ValueError("Scelta non valida.")
        self.selection_mode, self.selection = mode, None
        self.selection_revision += 1
        if mode == "auto":
            model = default_model(self.engine)
            self.model = model["model"] if model else None
            self.effort = choose_effort(model or {})

    async def describe_engine(self, generation=None, *, restore_manual=False):
        self.announced = self.engine.models
        await self.emit(
            "engine", generation, engine=self.engine.id, models=self.engine.models,
            model=self.model, effort=self.effort, account=self.engine.status.account,
            mode=self.selection_mode, selection=self.selection,
            restoreManual=restore_manual,
        )

    async def _autoselect(self, generation, text, files):
        if self.selection_mode != "auto" or self.engines is None:
            return
        revision = self.selection_revision
        scope = {"allowed_engines": set(self.project_choices)} if self.project_choices else {}
        engine, decision = await self.engines.autoselect.choose(
            text, files, self.cwd, self.engine,
            pinned=self.thread_id is not None or self.thread_start is not None,
            **scope,
        )
        if generation != self.generation or revision != self.selection_revision:
            return
        if engine is not self.engine:
            self.engine = engine
            # Native project ids do not transfer. The requested working folder does.
            self.project_id = None if engine.id == "codex" else self.cwd
            if self.project_choices:
                self.project_id = self.project_choices[engine.id]
        self.selection = decision
        self.model, self.effort = decision["model"], decision["effort"]
        await self.describe_engine(generation)

    async def use_engine(self, generation, engine):
        """Another engine: the current turn is closed and a new conversation starts."""
        await self.begin(generation)
        await self._settle()
        self.engine = engine
        model = default_model(engine)
        self.model = model["model"] if model else None
        self.effort = choose_effort(model or {})
        self.selection = None
        self.thread_id = self.thread_start = self.turn = self.project_id = None
        self.project_choices = None
        self.cwd = self.workspace

    async def resume(self, thread_id):
        await self._settle()
        stored = await self.engine.thread(thread_id)
        if stored["status"]["type"] == "active":
            raise ValueError(f"Questa conversazione sta ancora lavorando in {self.engine.title}.")
        if not await asyncio.to_thread(Path(stored["cwd"]).is_dir):
            raise ValueError(f"La cartella di questa conversazione non esiste più: {stored['cwd']}")
        page = await self.engine.history(thread_id)
        try:
            thread = await self.engine.open(thread_id)
        except Busy as exc:
            raise ValueError(str(exc)) from exc
        self.thread_id, self.cwd, self.project_id = thread["id"], thread["cwd"], thread["projectId"]
        self.thread_start = self.turn = None
        self.selection = None
        await self.emit("context", self.generation, **thread, **page)
        self.project_choices = None
        await self._models_changed()

    async def _settle(self):
        if self.reply is not None:
            with contextlib.suppress(asyncio.CancelledError):
                await self.reply
        if self.turn is not None:
            if self.turn.stop is not None:
                await asyncio.shield(self.turn.stop)
            if not self.turn.done.is_set():
                raise ValueError(self.turn.error or self._closing())
        if self.thread_start is not None:
            thread_id = await asyncio.shield(self.thread_start)
            if self.thread_id is None:
                self.thread_id = thread_id
                await self.emit(
                    "thread", id=self.thread_id, cwd=self.cwd, projectId=self.project_id
                )

    def _closing(self):
        return f"{self.engine.title} sta ancora chiudendo il turno precedente."

    async def begin(self, generation):
        if generation <= self.generation:
            return
        self.generation = generation
        if self.reply is not None:
            self.reply.cancel()
        if self.turn is not None and not self.turn.done.is_set() and self.turn.stop is None:
            self.turn.stop = asyncio.create_task(self._stop(self.turn))
        for _, waiting in self.requests.values():
            if not waiting.done():  # a request the engine just withdrew is already resolved
                waiting.set_result(Reply(cancelled=True))
        self.requests.clear()
        await self.emit("requests_cleared")

    async def _stop(self, turn):
        try:
            # The engine registers the turn on receipt: only from then can it be interrupted.
            await turn.sent.wait()
            await self.engine.cancel(turn.thread_id)
            await asyncio.wait_for(turn.done.wait(), 15)
        except Exception as exc:  # Engine boundary: expose an uncertain stop; never auto-resubmit.
            logger.exception("Could not confirm the interruption")
            turn.error = f"Interruzione non confermata da {self.engine.title}: {exc}. Riapri Ugo."
            await self.emit("error", message=turn.error)

    async def ask(self, turn, request: Request):
        """An engine request waits for the user; a turn already interrupted rejects it at once."""
        if self.closed or turn is not self.turn or turn.generation != self.generation:
            return Reply(cancelled=True)
        self.serial += 1
        serial, waiting = self.serial, asyncio.get_running_loop().create_future()
        self.requests[serial] = (request, waiting)
        shown = {k: v for k, v in asdict(request).items() if v is not None}
        await self.emit("request", turn.generation, request={"id": serial, **shown})
        try:
            return await waiting
        except asyncio.CancelledError:
            # The engine withdrew the request (Claude's control_cancel_request): the card goes away.
            if self.requests.get(serial, (None, None))[1] is waiting:
                self.requests.pop(serial)
                await self.emit("request_withdrawn", id=serial)
            raise

    def answer(self, request_id, *, decision=None, answers=None):
        pending = self.requests.get(request_id)
        if pending is None or pending[1].done():
            raise ValueError("Questa richiesta non è più in attesa.")
        request, waiting = pending
        if request.kind == "questions":
            if answers is None:
                raise ValueError(f"Manca la risposta alla domanda di {self.engine.title}.")
            reply = Reply(answers=answers)
        else:
            if decision not in {"accept", "decline"}:
                raise ValueError("Decisione non valida.")
            reply = Reply(decision=decision)
        self.requests.pop(request_id)
        waiting.set_result(reply)

    async def submit(self, generation, *, audio=None, text=None, files=(), voice=None):
        if generation != self.generation or generation <= self.submitted:
            return
        self.submitted = generation
        settings = dict(voice or selected_voice())
        self.reply = asyncio.create_task(self._reply(generation, audio, text, files, settings))

    async def _ensure_thread(self):
        if self.thread_id is None:
            if self.thread_start is None:
                self.thread_start = asyncio.create_task(
                    self.engine.create(self.cwd, self.project_id, self.model)
                )
            try:
                thread_id = await asyncio.shield(self.thread_start)
            except (EngineError, TimeoutError):
                self.thread_start = None
                raise
            self.thread_id = thread_id
            await self.emit("thread", id=self.thread_id, cwd=self.cwd, projectId=self.project_id)
            await self._models_changed()

    async def _run(self, turn, prompt):
        try:
            turn.sent.set()
            await self.engine.prompt(turn.thread_id, prompt, TurnListener(self, turn))
        except UnknownOutcome as exc:
            # The turn may have started: it stays open until an interruption closes it.
            turn.error = str(exc)
            turn.messages.put_nowait(None)
            return
        except Exception as exc:  # Engine boundary: the failure becomes the turn's error.
            logger.exception("Turn failed")
            turn.error = str(exc)
        turn.done.set()
        turn.messages.put_nowait(None)
        await self._models_changed()

    async def _reply(self, generation, audio, text, files, settings=None):
        try:
            if audio is not None:
                await self.emit("state", generation, state="transcribing")
                result = await self.stt.call(audio=audio)
                text = result["text"]
                await self.emit("timing", generation, name="stt", ms=result["elapsedMs"])
            if not text.strip():
                await self.emit("empty", generation)
                return
            if self.turn is not None:
                if self.turn.stop is not None:
                    await asyncio.shield(self.turn.stop)
                if not self.turn.done.is_set():
                    raise RuntimeError(self.turn.error or self._closing())
            await self._autoselect(generation, text, files)
            if generation != self.generation:
                return
            await self._ensure_thread()
            if generation != self.generation:
                return
            if self.selection_mode == "auto":
                # ACP reveals the real model/effort catalog only at session creation.
                model = default_model(self.engine)
                if model:
                    self.model = model["model"]
                    requested = (self.selection or {}).get("requestedEffort", "low")
                    self.effort = choose_effort(model, requested)
                    if self.selection:
                        self.selection.update(model=self.model, effort=self.effort)
                    await self.describe_engine(generation)
            elif not any(m["model"] == self.model for m in self.engine.models):
                # ACP's initial placeholder is replaced by its session's advertised model.
                model = default_model(self.engine)
                if model:
                    self.model, self.effort = model["model"], choose_effort(model)
                    await self.describe_engine(generation)
            # The regia allows sounds only if the selected avatar's voice can produce them.
            sounds = VoiceSettings.model_validate(selected_voice()).sounds()
            prompt = Prompt(text, list(files), self.model, self.effort, sounds)
            turn = Turn(generation, self.thread_id, voice=settings)
            self.turn = turn
            turn.task = asyncio.create_task(self._run(turn, prompt))
            await self.emit("user", generation, text=text, files=[entry(f["path"]) for f in files])
            await self.emit("state", generation, state="thinking")
            await self._respond(turn)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # Conversation boundary: errors are visible, never empty answers.
            logger.exception("Voice turn failed")
            await self.emit("error", generation, message=str(exc))

    async def _respond(self, turn):
        chunks = asyncio.Queue()
        reader = asyncio.create_task(self._queue_speech(turn, chunks))
        speaker = asyncio.create_task(self._speak(turn.generation, chunks, turn.voice))
        try:
            await asyncio.gather(reader, speaker)
            await self.emit("complete", turn.generation)
        finally:
            reader.cancel()
            speaker.cancel()
            await asyncio.gather(reader, speaker, return_exceptions=True)

    async def _queue_speech(self, turn, chunks):
        """Feed speech while the engine is still writing, including the tail of each message."""
        sentences = Sentences()
        item_id = None
        while (event := await turn.messages.get()) is not None:
            kind = event[0]
            if kind == "delta":
                _, message_id, delta = event
                if item_id != message_id:
                    for chunk in sentences.feed("", final=True):
                        chunks.put_nowait(chunk)
                    item_id = message_id
                await self.emit("delta", turn.generation, itemId=item_id, text=delta)
                for chunk in sentences.feed(delta):
                    chunks.put_nowait(chunk)
            elif kind == "end" and event[1] == item_id:
                for chunk in sentences.feed("", final=True):
                    chunks.put_nowait(chunk)
            elif kind == "activity":
                await self.emit("activity", turn.generation, activity=event[1])
        if turn.error:
            raise RuntimeError(turn.error)
        for chunk in sentences.feed("", final=True):
            chunks.put_nowait(chunk)
        chunks.put_nowait(None)

    async def _speak(self, generation, chunks, settings=None, *, replay=False):
        """Generate ahead of delivery; the browser schedules playback in sentence order."""
        ready = asyncio.Queue(maxsize=2)
        producer = asyncio.create_task(self._synthesize(chunks, ready, settings, replay=replay))
        sender = asyncio.create_task(self._send_speech(generation, ready))
        try:
            await asyncio.gather(producer, sender)
        finally:
            producer.cancel()
            sender.cancel()
            await asyncio.gather(producer, sender, return_exceptions=True)

    async def _synthesize(self, chunks, ready, settings=None, *, replay=False):
        settings = settings or load_settings().model_dump()
        sentence = 0
        first = True
        while (text := await chunks.get()) is not None:
            sentence += 1
            packets = []
            if speech := spoken(text):
                stream = self.tts.stream(text=speech, settings=settings, first=first, replay=replay)
                async with contextlib.aclosing(stream):
                    packets = [result async for result in stream]
                first = False
            # OmniVoice produces a complete sentence. Holding that sentence lets the
            # worker start the next one without waiting for the browser's socket.
            await ready.put((sentence, text, packets))
        await ready.put(None)

    async def _send_speech(self, generation, ready):
        while (item := await ready.get()) is not None:
            sentence, text, packets = item
            if not spoken(text):
                # Commands only: nothing to say, but the screen must run them in order.
                await self.emit("cues", generation, text=text, sentence=sentence)
                continue
            for index, result in enumerate(packets):
                await self.emit(
                    "audio",
                    generation,
                    audio=result["audio"],
                    sampleRate=result["sampleRate"],
                    text=text,
                    sentence=sentence,
                    sentenceEnd=index == len(packets) - 1,
                    elapsedMs=result["elapsedMs"],
                    **({"steps": result["steps"]} if "steps" in result else {}),
                )

    async def replay(self, generation, text, voice=None):
        """Replays a reply: no engine, the same voice and the same commands as the first time."""
        await self.begin(generation)
        if generation == self.generation:
            self.reply = asyncio.create_task(
                self._replay(generation, text, voice or selected_voice(), replay=True)
            )

    async def _replay(self, generation, text, voice=None, *, replay=False):
        chunks = asyncio.Queue()
        for chunk in Sentences().feed(text, final=True):
            chunks.put_nowait(chunk)
        chunks.put_nowait(None)
        try:
            await self._speak(generation, chunks, voice, replay=replay)
            await self.emit("complete", generation)
        except Exception as exc:  # Replay boundary: the failure is shown, the conversation stays.
            logger.exception("Replay failed")
            await self.emit("error", generation, message=str(exc))

    async def preview(self, generation, voice=None):
        await self.begin(generation)
        self.reply = asyncio.create_task(self._replay(
            generation, "Ciao, sono Ugo. Dimmi pure a cosa stai pensando. Ti ascolto.",
            voice or selected_voice(),
        ))

    async def new_thread(self, generation, project_id=None, cwd=None):
        await self.begin(generation)
        if project_id is not None:
            project = await self.engine.project(project_id)
            if cwd not in {root["path"] for root in project["roots"]}:
                raise ValueError("Scegli una cartella del progetto.")
        target = cwd or self.cwd
        if not await asyncio.to_thread(Path(target).is_dir):
            raise ValueError(f"La cartella non esiste più: {target}")
        await self._settle()
        if project_id is not None:
            self.project_id = project_id
        self.cwd = target
        self.thread_id = self.thread_start = self.turn = None
        self.selection = None
        await self.emit(
            "context",
            self.generation,
            id=None,
            name="Nuova conversazione",
            cwd=self.cwd,
            projectId=self.project_id,
            items=[],
            nextCursor=None,
        )
        self.project_choices = None

    async def close(self):
        self.closed = True
        await self.begin(self.generation + 1)
        if self.reply is not None:
            with contextlib.suppress(asyncio.CancelledError):
                await self.reply
        if self.turn is not None and self.turn.stop is not None:
            await self.turn.stop
