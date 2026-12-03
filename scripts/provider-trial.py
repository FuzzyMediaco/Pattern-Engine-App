"""Run the five requested briefs in a private trial through the real studio UI.

Requires a running Worker with the external provider keys and a single persistent
trial ledger. This runner accepts only the studio trial pass, never a provider key.
"""
import argparse
import json
import math
import xml.etree.ElementTree as ET
import os
import subprocess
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
    "upright-octopus": "Make me a soft tan stuffed octopus, 12 inches from its flat base to the top of its broad, round head. Give it two embroidered eyes and eight thick squishy arms with tapered tips that curl upward toward the body so I can see their cream undersides. Keep the tips below the crown, and leave an opening big enough to turn and stuff it. Estimate the other measurements.",
    "bomber": "Draft an unlined olive waist-length separating-zip bomber jacket with a low collar, long sleeves and elasticized wrists and waist. Use the documented example reference block A and a 580 mm sample jacket length for a toile.",
    "wedding-dress": "Draft an ivory floor-length fitted wedding dress with a shaped bodice, fitted waist and hip, flared hem, shoulder straps and back zipper. Use the documented example reference block A with a 1450 mm shoulder-to-hem length for a sample toile without a train.",
    "shark": "Create a four-colour stuffed shark at 88 percent of the foundation size with dorsal and paired pectoral fins, contrasting belly, a shaped tail and individually marked teeth. Use the supported four-colour shark foundation.",
    "blazer": "Draft a tailored wool two-button blazer with a lapel, two-piece sleeves and welt pocket construction using the supported blazer foundation. Use its reference sample block A for a test garment and identify all assumed measurements.",
    "mixer-cover": "Draft an open-bottom canvas mixer cover 380 mm wide, 270 mm deep and 240 mm high, with 20 mm rounded corners. Add a contrasting front patch pocket 160 mm finished width by 110 mm deep, centered horizontally and 30 mm below the upper seam.",
}
def write(path, data):
    path.write_text(json.dumps(data, indent=2, allow_nan=False)+'\n')


def identity(proposal):
    from hashlib import sha256
    return sha256(json.dumps(proposal, sort_keys=True, separators=(',', ':')).encode()).hexdigest()

def measure_upright_stitches(project, svg_file):
    """Read the exported dorsal quarter stitch rails independently of the design model."""
    groups = {g.get('data-piece-key'):g for g in ET.parse(svg_file).iter() if g.get('data-piece-key')}
    result = []
    for piece in project['pieces']:
        if not piece['pieceKey'].endswith('-dorsal-left'):
            continue
        group = groups[piece['pieceKey']]
        if not any(el.get('d') == piece['pathD'] for el in group):
            raise ValueError('Exported SVG omitted the matching stitch line for '+piece['pieceKey'])
        geo = piece['geometry']
        edges = {edge['id']:edge for edge in geo['edges']}
        root = edges['root']['to']
        tip = edges['tip']['center']
        # The root cut runs transversely. Its normal points along the first
        # sewing station in either orientation, including rotated geometry.
        dx = root['x']-geo['start']['x']
        dy = root['y']-geo['start']['y']
        diameter = math.hypot(dx,dy)
        ux,uy = -dy/diameter,dx/diameter
        rail = [edge['to'] for edge in geo['edges'] if edge['id'].startswith('mid')]
        # The final edge is the radius to the rounded nose. The preceding
        # point is the end of the shaft, which must turn in on its own.
        rail = [root]+rail[:-1]
        if math.dist((rail[-1]['x'],rail[-1]['y']), (tip['x'],tip['y'])) > .01:
            raise ValueError('Dorsal sewing rail does not finish at the cut nose center.')
        def distance_along(point):
            return (point['x']-root['x'])*ux + (point['y']-root['y'])*uy
        if distance_along(rail[1]) < 0:
            ux,uy = -ux,-uy
        length = sum(math.hypot(b['x']-a['x'], b['y']-a['y']) for a,b in zip(rail,rail[1:]))
        back = max(map(distance_along,rail))-distance_along(tip)
        result.append({'piece':piece['pieceKey'],'shaftLengthMm':round(length,3),
                       'returnTowardRootMm':round(back,3),'returnFraction':round(back/length,4),
                       'laidFlatRootWidthMm':round(2*diameter,3),
                       'laidFlatTipWidthMm':round(2*math.hypot(tip['x']-edges['tip']['to']['x'],
                                                              tip['y']-edges['tip']['to']['y']),3)})
    return result


def check_brief(project, case):
    """Independent dimensions supplied in the six trial briefs."""
    proposal=project['draftSpec']['cloudDesign']['proposal']
    shape=proposal['shape']
    dimensions=proposal['dimensions']
    if case=='mixer-cover':
        expected={'width':380,'depth':270,'height':240,'widthMm':160,'heightMm':110,
                  'topInsetMm':30,'centerFraction':.5,'contrast':True,'base':'open','corner':20}
        actual={**dimensions,**shape.get('pocket',{}),'base':shape.get('base'),'corner':shape.get('corner')}
    elif case in ('octopus','upright-octopus'):
        expected={'height':304.8,'arms':8,'contrast':True}
        actual={**dimensions,'arms':len(shape.get('limbs',[])),'contrast':shape.get('contrast')}
        if case=='upright-octopus':
            design=project['draftSpec']['componentDesign']
            quarters=[panel for panel in design['panels'] if panel['form'].get('quarter')]
            attachments=[j for j in design['joins'] if (j['a'].get('window') or {}).get('part','').endswith('quarter')]
            expected.update(uprightArms=8,quarterSkins=32,contrastQuarters=16,registeredRootQuarters=32)
            actual.update(uprightArms=sum(limb.get('curlPlane')=='upright' for limb in shape.get('limbs',[])),
                quarterSkins=len(quarters),contrastQuarters=sum(p['material']=='Contrast' for p in quarters),
                registeredRootQuarters=len(attachments))
    elif case in ('bomber','wedding-dress'):
        expected={'lengthMm':580 if case=='bomber' else 1450,'block':'A',
                  'style':'bomber' if case=='bomber' else 'bridal-slip'}
        actual=shape
    else:
        expected=({'foundation':'hi','scalePercent':88} if case=='shark'
                  else {'foundation':'jaeger','referenceBlock':'A','buttons':'2'})
        actual=shape.get('selection',{})
    return [{'field':field,'expected':value,'actual':actual.get(field)}
            for field,value in expected.items() if actual.get(field)!=value]


def preflight(page, origin, provider, passphrase):
    # Use the same HTTPS/proxy path as the studio. Never send the owner pass
    # after an origin redirect, or put private request headers into diagnostics.
    try:
        data = page.evaluate("""async ({origin, token}) => {
            if (location.origin !== origin) return null;
            const r = await fetch('/api/design/status', {
                headers: {Authorization: 'Bearer ' + token},
                credentials: 'omit', redirect: 'error', cache: 'no-store'
            });
            return {code: r.status, status: await r.json()};
        }""", {'origin':origin,'token':passphrase})
    except PlaywrightError:
        return {'outcome':'status-unavailable'}
    if not isinstance(data,dict):
        return {'outcome':'status-unavailable'}
    status=data.get('status')
    result={'httpStatus':data.get('code')}
    if result['httpStatus']!=200 or not isinstance(status,dict):
        return {**result,'outcome':'status-unavailable'}
    if not status.get('trialAvailable'):
        return {**result, 'outcome':'trial-unavailable'}
    if provider in status.get('pausedProviders',[]):
        return {**result,'outcome':'provider-billing-paused'}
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


def use_synthetic_speech_and_photo(page,origin,folder,verdict):
    """Only the generated test voice and the bundled synthetic reference leave this browser."""
    speech='Make a tan octopus plush with eight curled arms and a cream underside. Make the finished height twelve inches.'
    wav=folder/'synthetic-brief.wav'
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','flite=text='+speech,
                    '-ar','16000','-ac','1','-c:a','pcm_s16le',str(wav)],check=True)
    page.get_by_role('button',name='Voice input').click()
    page.get_by_label('Choose voice recording').set_input_files(wav)
    with page.expect_response(lambda r:r.url==origin+'/api/design/transcribe' and r.request.method=='POST',timeout=150000) as event:
        page.get_by_role('button',name='Send clip to OpenAI').click()
    response=event.value; data=response.json()
    verdict['voice']={'httpStatus':response.status,'provider':data.get('provider'),'model':data.get('model'),
                      'spokenText':speech,'transcript':data.get('text')}
    if response.status!=200 or data.get('provider')!='openai' or not data.get('text'):
        raise ValueError('Synthetic voice was not transcribed by the selected service.')
    composer=page.get_by_role('textbox',name='Project description')
    expect(composer).to_have_value(data['text'])
    if 'octopus' not in data['text'].lower(): raise ValueError('Voice transcript lost the subject.')
    image=Path(__file__).resolve().parents[1]/'docs/qa/cloud-design/synthetic-reference.jpg'
    page.locator('input[type=file][multiple]').set_input_files(image)
    consent=page.get_by_role('checkbox',name='Send these photos to OpenAI',exact=False)
    expect(consent).not_to_be_checked()
    consent.check()
    verdict['photo']={'source':'docs/qa/cloud-design/synthetic-reference.jpg','permission':'explicitly selected OpenAI'}
    return data['text']+' Use the photograph as a shape reference. '+BRIEFS['upright-octopus']


def run_case(browser, origin, provider, case, out, passphrase, synthetic_multimodal=False):
    folder=out/provider/case
    folder.mkdir(parents=True,exist_ok=False)
    verdict={'brief':BRIEFS[case], 'provider':provider, 'source':'external provider trial',
             'outcome':'not-started','calls':[], 'humanVisualReview':'pending','physicallySewn':False}
    with browser.new_context(viewport={'width':1440,'height':960},accept_downloads=True,service_workers='block') as ctx:
        page=ctx.new_page()
        page.set_default_timeout(30000)
        step='unlocking provider'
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
            page.goto(origin,wait_until='domcontentloaded')
            verdict['preflight']=preflight(page,origin,provider,passphrase)
            if verdict['preflight']['outcome']!='ready':
                verdict['outcome']=verdict['preflight']['outcome']
                return verdict
            page.get_by_role('button',name='Project tools',exact=True).click()
            page.get_by_label('Studio trial pass').fill(passphrase)
            page.get_by_role('button',name='Unlock providers').click()
            selector=page.get_by_role('combobox',name='Design service')
            expect(selector.locator('option[value="'+provider+'"]')).to_be_attached(timeout=20000)
            page.get_by_role('button',name='Close project tools',exact=True).click()
            selector.select_option(provider)
            prompt=BRIEFS[case]
            if synthetic_multimodal:
                step='transcribing the synthetic clip and selecting consent for the test photo'
                prompt=use_synthetic_speech_and_photo(page,origin,folder,verdict)
            step='requesting design'
            with page.expect_response(lambda r:r.url==origin+'/api/design' and r.request.method=='POST',timeout=200000) as answer:
                ui['send'](page,prompt)
            response=answer.value
            if synthetic_multimodal:
                req=response.request.post_data_json
                assert req['context']['request']==prompt and req['photoConsent'] is True and len(req['photos'])==1
                verdict['photo']['verifiedImagesSent']=1
                verdict['submittedPrompt']=prompt
            if response.status!=200:
                verdict['outcome']={402:'provider-billing-blocked',429:'budget-or-rate-limit'}.get(
                    response.status,'provider-request-failed')
                return verdict
            draft=response.json()
            kind=draft.get('result',{}).get('kind')
            if kind!='plan':
                verdict['outcome']=kind if kind in ('question','unsupported') else 'invalid-plan'
                page.screenshot(path=folder/'outcome.png')
                return verdict
            proposal=draft['result']['proposal']
            # Retain just the model's construction for debugging even when a later
            # review blocks export. Review tickets, owner credentials and photo
            # data never belong in the saved evidence.
            (folder/'planned-proposal.json').write_text(json.dumps(proposal,indent=2)+'\n')
            if synthetic_multimodal: verdict['grounding']=draft['result'].get('grounding')
            verdict['proposedShape']=proposal['shape']['kind']
            verdict['initialProposalHash']=identity(proposal)
            step='opening confirmed design'
            page.get_by_role('button',name='Preview pattern',exact=True).click()
            # A real plan can trigger visual review, one correction, and a second review.
            # The offline helper's 60 s timeout cannot cover the paid path.
            step='waiting for drafting and visual review'
            page.get_by_role('button',name='Export pattern',exact=True).click(timeout=600000)
            pdf=page.get_by_role('button',name='Print PDF',exact=True)
            pdf.wait_for()
            if not pdf.is_enabled():
                verdict['outcome']='export-blocked'
                page.screenshot(path=folder/'outcome.png')
                return verdict
            page.get_by_role('button',name='Close export pattern',exact=True).click()
            nav=page.get_by_role('navigation',name='Main navigation')
            step='exporting project and printing'
            project=ui['capture'](page,nav,folder,'pattern')
            saved=project['draftSpec']['cloudDesign']
            if saved.get('provider')!=provider or not saved.get('model') or not verdict['calls'] or any(
                    call['requestedProvider']!=provider for call in verdict['calls']):
                verdict['outcome']='provider-attribution-mismatch'
                return verdict
            verdict['model']=saved['model']
            verdict['review']=classify_review(project,verdict['calls'])
            verdict['print']=measure_exports(folder)
            verdict['briefDiscrepancies']=check_brief(project,case)
            if case=='upright-octopus':
                arms=measure_upright_stitches(project,folder/'pattern.svg')
                verdict['exportedUprightArms']=arms
                for arm in arms:
                    if arm['returnFraction']<.08:
                        verdict['briefDiscrepancies'].append({'field':arm['piece']+' inward return',
                            'expected':'at least 8% of shaft length','actual':arm['returnFraction']})
            verdict['pieces']=len(project['pieces'])
            with fitz.open(folder/'pattern.pdf') as doc:
                # Choose the first occupied cutting page after the page map.
                index=next((i for i in range(1,len(doc)) if doc[i].get_drawings()),0)
                doc[index].get_pixmap(matrix=fitz.Matrix(1.5,1.5)).save(folder/'cutting-sheet.png')
            verdict['outcome']='drafted' if verdict['print']['passed'] else 'printed-measurements-failed'
            if verdict['outcome']=='drafted' and verdict['review']['status']!='passed':
                verdict['outcome']='drafted-visual-review-'+verdict['review']['status']
            if verdict['briefDiscrepancies']:
                verdict['outcome']='brief-geometry-mismatch'
        except (OSError, ValueError, KeyError, AssertionError, PlaywrightError, ArithmeticError) as exc:
            # Playwright exception strings may contain the studio pass or request headers.
            verdict['outcome']='harness-error'
            verdict['errorType']=type(exc).__name__
            verdict['failedAt']=step
            if step!='unlocking provider' and not page.is_closed():
                try:
                    page.screenshot(path=folder/'interrupted-workflow.png',
                                    mask=[page.locator('input[type=password]')],timeout=5000)
                except PlaywrightError:
                    pass
        finally:
            write(folder/'receipt.json',verdict)
    return verdict

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('origin');parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--provider',choices=['openai','anthropic'],required=True)
    parser.add_argument('--case',dest='cases',choices=BRIEFS,nargs='+',default=list(BRIEFS))
    parser.add_argument('--chromium')
    parser.add_argument('--synthetic-multimodal',action='store_true',help='Use the generated test voice and synthetic photo for one OpenAI upright octopus case')
    args=parser.parse_args()
    if args.synthetic_multimodal and (args.provider!='openai' or args.cases!=['upright-octopus']):
        parser.error('--synthetic-multimodal requires one OpenAI upright-octopus case')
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
                result=run_case(b,origin,args.provider,key,args.out,token,args.synthetic_multimodal)
                outcome=result['outcome']
                summaries.append({'case':key,'outcome':outcome})
                print(key,outcome,flush=True)
                if outcome in {'trial-unavailable','status-unavailable','provider-unavailable-or-owner-pass-rejected',
                               'provider-billing-blocked','provider-billing-paused','budget-or-rate-limit'}:
                    break
        finally:
            b.close()
            args.out.mkdir(exist_ok=True,parents=True)
            attempted={r['case'] for r in summaries}
            summaries.extend({'case':key,'outcome':'not-attempted'} for key in args.cases if key not in attempted)
            write(args.out/(args.provider+'-summary.json'),summaries)
        if any(item['outcome']!='drafted' for item in summaries):
            raise SystemExit(1)
