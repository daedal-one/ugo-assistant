from pathlib import Path

import pytest

from ugo.engines.codex import client


class Launched(Exception):
    pass


@pytest.fixture
def launched(monkeypatch):
    seen = {}

    async def spawn(*args, **kwargs):
        seen.update(kwargs)
        raise Launched

    monkeypatch.setattr(client.asyncio, "create_subprocess_exec", spawn)
    return seen


async def test_codex_uses_the_users_home_even_if_another_is_inherited(launched, monkeypatch):
    monkeypatch.setenv("CODEX_HOME", "/Applications/Altra app/codex-home")
    with pytest.raises(Launched):
        await client.Codex().start()
    assert launched["env"]["CODEX_HOME"] == str(Path.home() / ".codex")
