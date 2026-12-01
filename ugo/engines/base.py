"""The contract between Ugo's session and the engines: Codex, Claude, Copilot.

Modeled on the Agent Client Protocol: a conversation is opened or created, a turn is a `prompt()`
call that lasts until the engine closes it, `cancel()` interrupts it, and engine requests
(approvals, questions) are awaited by the engine until the user answers. Each adapter
translates its engine's official protocol into this contract and nothing else.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Literal, Protocol

from ..autoselect.usage import Usage


class EngineError(RuntimeError):
    """The engine rejected the request or disconnected."""


class Busy(EngineError):
    """The conversation is held by another app of the same engine."""


class UnknownOutcome(EngineError):
    """Unknown whether the engine started the turn: it may still be running."""


@dataclass
class Status:
    available: bool = False
    reason: str | None = "Si sta avviando."
    account: str | None = None


@dataclass
class Prompt:
    """The user's message as typed: the adapter adds regia and attachments."""

    text: str
    files: list[dict] = field(default_factory=list)
    model: str | None = None
    effort: str | None = None
    sounds: bool = False


@dataclass
class Request:
    kind: Literal["approval", "questions"]
    command: str | None = None
    cwd: str | None = None
    reason: str | None = None
    details: str | None = None
    questions: list[dict] | None = None


@dataclass
class Reply:
    decision: Literal["accept", "decline"] | None = None
    answers: dict[str, str] | None = None
    cancelled: bool = False


class Listener(Protocol):
    """Listens to a turn: the session."""

    def text(self, message_id: str, delta: str) -> None: ...
    def message_end(self, message_id: str) -> None: ...
    def activity(self, kind: str) -> None: ...
    def warn(self, message: str) -> None: ...
    async def ask(self, request: Request) -> Reply: ...


class Engine(ABC):
    id: str
    title: str

    def __init__(self):
        self.status = Status()
        self.models: list[dict] = []
        self.usage = Usage()
        # Only capabilities implemented by this adapter/runtime; specialized tools are local.
        self.routing_capabilities: set[str] = set()

    async def refresh_usage(self) -> None:
        """Optional read-only quota preflight. No endpoint means an unknown balance."""
        return None

    @abstractmethod
    async def start(self) -> None:
        """Checks installation and subscription: a failure becomes `status.reason`."""

    @abstractmethod
    async def close(self) -> None: ...

    @abstractmethod
    async def projects(self) -> list[dict]: ...

    @abstractmethod
    async def project(self, project_id: str) -> dict: ...

    @abstractmethod
    async def threads(self, *, project_id=None, search="", cursor=None) -> dict: ...

    @abstractmethod
    async def thread(self, thread_id: str) -> dict: ...

    @abstractmethod
    async def history(self, thread_id: str, cursor=None) -> dict: ...

    @abstractmethod
    async def open(self, thread_id: str) -> dict:
        """Resumes a conversation and returns its summary."""

    @abstractmethod
    async def create(self, cwd: str, project_id: str | None, model: str | None) -> str:
        """Opens a new conversation in the folder and returns its id."""

    @abstractmethod
    async def prompt(self, thread_id: str, prompt: Prompt, listener: Listener) -> None:
        """A whole turn: returns when the engine closes it, raises EngineError if it fails.

        The turn must be registered before the first await: a caller that invokes `cancel()`
        right after starting `prompt()` must find it, even before the engine acknowledges the start.
        """

    @abstractmethod
    async def cancel(self, thread_id: str) -> None:
        """Interrupts the current turn and returns once the engine has closed it."""

    def unavailable(self, reason, logger):
        """An expected reason (not installed, no subscription): one log line."""
        logger.warning("%s non disponibile: %s", self.title, reason)
        self.status = Status(False, str(reason))

    def default_model(self) -> str | None:
        return next((m["model"] for m in self.models if m["isDefault"]), None)
