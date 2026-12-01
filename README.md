<p align="center">
  <img src="avatars/assets/ugo.png" alt="UGO" width="160">
</p>

<h1 align="center">UGO</h1>

<p align="center">
  <strong>A teacher you talk to.</strong><br>
  A local voice interface for the AI agent you already use: you speak, it explains out loud and draws on a whiteboard while it talks.
</p>

<p align="center">
  <a href="LICENSE">MIT</a> · macOS (Apple Silicon) · Italian voice
</p>

---

UGO sits in front of **Codex**, **Claude Code** or **GitHub Copilot** and turns them into
someone you can talk to. You ask a question with your voice; UGO transcribes it on your Mac,
passes it to your agent, and reads the answer back. While it speaks, a stage next to it shows
the files, documents, web pages and diagrams it is talking about.

UGO is a proxy, not a second agent: it does not decide, rewrite or check what your model says.
It listens, forwards, speaks and draws.

> The interface and the voice are in Italian today. Transcription is multilingual.

## Features

- **Talk, don't type.** Push-to-talk with on-device transcription (Parakeet v3) and voice
  activity detection (Silero VAD). Interrupt UGO at any time by speaking or with *Si fermi*.
- **Local voice.** Speech synthesis runs on your Mac with OmniVoice or Qwen3-TTS (MLX, 4-bit).
  Recordings are never saved.
- **A whiteboard that follows the voice.** The model writes small stage directions
  (`[[show …]]`, `[[focus …]]`, `[[mark …]]`) and UGO turns them into a live board: code,
  PDFs, slides, web pages, LaTeX, Mermaid diagrams, timelines, charts and tables.
- **Your agent, your subscription.** UGO uses the Codex, Claude Code or Copilot you have
  already installed and logged in to. It never handles credentials.
- **Automatic engine choice.** An optional selector picks the engine that fits the task,
  from a public [table of task families](policy/README.md).
- **Avatars.** Each avatar combines a portrait, a voice, a greeting, music and sound effects,
  all editable in the preferences.

## Install

On a Mac with Apple Silicon (M1 or later) and macOS 13+, paste this in Terminal:

```sh
curl -fsSL https://ugo.daedal.one/install.sh | bash
```

The script downloads `UGO.app`, checks its SHA-256, moves it to Applications and opens it.
On first launch the app downloads Python, its libraries and the voice models (about 7 GB),
then opens UGO in your browser. Your agent works in `~/UGO`.

You also need at least one agent installed and logged in with a personal subscription:
[Codex](https://github.com/openai/codex) (ChatGPT account),
[Claude Code](https://docs.claude.com/en/docs/claude-code) (claude.ai account) or
[GitHub Copilot CLI](https://github.com/github/copilot-cli).

## Run from source

Requirements: Apple Silicon Mac, Python 3.12, [uv](https://docs.astral.sh/uv/),
Node ≥ 22.12, [pnpm](https://pnpm.io). LibreOffice (`soffice` on your `PATH`) is optional,
for showing Office documents.

```sh
git clone https://github.com/daedal-one/ugo-assistant.git
cd ugo-assistant
make install   # Python and web dependencies, models, voice profiles
make run       # http://127.0.0.1:8792
```

The server listens on the local machine only. Change the port with `UGO_PORT` and the folder
your agent works in with `UGO_WORKSPACE=/path/to/project`.

## How it works

```
 microphone ─► Silero VAD ─► Parakeet (speech to text) ─┐
                                                        ▼
                                        Codex · Claude Code · Copilot
                                                        │
          ┌──────────── answer with [[stage directions]] ┘
          ▼                              ▼
 OmniVoice / Qwen3-TTS (voice)     whiteboard in the browser
```

- **Backend** (`ugo/`): FastAPI. One engine contract modelled on the
  [Agent Client Protocol](https://agentclientprotocol.com) (`engines/base.py`), with adapters
  for Codex app-server, the Claude Agent SDK and ACP agents such as Copilot. Persistent audio
  processes handle transcription and synthesis.
- **Web** (`web/`): TypeScript, React and Vite. The stage and the boards (`web/src/stage/`)
  are plain TypeScript, driven by the stage directions as the voice reaches them.
- **Stage directions** are defined in one place, `ugo/conversation/regia.md`, and prepended
  to every message; UGO strips them from the chat history.

## Privacy

- Transcription and speech synthesis run on your Mac. Audio is never stored.
- Your text goes to the agent you chose, with that agent's own credentials, settings and limits.
  UGO is not an offline language model.
- Conversation history stays with your agent (Codex, Claude Code or Copilot).
- The local web server refuses requests from other machines, and the web viewer refuses
  local and private network addresses.

## Voices

Voice profiles live in [`voices/`](voices/): a short `reference.wav` and its transcript in
`profile.json`. OmniVoice clones the voice from that reference. To add your own, record
10–20 seconds of clear speech and follow [`voices/ugo/README.md`](voices/ugo/README.md).
Only clone voices you have the right to use.

## Development

```sh
make test   # pytest, ruff, web tests and build
```

The Mac app is built with `./packaging/macos/build.sh`: it packs the committed code, the built
interface and a pinned `uv` into `UGO-macos.tar.gz`, and generates the matching `install.sh`.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Credits

UGO stands on these open models and projects. Each keeps its own licence; read the model card
before redistributing weights.

- [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) by NVIDIA (speech to text)
- [OmniVoice](https://huggingface.co/k2-fsa/OmniVoice) by k2-fsa (speech synthesis)
- [Qwen3-TTS](https://huggingface.co/Qwen) by the Qwen team (streaming speech synthesis)
- [Silero VAD](https://github.com/snakers4/silero-vad) (voice activity detection)
- [MLX](https://github.com/ml-explore/mlx) by Apple (on-device inference)
- [uv](https://github.com/astral-sh/uv) by Astral (bundled in the Mac app, licences in `packaging/macos/third-party/uv`)

## License

[MIT](LICENSE) © 2026 Daedal
