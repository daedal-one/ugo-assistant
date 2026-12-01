# Avatar assets

Avatar manifests combine a stable ID, a two-line `welcome`, a `composer_placeholder`,
appearance, an existing voice profile,
background music, and optional event effects. Runtime edits are saved separately
in `.ugo/avatars.json`; media uploads go in `.ugo/avatar-assets/` under content hashes.
Bundled files are never overwritten by the editor.

- `assets/ugo.png`: the existing Ugo illustration, copied from `web/public/ugo-cutout.png`.

Images support PNG, JPEG and WebP. Audio supports MP3, WAV, Ogg and M4A.
Uploads are limited to 20 MiB; images to 8192 pixels per side; audio to ten minutes.
The server probes the declared format with local-only ffprobe input protocols,
rejects unreadable media, and serves only confined asset names with explicit MIME types.

`effects` accepts `response_start`, `speech_start`, `response_end`, `interrupted`,
and `error`. Each effect has an asset name and a volume from 0 to 1. Music has
separate waiting and speaking volumes, a loop switch, and a fade duration.
Hooks are data; they cannot run scripts or commands.
