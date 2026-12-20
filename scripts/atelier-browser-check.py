"""Local account fixture, real drafting worker and downloaded SVG/PDF files."""
import argparse
from pathlib import Path
from xml.etree import ElementTree
import fitz
from playwright.sync_api import expect, sync_playwright
from hosted_studio_fixture import open_studio

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('url')
parser.add_argument('--out', type=Path, default=Path('artifacts/component-lab/studio'))
args = parser.parse_args()
args.out.mkdir(parents=True, exist_ok=True)

def click(name):
    page.get_by_role('button', name=name, exact=True).first.click()

def submit(text):
    field = page.get_by_role('textbox', name='Project description')
    field.fill(text)
    click('Send')
    expect(page.locator('.at-pending')).to_have_count(0, timeout=30000)

def assembly():
    expect(page.locator('.at-error')).to_have_count(0)
    expect(page.locator('.at-project .assembly-webgl[data-ready] canvas, .at-project .assembly-placeholder')).to_be_visible(timeout=30000)

def focus_and_restore():
    click('Hide conversation')
    expect(page.locator('.at-collab')).to_be_hidden()
    click('Show conversation')
    expect(page.get_by_role('textbox',name='Project description')).to_be_visible()

def save(name):
    assert page.evaluate('document.body.scrollWidth <= innerWidth')
    page.screenshot(path=args.out / (name+'.png'), animations='disabled')

def download(name, fmt='svg'):
    click('Print')
    page.locator('.at-make select').last.select_option(fmt)
    with page.expect_download(timeout=30000) as result:
        click('Download SVG' if fmt=='svg' else 'Download pattern PDF')
    dest = args.out/(name+('.svg' if fmt=='svg' else '.pdf'))
    result.value.save_as(dest)
    click('Assembly')
    if fmt=='svg':
        drawing = ElementTree.parse(dest)
        width, height = map(float, drawing.getroot().get('viewBox').split()[2:])
        assert float(drawing.getroot().get('width').removesuffix('mm')) == width
        assert float(drawing.getroot().get('height').removesuffix('mm')) == height
        return {p.get('data-piece-key'):p.get('data-seam-path') for p in drawing.findall('.//*[@data-piece-key]')}
    with fitz.open(dest) as pdf:
        boxes=[(d['rect'].width*25.4/72,d['rect'].height*25.4/72) for d in pdf[0].get_drawings()]
        for mark in [100,101.6]:
            assert any(abs(w-mark)<.05 and abs(h-mark)<.05 for w,h in boxes)

with sync_playwright() as browser_api:
    browser = browser_api.chromium.launch(args=['--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':1280,'height':810}, service_workers='block')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    unexpected = open_studio(page,args.url)
    submit('An orange octopus, 12 inches tall')
    assembly()
    save('original')
    focus_and_restore()
    original = download('original')
    click('Make a different one')
    expect(page.get_by_role('button',name='Undo revision')).to_be_enabled(timeout=30000)
    assembly()
    variant = download('revised')
    assert original and variant and original!=variant
    click('Undo revision')
    assert download('undone')==original
    click('Redo revision')
    page.reload()
    click('My projects')
    page.locator('.at-file').first.locator('button').first.click()
    assembly()
    assert download('reopened')==variant
    submit('A brown bomber jacket')
    assembly()
    assert len(download('bomber'))==11
    download('bomber','a0')
    click('Fit & fabric')
    page.get_by_label('Main fabric').select_option('denim')
    click('Apply')
    expect(page.locator('.at-pending')).to_have_count(0, timeout=30000)
    click('Supplies')
    expect(page.locator('.at-make')).to_contain_text('denim')
    page.set_viewport_size({'width':390,'height':844})
    page.emulate_media(color_scheme='dark', reduced_motion='reduce')
    click('New project')
    problem='A padded backpack with a zipped pocket'
    submit(problem)
    expect(page.locator('.at-error')).to_contain_text('padding')
    expect(page.get_by_role('textbox',name='Project description')).to_have_value(problem)
    expect(page.get_by_role('button',name='Print',exact=True)).to_have_count(0)
    click('Dismiss')
    page.locator('textarea').first.fill('14 inches tall with a 3 inch gusset')
    click('Draw outline')
    board=page.locator('.atc-board')
    box=board.bounding_box()
    for x,y in [(.08,.87),(.08,.50),(.27,.50),(.34,.19),(.50,.06),(.66,.19),
                (.73,.50),(.92,.50),(.92,.87),(.59,.87),(.50,.75),(.41,.87)]:
        board.click(position={'x':x*box['width'],'y':y*box['height']})
    click('Use outline')
    click('Send')
    assembly()
    save('drawing')
    focus_and_restore()
    assert set(download('drawing'))=={'face','base','wall'}
    click('New project')
    page.locator('.at-resume').click()
    assembly()
    assert set(download('resumed'))=={'face','base','wall'}
    assert not errors and not unexpected,(errors,unexpected)
    browser.close()
    print('Checked variation, undo, redo, reopening, changing projects, materials, full-scale export, failure recovery and mobile drawing.')
