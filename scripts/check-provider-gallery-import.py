"""Reopen the published project files in the signed-in studio and compare the resulting cutting files."""

import argparse
import gzip
import hashlib
import json
import xml.etree.ElementTree as ET
from pathlib import Path

from hosted_studio_fixture import open_pattern_export, open_studio

import fitz
from playwright.sync_api import sync_playwright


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


def test_project(browser, url, folder):
    context = browser.new_context(
        viewport={"width": 1440, "height": 960}, service_workers='block', accept_downloads=True
    )
    try:
        page = context.new_page()
        page.set_default_timeout(20000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        external = open_studio(page, url)
        nav = page.get_by_role("navigation", name="Main navigation")
        nav.get_by_role("button", name="Library & QA").click()
        raw = gzip.decompress((folder / "project.json.gz").read_bytes())
        project = json.loads(raw)
        page.get_by_label("Import project JSON").set_input_files(
            {"name": "pattern.json", "mimeType": "application/json", "buffer": raw}
        )
        page.get_by_role("button", name="Assembly", exact=True).click()
        page.locator("canvas").first.wait_for()
        panel = open_pattern_export(page)
        paper = panel.get_by_role("combobox", name="Print Paper Format")
        paper.select_option("a0")
        pdf = download(page, "Print PDF")
        panel.get_by_label("File format", exact=True).select_option("svg")
        svg = download(page, "Download SVG")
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
        assert not errors, errors
        assert not external, external
        return {
            "id": folder.name,
            "projectSha256": sha256(raw),
            "shapes": len(project["pieces"]),
            "svgPathCount": len(exported),
            "a0Pages": expected_pages,
            "openedAssembly": True,
            "signedIn": True,
        }
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", help="Local studio website URL")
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
    target = args.url
    report = {
        "browser": "Chromium",
        "studioUrl": target,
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
                row = test_project(browser, target, args.gallery / name)
                report["samples"].append(row)
                print(
                    f"{name} reopened after sign-in with {row['shapes']} shapes, {row['svgPathCount']} SVG paths and {row['a0Pages']} A0 pages",
                    flush=True,
                )
        finally:
            browser.close()
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
