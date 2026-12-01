import hashlib
import logging
import subprocess
import tempfile
import threading
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Query
from fastapi.responses import FileResponse, JSONResponse

from ..runtime import runtime
from ..voice.settings import ROOT as DATA

logger = logging.getLogger(__name__)
CACHE = DATA / "cache"
OFFICE = {".pptx", ".ppt", ".odp", ".docx", ".doc", ".odt"}
converting = threading.Lock()
router = APIRouter()


def as_pdf(source):
    """LibreOffice converts each version of a file once; the PDF stays in .ugo/cache."""
    key = hashlib.sha256(f"{source}:{source.stat().st_mtime_ns}".encode()).hexdigest()[:32]
    pdf = CACHE / f"{key}.pdf"
    # Two soffice runs on the same profile interfere: one conversion at a time.
    with converting:
        if not pdf.exists():
            CACHE.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=CACHE) as folder:
                subprocess.run(
                    [
                        "soffice",
                        f"-env:UserInstallation={(CACHE / 'soffice').as_uri()}",
                        "--headless",
                        "--convert-to",
                        "pdf",
                        "--outdir",
                        folder,
                        str(source),
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=120,
                )
                (Path(folder) / f"{source.stem}.pdf").replace(pdf)
    return pdf


# Synchronous on purpose: FastAPI runs it in a thread, so disk and soffice never block the loop.
@router.get("/api/file")
def workspace_file(path: str, as_: Literal["pdf"] | None = Query(default=None, alias="as")):
    # The screen shows whatever the model points at, anywhere: Codex already reads the whole Mac.
    # Relative paths start from the conversation folder; absolute and ~ paths work too.
    root = Path(runtime.session.cwd if runtime.session else runtime.cwd)
    target = (root / Path(path).expanduser()).resolve()
    if not target.is_file():
        return JSONResponse({"error": f"Il file non esiste: {path}"}, status_code=404)
    if as_ == "pdf" and target.suffix.lower() in OFFICE:
        try:
            target = as_pdf(target)
        except (OSError, subprocess.SubprocessError) as exc:
            logger.exception("PDF conversion failed")
            return JSONResponse(
                {"error": f"Non riesco a convertire il file in PDF: {exc}"}, status_code=500
            )
    return FileResponse(target)
