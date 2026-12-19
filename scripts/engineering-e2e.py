"""Exercise the built studio, account login, provider adapters, method store and files.

npm run build
python -m pip install -r scripts/requirements-pdf-qa.txt playwright
python -m playwright install chromium
python scripts/engineering-e2e.py dist [--out /tmp/studio-qa]

All browser traffic goes through a pipe to local Workers. Synthetic replies exercise
the real provider parsers and budget checks, without testing live model quality.
"""
import argparse
import base64
import hashlib
import io
import wave
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile
import xml.etree.ElementTree as ET

from playwright.sync_api import sync_playwright, expect

measure_project = importlib.import_module("measure-pattern-pdf").measure_project


def run(bridge, browser, out, mobile, repair):
    def receive():
        while True:
            packet = bridge.stdout.readline()
            assert packet, "Worker bridge exited"
            result = json.loads(packet)
            if "event" not in result:  # Skip Worker audit logs.
                return result

    def exchange(payload):
        bridge.stdin.write(json.dumps(payload) + "\n")
        bridge.stdin.flush()
        return receive()

    config = receive()
    origin = config["origin"]
    messages, errors = [], []

    def handle(route):
        req = route.request
        if not req.url.startswith(origin + "/"):
            errors.append("Unexpected external load")
            return route.abort()
        if req.url.endswith("/api/design/transcribe"):
            errors.append("Audio sent without the explicit second click")
            return route.abort()
        headers = {k: v for k, v in req.all_headers().items()
                   if k not in ("host", "content-length", "accept-encoding") and not k.startswith(":")}
        reply = exchange(dict(url=req.url, method=req.method, headers=headers, body=req.post_data))
        data = base64.b64decode(reply["body"])
        if req.method == "POST" and req.url.endswith("/api/design"):
            messages.append((json.loads(req.post_data), json.loads(data)))
        if reply["status"] >= 400:
            errors.append((req.url, reply["status"], data[:140]))
        route.fulfill(status=reply["status"], headers=reply["headers"], body=data)

    context = browser.new_context(viewport=dict(width=393, height=852) if mobile else dict(width=1366, height=880),
                                  has_touch=mobile, is_mobile=mobile, service_workers="block", accept_downloads=True)
    context.route("**/*", handle)
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(12000)

    def click(name):
        page.get_by_role("button", name=name, exact=True).first.click()

    def snap(name):
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        page.screenshot(path=out / (name + ".png"), animations="disabled")

    def send(text):
        start = len(messages)
        page.get_by_role("textbox", name="Project description").fill(text)
        click("Send")
        expect(page.locator(".at-pending")).to_have_count(0, timeout=40000)
        if page.locator(".at-error").count():
            raise AssertionError(page.locator(".at-error").inner_text())
        expect(page.get_by_role("button", name="Print", exact=True).first).to_be_visible()
        editing = start > 0
        if repair and not start:
            assert len(messages) == 5
            (_, broken), (retry, thin), (view, revise), (fix, full), _ = messages
            assert not broken.get("methodTicket") and retry["state"].get("feedback")
            assert thin["methodTicket"] == view["state"]["methodTicket"]
            assert revise["check"]["verdict"] == "revise" and not revise["learned"]
            assert revise["check"]["correction"] in fix["state"]["feedback"]
            assert thin["turn"]["concept"]["depth"] == 60 and full["turn"]["concept"]["depth"] == 80
            start += 3
        assert len(messages) == start + 2, "Expected a plan and an assembled preview review"
        (query, plan), (review, check) = messages[start:]
        assert query["state"]["engineering"] == 1
        assert query["provider"] == ("anthropic" if mobile else "openai")
        assert plan["turn"]["concept"]["tool"]["method"] == "program"
        assert review["preview"]["base64"] and check["check"]["verdict"] == "consistent"
        if editing:
            # A size-only revision may reuse the method. The same account
            # cannot award it another vote by simply resizing its cuts.
            assert not plan.get("methodTicket") and not review["state"].get("methodTicket")
            assert check["learned"] is False
        else:
            assert plan["methodTicket"] == review["state"]["methodTicket"]
            assert review["state"]["methodTicket"] not in page.locator("body").inner_text()
            assert check["learned"] is True
        return plan

    def verify_files(label):
        click("Print")
        page.locator(".at-make select").last.select_option("letter")
        with page.expect_download(timeout=45000) as download:
            click("Download kit ZIP")
        kit = out / (label + ".zip")
        download.value.save_as(kit)
        with zipfile.ZipFile(kit) as z:
            manifest = json.loads(z.read("manifest.json"))
            assert manifest["paper"] == "letter" and len(manifest["files"]) == 4
            for entry in manifest["files"]:
                assert hashlib.sha256(z.read(entry["path"])).hexdigest() == entry["sha256"]
            pdf = out / (label + ".pdf")
            svg = out / (label + ".svg")
            for path, prefix in [(pdf, "03-pattern"), (svg, "04-vector")]:
                path.write_bytes(z.read(next(n for n in z.namelist() if n.startswith(prefix))))
        click("My projects")
        with page.expect_download() as download:
            page.locator(".at-file").first.get_by_role("button", name=re.compile("Download project")).click()
        page.keyboard.press("Escape")
        project = out / (label + ".json")
        download.value.save_as(project)
        saved = json.loads(project.read_bytes())
        assert "methodTicket" not in json.dumps(saved)
        assert sum(p["cutQty"] for p in saved["pieces"]) == 3
        assert any(item["item"] == "Stuffing" for item in saved["techPack"]["notions"])
        proof = measure_project(project, svg, pdf)
        assert proof["passed"], proof["issues"][:3]
        pieces = ET.parse(svg).findall(".//*[@data-piece-key]")
        assert sum(int(p.attrib["data-cut-qty"]) for p in pieces) == 3
        return manifest["issue"], sorted((p.attrib["data-seam-path"], p[0].attrib["d"]) for p in pieces)

    try:
        page.goto(origin + "/")
        page.locator("input[type=email]").first.fill(config["member"])
        page.locator("input[type=password]").first.fill(config["password"])
        click("Sign in")
        page.locator('button[title="Designer and units"]').first.click()
        click("Claude" if mobile else "OpenAI")
        page.keyboard.press("Escape")
        if mobile:
            # Press before typing. Hiding the home sample on button focus
            # used to move this control away from the release position.
            click("Voice input")
            target = io.BytesIO()
            with wave.open(target, "wb") as audio:
                audio.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
                audio.writeframes(bytes(32000))
            page.get_by_label("Choose voice recording").set_input_files({
                "name": "local.wav", "mimeType": "audio/wav", "buffer": target.getvalue()})
            expect(page.get_by_role("button", name="Send clip to OpenAI")).to_be_visible()
            snap("voice-consent")
            click("Close voice input")
            assert not messages
            expect(page.get_by_role("textbox", name="Project description")).to_have_value("")
            click("Draw outline")
            expect(page.locator(".atc-board")).to_be_visible()
            page.keyboard.press("Escape")
        first = send("Make a jade oval cushion with an amber gusset.")
        assert first["context"]["methods"] == []
        snap("create")
        original = verify_files("first")
        edit = send("Make the gusset thicker by 25 mm.")
        assert edit["turn"]["concept"]["depth"] == first["turn"]["concept"]["depth"] + 25
        assert any(m["method"] == "program" for m in edit["context"]["methods"])
        snap("edit")
        updated = verify_files("edit")
        assert original[0] != updated[0] and original[1] != updated[1]
        page.reload()
        click("My projects")
        page.locator(".at-file").first.locator("button").first.click()
        assert verify_files("reopened") == updated
        snap("reopened")
        click("Studio menu")
        click("Construction library")
        page.get_by_label("Construction to find").fill("Gusseted oval cushion")
        click("Search methods")
        click("Load these panels")
        snap("methods")
        page.get_by_label("Width (mm)",exact=True).fill("440")
        click("Draft panels")
        expect(page.locator(".at-heading strong")).to_have_text("Recalculated panels",timeout=20000)
        assert not page.locator(".at-error").count()
        click("Studio menu")
        click("Construction library")
        click("Rounded box")
        click("Draft panels")
        expect(page.locator(".at-heading strong")).to_have_text("Rounded box with contrast sidewall",timeout=20000)
        assert not page.locator(".at-error").count()
        snap("box")
        assert not errors, errors
        expected = dict(plans=4, reviews=3) if repair else dict(plans=2, reviews=2)
        assert exchange(dict(done=True)) == expected
        if repair:
            print("PASS automatic open-shell rejection, retry, review-driven correction and re-review")
        print("PASS sign-in, create, visual review, learned method reuse, edit, save/reopen, ZIP hashes and measured PDF/SVG")
    except Exception:
        page.screenshot(path=out / "failure.png")
        print("Errors", errors)
        print(page.locator("body").inner_text()[:650])
        raise
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--mobile", action="store_true", help="Use a phone viewport and Claude wire fixtures")
    parser.add_argument("--repair", action="store_true", help="Start with a broken shell and require visual correction")
    args = parser.parse_args()
    assert (args.dist / "index.html").is_file(), "Build the client before running the browser harness"
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as api:
        out = args.out or Path(tmp)
        out.mkdir(exist_ok=True, parents=True)
        browser = api.chromium.launch(args=["--enable-unsafe-swiftshader", "--host-resolver-rules=MAP * ~NOTFOUND"])
        proc = subprocess.Popen(["node", "--import", "tsx", "scripts/engineering-e2e.mjs", "--bridge", str(args.dist)] +
                                (["--repair"] if args.repair else []),
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1,
                                env={k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR") if k in os.environ})
        try:
            run(proc, browser, out, args.mobile, args.repair)
        finally:
            proc.stdin.close()
            browser.close()
            assert proc.wait(timeout=15) == 0


if __name__ == "__main__":
    main()
