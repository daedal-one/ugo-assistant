"""Create reusable local voice references from YouTube, then synthesize new text."""

import argparse
import json
import math
import subprocess
import sys
import time
from pathlib import Path

# Keep the documented direct-script entry point as well as `python -m scripts.voice`.
if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ugo.voice.reference import prepare_reference, prepared_reference  # noqa: E402
from ugo.voice.settings import MODEL_ID  # noqa: E402
from ugo.voice.text import normalize_italian  # noqa: E402

DEFAULT_TEXT = (
    "Ciao, sono Ugo. Dimmi pure a cosa stai pensando. Possiamo ragionarci insieme, "
    "un passo alla volta. E se cambio strada, interrompimi: ti ascolto."
)


def segment(value: str) -> tuple[float, float]:
    try:
        start, end = map(float, value.split(":"))
    except ValueError as error:
        raise argparse.ArgumentTypeError("Usa INIZIO:FINE in secondi, esempio 0:4.5") from error
    if not all(map(math.isfinite, (start, end))) or start < 0 or end <= start:
        raise argparse.ArgumentTypeError("Richiesto 0 <= inizio < fine, con valori finiti")
    return start, end


def save_json(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


class VoiceProfile:
    def __init__(self, folder: Path):
        self.folder = folder

    def refine(self, source: Path, span: tuple[float, float], transcript: str) -> None:
        import soundfile as sf

        original = source / "reference.wav"
        info = sf.info(original)
        start, end = span
        if not all(map(math.isfinite, span)) or not 0 <= start < end <= info.duration:
            raise ValueError("L'intervallo deve essere contenuto nel riferimento originale")
        if not transcript.strip():
            raise ValueError("Serve la trascrizione esatta del nuovo intervallo")
        profile = json.loads((source / "profile.json").read_text())
        self.folder.mkdir(parents=True, exist_ok=False)
        audio, rate = sf.read(
            original, start=round(start * info.samplerate), stop=round(end * info.samplerate)
        )
        sf.write(self.folder / "reference.wav", audio, rate, subtype="PCM_16")
        prepared_reference(self.folder / "reference.wav")
        profile.update(
            title=profile["title"] + " · riferimento breve",
            ref_text=transcript.strip(),
            source_profile=str(source.resolve()),
            reference_segment=[start, end],
        )
        save_json(self.folder / "profile.json", profile)
        print(f"Profilo preparato: {self.folder}", flush=True)

    def create(self, url: str, segments: list[tuple[float, float]]) -> None:
        from yt_dlp import YoutubeDL

        # Never overwrite an existing profile or partially completed experiment.
        self.folder.mkdir(parents=True, exist_ok=False)
        print("Scarico l'audio…", flush=True)
        with YoutubeDL(
            {
                "format": "bestaudio",
                "noplaylist": True,
                "outtmpl": str(self.folder / "source.%(ext)s"),
            }
        ) as downloader:
            info = downloader.extract_info(url, download=True)
            source = Path(downloader.prepare_filename(info))
        duration = float(info["duration"])
        if any(end > duration for _, end in segments):
            raise ValueError(f"Intervallo oltre la durata del video ({duration} secondi)")

        filters = [
            f"[0:a]atrim=start={start}:end={end},asetpts=PTS-STARTPTS[a{i}]"
            for i, (start, end) in enumerate(segments)
        ]
        filters.append(
            "".join(f"[a{i}]" for i in range(len(segments)))
            + f"concat=n={len(segments)}:v=0:a=1[out]"
        )
        subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-n",
                "-i",
                str(source),
                "-filter_complex",
                ";".join(filters),
                "-map",
                "[out]",
                "-ar",
                "24000",
                "-ac",
                "1",
                str(self.folder / "reference.wav"),
            ],
            check=True,
        )
        print("Trascrivo il riferimento…", flush=True)
        from mlx_audio.stt.utils import load

        recognizer = load("mlx-community/parakeet-tdt-0.6b-v3")
        reference = prepared_reference(self.folder / "reference.wav")
        transcript = recognizer.generate(str(reference)).text.strip()
        if not transcript:
            raise ValueError("Nessun parlato riconosciuto: scegli un altro intervallo")
        save_json(
            self.folder / "profile.json",
            {
                "model": MODEL_ID,
                "source": url,
                "title": info["title"],
                "segments": segments,
                "ref_text": transcript,
                "language": "Italian",
            },
        )
        print(f"Riferimento salvato: {self.folder / 'reference.wav'}", flush=True)

    def synthesize(self, text: str, output: Path, seed: int = 42) -> None:
        import soundfile as sf

        from ugo.voice.omnivoice import SAMPLE_RATE, create_synthesizer

        if not text.strip():
            raise ValueError("Il testo non può essere vuoto")
        output.mkdir(parents=True, exist_ok=False)
        started = time.perf_counter()
        model = create_synthesizer()
        model.prepare(self.folder)
        load_seconds = time.perf_counter() - started
        print("Preparo la voce e genero il campione…", flush=True)
        model.set_seed(seed)
        started = time.perf_counter()
        speech = normalize_italian(text)
        audio = model.generate(speech, self.folder)
        elapsed = time.perf_counter() - started
        sf.write(output / "sample.wav", audio, SAMPLE_RATE, subtype="PCM_16")
        normalize(output / "sample.wav", output / "sample.mp3")
        save_json(
            output / "result.json",
            {
                "text": text,
                "spoken_text": speech,
                "profile": str(self.folder.resolve()),
                "seed": seed,
                "model": model.model_id,
                "revision": model.revision,
                "steps": model.last_steps,
                "load_and_prompt_seconds": load_seconds,
                "generation_seconds": elapsed,
                "duration_seconds": len(audio) / SAMPLE_RATE,
                "sample_rate": SAMPLE_RATE,
            },
        )
        print(f"Audio: {output / 'sample.mp3'} — sintesi {elapsed:.1f} s", flush=True)


def normalize(source: Path, output: Path) -> None:
    result = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-i",
            str(source),
            "-af",
            "loudnorm=I=-18:TP=-1.5:LRA=11:print_format=json",
            "-f",
            "null",
            "-",
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    metrics, _ = json.JSONDecoder().raw_decode(result.stderr[result.stderr.rfind("{") :])
    effect = (
        f"loudnorm=I=-18:TP=-1.5:LRA=11:measured_I={metrics['input_i']}:"
        f"measured_TP={metrics['input_tp']}:measured_LRA={metrics['input_lra']}:"
        f"measured_thresh={metrics['input_thresh']}:offset={metrics['target_offset']}:linear=true"
    )
    subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-n",
            "-i",
            str(source),
            "-af",
            effect,
            "-ar",
            "24000",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            str(output),
        ],
        check=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create", help="URL → profilo vocale e campione")
    create.add_argument("url")
    create.add_argument("--output", type=Path, required=True)
    create.add_argument(
        "--segment",
        type=segment,
        action="append",
        required=True,
        help="INIZIO:FINE in secondi; ripetibile, solo il personaggio desiderato",
    )
    create.add_argument("--text", default=DEFAULT_TEXT)
    speak = commands.add_parser("speak", help="Nuovo campione da un profilo salvato")
    speak.add_argument("profile", type=Path)
    speak.add_argument("--text", required=True)
    speak.add_argument("--output", type=Path, required=True)
    prepare = commands.add_parser("prepare", help="Pulisci una registrazione vocale locale")
    prepare.add_argument("source", type=Path)
    prepare.add_argument("--output", type=Path, required=True)
    prepare.add_argument("--no-denoise", action="store_true")
    refine = commands.add_parser("refine", help="Crea un profilo breve con trascrizione esatta")
    refine.add_argument("profile", type=Path)
    refine.add_argument("--output", type=Path, required=True)
    refine.add_argument("--segment", type=segment, required=True)
    refine.add_argument("--transcript", required=True)
    for command in (create, speak):
        command.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    if args.command == "create":
        profile = VoiceProfile(args.output)
        profile.create(args.url, args.segment)
        profile.synthesize(args.text, args.output / "demo", args.seed)
    elif args.command == "speak":
        VoiceProfile(args.profile).synthesize(args.text, args.output, args.seed)
    elif args.command == "refine":
        VoiceProfile(args.output).refine(args.profile, args.segment, args.transcript)
    else:
        report = prepare_reference(args.source, args.output, denoise=not args.no_denoise)
        print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
