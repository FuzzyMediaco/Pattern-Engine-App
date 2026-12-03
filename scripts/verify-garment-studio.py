"""Verify existing printed garments, both assembly views and the actual step-by-step guide.

Serve the built website locally. Each browser signs in with the test account. Assembly inputs
are the previously published garments; the current exporter must preserve their cuts.
"""
import argparse
import gzip
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path

from hosted_studio_fixture import close_pattern_export, open_pattern_export, open_studio
from runpy import run_path

import fitz
import numpy as np
from PIL import Image
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
GALLERY = ROOT / 'docs/qa/live-provider-gallery'
measure = run_path(str(ROOT / 'scripts/measure-pattern-pdf.py'))['measure_project']
DEVICES = {'desktop': {'width':1440, 'height':960}, 'phone': {'width':390, 'height':844}}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def svg_paths(file):
    return [e.get('d') for e in ET.parse(file).iter() if e.tag.endswith('}path')]


def save_download(page, button, dest):
    with page.expect_download(timeout=90000) as pending:
        button.click()
    pending.value.save_as(dest)


def wait_frames(page):
    page.evaluate('''() => new Promise(resolve => {
        let i = 0; function tick() { if (++i === 5) resolve(); else requestAnimationFrame(tick); }
        requestAnimationFrame(tick);
    })''')


def pose_difference(first,second):
    a,b=[np.asarray(Image.open(path).convert('RGB'),dtype=np.int16) for path in (first,second)]
    assert a.shape==b.shape
    h,w=a.shape[:2]
    # Controls and labels sit at the edges. Count changed fabric pixels in
    # the central canvas, independently of the caption or active button.
    delta=np.max(np.abs(a-b),axis=2)[h//6:5*h//6,w//6:5*w//6]
    return float((delta>12).sum())/delta.size


def check_page_map(path):
    """Resolve the actual PDF annotations and compare each link with its visible tile code."""
    with fitz.open(path) as doc:
        sheets={}
        page_text=[p.get_text() for p in doc]
        for number, text in enumerate(page_text):
            match=re.search(r'(?:US Letter|A4|A0)\s+([A-Z]+[0-9]+)\s*\|',text)
            if match: sheets[number]=match[1]
        assert sheets, 'No identifiable printed sheet headers'
        map_pages=set()
        forward=set()
        back={}
        for number,page in enumerate(doc):
            for link in page.get_links():
                assert link['kind']==fitz.LINK_GOTO and 0<=link['page']<len(doc),link
                box=link['from']
                labels=[w[4] for w in page.get_text('words') if
                        box.contains(fitz.Point((w[0]+w[2])/2,(w[1]+w[3])/2))]
                if 'map' in ' '.join(labels).lower():
                    assert number in sheets,(number,labels)
                    back[number]=link['page']
                else:
                    assert link['page'] in sheets and sheets[link['page']] in labels,(number,labels,link['page'])
                    map_pages.add(number)
                    forward.add(link['page'])
        assert forward==set(sheets) and set(back)==set(sheets), (len(sheets),len(forward),len(back))
        assert set(back.values())<=map_pages
        return {'mapPages':sorted(n+1 for n in map_pages),'sheets':len(sheets),
                'verifiedForwardLinks':len(forward),'verifiedReturnLinks':len(back)}


def check_prints(page, folder, project_file, case, before):
    paper = page.get_by_role('combobox',name='Print Paper Format')
    if not before:
        open_pattern_export(page)
    elif not paper.is_visible():
        page.get_by_role('button',name='Options',exact=True).click()
    paper.select_option('a0')
    svg, pdf = folder/'pattern.svg', folder/'pattern-a0.pdf'
    if not before:
        open_pattern_export(page, 'svg')
    save_download(page,page.get_by_role('button',name='SVG' if before else 'Download SVG',exact=True),svg)
    if not before:
        open_pattern_export(page)
    save_download(page,page.get_by_role('button',name='Print PDF',exact=True),pdf)
    actual, previous = svg_paths(svg), svg_paths(GALLERY/case/'pattern.svg')
    assert actual and actual==previous, f'{case}: printed paths changed when previewed'
    measurements = measure(project_file,svg,pdf)
    (folder/'print-measurements.json').write_text(json.dumps(measurements,indent=2)+'\n')
    assert measurements['passed'], measurements['issues']
    maps={}
    if not before:
        maps['a0']=check_page_map(pdf)
        if case=='bomber':
            paper.select_option('a4')
            sheet=folder/'pattern-a4.pdf'
            save_download(page,page.get_by_role('button',name='Print PDF',exact=True),sheet)
            maps['a4']=check_page_map(sheet)
            paper.select_option('a0')
        close_pattern_export(page)
    return {'pageMaps':maps,'shapeCount':len(measurements['pieces']),'svgPathsCompared':len(actual),
            'a0Pages':measurements['pageCount'],'calibration':measurements['calibration'],
            'maximumVectorErrorMm':max(p['maxErrorMm'] for p in measurements['pieces'])}


def verify_join(page, join, active_step, step_index, before):
    next_step = page.get_by_role('button',name='Next step',exact=True)
    if before:
        for _ in range(step_index): next_step.click()
    else:
        page.get_by_role('button',name='Show all steps',exact=True).click()
        choose = page.get_by_role('combobox',name='Sewing step',exact=True)
        choose.select_option(index=step_index)
    expect(page.get_by_role('heading',name=active_step['title'],exact=True)).to_be_visible()
    if before: return {'step':active_step['title'],'join':join['id']}
    choices = page.get_by_role('combobox',name='Seam to inspect',exact=True)
    if choices.count():
        options = choices.locator('option').evaluate_all('(options)=>options.map(o=>[o.value,o.textContent])')
        choice = next(v for v,label in options if v==join['id'] or join['id'] in label)
        choices.select_option(choice)
    drawing = page.get_by_role('img',name='Matched stitch positions for '+join['id'],exact=True)
    expect(drawing).to_be_visible()
    assert drawing.get_attribute('data-seam-id') == join['id']
    actual = drawing.locator('[data-piece-key][data-copy]').evaluate_all(
        "(items)=>items.map(e=>[e.dataset.pieceKey,Number(e.dataset.copy)])")
    expected_sides = [(ref['piece'],ref['copy']+1) for ref in (join['a'],join['b'])]
    assert all(list(side) in actual for side in expected_sides),(actual,expected_sides)
    slider = page.get_by_role('slider',name=re.compile('^Walk the stitch lines'))
    slider.focus()
    slider.press('Home')
    slider.press('ArrowRight')
    assert float(slider.input_value()) > float(slider.get_attribute('min') or 0)
    # Manual navigation and reduced motion must work without a running animation.
    expect(page.get_by_role('button',name='Play seam walk',exact=True)).to_be_visible()
    return {'step':active_step['title'],'join':join['id'],'pieces':actual,'keyboardWalk':True}


def capture(browser, url, case, screen, theme, before, out):
    folder = out/case/(screen+'-'+theme)
    folder.mkdir(exist_ok=True,parents=True)
    blob = gzip.decompress((GALLERY/case/'project.json.gz').read_bytes())
    project = json.loads(blob)
    raw = out/case/'project.json'
    raw.write_bytes(blob)
    context = browser.new_context(viewport=DEVICES[screen],color_scheme=theme,service_workers='block',
                                  reduced_motion='reduce',accept_downloads=True)
    page = context.new_page()
    page.set_default_timeout(90000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    try:
        external = open_studio(page, url)
        nav = page.get_by_role('navigation',name='Mobile navigation' if screen=='phone' else 'Main navigation')
        page.get_by_role('button',name='Library & QA').click()
        page.get_by_label('Import project JSON').set_input_files(raw)
        page.get_by_role('button',name='Assembly',exact=True).first.click()
        canvas = page.locator('.pattern-workspace canvas' if before else '.assembly-webgl canvas').first
        canvas.wait_for(timeout=60000)
        for pose in (['before'] if before else ['Construction','Worn drape']):
            if not before:
                page.get_by_role('group',name='Garment pose').get_by_role('button',name=pose,exact=True).first.click()
            wait_frames(page)
            page.screenshot(path=folder/(pose.lower()+'-studio.png'))
            canvas.screenshot(path=folder/(pose.lower()+'-canvas.png'))
        result={'case':case,'screen':screen,'theme':theme,'projectSha256':sha(blob)}
        if not before:
            result['changedPosePixelsFraction']=round(pose_difference(folder/'construction-canvas.png', folder/'worn drape-canvas.png'),5)
            assert result['changedPosePixelsFraction']>.003,(case,screen,theme,result['changedPosePixelsFraction'])
        full_print = screen=='desktop' and theme=='light'
        if full_print: result['print']=check_prints(page,folder,raw,case,before)
        nav.get_by_role('button',name='Tech Pack',exact=True).click()
        steps=project['techPack']['assemblySteps']
        joins={j['id']:j for j in project['constructionGraph']['sizes'][0]['joins']}
        pos,step=next((i,s) for i,s in enumerate(steps) if any(
            k in joins and joins[k]['a']['piece']!=joins[k]['b']['piece'] for k in s.get('joinIds',[])))
        join=next(joins[k] for k in step['joinIds'] if k in joins and joins[k]['a']['piece']!=joins[k]['b']['piece'])
        if before:
            page.get_by_role('button',name='Follow one step at a time').click()
        result['guide']=verify_join(page,join,step,pos,before)
        page.get_by_role('heading',name=step['title'],exact=True).scroll_into_view_if_needed()
        page.screenshot(path=folder/'guide.png')
        if full_print:
            guide_file=folder/'sewing-guide.pdf'
            save_download(page,page.get_by_role('button',name='Download Tech Pack PDF'),guide_file)
            with fitz.open(guide_file) as doc:
                words=' '.join(' '.join(p.get_text().split()) for p in doc)
                assert step['title'].casefold() in words.casefold(),step['title']
                result['guide']['printedStep']=True
                result['guide']['pages']=len(doc)
        result['horizontalOverflowPx']=page.evaluate('Math.max(0,document.documentElement.scrollWidth-innerWidth)')
        assert result['horizontalOverflowPx']<=1
        assert not external and not errors, (external,errors)
        (folder/'result.json').write_text(json.dumps(result,indent=2)+'\n')
        return result
    finally:
        context.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', help='Local studio website URL')
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--prior',action='store_true',help='Capture the baseline without requiring the new controls')
    parser.add_argument('--case',choices=['bomber','wedding-dress','blazer'],action='append')
    parser.add_argument('--screen',choices=DEVICES,action='append')
    parser.add_argument('--theme',choices=['light','dark'],action='append')
    args=parser.parse_args()
    target=args.url
    report={'studioUrl':target,'stage':'before' if args.prior else 'after','cases':[]}
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        try:
            for case in args.case or ['bomber','wedding-dress','blazer']:
                for screen in args.screen or DEVICES:
                    for theme in args.theme or ['light','dark']:
                        result=capture(browser,target,case,screen,theme,args.prior,args.out)
                        report['cases'].append(result)
                        print(f'{case} {screen} {theme} passed',flush=True)
        finally:
            browser.close()
    (args.out/'results.json').write_text(json.dumps(report,indent=2)+'\n')
