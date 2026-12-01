import pytest

from ugo.voice.pacing import AdaptiveSteps


def test_fast_machine_raises_quality_gradually_and_stays_within_range():
    pacing = AdaptiveSteps()
    choices = []
    for _ in range(8):
        steps = pacing.choose()
        choices.append(steps)
        pacing.observe(steps, elapsed=steps * 0.1, duration=4)
    assert choices == [8, 10, 12, 14, 16, 16, 16, 16]
    assert pacing.choose(first=True) == 12
    assert pacing.choose() == 16  # Asking alone never changes the speed estimate.


def test_load_spike_lowers_quality_immediately_and_recovery_is_conservative():
    pacing = AdaptiveSteps()
    pacing.observe(16, elapsed=1.6, duration=4)
    assert pacing.choose() == 16
    pacing.observe(16, elapsed=6, duration=4)
    assert pacing.choose() == 8
    assert pacing.choose(first=True) == 8
    pacing.observe(8, elapsed=.8, duration=4)
    assert pacing.choose() <= 10
    pacing.observe(8, elapsed=20, duration=1)
    assert pacing.choose() == 8


def test_only_the_first_sentence_default_increases_and_still_respects_load_and_speed():
    pacing = AdaptiveSteps()
    assert pacing.choose(first=True) == 12
    assert pacing.choose() == 8
    pacing.observe(12, elapsed=2.4, duration=4)
    assert pacing.choose(first=True) == 12
    assert pacing.choose(first=True, speed=1.25) == 10
    pacing.observe(12, elapsed=6, duration=4)
    assert pacing.choose(first=True) == 8


def test_playback_speed_and_small_timing_variations_affect_headroom():
    pacing = AdaptiveSteps()
    pacing.observe(16, elapsed=2.9, duration=4)
    assert pacing.choose() == 16  # Small target overrun fits inside the safety margin.
    assert pacing.choose(speed=1.25) == 10
    assert pacing.choose(speed=.75) == 16


@pytest.mark.parametrize("elapsed,duration", [
    (0, 1), (-1, 1), (1, 0), (float("nan"), 1), (1, float("inf")),
])
def test_invalid_measurements_do_not_poison_the_next_choice(elapsed, duration):
    pacing = AdaptiveSteps()
    pacing.observe(16, elapsed=1.6, duration=4)
    pacing.observe(8, elapsed, duration)
    assert pacing.choose() == 16
