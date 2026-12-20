"""Run synthetic browser journeys in a signed-in Worker pair. Paid traffic
requires --live-providers and the persistent QA meter. No production writes.
Use --blank to exclude preset tools, references, shared searches and learning.
Keep generated PDFs and raw diagnostics outside the repo."""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import time
import uuid
import zipfile
from playwright.sync_api import sync_playwright, expect

measure_project = importlib.import_module("measure-pattern-pdf").measure_project

def run(browser, args):
    out=args.out
    out.mkdir(parents=True, exist_ok=True)
    if (out / "events.jsonl").exists():
        raise ValueError("Give every trial a fresh destination")
    live=args.live_providers
    if live and args.provider=="device":
        raise ValueError("No API is used in device mode")
    keys=["PATH","HOME","TMPDIR"]
    if live:
        keys+=["OPENAI_API_KEY","ANTHROPIC_API_KEY","ANTHROPIC_WORKSPACE_ID","HTTP_PROXY","HTTPS_PROXY","NO_PROXY","NODE_EXTRA_CA_CERTS","SSL_CERT_FILE"]
    env={k:os.environ[k] for k in keys if k in os.environ}
    trial=str(uuid.uuid4())
    if args.voice and not live:
        raise ValueError("Synthetic voice trials require metered transcription")
    if live:
        env["ATELIER_TRIAL_ID"]=trial
        if args.voice:
            env["ATELIER_VOICE_TEST"]="synthetic"
        env.update(ATELIER_LIVE_QA="synthetic-only",NODE_USE_ENV_PROXY="1",NODE_USE_SYSTEM_CA="1")
    bridge=subprocess.Popen(["node","--import","tsx","scripts/engineering-e2e.mjs","--atelier-pilot" if live else "--bridge",str(args.dist)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,bufsize=1,env=env)
    def record(data):
        with (out/"events.jsonl").open("a") as f:
            f.write(json.dumps(data)+"\n")
    def receive():
        while True:
            nxt=bridge.stdout.readline()
            if not nxt:
                raise RuntimeError("Worker exited unexpectedly")
            payload=json.loads(nxt)
            if "event" not in payload:
                return payload
            record(payload)
    def rpc(data):
        bridge.stdin.write(json.dumps(data)+"\n")
        bridge.stdin.flush()
        return receive()
    config=receive()
    origin=config["origin"]
    errors=[]
    def route_all(route):
        req=route.request
        if not req.url.startswith(origin+"/"):
            errors.append("External navigation")
            return route.abort()
        headers={k:v for k,v in req.all_headers().items() if k not in ["content-length","accept-encoding","host"] and not k.startswith(":")}
        voice=req.method=="POST" and req.url.endswith("/api/design/transcribe")
        audio=None
        if voice:
            if not args.voice or headers.get("x-pattern-engine-audio-consent")!="openai":
                return route.abort()
            audio=base64.b64encode(req.post_data_buffer).decode()
        body=None if voice else req.post_data
        api=req.method=="POST" and req.url.endswith("/api/design")
        if api:
            msg=json.loads(body)
            if msg.get("stage")!="atelier" or msg["provider"]!=args.provider:
                errors.append("unexpected provider call")
                return route.abort()
            if msg.get('photos') and not msg.get('photoConsent'):
                raise RuntimeError("No consent")
            if args.blank:
                msg["state"]["blind"]=True
                body=json.dumps(msg)
            record(dict(type="request",mode="blank" if args.blank else "normal",phase="review" if msg.get("preview") else "plan",
                        sketch=bool(msg["state"].get("sketch")),feedback=msg["state"].get("feedback")))
        reply=rpc(dict(url=req.url,method=req.method,headers=headers,body=body,voice=audio))
        data=base64.b64decode(reply["body"])
        if api:
            response=json.loads(data)
            record(dict(type="answer",status=reply["status"],**{k:v for k,v in response.items() if k in ["check","turn","model","error","repair","inspect","probe","inspection"]}))
            if args.live_providers and (response.get("learned") or response.get("methodTicket")):
                errors.append("shared learning was enabled")
            if args.blank and (response.get("methodTicket") or response.get("context") or response.get("learned")):
                errors.append("shared state in blank trial")
        if reply["status"]>=400:
            record(dict(type="http",path=req.url.split("?")[0],status=reply["status"]))
            errors.append((req.url,reply["status"]))
        route.fulfill(status=reply["status"],headers=reply["headers"],body=data)
    context=browser.new_context(viewport=dict(width=393,height=852) if args.mobile else dict(width=1366,height=880),
        has_touch=args.mobile,is_mobile=args.mobile,service_workers="block",accept_downloads=True,color_scheme=args.theme)
    context.route("**/*",route_all)
    page=context.new_page()
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.set_default_timeout(15000)
    def click(name):
        page.get_by_role("button",name=name,exact=True).first.click()
    def snap(name):
        page.wait_for_timeout(700)
        page.screenshot(path=out/(name+".png"),animations="disabled",timeout=45000)
        if not page.evaluate("document.body.scrollWidth<=innerWidth"):
            errors.append("Horizontal overflow: "+name)
    def evidence(p):
        # Do not let a title, paint, label or changing ID count as new geometry.
        def fingerprint(row):
            return hashlib.sha256(json.dumps(row,sort_keys=True,separators=(",",":")).encode()).hexdigest()
        joins=p["constructionGraph"]["sizes"][0]["joins"]
        lookup={piece["pieceKey"]:i for i,piece in enumerate(p["pieces"])}
        def side(end):
            return {**end,"piece":lookup[end["piece"]]}
        outlines=[(c["cutQty"],c.get("mirror"),c.get("cutOnFold"),c.get("verticesMm"),
                    c.get("seamAllowanceVerticesMm"),c.get("seamAllowancePathD")) for c in p["pieces"]]
        return dict(geometry=fingerprint(sorted(map(fingerprint,outlines))),
            topology=fingerprint(sorted(fingerprint((side(j["a"]),side(j["b"]),j.get("orientation"),
                      j.get("mechanics"),j.get("easeRatio"))) for j in joins)),
            mechanism=fingerprint(p.get("draftSpec",{}).get("componentDesign",{}).get("motion")))
    def export(name):
        click("My projects")
        with page.expect_download() as dl:
            page.locator(".at-file").first.get_by_role("button",name=re.compile("Download project")).click()
        project=out/(name+".json")
        dl.value.save_as(project)
        page.keyboard.press("Escape")
        p=json.loads(project.read_bytes())
        meta=p["atelier"]
        result=dict(title=p["title"],project=meta["project"],id=p["id"],revision=meta["record"]["issue"],source=meta["source"],state=meta["record"]["state"],pose=meta["record"]["pose"],
                    cuts=sum(piece["cutQty"] for piece in p["pieces"]),steps=len(p["techPack"]["assemblySteps"]),verdict=meta.get("check",{}).get("verdict"))
        result.update(evidence(p))
        if meta["record"]["state"]=="working":
            assert page.get_by_role("button",name="Print",exact=True).first.is_disabled()
            return result
        click("Pattern")
        snap(name+"-pattern")
        click("Print")
        page.locator(".at-make select").last.select_option("letter")
        with page.expect_download(timeout=90000) as dl:
            click("Download kit ZIP")
        bundle=out/(name+".zip")
        dl.value.save_as(bundle)
        with zipfile.ZipFile(bundle) as z:
            manifest=json.loads(z.read("manifest.json"))
            for f in manifest["files"]:
                assert hashlib.sha256(z.read(f["path"])).hexdigest()==f["sha256"]
            assert manifest["issue"]==result["revision"]
            for ext,prefix in [("pdf","03-pattern"),("svg","04-vector")]:
                (out/(name+"."+ext)).write_bytes(z.read(next(n for n in z.namelist() if n.startswith(prefix))))
        click("Assembly")
        # A large PDF can take more than the heartbeat interval to parse.
        # Keep dispatching the browser bridge while measuring the downloaded bytes.
        with ThreadPoolExecutor(max_workers=1) as pool:
            pending=pool.submit(measure_project,project,out/(name+".svg"),out/(name+".pdf"),manifest)
            while not pending.done():
                page.wait_for_timeout(125)
            proof=pending.result()
        (out/(name+"-measure.json")).write_text(json.dumps(proof))
        result.update(measured=proof["passed"],issues=proof["issues"][:3])
        return result
    try:
        record(dict(type="setup",trial=trial,live=live,provider=args.provider,blank=args.blank))
        page.goto(origin+"/")
        page.locator("input[type=email]").first.fill(config["member"])
        page.locator("input[type=password]").first.fill(config["password"])
        click("Sign in")
        page.locator('button[title="Designer and units"]').first.click()
        click(dict(anthropic="Claude",openai="OpenAI",device="On device")[args.provider])
        page.keyboard.press("Escape")
        first=True
        actual=[]
        for i,brief in enumerate(args.briefs):
            name="v"+str(i+1)
            composer=page.get_by_role("textbox",name="Project description")
            if first and args.voice:
                click("Voice input")
                page.get_by_label("Choose voice recording").set_input_files(str(args.voice))
                click("Send clip to OpenAI")
                expect(composer).not_to_have_value("",timeout=75000)
                record(dict(type="transcript",text=composer.input_value()))
                snap("transcript")
            else:
                composer.fill(brief)
            if first and args.sketch:
                click("Draw outline")
                board=page.locator(".atc-board")
                box=board.bounding_box()
                for x,y in json.loads(args.sketch.read_text()):
                    board.click(position={"x":x*box['width'],"y":y*box['height']})
                click("Use outline")
                if args.provider!="device":
                    page.get_by_role("checkbox",name=re.compile("Share drawn contour")).check()
            if first and args.photo:
                page.locator("input[type=file][accept*='image']").first.set_input_files([str(p) for p in args.photo])
                for n,angle in enumerate(args.view or []):
                    page.get_by_label("View for photo "+str(n+1)).select_option(angle)
                page.get_by_role("checkbox",name=re.compile("Share photo")).check()
                snap("references")
            first=False
            start=time.monotonic()
            click("Send")
            expect(page.locator(".at-pending")).to_have_count(0,timeout=450000)
            delay=round(time.monotonic()-start,2)
            snap(name+"-assembly")
            contents=page.locator("body").inner_text()
            (out/(name+"-screen.txt")).write_text(contents)
            info=dict(brief=brief,seconds=delay)
            if page.locator(".at-error").count() or not page.locator(".at-project").count() or page.locator(".at-rejected").count():
                info["interrupted"]=contents[:650]
            else:
                info.update(export(name))
                if actual:
                    previous=actual[-1]
                    info["changes"]=[k for k in ["geometry","topology","mechanism"] if info[k]!=previous[k]]
                    if info["project"]!=previous["project"] or info["id"]==previous["id"] or info["revision"]==previous["revision"]:
                        info["interrupted"]="This change did not yield a distinct revision of the same project."
                        errors.append(info["interrupted"])
            print(name,json.dumps(info)[:900],flush=True)
            actual.append(info)
            record(dict(type="turn",**info))
            if not info.get('id') or info.get('interrupted') or info.get('state')=='working':
                break
        if args.lesson and page.locator(".at-course").count():
            page.locator(".at-course").first.click()
            snap("lesson")
            page.wait_for_timeout(2200)
            snap("lesson-2")
            record(dict(type="lesson",canvas=page.locator(".ls-screen canvas").count(),
                clock=page.locator(".ls-counter").first.inner_text() if page.locator(".ls-counter").count() else None))
            (out/"lesson.txt").write_text(page.locator("body").inner_text()[:2000])
        record(dict(type="browser",errors=errors))
        if errors:
            print("Errors",errors[:2])
        rpc(dict(done=True))
        return actual
    except Exception:
        record(dict(type="browser",errors=errors or ["Session interrupted"]))
        snap("interrupted")
        (out/"interrupted.txt").write_text(page.locator("body").inner_text()[:1700])
        raise
    finally:
        context.close()
        bridge.stdin.close()
        bridge.wait(timeout=25)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("dist",type=Path)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--provider",choices=["device","openai","anthropic"],default="device")
    p.add_argument("--live-providers",action="store_true")
    p.add_argument("--blank",action="store_true")
    p.add_argument("--sketch",type=Path)
    p.add_argument("--voice",type=Path,help="Synthetic audio only, replaces first brief")
    p.add_argument("--photo",type=Path,action="append")
    p.add_argument("--view",action="append",choices=["front","side","back","top","inside","detail"])
    p.add_argument("--mobile",action="store_true")
    p.add_argument("--theme",choices=["light","dark"],default="light")
    p.add_argument("--lesson",action="store_true")
    p.add_argument("briefs",nargs="+")
    args=p.parse_intermixed_args()
    with sync_playwright() as api:
        browser=api.chromium.launch(args=["--enable-unsafe-swiftshader","--host-resolver-rules=MAP * ~NOTFOUND"])
        run(browser,args)
        browser.close()
