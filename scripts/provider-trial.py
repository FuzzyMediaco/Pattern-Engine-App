"""Run the five requested briefs in a private trial through the real studio UI.

Requires a running Worker with the external provider keys and a single persistent
trial ledger. This runner accepts only the studio trial pass, never a provider key.
"""
import argparse
import json
import os
from pathlib import Path
from runpy import run_path
from urllib.parse import urlsplit

import fitz
from playwright.sync_api import Error as PlaywrightError, expect, sync_playwright

ui = run_path(str(Path(__file__).with_name("generative-browser-check.py")))
# Load the same vector and raster measurement stack used by the campaign before spending on a draft.
measure_project = run_path(str(Path(__file__).with_name('measure-pattern-pdf.py')))['measure_project']
BRIEFS = {
    "octopus": "Design an original 12-inch-tall, tan stuffed octopus with a rounded mantle, eight substantial tapered arms with curled tips, two embroidered eyes and contrasting undersides. Keep the height exact. Choose other measurements as estimates.",
    "bomber": "Draft an unlined olive waist-length separating-zip bomber jacket with a low collar, long sleeves and elasticized wrists and waist. Use the documented example reference block A and a 580 mm sample jacket length for a toile.",
    "wedding-dress": "Draft an ivory floor-length fitted wedding dress with a shaped bodice, fitted waist and hip, flared hem, shoulder straps and back zipper. Use the documented example reference block A with a 1450 mm shoulder-to-hem length for a sample toile without a train.",
    "shark": "Create a four-colour stuffed shark at 88 percent of the foundation size with dorsal and paired pectoral fins, contrasting belly, a shaped tail and individually marked teeth. Use the supported four-colour shark foundation.",
    "blazer": "Draft a tailored wool two-button blazer with a lapel, two-piece sleeves and welt pocket construction using the supported blazer foundation. Use its reference sample block A for a test garment and identify all assumed measurements.",
}
def write(path, data):
    path.write_text(json.dumps(data, indent=2, allow_nan=False)+'\n')


def identity(proposal):
    from hashlib import sha256
    return sha256(json.dumps(proposal, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def preflight(context, origin, provider, passphrase):
    # GET discloses status only. Never forward the owner pass through a redirect.
    response = context.request.get(origin+'/api/design/status', headers={'Authorization':'Bearer '+passphrase},
                                   max_redirects=0, timeout=20000)
    result = {'httpStatus':response.status}
    try:
        status = response.json()
    except ValueError:
        return {**result, 'outcome':'status-unavailable'}
    if not response.ok or not isinstance(status,dict):
        return {**result,'outcome':'status-unavailable'}
    if not status.get('trialAvailable'):
        return {**result, 'outcome':'trial-unavailable'}
    if provider not in status.get('providers', []):
        # The server deliberately avoids exposing secret configuration to an unauthenticated client.
        return {**result, 'outcome':'provider-unavailable-or-owner-pass-rejected'}
    return {**result,'outcome':'ready'}


def classify_review(project, calls):
    saved = project['draftSpec']['cloudDesign']
    reviews = [call for call in calls if call['requestedStage']=='review']
    state = saved.get('review',{})
    offers = [call['replacementHash'] for call in reviews if 'replacementHash' in call]
    if not offers:
        correction = 'requested-without-valid-replacement' if any(r.get('verdict')=='revise' for r in reviews) else 'none'
    elif len(reviews)<2:
        correction = 'offered-but-not-revalidated'
    elif identity(saved['proposal']) in offers and state.get('status')=='passed':
        correction = 'applied-and-reviewed'
    else:
        correction = 'offered-and-not-applied'
    return {'status':state.get('status','unavailable'), 'findings':state.get('findings',[]),
            'correction':correction, 'reviewCalls':len(reviews)}


def measure_exports(folder):
    result=measure_project(folder/'pattern.json',folder/'pattern.svg',folder/'pattern.pdf')
    write(folder/'pdf-measurements.json',result)
    if not result.get('pieces'):
        return {'passed':False,'issues':result.get('issues',[]),'piecesMeasured':0}
    return {'passed':result['passed'],'issues':result.get('issues',[]),'piecesMeasured':len(result['pieces']),
            'calibration':result['calibration'],'pageCount':result['pageCount']}


def run_case(browser, origin, provider, case, out, passphrase):
    folder=out/provider/case
    folder.mkdir(parents=True,exist_ok=False)
    verdict={'brief':BRIEFS[case], 'provider':provider, 'source':'external provider trial',
             'outcome':'not-started','calls':[], 'humanVisualReview':'pending','physicallySewn':False}
    with browser.new_context(viewport={'width':1440,'height':960},accept_downloads=True,service_workers='block') as ctx:
        page=ctx.new_page()
        page.set_default_timeout(30000)
        def receipt(response):
            if response.url!=origin+'/api/design' or response.request.method!='POST': return
            request=response.request.post_data_json
            try:
                data=response.json()
            except (ValueError,PlaywrightError):
                data={}
            result=data.get('result',{})
            # Persist selected fields only. Headers, request bodies and review tickets are private.
            call={'status':response.status,'requestedProvider':request.get('provider'),'requestedStage':request.get('stage'),
                  'model':data.get('model'),'stage':data.get('stage'),'kind':result.get('kind'),
                  'verdict':result.get('verdict'),'message':result.get('message',data.get('error'))}
            if data.get('replacement'): call['replacementHash']=identity(data['replacement'])
            verdict['calls'].append(call)
        page.on('response',receipt)
        try:
            verdict['preflight']=preflight(ctx,origin,provider,passphrase)
            if verdict['preflight']['outcome']!='ready':
                verdict['outcome']=verdict['preflight']['outcome']
                return verdict
            page.goto(origin,wait_until='domcontentloaded')
            tools=page.locator('details.intake-tools')
            tools.locator('summary').first.click()
            page.get_by_label('Studio trial pass').fill(passphrase)
            page.get_by_role('button',name='Unlock providers').click()
            selector=page.get_by_role('combobox',name='Design service')
            expect(selector.locator('option[value="'+provider+'"]')).to_be_attached(timeout=20000)
            selector.select_option(provider)
            tools.locator('summary').first.click()
            with page.expect_response(lambda r:r.url==origin+'/api/design' and r.request.method=='POST',timeout=200000) as answer:
                ui['send'](page,BRIEFS[case])
            response=answer.value
            if response.status!=200:
                verdict['outcome']='budget-or-rate-limit' if response.status==429 else 'provider-request-failed'
                return verdict
            draft=response.json()
            kind=draft.get('result',{}).get('kind')
            if kind!='plan':
                verdict['outcome']=kind if kind in ('question','unsupported') else 'invalid-plan'
                page.screenshot(path=folder/'outcome.png')
                return verdict
            proposal=draft['result']['proposal']
            verdict['proposedShape']=proposal['shape']['kind']
            verdict['initialProposalHash']=identity(proposal)
            page.get_by_role('button',name='Preview pattern',exact=True).click()
            # A real plan can trigger visual review, one correction, and a second review.
            # The offline helper's 60 s timeout cannot cover the paid path.
            pdf=page.get_by_role('button',name='Print PDF',exact=True)
            pdf.wait_for(timeout=600000)
            if not pdf.is_enabled():
                verdict['outcome']='export-blocked'
                page.screenshot(path=folder/'outcome.png')
                return verdict
            nav=page.get_by_role('navigation',name='Main navigation')
            project=ui['capture'](page,nav,folder,'pattern')
            saved=project['draftSpec']['cloudDesign']
            if saved.get('provider')!=provider or not saved.get('model') or not verdict['calls'] or any(
                    call['requestedProvider']!=provider for call in verdict['calls']):
                verdict['outcome']='provider-attribution-mismatch'
                return verdict
            verdict['model']=saved['model']
            verdict['review']=classify_review(project,verdict['calls'])
            verdict['print']=measure_exports(folder)
            verdict['pieces']=len(project['pieces'])
            with fitz.open(folder/'pattern.pdf') as doc:
                # Choose the first occupied cutting page after the page map.
                index=next((i for i in range(1,len(doc)) if doc[i].get_drawings()),0)
                doc[index].get_pixmap(matrix=fitz.Matrix(1.5,1.5)).save(folder/'cutting-sheet.png')
            verdict['outcome']='drafted' if verdict['print']['passed'] else 'printed-measurements-failed'
            if verdict['outcome']=='drafted' and verdict['review']['status']!='passed':
                verdict['outcome']='drafted-visual-review-'+verdict['review']['status']
        except (OSError, ValueError, KeyError, AssertionError, PlaywrightError, ArithmeticError) as exc:
            # Playwright exception strings may contain the studio pass or request headers.
            verdict['outcome']='harness-error'
            verdict['errorType']=type(exc).__name__
        finally:
            write(folder/'receipt.json',verdict)
    return verdict

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('origin');parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--provider',choices=['openai','anthropic'],required=True)
    parser.add_argument('--case',dest='cases',choices=BRIEFS,nargs='+',default=list(BRIEFS))
    parser.add_argument('--chromium')
    args=parser.parse_args()
    origin=args.origin.rstrip('/')
    url=urlsplit(origin)
    if url.path or url.query or url.fragment or url.username or url.password or not (
            url.scheme=='https' and url.hostname in ('pattern-engine.fuzzymedia.workers.dev','pattern-engine-provider-trial.fuzzymedia.workers.dev') or
            url.scheme=='http' and url.hostname in ('localhost','127.0.0.1')):
        parser.error('Choose the local studio or the Pattern Engine Worker origin.')
    token=os.getenv('EXTERNAL_AI_TRIAL_TOKEN')
    if not token: parser.error('Set the owner trial pass in EXTERNAL_AI_TRIAL_TOKEN.')
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=args.chromium)
        summaries=[]
        try:
            for key in args.cases:
                result=run_case(b,origin,args.provider,key,args.out,token)
                outcome=result['outcome']
                summaries.append({'case':key,'outcome':outcome})
                print(key,outcome,flush=True)
                if outcome in {'trial-unavailable','status-unavailable','provider-unavailable-or-owner-pass-rejected','budget-or-rate-limit'}:
                    break
        finally:
            b.close()
            args.out.mkdir(exist_ok=True,parents=True)
            attempted={r['case'] for r in summaries}
            summaries.extend({'case':key,'outcome':'not-attempted'} for key in args.cases if key not in attempted)
            write(args.out/(args.provider+'-summary.json'),summaries)
        if any(item['outcome']!='drafted' for item in summaries):
            raise SystemExit(1)
