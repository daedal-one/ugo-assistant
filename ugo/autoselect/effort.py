"""Use the smallest advertised reasoning budget, never a provider's implicit default."""

ORDER = ("none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra")


def levels(model):
    offered = [e["reasoningEffort"] for e in model.get("supportedReasoningEfforts", [])]
    return sorted(dict.fromkeys(offered), key=lambda e: ORDER.index(e) if e in ORDER else -1)


def choose_effort(model, requested="low"):
    offered = levels(model)
    if not offered:
        return None
    # Unknown provider labels retain their advertised order. Never invent an effort value.
    if requested == "low":
        return offered[0]
    ceiling = ORDER.index(requested)
    eligible = [e for e in offered if e in ORDER and ORDER.index(e) <= ceiling]
    return eligible[-1] if eligible else offered[0]


def default_model(engine):
    return next((m for m in engine.models if m.get("isDefault")),
                next(iter(engine.models), None))
