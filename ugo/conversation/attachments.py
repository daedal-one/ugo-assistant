"""Attachments reach the engine as an <allegati> block after the text, and images also as
images to view; the chat shows the text without the block and the files as references."""

import re
from pathlib import PurePath

from .regia import with_regia

BLOCK = re.compile(r"\s*<allegati>\n(.*?)\n</allegati>\s*$", re.DOTALL)


def entry(path):
    return {"path": path, "name": PurePath(path).name}


def with_files(text, paths):
    if not paths:
        return text
    listed = "\n".join(f"- {path}" for path in paths)
    return f"{text}\n\n<allegati>\n{listed}\n</allegati>"


def split_files(text):
    """The text without the block, and the files it listed as {path, name}."""
    found = BLOCK.search(text)
    if found is None:
        return text, []
    lines = found[1].splitlines()
    return text[: found.start()], [entry(line[2:]) for line in lines if line.startswith("- ")]


def message(text, files, sounds=False):
    return with_regia(with_files(text, [f["path"] for f in files]), sounds)


def turn_input(text, files, sounds=False):
    """A Codex turn input: the full text, then each image as a localImage."""
    return [
        {"type": "text", "text": message(text, files, sounds), "text_elements": []},
        *({"type": "localImage", "path": f["path"]} for f in files if f["kind"] == "image"),
    ]
