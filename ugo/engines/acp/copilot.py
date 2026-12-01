"""GitHub Copilot CLI through its ACP server, with the Copilot subscription.

In ACP mode Copilot also accepts a bring-your-own-key provider (BYOK) through the
`COPILOT_PROVIDER_*` variables or the file named by `COPILOT_PROVIDERS_CONFIG`: they never reach
the process, so only GitHub access remains.
"""

import os

from ...autoselect.capabilities import LOCAL
from .engine import AcpEngine


def without_own_keys(environment):
    return {
        key: value for key, value in environment.items()
        if not key.startswith("COPILOT_PROVIDER")
    }


class CopilotEngine(AcpEngine):
    id = "copilot"
    title = "Copilot"
    command = ("copilot", "--acp", "--stdio")
    account = "abbonamento GitHub Copilot"

    def __init__(self):
        super().__init__()
        self.routing_capabilities = set(LOCAL)

    def environment(self):
        return without_own_keys(os.environ)
