"""Small spoken chunks, without reading markdown syntax or splitting decimals and commands."""

import re

from ..voice.text import ABBREVIATION

SOFT_LIMIT = 240
HARD_LIMIT = 420

# A regia command is atomic and the voice does not read it.
COMMAND = re.compile(r"\[\[.*?\]\]")
# A complete command, or the start of one that the next delta will complete.
ATOM = re.compile(r"\[\[.*?(?:\]\]|\Z)|\[\Z")


FENCE = re.compile(r"(?m)^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*(?=\n|$)")
OPEN_FENCE = re.compile(r"(?m)^[ \t]*```")

# A link is shown in the chat; the voice reads its name, never the address.
LINK = re.compile(r"\[([^\]]*)\]\([^)\s]*\)")
URL = re.compile(r"<?https?://[^\s>)]*>?")


def spoken(text):
    text = FENCE.sub(" ", text)
    text = URL.sub(" ", LINK.sub(r"\1", COMMAND.sub(" ", text)))
    return " ".join(re.sub(r"[*#`_]", "", text).split())


class Sentences:
    def __init__(self):
        self.buffer = ""

    def feed(self, delta, final=False):
        self.buffer += delta
        chunks = []
        while self.buffer:
            opening = OPEN_FENCE.search(self.buffer)
            if opening and not self.buffer[: opening.start()].strip():
                block = FENCE.match(self.buffer, opening.start())
                if block is None:
                    if final:
                        self.buffer = ""
                    break
                chunks.append(block.group())
                self.buffer = self.buffer[block.end() :].lstrip("\n")
                continue
            visible, commands = self._mask(final)
            end = self._boundary(visible)
            if end is not None:
                pass
            elif len(visible) > HARD_LIMIT:
                # Prefer a clause boundary; only unpunctuated runs need a word cut.
                clauses = list(re.finditer(r"[,;:]\s+", visible[:HARD_LIMIT]))
                end = clauses[-1].end() if clauses else visible.rfind(" ", 60, HARD_LIMIT)
                if end < 0:
                    end = HARD_LIMIT
                end = next((stop for start, stop in commands if start < end < stop), end)
            elif final:
                end = len(self.buffer)
            else:
                break
            text, self.buffer = self.buffer[:end].strip(), self.buffer[end:]
            if spoken(text) or COMMAND.search(text):
                chunks.append(text)
        return chunks

    def _boundary(self, visible):
        for match in re.finditer(r"(?<=[.!?;:])[\"'»”’)*`]*\s+|\n+", visible):
            if match.end() > HARD_LIMIT:
                break
            prefix = visible[: match.start()]
            if "\n" in match[0]:
                return match.end()
            if prefix.endswith("."):
                abbreviation = list(ABBREVIATION.finditer(prefix))
                if abbreviation and abbreviation[-1].end() == len(prefix):
                    continue
                if re.search(r"\b(?:[A-Z]|es|p)\.$", prefix):
                    continue
            if prefix.endswith((";", ":")) and len(prefix) < SOFT_LIMIT:
                # Screen commands remain timely without chopping ordinary prose at every colon.
                if not self.buffer[match.end() :].startswith("[["):
                    continue
            return match.end()
        return None

    def _mask(self, final):
        """Commands become opaque letters; text after an unfinished one is not cut yet."""
        visible, commands = self.buffer, []
        opening = OPEN_FENCE.search(visible)
        if opening:
            visible = visible[: opening.start()]
        # A fence opener can itself arrive across several deltas.
        partial = re.search(r"(?m)^[ \t]*`{1,2}$", visible)
        if partial and not final:
            visible = visible[: partial.start()]
        for match in ATOM.finditer(visible):
            start, stop = match.span()
            if match.group().endswith("]]"):
                commands.append((start, stop))
                visible = visible[:start] + "x" * (stop - start) + visible[stop:]
            elif not final:
                return visible[:start], commands
        return visible, commands
