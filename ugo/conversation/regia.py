"""The regia reaches the engine ahead of every user message and never appears in the chat."""

import re
from pathlib import Path

TEXT = Path(__file__).with_name("regia.md").read_text().strip()
TAG = re.compile(r"<ugo>.*?</ugo>\s*", re.DOTALL)
# The «suoni:sì» and «suoni:no» lines apply according to the vocal sounds preference.
SOUNDS = re.compile(r"(?m)^suoni:(sì|no) (.*\n?)")


def regia(sounds):
    keep = "sì" if sounds else "no"
    return SOUNDS.sub(lambda m: m[2] if m[1] == keep else "", TEXT)


BLOCK = regia(sounds=False)


def with_regia(text, sounds=False):
    return f"{regia(sounds)}\n\n{text}"


def without_regia(text):
    return TAG.sub("", text)
