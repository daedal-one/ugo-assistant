"""Subscription headroom. Unknown is distinct from exhausted; no paid resets or retries."""

import math
import time
from dataclasses import dataclass


@dataclass
class Usage:
    state: str = "unknown"
    remaining: float | None = None  # fraction of the limiting subscription window
    resets_at: float | None = None
    observed_at: float = 0

    def current(self):
        now = time.time()
        if self.resets_at and self.resets_at <= now:
            return Usage()
        if now - self.observed_at > 90 and not (self.state == "exhausted" and self.resets_at):
            return Usage()
        return self


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def codex_usage(result):
    # Never apply another model's metered bucket to the default Codex model.
    bucket = (result.get("rateLimitsByLimitId") or {}).get("codex")
    if bucket is None:
        bucket = result.get("rateLimits") or {}
    if bucket.get("limitId") not in {None, "codex"}:
        return Usage()
    windows = [bucket.get(k) for k in ("primary", "secondary")]
    windows = [w for w in windows if isinstance(w, dict) and number(w.get("usedPercent"))]
    now = time.time()
    active = [w for w in windows if not (number(w.get("resetsAt")) and w["resetsAt"] <= now)]
    if windows and not active:
        return Usage()  # stale snapshots must not keep a reset account blocked
    windows = active
    remaining = min((max(0, min(1, 1 - w["usedPercent"] / 100)) for w in windows), default=None)
    limiting = [w for w in windows if w["usedPercent"] == max(x["usedPercent"] for x in windows)]
    resets = [w["resetsAt"] for w in limiting if number(w.get("resetsAt"))]
    exhausted = remaining == 0 or bool(bucket.get("rateLimitReachedType"))
    return Usage("exhausted" if exhausted else "available" if remaining is not None else "unknown",
                 remaining, max(resets) if resets else None, now)


def claude_usage(info):
    remaining = max(0, min(1, 1 - info.utilization)) if number(info.utilization) else None
    return Usage("exhausted" if info.status == "rejected" or remaining == 0 else "available",
                 remaining, info.resets_at, time.time())
