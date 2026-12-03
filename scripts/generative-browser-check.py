"""Exercise actual design revisions, hosted exports, mobile controls, and a blocked Worker."""
import argparse
import json
import subprocess
from pathlib import Path

from hosted_studio_fixture import close_pattern_export, open_pattern_export, open_studio

import fitz
from playwright.sync_api import expect, sync_playwright
from PIL import Image, ImageDraw


def send(page, prompt):
    page.get_by_role('textbox', name='Project description').fill(prompt)
    page.get_by_role('button', name='Send', exact=True).click()


def draft(page):
    page.get_by_role('button', name='Preview pattern', exact=True).click()
    sheet = open_pattern_export(page)
    assert sheet.get_by_role('button', name='Print PDF', exact=True).is_enabled(), sheet.locator('.print-status').inner_text()
    close_pattern_export(page)


def download(page, button, file):
    with page.expect_download(timeout=90000) as event:
        button.click()
    event.value.save_as(file)


def capture(page, nav, folder, name, capture_output=True):
    folder.mkdir(exist_ok=True, parents=True)
    page.get_by_role('button', name='Assembly', exact=True).click()
    page.screenshot(path=folder / (name+'-assembly.png'))
    if capture_output:
        sheet = open_pattern_export(page)
        paper = sheet.get_by_role('combobox', name='Print Paper Format')
        paper.select_option('a0')
        page.screenshot(path=folder/(name+'-export.png'))
        download(page, sheet.get_by_role('button', name='Print PDF', exact=True), folder / (name+'.pdf'))
        sheet.get_by_label('File format', exact=True).select_option('svg')
        download(page, sheet.get_by_role('button', name='Download SVG', exact=True), folder / (name+'.svg'))
        close_pattern_export(page)
        with fitz.open(folder / (name+'.pdf')) as document:
            text = ''.join(sheet.get_text() for sheet in document)
            assert '100 mm' in text and '4 in' in text
    page.get_by_role('button', name='Library & QA').click()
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
                              reduced_motion='reduce', accept_downloads=True, service_workers='block')
    if block_workers:
        ctx.add_init_script("window.Worker = class { constructor() { throw new DOMException('Worker refused for this test', 'SecurityError'); } };")
    page = ctx.new_page()
    page.set_default_timeout(20000)
    errors = []
    page.on('pageerror',lambda error: errors.append(str(error)))
    external = open_studio(page, target)
    nav=page.get_by_role('navigation',name='Mobile navigation' if width<768 else 'Main navigation')
    textbox=page.get_by_role('textbox',name='Project description')
    textbox.wait_for()
    page.screenshot(path=folder/'intake.png')
    if width<768:
        textbox.focus()
        page.set_viewport_size({'width':width,'height':height-240})
        send_button=page.get_by_role('button',name='Send',exact=True)
        expect(page.locator('html')).to_have_attribute('data-studio-keyboard', '')
        # The keyboard detection event can precede Firefox's first resized
        # paint. Check the complete tap target in the resulting viewport.
        expect(send_button).to_be_in_viewport(ratio=1)
        send_rect=send_button.bounding_box()
        assert send_rect['height']>=44 and send_rect['y']+send_rect['height']<=page.viewport_size['height']
        page.screenshot(path=folder/'composer-short.png')
        page.set_viewport_size({'width':width,'height':height})
        textbox.blur()
    send(page,'Make me a pattern of a stuffed octopus 12 inches tall')
    draft(page)
    first=capture(page,nav,folder,'initial',detailed)
    open_design(nav)
    send(page,'Make it look more like an actual octopus')
    page.get_by_text('Which feature should change?',exact=False).wait_for()
    send(page,'longer curled arms')
    page.screenshot(path=folder/'conversation.png')
    draft(page)
    second=capture(page,nav,folder,'natural',False)
    open_design(nav)
    send(page,'Make a different octopus')
    page.get_by_text('Which feature should change?',exact=False).last.wait_for()
    send(page,'thicker arms')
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
        page.get_by_text('I kept the',exact=False).last.wait_for()
        assert not page.get_by_text('kimono',exact=False).count()
        if not page.get_by_role('button',name='Preview pattern',exact=True).count():
            page.get_by_text('The outline is ambiguous',exact=False).wait_for()
            send(page,'Rounder head with contrast underside')
        draft(page)
        subject=capture(page,nav,folder,'photo',detailed)
        assert subject['draftSpec']['intent']['subject']=='octopus'
        assert subject['draftSpec']['intent']['contrast']
        assert subject['draftSpec']['scaleMm']['height']==304.8
        assert 'kimono' not in subject['title'].lower()
    if detailed:
        open_design(nav)
        send(page,'Stuffed axolotl 22 cm tall with curled legs')
        draft(page)
        axolotl=capture(page,nav,folder,'axolotl')
        assert sum(p['name'].startswith('Tail') for p in axolotl['pieces'])==2
        open_design(nav)
        send(page,'Fitted rounded cover width 38 cm, length 42 cm, depth 15 cm')
        draft(page)
        plain=capture(page,nav,folder,'plain-cover',False)
        open_design(nav)
        send(page,'Add a padded top')
        draft(page)
        padded=capture(page,nav,folder,'padded-cover')
        assert shapes(plain)==shapes(padded)[:2] and padded['pieces'][2]['name']=='Top padding'
        open_design(nav)
        send(page,'Make an animatronic octopus with moving joints')
        page.get_by_text('needs its own engineered structure',exact=False).wait_for()
        assert not page.get_by_role('button',name='Preview pattern',exact=True).count()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
    assert page.evaluate('navigator.onLine')
    assert not external,external
    assert not errors,errors
    ctx.close()
    if detailed:
        for name in ('initial','revised','axolotl','padded-cover',*(['photo'] if photo else [])):
            subprocess.run(['python','scripts/measure-pattern-pdf.py',
                '--pdf',str(folder/(name+'.pdf')),'--svg',str(folder/(name+'.svg')),
                '--project',str(folder/(name+'.json')),'--output',str(folder/(name+'-measurements.json'))],check=True)
            measured=json.loads((folder/(name+'-measurements.json')).read_text())
            assert measured['passed'],measured['issues']


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', help='Local studio website URL')
    parser.add_argument('--photo',type=Path)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--quick',action='store_true')
    args=parser.parse_args()
    target=args.url
    if not args.photo:
        # Original synthetic screenshot with an intentionally ambiguous subject.
        args.out.mkdir(exist_ok=True,parents=True)
        args.photo=args.out/'synthetic-reference.png'
        image=Image.new('RGB',(300,420),'#fffefa')
        paint=ImageDraw.Draw(image)
        paint.rectangle((0,0,300,54),fill='#171b22')
        paint.rectangle((0,370,300,419),fill='#283053')
        paint.ellipse((96,116,204,243),fill='#bc925f')
        for x in (66,91,116,141,159,184,209,234):
            paint.line([(150,211),(x,262),(x+12,292)],fill='#cca577',width=13)
        image.save(args.photo)

    with sync_playwright() as p:
        browser=p.firefox.launch()
        matrix=[(390,844,'dark',True)]
        if not args.quick:
            matrix += [(390,844,'light',False),(1440,900,'light',False),(1440,900,'dark',False)]
        for w,h,theme,detailed in matrix:
            run(browser,target,args.out/(str(w)+'-'+theme),(w,h),theme,args.photo,detailed,True)
            print(str(w)+'px '+theme+' passed the signed-in conversation and exports',flush=True)
        browser.close()
