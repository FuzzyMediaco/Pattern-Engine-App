"""Run synthetic browser journeys in a signed-in Worker pair. Paid traffic
requires --live-providers and the persistent QA meter. No production writes.
Use --blank to exclude preset tools, references, shared searches and learning.
Keep generated PDFs and raw diagnostics outside the repo.

To exercise periodic session verification during a delayed fixture without billing:
python scripts/atelier-sessions.py dist --out /tmp/heartbeat --provider openai \
    --check-heartbeat -- "Make an oval stuffed cushion with a contrast gusset."
"""
import argparse
import base64
import asyncio
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import time
import uuid
import zipfile
from playwright.async_api import async_playwright, expect
from atelier_playback import capture_lesson

measure_project = importlib.import_module("measure-pattern-pdf").measure_project

async def run(browser, args):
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
    if args.check_heartbeat and (live or args.provider=="device"):
        raise ValueError("Heartbeat checks require a synthetic provider fixture")
    command=["node","--import","tsx","scripts/engineering-e2e.mjs","--atelier-pilot" if live else "--bridge",str(args.dist)]
    if args.check_heartbeat:
        command.append("--check-heartbeat")
    bridge=await asyncio.create_subprocess_exec(*command,stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,
        limit=32*1024*1024,env=env)
    def record(data):
        with (out/"events.jsonl").open("a") as f:
            f.write(json.dumps(data)+"\n")
    # A slow design must not serialize the browser's auth heartbeat, asset
    # requests or audit events. Only the reader task consumes the reply pipe.
    pending={}
    sequence=0
    async def receive():
        while True:
            nxt=await bridge.stdout.readline()
            if not nxt:
                raise RuntimeError("Worker exited unexpectedly")
            payload=json.loads(nxt)
            if "event" not in payload:
                return payload
            record(payload)
    async def pump():
        try:
            while True:
                payload=await receive()
                future=pending.pop(payload["rpcId"])
                if not future.done():
                    if payload.get("failed"):
                        future.set_exception(RuntimeError("Local Worker dispatch failed"))
                    else:
                        future.set_result(payload)
                if "plans" in payload:
                    return
        except Exception as error:
            for future in pending.values():
                if not future.done():
                    future.set_exception(error)
            raise
    async def rpc(data):
        nonlocal sequence
        if reader.done():
            reader.result()
            raise RuntimeError("Worker bridge closed")
        sequence+=1
        future=asyncio.get_running_loop().create_future()
        pending[sequence]=future
        bridge.stdin.write((json.dumps(dict(rpcId=sequence,**data))+"\n").encode())
        await bridge.stdin.drain()
        return await future
    config=await receive()
    reader=asyncio.create_task(pump())
    origin=config["origin"]
    errors=[]
    design_calls=0
    heartbeat_ok=False
    async def route_all(route):
        nonlocal design_calls,heartbeat_ok
        req=route.request
        if not req.url.startswith(origin+"/"):
            errors.append("External navigation")
            return await route.abort()
        headers={k:v for k,v in (await req.all_headers()).items() if k not in ["content-length","accept-encoding","host"] and not k.startswith(":")}
        voice=req.method=="POST" and req.url.endswith("/api/design/transcribe")
        audio=None
        if voice:
            if not args.voice or headers.get("x-pattern-engine-audio-consent")!="openai":
                return await route.abort()
            audio=base64.b64encode(req.post_data_buffer).decode()
        body=None if voice else req.post_data
        api=req.method=="POST" and req.url.endswith("/api/design")
        if api:
            msg=json.loads(body)
            if msg.get("stage")!="atelier" or msg["provider"]!=args.provider:
                errors.append("unexpected provider call")
                return await route.abort()
            if msg.get('photos') and not msg.get('photoConsent'):
                raise RuntimeError("No consent")
            if args.blank:
                msg["state"]["blind"]=True
                body=json.dumps(msg)
            record(dict(type="request",mode="blank" if args.blank else "normal",phase="review" if msg.get("preview") else "plan",
                        sketch=bool(msg["state"].get("sketch")),feedback=msg["state"].get("feedback")))
            design_calls+=1
        reply=await rpc(dict(url=req.url,method=req.method,headers=headers,body=body,voice=audio))
        data=base64.b64decode(reply["body"])
        if design_calls and req.url==origin+"/api/account/session":
            signed_in=reply["status"]==200 and bool(json.loads(data).get("account"))
            record(dict(type="heartbeat",duringDesign=True,signedIn=signed_in,status=reply["status"]))
            heartbeat_ok|=signed_in
            if not signed_in:
                errors.append("Session was lost during design")
        if api:
            design_calls-=1
            response=json.loads(data)
            record(dict(type="answer",status=reply["status"],**{k:v for k,v in response.items() if k in ["check","turn","model","error","repair","inspect","probe","inspection"]}))
            if args.live_providers and (response.get("learned") or response.get("methodTicket")):
                errors.append("shared learning was enabled")
            if args.blank and (response.get("methodTicket") or response.get("context") or response.get("learned")):
                errors.append("shared state in blank trial")
        if reply["status"]>=400:
            record(dict(type="http",path=req.url.split("?")[0],status=reply["status"]))
            errors.append((req.url,reply["status"]))
        await route.fulfill(status=reply["status"],headers=reply["headers"],body=data)
    context=await browser.new_context(viewport=dict(width=393,height=852) if args.mobile else dict(width=1366,height=880),
        has_touch=args.mobile,is_mobile=args.mobile,service_workers="block",accept_downloads=True,color_scheme=args.theme)
    await context.route("**/*",route_all)
    page=await context.new_page()
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.set_default_timeout(15000)
    async def click(name):
        await page.get_by_role("button",name=name,exact=True).first.click()
    async def snap(name):
        await page.wait_for_timeout(700)
        await page.screenshot(path=out/(name+".png"),animations="disabled",timeout=45000)
        if not await page.evaluate("document.body.scrollWidth<=innerWidth"):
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
            mechanism=fingerprint([p.get("draftSpec",{}).get("componentDesign",{}).get("motion"),
                p.get("draftSpec",{}).get("componentDesign",{}).get("drafting",{}).get("drawcord")]))
    async def export(name,previous=None):
        await click("My projects")
        async with page.expect_download() as dl:
            await page.locator(".at-file").first.get_by_role("button",name=re.compile("Download project")).click()
        project=out/(name+".json")
        await (await dl.value).save_as(project)
        await page.keyboard.press("Escape")
        p=json.loads(project.read_bytes())
        meta=p["atelier"]
        result=dict(title=p["title"],project=meta["project"],id=p["id"],revision=meta["record"]["issue"],source=meta["source"],state=meta["record"]["state"],pose=meta["record"]["pose"],
                    cuts=sum(piece["cutQty"] for piece in p["pieces"]),steps=len(p["techPack"]["assemblySteps"]),verdict=meta.get("check",{}).get("verdict"))
        if previous and (result["project"]!=previous["project"] or result["id"]==previous["id"] or result["revision"]==previous["revision"]):
            # A rejected prompt can leave the last approved document open.
            # Do not attribute its measurements, verdict or guide to this edit.
            return dict(interrupted="This change did not yield a distinct revision of the same project.")
        result.update(evidence(p))
        if meta["record"]["state"]=="working":
            assert await page.get_by_role("button",name="Print",exact=True).first.is_disabled()
            return result
        await click("Pattern")
        await snap(name+"-pattern")
        await click("Print")
        await page.locator(".at-make select").last.select_option("letter")
        async with page.expect_download(timeout=90000) as dl:
            await click("Download kit ZIP")
        bundle=out/(name+".zip")
        await (await dl.value).save_as(bundle)
        with zipfile.ZipFile(bundle) as z:
            manifest=json.loads(z.read("manifest.json"))
            for f in manifest["files"]:
                assert hashlib.sha256(z.read(f["path"])).hexdigest()==f["sha256"]
            assert manifest["issue"]==result["revision"]
            for ext,prefix in [("pdf","03-pattern"),("svg","04-vector")]:
                (out/(name+"."+ext)).write_bytes(z.read(next(n for n in z.namelist() if n.startswith(prefix))))
        await click("Assembly")
        # A large PDF can take more than the heartbeat interval to parse.
        # Keep dispatching the browser bridge while measuring the downloaded bytes.
        proof=await asyncio.to_thread(measure_project,project,out/(name+".svg"),out/(name+".pdf"),manifest)
        (out/(name+"-measure.json")).write_text(json.dumps(proof))
        result.update(measured=proof["passed"],issues=proof["issues"][:3])
        return result
    try:
        record(dict(type="setup",trial=trial,live=live,provider=args.provider,blank=args.blank))
        await page.goto(origin+"/")
        await page.locator("input[type=email]").first.fill(config["member"])
        await page.locator("input[type=password]").first.fill(config["password"])
        await click("Sign in")
        await page.locator('button[title="Designer and units"]').first.click()
        await click(dict(anthropic="Claude",openai="OpenAI",device="On device")[args.provider])
        await page.keyboard.press("Escape")
        first=True
        actual=[]
        for i,brief in enumerate(args.briefs):
            name="v"+str(i+1)
            composer=page.get_by_role("textbox",name="Project description")
            if first and args.voice:
                await click("Voice input")
                await page.get_by_label("Choose voice recording").set_input_files(str(args.voice))
                await click("Send clip to OpenAI")
                await expect(composer).not_to_have_value("",timeout=75000)
                record(dict(type="transcript",text=await composer.input_value()))
                await snap("transcript")
            else:
                await composer.fill(brief)
            if first and args.sketch:
                await click("Draw outline")
                board=page.locator(".atc-board")
                box=await board.bounding_box()
                for x,y in json.loads(args.sketch.read_text()):
                    await board.click(position={"x":x*box['width'],"y":y*box['height']})
                await click("Use outline")
                if args.provider!="device":
                    await page.get_by_role("checkbox",name=re.compile("Share drawn contour")).check()
            if first and args.photo:
                await page.locator("input[type=file][accept*='image']").first.set_input_files([str(p) for p in args.photo])
                for n,angle in enumerate(args.view or []):
                    await page.get_by_label("View for photo "+str(n+1)).select_option(angle)
                await page.get_by_role("checkbox",name=re.compile("Share photo")).check()
                await snap("references")
            first=False
            start=time.monotonic()
            await click("Send")
            await expect(page.locator(".at-pending")).to_have_count(0,timeout=450000)
            delay=round(time.monotonic()-start,2)
            await snap(name+"-assembly")
            contents=await page.locator("body").inner_text()
            (out/(name+"-screen.txt")).write_text(contents)
            info=dict(brief=brief,seconds=delay)
            if await page.locator("dialog[open]").count():
                # A pending question or a held proposal can overlay a prior approved issue.
                # Do not dismiss it to access an unrelated export behind the dialog.
                info["interrupted"]=(await page.locator("dialog[open]").last.inner_text())[:650] or "Pending decision"
            elif await page.locator(".at-error").count() or not await page.locator(".at-project").count() or await page.locator(".at-rejected").count():
                info["interrupted"]=contents[:650]
            else:
                info.update(await export(name,actual[-1] if actual else None))
                if "interrupted" in info:
                    errors.append(info["interrupted"])
                elif actual:
                    info["changes"]=[k for k in ["geometry","topology","mechanism"] if info[k]!=actual[-1][k]]
            print(name,json.dumps(info)[:900],flush=True)
            actual.append(info)
            record(dict(type="turn",**info))
            if not info.get('id') or info.get('interrupted') or info.get('state')=='working':
                break
        if args.lesson and not actual[-1].get("interrupted") and await page.locator(".at-course").count():
            await page.locator(".at-course").first.click()
            record(await capture_lesson(page,out,snap))
            (out/"lesson.txt").write_text((await page.locator("body").inner_text())[:2000])
        record(dict(type="browser",errors=errors))
        if errors:
            print("Errors",errors[:2])
        if args.check_heartbeat:
            assert heartbeat_ok, "No authenticated session check completed during the delayed fixture"
            assert not errors and actual[0].get("measured"), "The delayed design did not produce a verified package"
        return actual
    except Exception:
        record(dict(type="browser",errors=errors or ["Session interrupted"]))
        await snap("interrupted")
        (out/"interrupted.txt").write_text((await page.locator("body").inner_text())[:1700])
        raise
    finally:
        try:
            await context.close()
            await asyncio.wait_for(rpc(dict(done=True)),timeout=100)
            await reader
        finally:
            bridge.stdin.close()
            try:
                await asyncio.wait_for(bridge.wait(),timeout=25)
            except TimeoutError:
                bridge.kill()
                await bridge.wait()
                raise

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("dist",type=Path)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--provider",choices=["device","openai","anthropic"],default="device")
    p.add_argument("--live-providers",action="store_true")
    p.add_argument("--blank",action="store_true")
    p.add_argument("--check-heartbeat",action="store_true",help="Delay one synthetic provider reply for 76s to verify the actual sign-in heartbeat")
    p.add_argument("--sketch",type=Path)
    p.add_argument("--voice",type=Path,help="Synthetic audio only, replaces first brief")
    p.add_argument("--photo",type=Path,action="append")
    p.add_argument("--view",action="append",choices=["front","side","back","top","inside","detail"])
    p.add_argument("--mobile",action="store_true")
    p.add_argument("--theme",choices=["light","dark"],default="light")
    p.add_argument("--lesson",action="store_true")
    p.add_argument("briefs",nargs="+")
    args=p.parse_intermixed_args()
    async def main():
        async with async_playwright() as api:
            browser=await api.chromium.launch(args=["--enable-unsafe-swiftshader","--host-resolver-rules=MAP * ~NOTFOUND"])
            try:
                await run(browser,args)
            finally:
                await browser.close()
    asyncio.run(main())
