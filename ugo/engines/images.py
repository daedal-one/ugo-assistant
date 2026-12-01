"""Attached images, read from disk for the engines that receive them inside the message."""

import base64
from pathlib import Path

TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
         ".webp": "image/webp"}
LIMIT = 5 * 1024 * 1024   # larger, the engine would reject it: the path stays in the attachments


def images(files):
    """(media type, base64) for each attached image the engine can see."""
    found = []
    for file in files:
        path = Path(file["path"])
        kind = TYPES.get(path.suffix.lower())
        if file["kind"] == "image" and kind and path.is_file() and path.stat().st_size <= LIMIT:
            found.append((kind, base64.b64encode(path.read_bytes()).decode()))
    return found
