#!/usr/bin/env python3
"""Pattern Studio — local server wrapping the sewing pattern engine."""
from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent
ENGINE = ROOT / "engine" / "scripts"
STATIC = ROOT / "static"

import sys

sys.path.insert(0, str(ENGINE))
from run_request import process_request  # noqa: E402

app = FastAPI(title="Pattern Studio", version="1.0.0")


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/pattern")
def create_pattern(req: dict[str, Any]):
    """Draft + verify a PDF. Returns the file on success, JSON errors otherwise."""
    if not isinstance(req, dict):
        raise HTTPException(status_code=400, detail="Request body must be a JSON object")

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

        # Read into memory so the temp dir can be cleaned up after the response
        data = Path(result["pdf_path"]).read_bytes()
        filename = result["filename"] or "pattern.pdf"

    out = ROOT / "out"
    out.mkdir(exist_ok=True)
    dest = out / filename
    dest.write_bytes(data)
    return FileResponse(
        path=dest,
        media_type="application/pdf",
        filename=filename,
        headers={"X-Pattern-Ok": "1"},
    )


app.mount("/", StaticFiles(directory=str(STATIC), html=True), name="static")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8765"))
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=False)
