"""A real ACP agent, written with the official SDK, to exercise Ugo's ACP adapter.

The behavior depends on the message text: "ciao" replies, "permesso" asks for a permission,
"lungo" writes until interrupted, "immagine" counts the images received, "modello" reports the
active model and reasoning, "cambia" makes the agent change its own options. The session
options mimic Copilot: "auto" twice, a paid model, three reasoning levels.
"""

import asyncio

import acp
from acp.schema import (
    AgentCapabilities,
    ConfigOptionUpdate,
    InitializeResponse,
    ListSessionsResponse,
    LoadSessionResponse,
    NewSessionResponse,
    PermissionOption,
    PromptCapabilities,
    PromptResponse,
    SessionCapabilities,
    SessionConfigOptionSelect,
    SessionConfigSelectOption,
    SessionInfo,
    SessionListCapabilities,
    SetSessionConfigOptionResponse,
    ToolCallUpdate,
)

OLD = SessionInfo(
    session_id="old", cwd="/tmp/progetto", title="<ugo>regia</ugo>\n\nVecchia domanda",
    updated_at="2026-10-30T10:00:00+00:00",
)


def select(option_id, name, category, current, values):
    return SessionConfigOptionSelect(
        id=option_id, name=name, category=category, current_value=current, type="select",
        options=[SessionConfigSelectOption(value=v, name=n) for v, n in values],
    )


class Agent:
    def __init__(self):
        self.client = None
        self.sessions = {"old": OLD}
        self.cancelled = {}
        self.chosen = {}   # session -> {option id: value}

    def options(self, session_id):
        chosen = self.chosen.setdefault(session_id, {"model": "auto", "effort": "high"})
        models = [("auto", "Auto"), ("auto", "Auto"), ("grande", "Modello grande")]
        if session_id == "nuove-opzioni":
            models.append(("nuovo", "Modello nuovo"))
        return [
            select("model", "Model", "model", chosen["model"], models),
            select("effort", "Reasoning", "thought_level", chosen["effort"],
                   [("low", "Low"), ("medium", "Medium"), ("high", "High")]),
        ]

    def on_connect(self, conn):
        self.client = conn

    async def initialize(self, protocol_version, client_capabilities=None, client_info=None, **kw):
        return InitializeResponse(
            protocol_version=protocol_version,
            agent_capabilities=AgentCapabilities(
                load_session=True,
                prompt_capabilities=PromptCapabilities(image=True),
                session_capabilities=SessionCapabilities(list=SessionListCapabilities()),
            ),
        )

    async def new_session(self, cwd, additional_directories=None, mcp_servers=None, **kw):
        session_id = f"s{len(self.sessions)}"
        self.sessions[session_id] = SessionInfo(session_id=session_id, cwd=cwd, title="Nuova")
        return NewSessionResponse(session_id=session_id, config_options=self.options(session_id))

    async def list_sessions(self, cwd=None, cursor=None, **kw):
        found = [s for s in self.sessions.values() if cwd in (None, s.cwd)]
        return ListSessionsResponse(sessions=found)

    async def load_session(self, cwd, session_id, mcp_servers=None, **kw):
        await self.client.session_update(
            session_id, acp.update_user_message_text("<ugo>regia</ugo>\n\nVecchia domanda")
        )
        await self.client.session_update(session_id, acp.update_agent_message_text("Vecchia "))
        await self.client.session_update(session_id, acp.update_agent_message_text("risposta"))
        return LoadSessionResponse(config_options=self.options(session_id))

    async def set_config_option(self, config_id, session_id, value, **kw):
        self.chosen[session_id][config_id] = value
        return SetSessionConfigOptionResponse(config_options=self.options(session_id))

    async def say(self, session_id, text):
        await self.client.session_update(session_id, acp.update_agent_message_text(text))

    async def prompt(self, session_id, prompt, **kw):
        # Decide on the user's message, i.e. what follows Ugo's regia.
        text = " ".join(b.text for b in prompt if b.type == "text").split("</ugo>")[-1]
        if "configuration" in text:
            config = self.chosen[session_id]
            await self.say(session_id, f"{config['model']} / {config['effort']}")
        elif "permesso" in text:
            await self.client.session_update(
                session_id, acp.start_tool_call("t1", "Eseguire rm a.txt", kind="execute")
            )
            answer = await self.client.request_permission(
                session_id=session_id,
                tool_call=ToolCallUpdate(
                    tool_call_id="t1", title="Eseguire rm a.txt", raw_input={"command": "rm a.txt"}
                ),
                options=[
                    PermissionOption(option_id="si", name="Sì", kind="allow_once"),
                    PermissionOption(option_id="no", name="No", kind="reject_once"),
                ],
            )
            outcome = answer.outcome
            await self.say(session_id, f"Esito: {getattr(outcome, 'option_id', outcome.outcome)}.")
        elif "lungo" in text:
            self.cancelled[session_id] = asyncio.Event()
            await self.say(session_id, "Comincio. ")
            await self.cancelled[session_id].wait()
            return PromptResponse(stop_reason="cancelled")
        elif "modello" in text:
            chosen = self.chosen[session_id]
            said = f"Modello {chosen['model']}, ragionamento {chosen['effort']}."
            await self.say(session_id, said)
        elif "cambia" in text:
            self.chosen["nuove-opzioni"] = self.chosen[session_id]
            await self.client.session_update(session_id, ConfigOptionUpdate(
                session_update="config_option_update", config_options=self.options("nuove-opzioni"),
            ))
            await self.say(session_id, "Fatto.")
        elif "immagine" in text:
            await self.say(session_id, f"Immagini: {sum(b.type == 'image' for b in prompt)}.")
        else:
            await self.say(session_id, "Ciao. ")
            await self.say(session_id, "Come va?")
        return PromptResponse(stop_reason="end_turn")

    async def cancel(self, session_id, **kw):
        if session_id in self.cancelled:
            self.cancelled[session_id].set()


if __name__ == "__main__":
    asyncio.run(acp.run_agent(Agent()))
