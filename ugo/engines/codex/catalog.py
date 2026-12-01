"""Projects and conversation history from the current Codex app-server API."""

import asyncio
import copy
import time
from uuid import uuid4

from ...conversation.attachments import split_files
from ...conversation.regia import without_regia

PAGE = 30


class Catalog:
    def __init__(self, codex):
        self.codex = codex
        self.pages = {}

    async def projects(self):
        projects, cursor = [], None
        while True:
            page = await self.codex.call("project/list", {"limit": 100, "cursor": cursor})
            projects.extend({k: p[k] for k in ("id", "name", "roots")} for p in page["data"])
            cursor = page["nextCursor"]
            if cursor is None:
                return projects

    async def project(self, project_id):
        result = await self.codex.call("project/read", {"projectId": project_id})
        return result["project"]

    async def threads(self, *, project_id=None, search="", cursor=None):
        if project_id is None:
            return await self._threads({}, search, cursor)

        now = time.monotonic()
        self.pages = {key: page for key, page in self.pages.items() if page[0] > now}
        if cursor:
            saved = self.pages.get(cursor)
            if saved is None or saved[1:3] != (project_id, search):
                raise ValueError("L'elenco è scaduto. Riapra i progetti per aggiornarlo.")
            sources, emitted = copy.deepcopy(saved[3]), set(saved[4])
        else:
            project = await self.project(project_id)
            roots = list(dict.fromkeys(r["path"] for r in project["roots"]))
            filters = [{"projectId": project_id}]
            # Older desktop sessions have a cwd but no projectId. Match exact project
            # roots only, without pulling in sessions explicitly assigned elsewhere.
            if roots:
                filters.append({"projectId": None, "cwd": roots})
            sources = [
                {"filters": f, "cursor": None, "buffer": [], "done": False, "seen": set()}
                for f in filters
            ]
            emitted = set()

        async def fill(source):
            while not source["buffer"] and not source["done"]:
                page = await self._threads(source["filters"], search, source["cursor"])
                source["buffer"] = sorted(
                    page["data"], key=lambda t: t["updatedAt"], reverse=True
                )
                following = page["nextCursor"]
                source["done"] = following is None or following in source["seen"]
                source["seen"].add(following)
                source["cursor"] = following

        result = []
        while len(result) < PAGE:
            await asyncio.gather(*(fill(s) for s in sources))
            ready = [s for s in sources if s["buffer"]]
            if not ready:
                break
            source = max(ready, key=lambda s: s["buffer"][0]["updatedAt"])
            thread = source["buffer"].pop(0)
            if thread["id"] not in emitted:
                result.append(thread)
                emitted.add(thread["id"])
        next_cursor = None
        if any(s["buffer"] or not s["done"] for s in sources):
            next_cursor = uuid4().hex
            if len(self.pages) >= 128:
                self.pages.pop(next(iter(self.pages)))
            self.pages[next_cursor] = (now + 600, project_id, search, sources, emitted)
        return {"data": result, "nextCursor": next_cursor}

    async def _threads(self, filters, search, cursor):
        params = {
            "limit": PAGE,
            "cursor": cursor,
            "searchTerm": search,
            "sortKey": "updated_at",
            "modelProviders": [],
            "useStateDbOnly": True,
            **filters,
        }
        page = await self.codex.call("thread/list", params)
        return {"data": [thread_summary(t) for t in page["data"]], "nextCursor": page["nextCursor"]}

    async def thread(self, thread_id):
        result = await self.codex.call("thread/read", {"threadId": thread_id})
        return result["thread"]

    async def history(self, thread_id, cursor=None):
        page = await self.codex.call(
            "thread/items/list",
            {
                "threadId": thread_id,
                "sortDirection": "desc",
                "limit": 50,
                "cursor": cursor,
            },
        )
        items = [
            entry["item"]
            for entry in reversed(page["data"])
            if entry["item"]["type"] in {"userMessage", "agentMessage"}
        ]
        for item in items:
            if item["type"] == "userMessage":
                item["files"] = []
                for part in item["content"]:
                    if part["type"] == "text":
                        part["text"], files = split_files(without_regia(part["text"]))
                        item["files"] += files
        return {
            "items": items,
            "nextCursor": page["nextCursor"],
        }


def thread_summary(thread):
    return {
        "id": thread["id"],
        "name": thread["name"]
        or split_files(without_regia(thread["preview"]))[0][:120]
        or "Conversazione senza titolo",
        "cwd": thread["cwd"],
        "projectId": thread["projectId"],
        "updatedAt": thread["updatedAt"],
        "status": thread["status"],
    }
