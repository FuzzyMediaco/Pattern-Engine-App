"""Verify one hosted, metered sewing-guide answer against its actual physical seam.

Pass the private studio token in EXTERNAL_AI_TRIAL_TOKEN. No provider API key or
photograph belongs in this test. Use the existing hosted budget and serialize
this run with other paid requests to establish a verifiable cost.
"""
import argparse
import gzip
import json
import os
from pathlib import Path
from runpy import run_path

from playwright.sync_api import Error as BrowserError, expect, sync_playwright

runner = run_path(str(Path(__file__).with_name('provider-trial.py')))
STUDIOS = ('https://pattern-engine-provider-trial.fuzzymedia.workers.dev','https://pattern-engine.fuzzymedia.workers.dev')


def ask(page,args,owner):
    raw = gzip.decompress(args.project.read_bytes()) if args.project.suffix=='.gz' else args.project.read_bytes()
    project=json.loads(raw)
    steps=project['techPack']['assemblySteps']
    graph={j['id']:j for j in project['constructionGraph']['sizes'][0]['joins']}
    index,step=next((i,s) for i,s in enumerate(steps) if any(
        id in graph and graph[id]['a']['piece']!=graph[id]['b']['piece'] for id in s.get('joinIds',[])))
    selected_joins=[graph[id] for id in step['joinIds'] if id in graph]
    expected={ref['piece'] for j in selected_joins for ref in (j['a'],j['b'])}
    page.goto(args.origin,wait_until='domcontentloaded')
    status=runner['preflight'](page,args.origin,args.provider,owner)
    if status['outcome']!='ready':return {'outcome':status['outcome']}
    page.get_by_role('button',name='Project tools',exact=True).click()
    page.get_by_label('Studio trial pass').fill(owner)
    page.get_by_role('button',name='Unlock providers').click()
    engines=page.get_by_role('combobox',name='Design service')
    expect(engines.locator('option[value="'+args.provider+'"]')).to_be_attached()
    page.get_by_role('button',name='Close project tools',exact=True).click()
    engines.select_option(args.provider)
    nav=page.get_by_role('navigation',name='Main navigation')
    nav.get_by_role('button',name='Library & QA').click()
    page.get_by_label('Import project JSON').set_input_files({'name':'trial-garment.json','mimeType':'application/json','buffer':raw})
    nav.get_by_role('button',name='Tech Pack').click()
    page.get_by_role('button',name='Show all steps').click()
    page.get_by_role('combobox',name='Sewing step').select_option(index=index)
    page.get_by_text('Ask about this step',exact=True).click()
    provider='Anthropic' if args.provider=='anthropic' else 'OpenAI'
    question='Which two physical pieces do I pick up, which edges meet, and what do I align first for this step?'
    page.get_by_label('Question for '+provider).fill(question)
    with page.expect_response(lambda r:r.url==args.origin+'/api/design' and r.request.method=='POST',timeout=180000) as call:
        page.get_by_role('button',name='Ask',exact=True).click()
    response=call.value
    body=response.request.post_data_json
    answer=response.json()
    assert body['stage']=='guide' and body['provider']==args.provider and not body['photos'] and body['photoConsent'] is False
    result=answer.get('result',{})
    receipt={'provider':args.provider,'model':answer.get('model'),'httpStatus':response.status,
             'step':body['step'],'question':question,'answer':result,'photosSent':0,'outcome':'rejected'}
    if response.status!=200:
        receipt['message']=answer.get('error');return receipt
    assert result.get('answer') and set(result['seamIds']) and set(result['seamIds'])<={j['id'] for j in selected_joins}
    assert set(result['pieceIds']) and set(result['pieceIds'])<=expected
    assert all({graph[id]['a']['piece'], graph[id]['b']['piece']}<=set(result['pieceIds']) for id in result['seamIds'])
    text=page.get_by_text(result['answer'],exact=True)
    text.scroll_into_view_if_needed();expect(text).to_be_visible()
    page.screenshot(path=args.out/'answer.png',mask=[page.locator('input[type=password]')])
    receipt['outcome']='answered'
    return receipt


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('origin',choices=STUDIOS)
    parser.add_argument('--provider',required=True,choices=['openai','anthropic'])
    parser.add_argument('--project',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args()
    owner=os.environ.get('EXTERNAL_AI_TRIAL_TOKEN')
    if not owner:parser.error('Set the studio trial pass.')
    args.out.mkdir(parents=True,exist_ok=False)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path='/usr/bin/chromium')
        try:
            with browser.new_context(viewport={'width':1440,'height':960},service_workers='block') as ctx:
                try: receipt=ask(ctx.new_page(),args,owner)
                except (BrowserError,AssertionError,StopIteration,KeyError,ValueError) as e:
                    receipt={'outcome':'guide-check-failed','type':type(e).__name__}
        finally:browser.close()
    (args.out/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(receipt['outcome'])
    if receipt['outcome']!='answered':raise SystemExit(1)
