"""Explicit live verification: uses the signed-in Codex account and local audio models."""

import asyncio
import base64
import json
import time
from pathlib import Path

import httpx
import numpy as np
import soundfile as sf
import websockets
from scipy.signal import resample_poly

from ugo.audio.worker import AudioWorker
from ugo.voice.settings import load_settings

URL = "ws://127.0.0.1:8792/ws"
ORIGIN = "http://127.0.0.1:8792"


async def main():
    async with httpx.AsyncClient() as client:
        for _ in range(120):
            status = (await client.get(ORIGIN + "/api/status")).json()
            if status["error"]:
                raise RuntimeError(status["error"])
            if status["ready"]:
                break
            await asyncio.sleep(1)
        else:
            raise TimeoutError("Audio models did not become ready")

    fixture = Path(".ugo/question.wav")
    if not await asyncio.to_thread(fixture.exists):
        tts = AudioWorker("tts")
        try:
            await tts.start()
            chunks = [chunk async for chunk in tts.stream(
                text="Ciao. Rispondi soltanto con le parole: ci sono.",
                settings=load_settings().model_dump(),
            )]
            pcm = np.frombuffer(b"".join(base64.b64decode(c["audio"]) for c in chunks), dtype="<f4")
            fixture.parent.mkdir(exist_ok=True)
            sf.write(fixture, pcm, 24000)
        finally:
            await tts.close()
    audio, rate = sf.read(fixture, dtype="float32")
    pcm = resample_poly(audio, 2, 3).astype("<f4")
    assert rate == 24000
    results = {}
    async with websockets.connect(URL, origin=ORIGIN, max_size=8 * 1024 * 1024) as socket:
        hello = json.loads(await socket.recv())
        assert hello["type"] == "hello", hello
        model = next(m["model"] for m in hello["models"] if m["model"] == "gpt-6.1-terra")

        async def send(**message):
            await socket.send(json.dumps(message))

        await send(type="configure", model=model, effort="low")
        await send(type="open")

        async with websockets.connect(URL, origin=ORIGIN) as duplicate:
            error = json.loads(await duplicate.recv())
            assert error["type"] == "error" and "altra finestra" in error["message"]
        results["second_window_rejected"] = True

        await send(type="begin", generation=1)
        start = time.perf_counter()
        await send(type="audio", generation=1, audio=base64.b64encode(pcm.tobytes()).decode())
        transcript, answer, audio_chunks = "", "", 0
        thread_id = None
        while True:
            message = json.loads(await asyncio.wait_for(socket.recv(), 90))
            kind = message["type"]
            if kind == "error":
                raise RuntimeError(message)
            if kind == "thread":
                thread_id = message["id"]
            if kind == "user":
                transcript = message["text"]
            if kind == "timing":
                results[message["name"] + "_ms"] = message["ms"]
            if kind == "delta":
                answer += message["text"]
            if kind == "audio":
                audio_chunks += 1
                if audio_chunks == 1:
                    results["first_audio_ms"] = round((time.perf_counter() - start) * 1000)
                    results["tts_ms"] = message["elapsedMs"]
            if kind == "complete":
                break
        assert "ci sono" in transcript.lower(), transcript
        assert "ci sono" in answer.lower(), answer
        assert audio_chunks and thread_id
        results.update(transcript=transcript, answer=answer, model=model)

        await send(type="begin", generation=2)
        await send(
            type="text",
            generation=2,
            text="Conta lentamente da uno a cento, scrivendo tutti i numeri in lettere.",
        )
        while True:
            message = json.loads(await asyncio.wait_for(socket.recv(), 90))
            if message["type"] == "error":
                raise RuntimeError(message)
            if message["type"] == "audio":
                break
        await send(type="begin", generation=3)
        await send(type="text", generation=3, text="Basta. Rispondi soltanto: mi fermo.")
        stale = 0
        acknowledged = False
        answer = ""
        while True:
            message = json.loads(await asyncio.wait_for(socket.recv(), 60))
            if message["type"] == "error":
                raise RuntimeError(message)
            if message["type"] == "requests_cleared":
                acknowledged = True
            if acknowledged and message.get("generation") == 2 and message["type"] == "audio":
                stale += 1
            if message.get("generation") != 3:
                continue
            if message["type"] == "delta":
                answer += message["text"]
            if message["type"] == "complete":
                break
        assert stale == 0
        assert "mi fermo" in answer.lower(), answer
        results["interruption_no_stale_audio"] = True

        await send(type="begin", generation=4)
        await send(type="text", generation=4, text="Scrivi cento frasi sul cielo.")
        await asyncio.sleep(0.05)
        await send(type="begin", generation=5)
        await send(type="text", generation=5, text="Interrotto. Rispondi soltanto: pronto.")
        answer = ""
        while True:
            message = json.loads(await asyncio.wait_for(socket.recv(), 60))
            if message["type"] == "error":
                raise RuntimeError(message)
            if message.get("generation") != 5:
                continue
            if message["type"] == "delta":
                answer += message["text"]
            if message["type"] == "complete":
                break
        assert "pronto" in answer.lower(), answer
        results["interrupt_during_start"] = True
    await asyncio.sleep(0.1)
    async with websockets.connect(URL, origin=ORIGIN) as socket:
        assert json.loads(await socket.recv())["type"] == "hello"
        await socket.send(json.dumps({"type": "open", "threadId": thread_id}))
        while True:
            message = json.loads(await asyncio.wait_for(socket.recv(), 40))
            if message["type"] == "error":
                raise RuntimeError(message)
            if message["type"] == "context":
                assert "pronto" in json.dumps(message).lower()
                results["history_resumed"] = True
            if message["type"] == "opened":
                break
    await asyncio.to_thread(
        Path(".ugo/verification.json").write_text, json.dumps(results, indent=2)
    )
    print(json.dumps(results, indent=2), flush=True)


if __name__ == "__main__":
    asyncio.run(main())
