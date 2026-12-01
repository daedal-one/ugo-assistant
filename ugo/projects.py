"""User-owned project groups. Native projects and conversations are never modified."""

import asyncio
import copy
import json
import os
import time
from pathlib import Path
from uuid import uuid4

from .engines.base import EngineError

DATA = Path(__file__).resolve().parents[1] / ".ugo" / "projects.json"
PAGE = 30


def read_groups():
    try:
        return json.loads(DATA.read_text())["groups"]
    except FileNotFoundError:
        return []
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise EngineError("Non riesco a leggere i gruppi di progetti salvati.") from exc


def write_groups(groups):
    DATA.parent.mkdir(parents=True, exist_ok=True)
    temporary = DATA.with_suffix(".tmp")
    try:
        temporary.write_text(json.dumps({"groups": groups}, ensure_ascii=False, indent=2))
        os.replace(temporary, DATA)
    except OSError as exc:
        raise EngineError("Non riesco a salvare i gruppi di progetti.") from exc


def paths(project):
    return {str(Path(r["path"]).expanduser().resolve()) for r in project["roots"]}


def entry(group_id, name, members, *, grouped):
    roots = {r["path"]: r for m in members for r in m["roots"]}
    return {
        "id": group_id,
        "name": name,
        "roots": list(roots.values()),
        "members": members,
        "grouped": grouped,
    }


class Projects:
    def __init__(self, engines):
        self.engines = engines
        self.pages = {}

    async def catalog(self):
        engines = self.engines.available()
        results = await asyncio.gather(
            *(asyncio.wait_for(e.projects(), 10) for e in engines), return_exceptions=True
        )
        sources, warnings = {}, []
        for engine, result in zip(engines, results, strict=True):
            if isinstance(result, BaseException):
                warnings.append(f"{engine.title}: catalogo non disponibile. {result}")
                continue
            for p in result:
                key = f"{engine.id}:{p['id']}"
                sources[key] = {
                    **p,
                    "key": key,
                    "engine": engine.id,
                    "engineTitle": engine.title,
                    "available": True,
                }
        saved = read_groups()
        covered, groups = set(), []
        for group in saved:
            members = []
            for old in group["members"]:
                covered.add(old["key"])
                members.append(sources.get(old["key"], {**old, "available": False}))
            groups.append(entry(group["id"], group["name"], members, grouped=True))
        native = [
            entry(p["key"], p["name"], [p], grouped=False)
            for key, p in sources.items()
            if key not in covered
        ]
        # Pairwise suggestions only: shared roots never trigger transitive merges.
        suggestions = []
        source_list = list(sources.values())
        root_sets = {p["key"]: paths(p) for p in source_list}
        existing = [{m["key"] for m in g["members"]} for g in saved]
        for i, a in enumerate(source_list):
            for b in source_list[i + 1 :]:
                if a["engine"] == b["engine"]:
                    continue
                keys = [a["key"], b["key"]]
                if any(set(keys) <= group for group in existing):
                    continue
                same_path = bool(root_sets[a["key"]] & root_sets[b["key"]])
                if same_path or a["name"].strip().casefold() == b["name"].strip().casefold():
                    reason = "Cartella condivisa" if same_path else "Stesso nome"
                    suggestions.append({"name": a["name"], "members": keys, "reason": reason})
        return {
            "data": groups + native,
            "sources": source_list,
            "suggestions": suggestions,
            "warnings": warnings,
        }

    async def save(self, group_id, name, keys):
        catalog = await self.catalog()
        sources = {p["key"]: p for p in catalog["sources"]}
        groups = read_groups()
        old = next((g for g in groups if g["id"] == group_id), None)
        if group_id and old is None:
            raise ValueError("Questo gruppo non esiste più. Riapra i progetti.")
        # Keep saved references while their engine is offline; reject invented references.
        for g in groups:
            for member in g["members"]:
                sources.setdefault(member["key"], member)
        if not keys or any(key not in sources for key in keys):
            raise ValueError("Scelga almeno un progetto disponibile o già associato.")
        group = {
            "id": group_id or str(uuid4()),
            "name": name.strip(),
            "members": [sources[key] for key in dict.fromkeys(keys)],
        }
        if not group["name"]:
            raise ValueError("Dia un nome al gruppo.")
        write_groups([g for g in groups if g["id"] != group["id"]] + [group])
        return group["id"]

    def delete(self, group_id):
        groups = read_groups()
        if not any(g["id"] == group_id for g in groups):
            raise ValueError("Questo gruppo non esiste più.")
        write_groups([g for g in groups if g["id"] != group_id])

    async def accept_suggestions(self, requested):
        """Accept the displayed pairs in one write, safely retrying an already accepted batch."""
        catalog = await self.catalog()
        sources = {p["key"]: p for p in catalog["sources"]}
        suggestions = {frozenset(s["members"]): s for s in catalog["suggestions"]}
        groups = read_groups()
        existing = [{m["key"] for m in g["members"]} for g in groups]
        created = []
        for item in requested:
            keys = frozenset(item["members"])
            if any(keys <= members for members in existing):
                continue
            if keys not in suggestions:
                raise ValueError("I suggerimenti sono cambiati. Riapra i progetti e riprovi.")
            suggestion = suggestions[keys]
            group = {
                "id": str(uuid4()),
                "name": suggestion["name"],
                "members": [sources[key] for key in suggestion["members"]],
            }
            created.append(group)
            existing.append(keys)
        if created:
            write_groups(groups + created)
        return {"created": len(created), "ids": [g["id"] for g in created]}

    async def choices(self, project_id, engine_id, native_id, cwd):
        """Auto may use only unambiguous native projects in this explicit group and folder."""
        catalog = await self.catalog()
        group = next((p for p in catalog["data"] if p["id"] == project_id), None)
        if group is None:
            raise ValueError("Questo gruppo non esiste più.")
        candidates = {}
        for member in group["members"]:
            if member["available"] and cwd in {r["path"] for r in member["roots"]}:
                candidates.setdefault(member["engine"], []).append(member["id"])
        if native_id not in candidates.get(engine_id, []):
            raise ValueError("Scelga un progetto e una cartella del gruppo.")
        choices = {e: ids[0] for e, ids in candidates.items() if len(ids) == 1}
        choices[engine_id] = native_id
        return choices

    async def threads(self, *, project_id=None, search="", cursor=None):
        now = time.monotonic()
        self.pages = {k: v for k, v in self.pages.items() if v[0] > now}
        warnings = []
        if cursor:
            saved = self.pages.get(cursor)
            if saved is None or saved[1:3] != (project_id, search):
                raise ValueError("L'elenco è scaduto. Riapra i progetti per aggiornarlo.")
            sources = copy.deepcopy(saved[3])
            emitted = set(saved[4])
        else:
            if project_id:
                catalog = await self.catalog()
                project = next((p for p in catalog["data"] if p["id"] == project_id), None)
                if project is None:
                    raise ValueError("Questo progetto non esiste più. Riapra i progetti.")
                warnings.extend(
                    f"{m['engineTitle']}: progetto non disponibile."
                    for m in project["members"]
                    if not m["available"]
                )
                sources = [
                    {"engine": m["engine"], "project": m["id"]}
                    for m in project["members"]
                    if m["available"]
                ]
            else:
                sources = [{"engine": e.id, "project": None} for e in self.engines.available()]
            emitted = set()
            for source in sources:
                source.update(buffer=[], cursor=None, done=False)

        async def fill(source):
            # Empty filtered pages must not hide the following native pages.
            seen = set()
            while not source["buffer"] and not source["done"]:
                try:
                    engine = self.engines.get(source["engine"])
                    page = await asyncio.wait_for(
                        engine.threads(
                            project_id=source["project"], search=search, cursor=source["cursor"]
                        ),
                        10,
                    )
                    source["buffer"] = sorted(
                        [
                            {**t, "engine": engine.id, "engineTitle": engine.title}
                            for t in page["data"]
                        ],
                        key=lambda t: t["updatedAt"],
                        reverse=True,
                    )
                    following = page["nextCursor"]
                    source["done"] = following is None or following in seen
                    seen.add(following)
                    source["cursor"] = following
                except (EngineError, TimeoutError, ValueError) as exc:
                    warnings.append(f"{source['engine']}: {exc}")
                    source["done"] = True

        result = []
        while len(result) < PAGE:
            await asyncio.gather(*(fill(s) for s in sources))
            ready = [s for s in sources if s["buffer"]]
            if not ready:
                break
            source = max(ready, key=lambda s: s["buffer"][0]["updatedAt"])
            thread = source["buffer"].pop(0)
            key = (thread["engine"], thread["id"])
            if key not in emitted:
                result.append(thread)
                emitted.add(key)
        next_cursor = None
        if any(s["buffer"] or not s["done"] for s in sources):
            next_cursor = uuid4().hex
            if len(self.pages) >= 128:
                self.pages.pop(next(iter(self.pages)))
            self.pages[next_cursor] = (now + 600, project_id, search, sources, emitted)
        return {"data": result, "nextCursor": next_cursor, "warnings": warnings}
