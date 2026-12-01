"""Apply the checked-in global table to connected engines, before a native task starts."""

import asyncio
import json
import os
from dataclasses import asdict
from functools import lru_cache
from pathlib import Path

from ..engines.base import EngineError
from .capabilities import describe_missing
from .effort import choose_effort, default_model
from .tasks import classify

POLICY = Path(__file__).resolve().parents[2] / "policy" / "task-families.json"


@lru_cache(maxsize=1)
def policy():
    data = json.loads(POLICY.read_text())
    if data.get("schema_version") != 2 or "general_assistance" not in data.get("families", {}):
        raise ValueError("La tabella di scelta automatica non è compatibile con questa versione.")
    return data


def profiles():
    """Operator-declared tools for this installation; never infer an app from a brand name.

    Optional profiles bind specialized capabilities to a workspace and named apps/services.
    They describe already configured tools, and cannot change provider permissions or quotas.
    """
    path = os.environ.get("UGO_AUTOSELECT_PROFILES")
    if not path:
        return {}
    try:
        raw = Path(path).read_text()
        if len(raw) > 64_000:
            raise ValueError("file troppo grande")
        data = json.loads(raw)
        if not isinstance(data, dict) or data.get("version") != 1:
            raise ValueError("versione non valida")
        engines = data.get("engines", {})
        if not isinstance(engines, dict):
            raise ValueError("motori non validi")
        known = policy()["capability_definitions"]
        for entry in engines.values():
            if not isinstance(entry, dict):
                raise ValueError("profilo non valido")
            for key in ("capabilities", "disabled_capabilities", "apps", "services", "workspaces"):
                values = entry.get(key, [])
                if not isinstance(values, list) or not all(isinstance(v, str) for v in values):
                    raise ValueError(f"{key} non valido")
            if any(c not in known for c in entry.get("capabilities", []) +
                   entry.get("disabled_capabilities", [])):
                raise ValueError("capacità sconosciuta")
            if entry.get("capabilities") and not entry.get("workspaces"):
                raise ValueError("specificare le cartelle di lavoro del profilo")
            if any(not Path(root).expanduser().is_absolute()
                   for root in entry.get("workspaces", [])):
                raise ValueError("le cartelle di lavoro devono avere percorsi assoluti")
        return engines
    except (OSError, ValueError, TypeError) as exc:
        raise EngineError(f"Profili della scelta automatica non validi: {exc}") from exc


def capabilities(engine, profile, cwd):
    caps = set(engine.routing_capabilities)
    roots = profile.get("workspaces", [])
    if any(Path(cwd).resolve().is_relative_to(Path(root).expanduser().resolve()) for root in roots):
        caps.update(profile.get("capabilities", []))
        apps, services = set(profile.get("apps", [])), set(profile.get("services", []))
    else:
        apps, services = set(), set()
    caps.difference_update(profile.get("disabled_capabilities", []))
    return caps, apps, services


class AutoSelect:
    def __init__(self, engines):
        self.engines = engines

    async def choose(self, text, files, cwd, current, *, pinned=False, allowed_engines=None):
        table, local = policy(), profiles()
        task = classify(text, files)
        family = table["families"][task.family]
        pool = [current] if pinned else self.engines.available()
        if allowed_engines is not None:
            pool = [e for e in pool if e.id in allowed_engines]
        # Bounded read-only preflight. No prompts, new conversations, or chargeable resets.
        async def refresh(engine):
            try:
                await asyncio.wait_for(engine.refresh_usage(), 2)
            except (EngineError, TimeoutError, OSError):
                pass  # an unsupported/missing quota API stays explicitly unknown
        await asyncio.gather(*(refresh(e) for e in pool))
        candidates, missing = [], set()
        for engine in pool:
            assessment = family["assessments"].get(engine.id)
            if not engine.status.available or assessment is None or assessment["tier"] is None:
                continue
            model = default_model(engine)
            if model is None or engine.usage.current().state == "exhausted":
                continue
            caps, apps, services = capabilities(engine, local.get(engine.id, {}), cwd)
            absent = task.extra - caps
            for required_family in task.families:
                req = table["families"][required_family]["requirements"]
                absent |= set(req["all_of"]) - caps
                alternatives = req["any_of"]
                if alternatives and not any(set(group) <= caps for group in alternatives):
                    absent |= min((set(group) - caps for group in alternatives), key=len)
            if task.apps - apps:
                absent.add("accesso a " + ", ".join(sorted(task.apps - apps)))
            if task.services - services:
                absent.add("collegamento a " + ", ".join(sorted(task.services - services)))
            if absent:
                missing.update(absent)
                continue
            candidates.append((engine, model, assessment))
        if not candidates:
            detail = (describe_missing(missing) if missing
                      else "un motore collegato con credito disponibile")
            continuity = (
                " La conversazione resta sul suo motore; apra un nuovo incarico "
                "per sceglierne un altro."
            ) if pinned else ""
            raise EngineError("La scelta automatica non trova un motore utilizzabile: serve "
                              + detail + ". Controlli i collegamenti e gli strumenti." + continuity)
        tier = min(a["tier"] for _, _, a in candidates)
        candidates = [c for c in candidates if c[2]["tier"] == tier]
        # Compare quota fractions only when every tied candidate reports them. Unknown is
        # neither empty nor unlimited. Otherwise retain the user's most recent engine.
        if all(e.usage.current().remaining is not None for e, _, _ in candidates):
            best = max(e.usage.current().remaining for e, _, _ in candidates)
            candidates = [c for c in candidates if c[0].usage.current().remaining == best]
        chosen = next((c for c in candidates if c[0] is current),
                      min(candidates, key=lambda c: c[0].id))
        engine, model, assessment = chosen
        return engine, {
            "mode": "auto", "family": task.family, "policyVersion": table["policy_version"],
            "model": model["model"], "effort": choose_effort(model, task.effort),
            "requestedEffort": task.effort, "tier": assessment["tier"],
            "confidence": assessment["confidence"], "basis": assessment["basis"],
            "continuity": pinned, "usage": asdict(engine.usage.current()),
        }
