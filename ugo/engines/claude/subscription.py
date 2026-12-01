"""Claude talks to Ugo only with the subscription: the rules, measured on `claude auth status`.

These variables move `claude` to metered billing (API key, service token, cloud).
Ugo removes them from its own process, hence from every `claude` it starts: the user's shell,
profile and credentials do not change. Whatever the environment does not explain (e.g. an
`apiKeyHelper` in the settings) is caught by the login check, and Claude stays unavailable.
"""

import os

LOGIN = "Ugo usa solo l'abbonamento Claude: accedi con `claude auth login`."
BILLING = (
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
)


def drop_billing(environ=os.environ):
    """Removes metered-billing variables from Ugo's environment; returns those that were set."""
    return [key for key in BILLING if environ.pop(key, None) is not None]


def status_problem(status):
    """Why `claude auth status` is not a subscription, or None."""
    if not status.get("loggedIn"):
        return f"Claude Code non ha un accesso. {LOGIN}"
    if status.get("apiProvider") != "firstParty":
        return f"Claude è configurato su {status.get('apiProvider')}. {LOGIN}"
    if status.get("authMethod") != "claude.ai":
        return f"Claude è collegato con {status.get('authMethod')}, non con l'abbonamento. {LOGIN}"
    return None


def account_problem(account):
    """The same check on the account `claude` reports at every connection."""
    account = account or {}
    if account.get("apiProvider") != "firstParty" or not account.get("subscriptionType"):
        return f"Questa sessione di Claude non usa l'abbonamento. {LOGIN}"
    return None
