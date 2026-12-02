"""Reopen the measured projects through the app library and save the actual WebGL viewport."""

import argparse
import hashlib
import json
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("url")
parser.add_argument("--campaign", type=Path, action="append", required=True)
parser.add_argument("--out", type=Path, required=True)
parser.add_argument("--case", action="append", help="Capture only the named campaign case.")
parser.add_argument("--chromium", default="/usr/bin/chromium")
args = parser.parse_args()
args.out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path=args.chromium,
        args=["--no-sandbox", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    for directory in args.campaign:
        for project in sorted((directory / "after").glob("*/project.json")):
            if args.case and project.parent.name not in args.case:
                continue
            context = b.new_context(
                viewport={"width": 1180, "height": 900}, device_scale_factor=1.25, color_scheme="light"
            )
            page = context.new_page()
            page.goto(args.url, wait_until="networkidle")
            page.get_by_role("navigation", name="Main navigation").get_by_role(
                "button", name=re.compile("Library")
            ).click()
            page.get_by_label("Import project JSON").set_input_files(project)
            assembly = page.get_by_role("button", name=re.compile("^Assembly$|^3D$|^3D Object$"))
            assembly.first.click(timeout=90000)
            canvas = page.locator(".pattern-workspace canvas").first
            canvas.wait_for(state="visible", timeout=90000)
            hide = page.get_by_role("button", name="Hide 3D controls")
            if hide.count() and hide.first.is_visible():
                hide.first.click()
            # Only the viewer canvas is presented in the gallery. Mask the two floating
            # control elements during the screenshot so they do not cover the fabric.
            screenshot_css = """ .pattern-workspace [class*="pointer-events-none absolute"],
            .pattern-workspace button[aria-label="Show 3D controls"] { visibility:hidden !important; } """
            # Stop after several animation frames so resize and controls update are reflected.
            page.evaluate(
                "() => new Promise(resolve=>{let i=0;function tick(){if(++i===18)resolve();else requestAnimationFrame(tick)};tick()})"
            )
            image_path = args.out / (project.parent.name.lower() + "-studio.png")
            canvas.screenshot(path=str(image_path), timeout=90000, style=screenshot_css)
            receipt = {
                "projectSha256": hashlib.sha256(project.read_bytes()).hexdigest(),
                "studioSha256": hashlib.sha256(image_path.read_bytes()).hexdigest(),
            }
            (project.parent / "studio-capture.json").write_text(json.dumps(receipt) + "\n")
            print("Captured WebGL", project.parent.name, flush=True)
            context.close()
    b.close()
