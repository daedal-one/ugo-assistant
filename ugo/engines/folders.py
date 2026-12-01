"""For engines without projects (Claude, ACP): each conversation folder is a project."""

from pathlib import PurePath

from ..conversation.attachments import split_files
from ..conversation.regia import without_regia

HISTORY_PAGE = 50


def project(cwd):
    return {"id": cwd, "name": PurePath(cwd).name or cwd, "roots": [{"path": cwd}]}


def clean(text):
    return split_files(without_regia(text or ""))[0].strip()


def name(text):
    return clean(text)[:120] or "Conversazione senza titolo"


def user_item(item_id, text):
    body, files = split_files(without_regia(text))
    return {"id": item_id, "type": "userMessage", "content": [{"type": "text", "text": body}],
            "files": files}


def agent_item(item_id, text):
    return {"id": item_id, "type": "agentMessage", "text": text}


def history_page(items, cursor):
    """The latest history entries; the cursor leads to earlier ones."""
    end = len(items) if cursor is None else int(cursor)
    start = max(0, end - HISTORY_PAGE)
    return {"items": items[start:end], "nextCursor": str(start) if start > 0 else None}
