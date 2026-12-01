import asyncio

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from ..voice.models import model_catalog
from ..voice.settings import VoiceSettings, catalog, load_settings, save_settings

router = APIRouter()


@router.get("/api/voice")
async def voice_settings():
    return {
        "settings": load_settings().model_dump(),
        "profiles": catalog(),
        "models": await asyncio.to_thread(model_catalog),
    }


@router.put("/api/voice")
async def update_voice(settings: VoiceSettings):
    try:
        save_settings(settings)
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)
    return settings.model_dump()
