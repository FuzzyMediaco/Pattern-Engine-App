"""Reopen the published portable projects offline in Studio and compare the resulting cutting files."""

import argparse
import gzip
import hashlib
import json
import xml.etree.ElementTree as ET
from pathlib import Path

import fitz
from playwright.sync_api import Error as BrowserError, sync_playwright


def sha256(content):
    return hashlib.sha256(content).hexdigest()


def path_geometry(content):
    return [
        element.get("d")
        for element in ET.fromstring(content).iter()
        if element.tag.endswith("}path")
    ]


def download(page, name):
    with page.expect_download(timeout=80000) as transfer:
        page.get_by_role("button", name=name, exact=True).click()
    return Path(transfer.value.path()).read_bytes()


def test_project(browser, html, folder):
    context = browser.new_context(
        viewport={"width": 1440, "height": 960}, offline=True, accept_downloads=True
    )
    try:
        page = context.new_page()
        page.set_default_timeout(20000)
        errors = []
        external = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "request",
            lambda r: (
                external.append(r.url)
                if r.url.startswith(("http://", "https://"))
                else None
            ),
        )
        page.goto(html, wait_until="domcontentloaded")
        nav = page.get_by_role("navigation", name="Main navigation")
        nav.get_by_role("button", name="Library & QA").click()
        raw = gzip.decompress((folder / "project.json.gz").read_bytes())
        project = json.loads(raw)
        page.get_by_label("Import project JSON").set_input_files(
            {"name": "pattern.json", "mimeType": "application/json", "buffer": raw}
        )
        page.get_by_role("button", name="Assembly", exact=True).click()
        page.locator("canvas").first.wait_for()
        paper = page.get_by_role("combobox", name="Print Paper Format")
        if not paper.is_visible():
            page.get_by_role("button", name="Options", exact=True).click()
        paper.select_option("a0")
        svg, pdf = download(page, "SVG"), download(page, "Print PDF")
        expected_pages = json.loads((folder / "pdf-measurements.json").read_text())[
            "pageCount"
        ]
        with fitz.open(stream=pdf, filetype="pdf") as document:
            assert (
                len(document) == expected_pages and "100 mm" in document[0].get_text()
            )
        exported = path_geometry(svg)
        assert exported and exported == path_geometry(
            (folder / "pattern.svg").read_bytes()
        )
        # Chromium can report navigator.onLine=true for a local file even
        # while the browser transport is disconnected. Verify the transport.
        probe = context.new_page()
        try:
            probe.goto("http://127.0.0.1:3143/", timeout=5000)
        except BrowserError as err:
            assert "net::ERR_INTERNET_DISCONNECTED" in str(err), str(err)
        else:
            raise AssertionError("Offline browser reached the network")
        assert not errors, errors
        assert not external, external
        return {
            "id": folder.name,
            "projectSha256": sha256(raw),
            "shapes": len(project["pieces"]),
            "svgPathCount": len(exported),
            "a0Pages": expected_pages,
            "openedAssembly": True,
            "offline": True,
        }
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path, help="Built self-contained HTML release.")
    parser.add_argument(
        "--gallery", type=Path, default=Path("docs/qa/live-provider-gallery")
    )
    parser.add_argument(
        "--case",
        action="append",
        help="Limits the selection to the named gallery folders.",
    )
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    target = args.html.resolve(strict=True)
    report = {
        "browser": "Chromium",
        "htmlSha256": sha256(target.read_bytes()),
        "samples": [],
    }
    ids = args.case or [
        r["id"]
        for r in json.loads((args.gallery / "results.json").read_text())["samples"]
    ]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
            ]
        )
        try:
            for name in ids:
                row = test_project(browser, target.as_uri(), args.gallery / name)
                report["samples"].append(row)
                print(
                    f"{name} reopened offline with {row['shapes']} shapes, {row['svgPathCount']} SVG paths and {row['a0Pages']} A0 pages",
                    flush=True,
                )
        finally:
            browser.close()
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
