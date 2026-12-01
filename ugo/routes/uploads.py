"""Files dropped in the browser: they arrive whole in .ugo/uploads, where Codex reads them."""

import asyncio
import mimetypes
import secrets
import shutil
import time
from pathlib import Path

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse

from ..voice.settings import ROOT as DATA

UPLOADS = DATA / "uploads"
LIMIT = 200 * 1024 * 1024   # the disk is almost full
router = APIRouter()


class TooLarge(Exception):
    pass


async def save(chunks, target):
    """Streams the body to disk; if it does not arrive whole, nothing is left behind."""
    size = 0
    try:
        with await asyncio.to_thread(target.open, "xb") as out:
            async for chunk in chunks:
                size += len(chunk)
                if size > LIMIT:
                    raise TooLarge
                await asyncio.to_thread(out.write, chunk)
    except BaseException:
        shutil.rmtree(target.parent, ignore_errors=True)
        raise
    return size


@router.put("/api/upload")
async def upload(request: Request, name: str = Query(max_length=255)):
    # File name only: no folders, anywhere.
    name = Path(name.replace("\\", "/").replace("\0", "")).name
    if name in {"", "..", "."}:
        return JSONResponse({"error": "Il nome del file non è valido."}, status_code=400)
    too_large = JSONResponse({"error": "Il file supera i 200 MB."}, status_code=413)
    if int(request.headers.get("content-length") or 0) > LIMIT:
        return too_large
    folder = UPLOADS / f"{time.strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(4)}"
    await asyncio.to_thread(folder.mkdir, parents=True)
    try:
        size = await save(request.stream(), folder / name)
    except TooLarge:
        return too_large
    kind = "image" if (mimetypes.guess_type(name)[0] or "").startswith("image/") else "file"
    return {"path": str((folder / name).resolve()), "name": name, "size": size, "kind": kind}
