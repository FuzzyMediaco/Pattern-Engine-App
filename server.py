#!/usr/bin/env python3
"""Pattern Studio — local server wrapping the sewing pattern engine."""
from __future__ import annotations

import os
import tempfile
import threading
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent
ENGINE = ROOT / "engine" / "scripts"
STATIC = ROOT / "static"

import sys

sys.path.insert(0, str(ENGINE))
from run_request import process_request  # noqa: E402

app = FastAPI(title="Pattern Studio", version="1.0.1")

# Simple per-IP rate limit + global concurrency cap for PDF generation.
_RATE_WINDOW_SEC = 60.0
_RATE_MAX = 6
_MAX_BODY_BYTES = 32_768
_MAX_IN_FLIGHT = 2
_rate_lock = threading.Lock()
_hits: dict[str, deque[float]] = defaultdict(deque)
_in_flight = 0


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip() or "unknown"
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _allow_request(ip: str) -> bool:
    now = time.monotonic()
    with _rate_lock:
        q = _hits[ip]
        while q and now - q[0] > _RATE_WINDOW_SEC:
            q.popleft()
        if len(q) >= _RATE_MAX:
            return False
        q.append(now)
        return True


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/pattern")
async def create_pattern(request: Request):
    """Draft + verify a PDF. Returns the file on success, JSON errors otherwise."""
    global _in_flight

    body = await request.body()
    if len(body) > _MAX_BODY_BYTES:
        raise HTTPException(status_code=413, detail="Request body too large")

    ip = _client_ip(request)
    if not _allow_request(ip):
        return JSONResponse(
            status_code=429,
            content={"ok": False, "messages": ["Too many pattern requests. Wait a minute and try again."]},
        )

    try:
        req: Any = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Request body must be JSON") from None
    if not isinstance(req, dict):
        raise HTTPException(status_code=400, detail="Request body must be a JSON object")

    with _rate_lock:
        if _in_flight >= _MAX_IN_FLIGHT:
            return JSONResponse(
                status_code=429,
                content={"ok": False, "messages": ["Server is busy drafting another pattern. Try again shortly."]},
            )
        _in_flight += 1

    try:
        with tempfile.TemporaryDirectory(prefix="pattern-studio-") as tmp:
            result = process_request(req, tmp)
            if result["code"] == 2:
                return JSONResponse(
                    status_code=400,
                    content={"ok": False, "messages": result["messages"]},
                )
            if result["code"] != 0 or not result["pdf_path"] or not os.path.isfile(result["pdf_path"]):
                return JSONResponse(
                    status_code=422,
                    content={
                        "ok": False,
                        "messages": result["messages"]
                        or ["Pattern checks failed — PDF was not delivered."],
                    },
                )

            data = Path(result["pdf_path"]).read_bytes()
            filename = result["filename"] or "pattern.pdf"
    finally:
        with _rate_lock:
            _in_flight = max(0, _in_flight - 1)

    return Response(
        content=data,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Pattern-Ok": "1",
            "Cache-Control": "no-store",
        },
    )


app.mount("/", StaticFiles(directory=str(STATIC), html=True), name="static")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8765"))
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=False)
