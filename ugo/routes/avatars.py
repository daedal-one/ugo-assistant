"""Avatar preferences and bounded local media uploads, separate from conversation files."""

import asyncio
import hashlib
import json
import subprocess
import tempfile
from pathlib import Path

from fastapi import APIRouter, Query, Request
from fastapi.responses import FileResponse, JSONResponse

from .. import avatars

router = APIRouter()
LIMIT = 20 * 1024 * 1024


@router.get("/api/avatars")
async def library():
    return avatars.load_library().model_dump()


@router.put("/api/avatars")
async def update_library(value: avatars.Library):
    try:
        avatars.save_library(value)
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)
    return value.model_dump()


@router.get("/api/avatar-assets/{name}")
async def asset(name: str):
    try:
        path = avatars.asset_path(name)
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=404)
    return FileResponse(path, media_type=avatars.ASSET_TYPES[path.suffix.lower()])


def inspect(path, extension):
    formats = {
        ".png": "png_pipe", ".jpg": "jpeg_pipe", ".jpeg": "jpeg_pipe",
        ".webp": "webp_pipe", ".mp3": "mp3", ".wav": "wav", ".ogg": "ogg", ".m4a": "mov",
    }
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-f", formats[extension],
         "-show_streams", "-show_format", "-of", "json", str(path)],
        capture_output=True, timeout=10, check=True,
    )
    data = json.loads(result.stdout)
    streams = data.get("streams", [])
    image = avatars.ASSET_TYPES[extension].startswith("image/")
    if image:
        allowed = {".png": "png", ".jpg": "mjpeg", ".jpeg": "mjpeg", ".webp": "webp"}
        if len(streams) != 1 or streams[0].get("codec_name") != allowed[extension]:
            raise ValueError("Il file non è un'immagine del formato indicato.")
        dimensions = [streams[0].get("width", 0), streams[0].get("height", 0)]
        if min(dimensions) <= 0:
            raise ValueError("L'immagine non è leggibile. Scelga un altro file.")
        if max(dimensions) > 8192:
            raise ValueError("L'immagine deve misurare al massimo 8192 pixel per lato.")
    elif not any(s.get("codec_type") == "audio" for s in streams):
        raise ValueError("Il file non contiene audio.")
    elif not 0 < float(data.get("format", {}).get("duration", 0)) <= 600:
        raise ValueError("Scelga un audio di durata compresa tra un istante e dieci minuti.")


@router.put("/api/avatar-assets")
async def upload(request: Request, name: str = Query(max_length=255)):
    extension = Path(name).suffix.lower()
    if extension not in avatars.ASSET_TYPES:
        return JSONResponse({"error": "Formato non supportato. Usi PNG, JPEG, WebP o audio."}, 422)
    folder = avatars.DATA / "avatar-assets"
    folder.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        digest, size = hashlib.sha256(), 0
        with tempfile.NamedTemporaryFile(dir=folder, suffix=extension, delete=False) as out:
            temporary = Path(out.name)
            async for chunk in request.stream():
                size += len(chunk)
                if size > LIMIT:
                    return JSONResponse({"error": "Il file supera i 20 MB."}, 413)
                digest.update(chunk)
                await asyncio.to_thread(out.write, chunk)
        await asyncio.to_thread(inspect, temporary, extension)
        asset_name = digest.hexdigest() + extension
        temporary.replace(folder / asset_name)
        return {"asset": asset_name}
    except (ValueError, subprocess.SubprocessError, OSError) as exc:
        return JSONResponse({"error": f"File non leggibile. Scelga un altro file. {exc}"}, 422)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
