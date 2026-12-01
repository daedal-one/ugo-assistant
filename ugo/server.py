"""The app: starts shared processes, accepts only local requests, mounts routes and interface."""

import asyncio
import contextlib
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .engines.base import EngineError
from .host import local_host
from .routes import avatars, catalog, files, socket, uploads, voice, web
from .runtime import runtime

ROOT = Path(__file__).resolve().parent.parent


@contextlib.asynccontextmanager
async def lifespan(app):
    startup = asyncio.create_task(runtime.start())
    yield
    startup.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await startup
    await runtime.close()


app = FastAPI(lifespan=lifespan)


@app.middleware("http")
async def check_host(request, call_next):
    if not local_host(request.headers.get("host", "")):
        return JSONResponse({"error": "Host non consentito"}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@app.get("/api/status")
async def status():
    return {"ready": runtime.ready, "error": runtime.error}


@app.exception_handler(EngineError)
@app.exception_handler(TimeoutError)
async def catalog_error(request, exc):
    message = str(exc) or "Il motore non ha risposto in tempo."
    return JSONResponse({"error": message}, status_code=503)


for area in (avatars, voice, catalog, files, uploads, web, socket):
    app.include_router(area.router)

# Without a built interface the API still answers; only "/" fails until web/dist exists.
app.mount(
    "/", StaticFiles(directory=ROOT / "web" / "dist", html=True, check_dir=False), name="web"
)
