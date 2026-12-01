from ..folders import agent_item, history_page, name, project, user_item

PAGE = 30
# Claude marks an interruption this way, as if the user had written it: it is hidden from the chat.
INTERRUPTED = "[Request interrupted by user"


def projects(sessions):
    """One folder per cwd, taken from its most recent conversation."""
    seen = {}
    for info in sorted(sessions, key=lambda s: s.last_modified, reverse=True):
        if info.cwd and info.cwd not in seen:
            seen[info.cwd] = project(info.cwd)
    return list(seen.values())


def thread_summary(info):
    return {
        "id": info.session_id,
        "name": name(info.custom_title or info.summary),
        "cwd": info.cwd,
        "projectId": info.cwd,
        "updatedAt": info.last_modified // 1000,
        "status": {"type": "idle"},
    }


def page(sessions, search, cursor):
    """A page of conversations, searched by title, most recent first."""
    found = [thread_summary(s) for s in sessions if s.cwd]
    found.sort(key=lambda t: t["updatedAt"], reverse=True)
    if search:
        found = [t for t in found if search.casefold() in t["name"].casefold()]
    start = int(cursor or 0)
    end = start + PAGE
    return {"data": found[start:end], "nextCursor": str(end) if end < len(found) else None}


def text_of(content):
    if isinstance(content, str):
        return content
    return "\n".join(b.get("text", "") for b in content or [] if b.get("type") == "text")


def history(messages, cursor):
    """Text messages only; tool results and internal steps are left out."""
    items = []
    for message in messages:
        text = text_of(message.message.get("content"))
        if not text.strip() or text.startswith(INTERRUPTED):
            continue
        if message.type == "user":
            items.append(user_item(message.uuid, text))
        elif message.type == "assistant":
            items.append(agent_item(message.uuid, text))
    return history_page(items, cursor)
