import hashlib
import re
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from .voice import settings as voices

BUNDLED = Path(__file__).resolve().parents[1] / "avatars"
DATA = voices.ROOT
ASSET_TYPES = {
    ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".mp3": "audio/mpeg", ".wav": "audio/wav",
    ".ogg": "audio/ogg", ".m4a": "audio/mp4",
}
Asset = str
Hook = Literal["response_start", "speech_start", "response_end", "interrupted", "error"]
WelcomeLine = Annotated[str, Field(min_length=1, max_length=120)]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Appearance(Model):
    portrait: Asset = "ugo.png"
    states: dict[Literal["idle", "listening", "thinking", "speaking"], Asset] = Field(
        default_factory=dict
    )
    scale: float = Field(default=1, ge=0.6, le=1.4)
    position_x: float = Field(default=50, ge=0, le=100)
    position_y: float = Field(default=50, ge=0, le=100)
    motion: bool = True


class Cue(Model):
    asset: Asset
    volume: float = Field(default=0.35, ge=0, le=1)


class Music(Cue):
    volume: float = Field(default=0.22, ge=0, le=1)
    speech_volume: float = Field(default=0.055, ge=0, le=1)
    loop: bool = True
    fade_ms: int = Field(default=700, ge=0, le=5000)


class Avatar(Model):
    version: Literal[1] = 1
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")
    name: str = Field(min_length=1, max_length=80)
    welcome: tuple[WelcomeLine, WelcomeLine] = ("A disposizione.", "Mi dica, Dottore.")
    composer_placeholder: str = Field(default="Oppure scriva a Ugo…", min_length=1, max_length=160)
    appearance: Appearance = Field(default_factory=Appearance)
    voice: voices.VoiceSettings = Field(default_factory=voices.VoiceSettings)
    music: Music | None = None
    effects: dict[Hook, Cue] = Field(default_factory=dict)


class Library(Model):
    version: Literal[1] = 1
    selected: str
    avatars: list[Avatar] = Field(min_length=1, max_length=64)
    music_enabled: bool = True
    effects_enabled: bool = True


def asset_path(name):
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}", name):
        raise ValueError("Il nome del file dell'avatar non è valido.")
    if Path(name).suffix.lower() not in ASSET_TYPES:
        raise ValueError("Usi immagini PNG, JPEG o WebP e audio MP3, WAV, Ogg o M4A.")
    for root in (DATA / "avatar-assets", BUNDLED / "assets"):
        path = (root / name).resolve()
        if path.is_relative_to(root.resolve()) and path.is_file():
            return path
    raise ValueError("Un file dell'avatar non è disponibile. Lo carichi di nuovo.")


def load_library():
    path = DATA / "avatars.json"
    bundled = [Avatar.model_validate_json(p.read_text()) for p in sorted(BUNDLED.glob("*.json"))]
    if path.exists():
        return Library.model_validate_json(path.read_text())
    current = voices.load_settings()
    avatars = bundled
    known = {a.voice.profile for a in avatars}
    for profile in voices.catalog():
        if profile["id"] not in known:
            avatar_id = "voice-" + hashlib.sha256(profile["id"].encode()).hexdigest()[:12]
            avatars.append(Avatar(
                id=avatar_id, name=profile["name"],
                composer_placeholder=f"Oppure scriva a {profile['name']}…",
                voice=current.model_copy(update={"profile": profile["id"]}),
            ))
    chosen = next((a for a in avatars if a.voice.profile == current.profile), avatars[0])
    chosen.voice = current
    return Library(selected=chosen.id, avatars=avatars)


def save_library(library):
    ids = [a.id for a in library.avatars]
    if len(set(ids)) != len(ids) or library.selected not in ids:
        raise ValueError("Scelga un avatar e usi nomi identificativi diversi.")
    for avatar in library.avatars:
        # As in the preferences: an avatar speaks only with the repository's voices.
        if avatar.voice.profile not in voices.bundled():
            raise ValueError("Il profilo vocale non è disponibile.")
        voices.profile_path(avatar.voice.profile)
        images = [avatar.appearance.portrait, *avatar.appearance.states.values()]
        sounds = [cue.asset for cue in avatar.effects.values()]
        if avatar.music:
            sounds.append(avatar.music.asset)
        for name, kind in [(n, "image/") for n in images] + [(n, "audio/") for n in sounds]:
            path = asset_path(name)
            if not ASSET_TYPES[path.suffix.lower()].startswith(kind):
                raise ValueError("Scelga un'immagine per l'aspetto e un file audio per i suoni.")
    DATA.mkdir(parents=True, exist_ok=True)
    path = DATA / "avatars.json"
    temporary = path.with_suffix(".tmp")
    temporary.write_text(library.model_dump_json(indent=2))
    temporary.replace(path)


def selected_voice():
    library = load_library()
    return next(a.voice for a in library.avatars if a.id == library.selected).model_dump()
