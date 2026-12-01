from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from ..engines.base import EngineError
from ..runtime import runtime

router = APIRouter()


class Group(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    members: list[str] = Field(min_length=1, max_length=100)


class SuggestedGroup(BaseModel):
    members: list[str] = Field(min_length=2, max_length=100)


class Suggestions(BaseModel):
    suggestions: list[SuggestedGroup] = Field(min_length=1, max_length=1000)


@router.get("/api/catalog")
async def common_catalog():
    return await runtime.projects.catalog()


@router.post("/api/catalog/groups")
async def create_group(group: Group):
    return await save_group(None, group)


@router.post("/api/catalog/groups/suggestions")
async def accept_suggestions(batch: Suggestions):
    try:
        return await runtime.projects.accept_suggestions(
            [suggestion.model_dump() for suggestion in batch.suggestions]
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.put("/api/catalog/groups/{group_id}")
async def save_group(group_id: str | None, group: Group):
    try:
        return {"id": await runtime.projects.save(group_id, group.name, group.members)}
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.delete("/api/catalog/groups/{group_id}")
async def delete_group(group_id: str):
    try:
        runtime.projects.delete(group_id)
        return {"deleted": group_id}
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/api/catalog/threads")
async def common_threads(
    projectId: str | None = None,
    search: str = Query(default="", max_length=200),
    cursor: str | None = None,
):
    try:
        return await runtime.projects.threads(project_id=projectId, search=search, cursor=cursor)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


def engine(engine_id):
    if runtime.session is not None and engine_id in {None, runtime.session.engine.id}:
        return runtime.session.engine
    try:
        return runtime.engines.get(engine_id or runtime.engines.available()[0].id)
    except (IndexError, ValueError) as exc:
        raise EngineError(str(exc) or "Nessun motore disponibile.") from exc


@router.get("/api/projects")
async def projects(engine_id: str | None = Query(default=None, alias="engine")):
    return {"data": await engine(engine_id).projects()}


@router.get("/api/threads")
async def threads(
    projectId: str | None = None,
    search: str = Query(default="", max_length=200),
    cursor: str | None = None,
    engine_id: str | None = Query(default=None, alias="engine"),
):
    return await engine(engine_id).threads(project_id=projectId, search=search, cursor=cursor)


@router.get("/api/threads/{thread_id}/history")
async def thread_history(
    thread_id: str,
    cursor: str | None = None,
    engine_id: str | None = Query(default=None, alias="engine"),
):
    return await engine(engine_id).history(thread_id, cursor)
