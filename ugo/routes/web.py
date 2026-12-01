"""Web pages for the dossier: public addresses only, never scripts executed on Ugo."""

import asyncio
import html
import ipaddress
import re

import httpx
from fastapi import APIRouter
from fastapi.responses import JSONResponse, Response

CSP = "script-src 'none'; frame-ancestors 'self'"
router = APIRouter()


async def blocked(url):
    """Only http(s) towards public addresses: a page must not reach this Mac or its network."""
    if url.scheme not in {"http", "https"} or not url.host:
        return True
    infos = await asyncio.get_running_loop().getaddrinfo(url.host, None)
    addresses = {ipaddress.ip_address(info[4][0]) for info in infos}
    return any(not address.is_global or address.is_multicast for address in addresses)


def with_base(page, url):
    """Relative links and resources of the page point to its site, not to Ugo."""
    base = f'<base href="{html.escape(url)}">'.encode()
    head = re.search(rb"<head\b[^>]*>", page, re.IGNORECASE)
    if head:
        return page[: head.end()] + base + page[head.end() :]
    start = re.match(rb"\s*(<!doctype[^>]*>\s*)?(<html\b[^>]*>)?", page, re.IGNORECASE).end()
    return page[:start] + b"<head>" + base + b"</head>" + page[start:]


@router.get("/api/web")
async def web_page(url: str):
    try:
        target = httpx.URL(url)
        async with httpx.AsyncClient(timeout=15) as client:
            # Every hop is checked before it is requested: the first request and 5 redirects.
            for _ in range(6):
                if await blocked(target):
                    return JSONResponse({"error": "Indirizzo non consentito."}, status_code=403)
                response = await client.get(target)
                if not response.has_redirect_location:
                    break
                target = response.next_request.url
            else:
                return JSONResponse({"error": "Troppi reindirizzamenti."}, status_code=502)
    except (httpx.HTTPError, httpx.InvalidURL, OSError) as exc:
        return JSONResponse({"error": f"Non riesco ad aprire la pagina: {exc}"}, status_code=502)
    kind = response.headers.get("content-type", "application/octet-stream")
    # The CSP applies to every type: even an SVG opened on its own must not run scripts on Ugo.
    headers = {"content-type": kind, "content-security-policy": CSP}
    if not kind.lower().startswith("text/html"):
        return Response(response.content, response.status_code, headers=headers)
    page = with_base(response.content, str(response.url))
    return Response(page, response.status_code, headers=headers)
