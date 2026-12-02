"""Exercise actual design revisions, offline exports, mobile controls, and a blocked Worker."""
import argparse
import json
import subprocess
from pathlib import Path

import fitz
from playwright.sync_api import sync_playwright


def send(page, prompt):
    page.get_by_role('textbox', name='Project description').fill(prompt)
    page.get_by_role('button', name='Send', exact=True).click()


def draft(page):
    page.get_by_role('button', name='Preview pattern', exact=True).click()
    pdf = page.get_by_role('button', name='Print PDF', exact=True)
    pdf.wait_for(timeout=60000)
    assert pdf.is_enabled(), page.locator('.print-status:visible').inner_text()
    return pdf


def download(page, button, file):
    with page.expect_download(timeout=90000) as event:
        button.click()
    event.value.save_as(file)


def capture(page, nav, folder, name, capture_output=True):
    folder.mkdir(exist_ok=True, parents=True)
    page.get_by_role('button', name='Assembly', exact=True).click()
    page.screenshot(path=folder / (name+'-assembly.png'))
    if capture_output:
        paper = page.get_by_role('combobox', name='Print Paper Format')
        if not paper.is_visible():
            page.get_by_role('button', name='Options', exact=True).click()
        paper.select_option('a0')
        download(page, page.get_by_role('button', name='SVG', exact=True), folder / (name+'.svg'))
        download(page, page.get_by_role('button', name='Print PDF', exact=True), folder / (name+'.pdf'))
        with fitz.open(folder / (name+'.pdf')) as document:
            text = ''.join(sheet.get_text() for sheet in document)
            assert '100 mm' in text and '4 in' in text
    nav.get_by_role('button', name='Library & QA').click()
    file = folder / (name+'.json')
    download(page, page.get_by_role('button', name='Export JSON', exact=True), file)
    project = json.loads(file.read_text())
    assert project['validation']['passed']
    return project


def shapes(project):
    return [piece['pathD'] for piece in project['pieces']]


def open_design(nav):
    buttons = nav.get_by_role('button', name='Intake', exact=True)
    if not buttons.count():
        buttons = nav.get_by_role('button', name='Drafting Studio', exact=True)
    buttons.click()


def run(browser, target, folder, viewport, theme, photo, detailed, block_workers):
    width, height = viewport
    folder.mkdir(exist_ok=True, parents=True)
    ctx = browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,
                              reduced_motion='reduce', accept_downloads=True, offline=True)
    if block_workers:
        ctx.add_init_script("window.Worker = class { constructor() { throw new DOMException('Worker refused for this test', 'SecurityError'); } };")
    page = ctx.new_page()
    page.set_default_timeout(20000)
    external, errors = [], []
    page.on('request',lambda r: external.append(r.url) if r.url.startswith(('http://','https://')) else None)
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.goto(target,wait_until='domcontentloaded')
    nav=page.get_by_role('navigation',name='Mobile navigation' if width<768 else 'Main navigation')
    textbox=page.get_by_role('textbox',name='Project description')
    textbox.wait_for()
    page.screenshot(path=folder/'intake.png')
    if width<768:
        textbox.focus()
        page.set_viewport_size({'width':width,'height':height-240})
        send_button=page.get_by_role('button',name='Send',exact=True)
        page.wait_for_function('document.documentElement.hasAttribute("data-studio-keyboard")')
        assert send_button.bounding_box()['y']+44<=page.viewport_size['height']+2
        page.screenshot(path=folder/'composer-short.png')
        page.set_viewport_size({'width':width,'height':height})
        textbox.blur()
    send(page,'Make me a pattern of a stuffed octopus 12 inches tall')
    draft(page)
    first=capture(page,nav,folder,'initial',detailed)
    open_design(nav)
    send(page,'Make it look more like an actual octopus')
    page.get_by_text('an oval head and more varied, curled limbs',exact=False).wait_for()
    page.screenshot(path=folder/'conversation.png')
    draft(page)
    second=capture(page,nav,folder,'natural',False)
    open_design(nav)
    send(page,'Make a different octopus')
    draft(page)
    third=capture(page,nav,folder,'different',False)
    open_design(nav)
    send(page,'Make the head less round and give it longer curled arms')
    draft(page)
    revised=capture(page,nav,folder,'revised',detailed)
    assert len({tuple(shapes(p)) for p in (first,second,third,revised)})==4
    assert all(p['draftSpec']['scaleMm']['height']==304.8 for p in (first,second,third,revised))
    assert sum(j.get('registerEnds',False) for j in revised['constructionGraph']['sizes'][0]['joins'])==16
    open_design(nav)
    page.get_by_role('button',name='Undo design change',exact=True).click()
    draft(page)
    undone=capture(page,nav,folder,'undone',False)
    assert shapes(undone)==shapes(third)
    if photo:
        open_design(nav)
        page.locator('input[type=file][multiple]').set_input_files(photo)
        page.get_by_role('button',name='Crop photo 1').click()
        page.get_by_label('Trim left').fill('2')
        page.get_by_role('button',name='Use cropped photo').click()
        send(page,'Make it like this')
        draft(page)
        subject=capture(page,nav,folder,'photo',detailed)
        assert subject['draftSpec']['intent']['subject']=='octopus'
        assert subject['draftSpec']['intent']['contrast']
        assert subject['draftSpec']['scaleMm']['height']==304.8
        assert 'kimono' not in subject['title'].lower()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
    assert not page.evaluate('navigator.onLine')
    assert not external,external
    assert not errors,errors
    ctx.close()
    if detailed:
        for name in ('initial','revised',*(['photo'] if photo else [])):
            subprocess.run(['python','scripts/measure-pattern-pdf.py',
                '--pdf',str(folder/(name+'.pdf')),'--svg',str(folder/(name+'.svg')),
                '--project',str(folder/(name+'.json')),'--output',str(folder/(name+'-measurements.json'))],check=True)
            measured=json.loads((folder/(name+'-measurements.json')).read_text())
            assert measured['passed'],measured['issues']


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html',type=Path)
    parser.add_argument('--photo',type=Path)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--quick',action='store_true')
    args=parser.parse_args()
    target=args.html.resolve(strict=True).as_uri()
    with sync_playwright() as p:
        browser=p.firefox.launch()
        matrix=[(390,844,'dark',True)]
        if not args.quick:
            matrix += [(390,844,'light',False),(1440,900,'light',False),(1440,900,'dark',False)]
        for w,h,theme,detailed in matrix:
            run(browser,target,args.out/(str(w)+'-'+theme),(w,h),theme,args.photo,detailed,True)
            print(str(w)+'px '+theme+' passed the offline conversation and exports',flush=True)
        browser.close()
