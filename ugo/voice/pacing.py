"""Choose diffusion quality from recent generation time, without GPU dependencies."""

import math

MIN_STEPS = 8
FIRST_STEPS = 12
MAX_STEPS = 16


class AdaptiveSteps:
    def __init__(self):
        self.steps = MIN_STEPS
        self.average_cost = None
        self.latest_cost = None

    def choose(self, *, first=False, speed=1.0):
        if self.average_cost is None:
            return FIRST_STEPS if first else MIN_STEPS
        # Seconds of generation per second of playback, for one diffusion step.
        # React immediately to a slowdown; let the average temper recovery.
        cost = max(self.latest_cost, self.average_cost) * speed
        budget = int(0.65 / cost) // 2 * 2
        budget = max(MIN_STEPS, min(MAX_STEPS, budget))
        if first:
            return min(FIRST_STEPS, budget)
        if budget < self.steps and self.steps * cost <= 0.8:
            return self.steps  # Hysteresis avoids changing quality for small timing noise.
        return min(budget, self.steps + 2)

    def observe(self, steps, elapsed, duration):
        if (steps not in range(MIN_STEPS, MAX_STEPS + 1, 2)
                or not all(math.isfinite(x) and x > 0 for x in (elapsed, duration))):
            return
        cost = elapsed / duration / steps
        self.latest_cost = cost
        self.average_cost = (
            cost if self.average_cost is None else 0.7 * self.average_cost + 0.3 * cost
        )
        self.steps = steps
