"""The browser socket: a single window, every message validated and passed to the session."""

import base64
import binascii
import contextlib
import logging
from typing import Literal

import numpy as np
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field, ValidationError

from ..conversation.session import Session
from ..engines.base import EngineError
from ..host import local_host
from ..runtime import runtime
from ..voice.settings import VoiceSettings, profile_path

logger = logging.getLogger(__name__)
router = APIRouter()


class Attachment(BaseModel):
    # One line of the <allegati> block: the path cannot contain a newline.
    path: str = Field(min_length=1, max_length=4096, pattern=r"^[^\r\n]+$")
    name: str = Field(max_length=255)
    kind: Literal["image", "file"]


class Message(BaseModel):
    type: Literal[
        "open",
        "select",
        "configure",
        "begin",
        "audio",
        "text",
        "new",
        "answer",
        "preview",
        "replay",
        "engine",
        "selection",
    ]
    generation: int = Field(default=0, ge=0)
    engine: str | None = Field(default=None, max_length=40)
    threadId: str | None = None
    projectId: str | None = None
    groupId: str | None = None
    cwd: str | None = None
    model: str | None = None
    effort: str = "low"
    mode: Literal["auto", "manual"] = "auto"
    audio: str | None = Field(default=None, max_length=5_120_000)
    text: str | None = Field(default=None, max_length=32_000)
    id: int | str | None = None
    decision: Literal["accept", "decline"] | None = None
    answers: dict[str, str] | None = None
    files: list[Attachment] = Field(default_factory=list, max_length=50)
    voice: VoiceSettings | None = None


def validate_audio(encoded):
    if not encoded:
        raise ValueError("La registrazione è vuota.")
    try:
        raw = base64.b64decode(encoded, validate=True)
    except binascii.Error as exc:
        raise ValueError("La registrazione non è valida.") from exc
    if len(raw) % 4 or not 1600 <= len(raw) <= 16_000 * 4 * 60:
        raise ValueError("Parla per almeno un istante e al massimo un minuto per messaggio.")
    samples = np.frombuffer(raw, dtype="<f4")
    if not np.isfinite(samples).all() or np.max(np.abs(samples)) > 1.01:
        raise ValueError("Il microfono ha prodotto audio non valido.")


@router.websocket("/ws")
async def socket(websocket: WebSocket):
    host = websocket.headers.get("host", "")
    if not local_host(host) or websocket.headers.get("origin") != f"http://{host}":
        await websocket.close(code=1008)
        return
    await websocket.accept()
    if not runtime.ready or runtime.session is not None:
        await websocket.send_json(
            {
                "type": "error",
                "message": "Ugo è già aperto in un'altra finestra."
                if runtime.session is not None
                else runtime.error or "I motori vocali si stanno avviando.",
            }
        )
        await websocket.close(code=1013)
        return
    runtime.session = session = Session(
        runtime.engines.available()[0],
        runtime.stt,
        runtime.tts,
        websocket.send_json,
        runtime.cwd,
        engines=runtime.engines,
    )

    async def use(engine_id, generation):
        if engine_id and engine_id != session.engine.id:
            await session.use_engine(generation, runtime.engines.get(engine_id))
        # Namespace changes must precede context/history events in the browser. Restore
        # saved manual preferences only after the native catalog is loaded below.
        await session.describe_engine()

    async def reopen(thread_id, generation):
        if thread_id:
            try:
                await session.resume(thread_id)
                return
            except (EngineError, TimeoutError, ValueError) as exc:
                message = f"Non riesco a riaprire la conversazione: {exc}"
                await session.emit("error", message=message)
        await session.new_thread(generation)

    try:
        await session.emit(
            "hello",
            engines=runtime.engines.describe(),
            engine=session.engine.id,
            workspace=runtime.cwd,
        )
        while True:
            try:
                msg = Message.model_validate_json(await websocket.receive_text())
                files = [f.model_dump() for f in msg.files]
                voice_settings = msg.voice.model_dump() if msg.voice else None
                if msg.voice:
                    profile_path(msg.voice.profile)
                match msg.type:
                    case "open":
                        try:
                            session.configure_selection(msg.mode)
                            await use(msg.engine, 0)
                            if msg.threadId:
                                await session.resume(msg.threadId)
                            else:
                                await session.new_thread(0, msg.projectId, msg.cwd)
                        except (EngineError, TimeoutError, ValueError) as exc:
                            await session.emit(
                                "error", message=f"Non riesco a recuperare la conversazione: {exc}"
                            )
                            await session.emit("open_failed")
                        await session.describe_engine(restore_manual=True)
                        await session.emit("opened")
                    case "select":
                        await session.begin(msg.generation)
                        previous = {}
                        try:
                            await session._settle()
                            previous = {name: getattr(session, name) for name in (
                                "engine", "thread_id", "cwd", "project_id", "model", "effort",
                                "selection", "project_choices", "thread_start", "turn",
                            )}
                            choices = None
                            if msg.groupId and not msg.threadId:
                                choices = await runtime.projects.choices(
                                    msg.groupId, msg.engine or session.engine.id,
                                    msg.projectId, msg.cwd,
                                )
                            if msg.engine and msg.engine != session.engine.id:
                                target = runtime.engines.get(msg.engine)
                                if msg.threadId:
                                    stored = await target.thread(msg.threadId)
                                    if stored["status"]["type"] == "active":
                                        raise ValueError("Questo incarico sta ancora lavorando.")
                                await use(msg.engine, msg.generation)
                            if msg.threadId:
                                await session.resume(msg.threadId)
                            elif msg.projectId:
                                await session.new_thread(msg.generation, msg.projectId, msg.cwd)
                                session.project_choices = choices
                            else:
                                raise ValueError("Scegli un progetto o una conversazione.")
                            await session.describe_engine()
                        except (EngineError, TimeoutError, ValueError) as exc:
                            for name, value in previous.items():
                                setattr(session, name, value)
                            await session.describe_engine()
                            await session.emit("selection_failed", msg.generation, message=str(exc))
                    case "engine":
                        try:
                            session.configure_selection("manual")
                            await use(msg.engine, msg.generation)
                            await reopen(msg.threadId, msg.generation)
                            await session.describe_engine(restore_manual=True)
                        except (EngineError, TimeoutError, ValueError) as exc:
                            await session.emit("selection_failed", msg.generation, message=str(exc))
                    case "configure":
                        session.configure(msg.model, msg.effort)
                        await session.emit("configured", model=session.model, effort=session.effort,
                                           mode=session.selection_mode)
                    case "selection":
                        session.configure_selection(msg.mode)
                        await session.describe_engine(restore_manual=msg.mode == "manual")
                    case "preview":
                        await session.preview(msg.generation, voice_settings)
                    case "begin":
                        await session.begin(msg.generation)
                    case "new":
                        try:
                            await session.new_thread(msg.generation)
                        except (EngineError, TimeoutError, ValueError) as exc:
                            await session.emit("selection_failed", msg.generation, message=str(exc))
                    case "audio":
                        validate_audio(msg.audio)
                        await session.submit(
                            msg.generation, audio=msg.audio, files=files, voice=voice_settings
                        )
                    case "text":
                        if not msg.text or not msg.text.strip():
                            raise ValueError("Scrivi un messaggio.")
                        await session.submit(
                            msg.generation, text=msg.text.strip(), files=files, voice=voice_settings
                        )
                    case "replay":
                        if not msg.text or not msg.text.strip():
                            raise ValueError("Non c'è niente da rileggere.")
                        await session.replay(msg.generation, msg.text, voice_settings)
                    case "answer":
                        session.answer(msg.id, decision=msg.decision, answers=msg.answers)
            except (ValidationError, ValueError) as exc:
                await session.emit("error", message=str(exc))
    except WebSocketDisconnect:
        pass
    except Exception as exc:  # Connection boundary: close instead of leaving a ghost session.
        logger.exception("Browser connection failed")
        with contextlib.suppress(RuntimeError, WebSocketDisconnect):
            await session.emit("error", message=str(exc))
    finally:
        await session.close()
        runtime.session = None
