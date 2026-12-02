# Voices

Each voice lives in `voices/<id>/` with two files:

- `reference.wav` — 10–20 seconds of clean speech (mono, 24 kHz, one speaker, no music).
- `profile.json` — metadata and the exact transcript of the clip:

```json
{
  "model": "k2-fsa/OmniVoice",
  "title": "My Voice",
  "ref_text": "Exact transcript of reference.wav.",
  "language": "it"
}
```

## Using `scripts/voice.py`

```sh
# Clean a local recording
uv run python -m scripts.voice prepare raw.wav --output voices/my-voice/reference.wav

# Or extract segments (start:end in seconds) from a URL (requires yt-dlp & ffmpeg)
uv run python -m scripts.voice create <url> --output voices/my-voice --segment 10:22

# Optional: slice a shorter segment with an exact transcript, or test synthesis
uv run python -m scripts.voice refine voices/my-voice --output voices/my-voice-v2 --segment 1:11 --transcript "..."
uv run python -m scripts.voice speak voices/my-voice --text "Prova voce." --output /tmp/test
```

Then copy new profiles into `.ugo/voices/` with `uv run python -m scripts.install_voices`. To pair the voice with a portrait or music, add a manifest in [`avatars/`](../avatars/README.md). Only clone voices you have permission to use.
