"""Prepare cloning references once, keeping the original and internal pauses intact."""

import hashlib
import json
import math
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

VERSION = "reference-v1"
RATE = 24000


def prepare_reference(source, output, *, denoise=True):
    """Write a new mono PCM reference and return measurable processing details."""
    source, output = Path(source), Path(output)
    if output.exists():
        raise FileExistsError(output)
    filters = ["highpass=f=60"]
    if denoise:
        filters.append("afftdn=nr=6:nf=-50:gs=5")
    decoded = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(source),
            "-vn",
            "-af",
            ",".join(filters),
            "-ar",
            str(RATE),
            "-ac",
            "1",
            "-f",
            "f32le",
            "pipe:1",
        ],
        check=True,
        capture_output=True,
        timeout=120,
    )
    audio = np.frombuffer(decoded.stdout, dtype="<f4").copy()
    if not len(audio) or not np.isfinite(audio).all():
        raise ValueError("Il riferimento è vuoto o contiene campioni non validi")
    duration = len(audio) / RATE
    # Locate only the outer edges; never delete a pause between words or sentences.
    window = RATE // 50
    padded = np.pad(audio, (0, (-len(audio)) % window))
    energy = np.sqrt(np.mean(padded.reshape(-1, window) ** 2, axis=1))
    threshold = max(10 ** (-50 / 20), float(energy.max()) * 10 ** (-40 / 20))
    active = np.flatnonzero(energy > threshold)
    if len(active) < 5:
        raise ValueError("Il riferimento non contiene abbastanza audio udibile")
    padding = int(0.12 * RATE)
    start = max(0, int(active[0]) * window - padding)
    stop = min(len(audio), (int(active[-1]) + 1) * window + padding)
    audio = audio[start:stop]
    rms = float(np.sqrt(np.mean(energy[active] ** 2)))
    peak = float(np.max(np.abs(audio)))
    # A single bounded gain preserves the speaker's dynamics; peak headroom prevents clipping.
    gain = min(10 ** (-23 / 20) / rms, 10 ** (12 / 20), 10 ** (-1 / 20) / peak)
    audio *= gain
    with output.open("xb") as handle:
        sf.write(handle, audio, RATE, format="WAV", subtype="PCM_16")
    return {
        "version": VERSION,
        "denoise": denoise,
        "sample_rate": RATE,
        "source_seconds": duration,
        "prepared_seconds": len(audio) / RATE,
        "trim_start_seconds": start / RATE,
        "trim_end_seconds": duration - stop / RATE,
        "gain_db": 20 * math.log10(gain),
        "peak_dbfs": 20 * math.log10(peak * gain),
    }


def prepared_reference(source):
    """Use a content-addressed local cache, invalidated when the recording changes."""
    source = Path(source)
    digest = hashlib.sha256(VERSION.encode() + source.read_bytes()).hexdigest()[:24]
    cache = source.parent / ".prepared"
    cache.mkdir(exist_ok=True)
    destination = cache / f"{digest}.wav"
    if not destination.is_file():
        with tempfile.TemporaryDirectory(dir=cache) as temporary:
            output = Path(temporary) / "reference.wav"
            report = prepare_reference(source, output)
            report_path = Path(temporary) / "processing.json"
            report_path.write_text(json.dumps(report, indent=2) + "\n")
            # Every writer derives identical files; readers only see complete WAVs.
            report_path.replace(destination.with_suffix(".json"))
            output.replace(destination)
    return destination
