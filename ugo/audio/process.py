"""One persistent process per audio model; inference never blocks the web server."""

import base64
import contextlib
import json
import logging
import queue
import sys
import threading
import time

import numpy as np

STT_MODEL = "mlx-community/parakeet-tdt-0.6b-v3"


def emit(message):
    sys.__stdout__.write(json.dumps(message) + "\n")
    sys.__stdout__.flush()


def next_job(jobs, model, *, refine=False):
    """Foreground jobs preempt idle refinement at the next model cancellation check."""
    while True:
        try:
            return jobs.get_nowait()
        except queue.Empty:
            pass
        if refine:
            try:
                with contextlib.redirect_stdout(sys.stderr):
                    if model.refine(lambda: not jobs.empty()):
                        continue
            except Exception:  # Idle quality upgrades must not take down the audio worker.
                logging.exception("Sentence audio refinement failed")
                continue
        return jobs.get()


def main(kind):
    jobs = queue.Queue()
    cancelled = set()

    def read_input():
        for line in sys.stdin:
            request = json.loads(line)
            if request.get("method") == "cancel":
                cancelled.add(request["id"])
            else:
                jobs.put(request)
        jobs.put(None)

    threading.Thread(target=read_input, daemon=True).start()
    try:
        with contextlib.redirect_stdout(sys.stderr):
            if kind == "stt":
                import mlx.core as mx
                from mlx_audio.stt.utils import load

                mx.set_cache_limit(128 * 1024 * 1024)
                model = load(STT_MODEL, lazy=True)
                model.set_dtype(mx.bfloat16)
                mx.eval(model.parameters())
                model.generate(mx.zeros(16000), verbose=False)
            else:
                from ..voice.engine import VoiceEngine
                from ..voice.settings import load_settings

                model = VoiceEngine()
                model.prepare(load_settings().model_dump())
        emit({"ready": True})
    except Exception as exc:  # Process boundary: report startup failure, never pretend ready.
        logging.exception("Audio model startup failed")
        emit({"error": str(exc)})
        return

    while (job := next_job(jobs, model, refine=kind == "tts")) is not None:
        request_id = job["id"]
        try:
            if request_id in cancelled:
                continue
            started = time.perf_counter()
            with contextlib.redirect_stdout(sys.stderr):
                if kind == "stt":
                    raw = base64.b64decode(job["audio"], validate=True)
                    audio = np.frombuffer(raw, dtype="<f4")
                    text = model.generate(mx.array(audio), verbose=False).text.strip()
                    result = {"text": text}
                else:

                    def publish(pcm, request_id=request_id, started=started):
                        emit(
                            {
                                "id": request_id,
                                "audio": base64.b64encode(pcm).decode(),
                                "sampleRate": 24000,
                                "steps": model.synthesizer.last_steps,
                                "elapsedMs": round((time.perf_counter() - started) * 1000),
                            }
                        )

                    model.speak(
                        job["text"],
                        job["settings"],
                        publish,
                        lambda request_id=request_id: request_id in cancelled,
                        first=job.get("first", False),
                        replay=job.get("replay", False),
                    )
                    result = {"done": True}
            if request_id not in cancelled:
                emit(
                    {
                        "id": request_id,
                        **result,
                        "elapsedMs": round((time.perf_counter() - started) * 1000),
                    }
                )
        except Exception as exc:  # Inference boundary: surface provider errors to the app.
            logging.exception("Audio inference failed")
            emit({"id": request_id, "error": str(exc)})
        finally:
            cancelled.discard(request_id)


if __name__ == "__main__":
    main(sys.argv[1])
