"""Processes shared by the app: the engines, the audio engines and the single open session."""

import asyncio
import logging
import os
from pathlib import Path

from .audio.worker import AudioWorker
from .engines.acp.copilot import CopilotEngine
from .engines.claude.engine import ClaudeEngine
from .engines.codex.engine import CodexEngine
from .engines.registry import Engines
from .projects import Projects

logger = logging.getLogger(__name__)


class Runtime:
    def __init__(self):
        self.engines = Engines([CodexEngine(), ClaudeEngine(), CopilotEngine()])
        self.projects = Projects(self.engines)
        self.stt, self.tts = AudioWorker("stt"), AudioWorker("tts")
        self.error = None
        self.ready = False
        self.session = None
        self.cwd = str(Path(os.environ.get("UGO_WORKSPACE", str(Path.home()))).resolve())

    async def start(self):
        try:
            await asyncio.gather(self.engines.start(), self.stt.start(), self.tts.start())
            if not self.engines.available():
                raise RuntimeError(
                    "Nessun motore disponibile. "
                    + " ".join(f"{e['title']}: {e['reason']}" for e in self.engines.describe())
                )
            self.ready = True
        except Exception as exc:  # Startup boundary: preserve the real failure for the status UI.
            logger.exception("Startup failed")
            self.error = str(exc)

    async def close(self):
        await asyncio.gather(self.stt.close(), self.tts.close(), self.engines.close())


runtime = Runtime()
