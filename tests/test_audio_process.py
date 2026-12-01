import queue

from ugo.audio.process import next_job


def test_pending_playback_and_shutdown_take_priority_over_refinement():
    jobs = queue.Queue()
    job = {"id": 1}
    jobs.put(job)
    jobs.put(None)

    class Model:
        def refine(self, cancelled):
            raise AssertionError("Foreground jobs must run first")

    assert next_job(jobs, Model(), refine=True) is job
    assert next_job(jobs, Model(), refine=True) is None


def test_new_playback_interrupts_refinement_and_runs_next():
    jobs = queue.Queue()
    job = {"id": 2}

    class Model:
        def refine(self, cancelled):
            assert not cancelled()
            jobs.put(job)
            assert cancelled()
            return True

    assert next_job(jobs, Model(), refine=True) is job


def test_idle_refinement_runs_until_the_cache_is_ready_then_waits_for_work():
    class Jobs(queue.Queue):
        def get(self, block=True, timeout=None):
            if block:
                assert model.upgrades == 2
                return {"id": 3}
            return super().get(block, timeout)

    class Model:
        upgrades = 0

        def refine(self, cancelled):
            if self.upgrades == 2:
                return False
            self.upgrades += 1
            return True

    model = Model()
    assert next_job(Jobs(), model, refine=True) == {"id": 3}


def test_failed_idle_upgrade_does_not_break_the_worker(caplog):
    jobs = queue.Queue()

    class Model:
        def refine(self, cancelled):
            jobs.put({"id": 4})
            raise ValueError("Broken cached sentence")

    assert next_job(jobs, Model(), refine=True) == {"id": 4}
    assert "Sentence audio refinement failed" in caplog.text
