"""Subscription only: each engine's rules and the registry that describes them to the browser."""

import asyncio
from unittest.mock import AsyncMock

import pytest

from ugo.engines.acp.copilot import without_own_keys
from ugo.engines.base import Status
from ugo.engines.claude.subscription import (
    BILLING,
    account_problem,
    drop_billing,
    status_problem,
)
from ugo.engines.codex.engine import CodexEngine
from ugo.engines.registry import Engines


def codex_with(account):
    client = AsyncMock()
    client.events = asyncio.Queue()

    async def call(method, params):
        if method == "account/read":
            return {"account": account}
        return {"data": [{"model": "terra", "hidden": False, "isDefault": True}]}

    client.call.side_effect = call
    return CodexEngine(client)


@pytest.mark.parametrize(
    ("account", "available", "reason"),
    [
        ({"type": "chatgpt"}, True, None),
        ({"type": "apiKey"}, False, "chiave API"),
        (None, False, "codex login"),
    ],
)
async def test_codex_runs_only_on_the_chatgpt_subscription(account, available, reason):
    engine = codex_with(account)
    await engine.start()
    engine.reader.cancel()
    assert engine.status.available is available
    if reason:
        assert reason in engine.status.reason
    else:
        assert engine.status.account == "abbonamento ChatGPT"


# `claude auth status` responses measured on this Mac with each variable.
@pytest.mark.parametrize(
    ("status", "allowed"),
    [
        ({"loggedIn": True, "authMethod": "claude.ai", "apiProvider": "firstParty"}, True),
        ({"loggedIn": True, "authMethod": "api_key", "apiProvider": "firstParty"}, False),
        ({"loggedIn": True, "authMethod": "oauth_token", "apiProvider": "firstParty"}, False),
        ({"loggedIn": True, "authMethod": "third_party", "apiProvider": "bedrock"}, False),
        ({"loggedIn": False}, False),
    ],
)
def test_claude_status_must_be_the_subscription(status, allowed):
    assert (status_problem(status) is None) is allowed


def test_claude_account_without_subscription_is_refused():
    assert account_problem({"apiProvider": "firstParty", "subscriptionType": "Claude Team"}) is None
    assert account_problem({"apiProvider": "firstParty"}) is not None
    assert account_problem(None) is not None


def test_billing_variables_leave_only_ugo_environment():
    environ = {key: "x" for key in BILLING} | {"HOME": "/Users/u", "EXA_API_KEY": "k"}
    assert drop_billing(environ) == list(BILLING)
    assert environ == {"HOME": "/Users/u", "EXA_API_KEY": "k"}


def test_copilot_never_receives_its_own_key_configuration():
    environ = {"COPILOT_PROVIDER_API_KEY": "k", "COPILOT_PROVIDER_BASE_URL": "u",
               "COPILOT_PROVIDERS_CONFIG": "/f", "GH_TOKEN": "t", "PATH": "/bin"}
    assert without_own_keys(environ) == {"GH_TOKEN": "t", "PATH": "/bin"}


def test_registry_describes_every_engine_and_refuses_unavailable_ones():
    ready, missing = AsyncMock(), AsyncMock()
    ready.id, ready.title = "codex", "Codex"
    ready.status = Status(True, None, "abbonamento ChatGPT")
    missing.id, missing.title = "copilot", "Copilot"
    missing.status = Status(False, "Copilot non è installato.")
    engines = Engines([ready, missing])
    assert [e["available"] for e in engines.describe()] == [True, False]
    assert engines.get("codex") is ready
    assert engines.available() == [ready]
    with pytest.raises(ValueError, match="non è installato"):
        engines.get("copilot")
