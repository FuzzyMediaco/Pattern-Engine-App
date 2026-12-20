"""Exercise the measured teaching machine on a local studio production build."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from hosted_studio_fixture import open_studio

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('url')
parser.add_argument('--out', type=Path, required=True)
args = parser.parse_args()
args.out.mkdir(parents=True, exist_ok=True)
errors = []

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 1400, 'height': 950}, service_workers='block')
    page.set_default_timeout(60000)
    expect.set_options(timeout=30000)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda msg: errors.append(msg.text[:240]) if msg.type == 'error' else None)

    def click(name):
        page.get_by_role('button', name=name, exact=True).first.click()

    def capture(name):
        assert page.evaluate('document.body.scrollWidth<=innerWidth')
        page.screenshot(path=args.out / (name + '.png'))

    unexpected = open_studio(page, args.url)
    page.get_by_role('textbox', name='Project description').fill('A brown bomber jacket')
    click('Send')
    click('Sew')
    menu = page.get_by_label('Construction action')
    menu.select_option(index=next(i for i, title in enumerate(menu.locator('option').all_text_contents())
                                  if 'Sew the seam' in title))
    canvas = page.locator('.ls-screen canvas')
    expect(canvas).to_be_visible()
    capture('machine')
    bookmark = page.get_by_label('Sewing animation position').input_value()
    click('Sew this seam yourself')
    trace = page.get_by_role('slider', name='Follow the seam')
    trace.scroll_into_view_if_needed()
    capture('trace')
    # Sample a gesture in screen space from the actual custom route.
    pixels = trace.locator('polyline').first.evaluate("""path => Array.from({length:27},(_,i) => {
        const p=path.getPointAtLength(path.getTotalLength()*i/26).matrixTransform(path.getScreenCTM());
        return [p.x,p.y];
    })""")
    page.mouse.click(*pixels[12])
    expect(page.locator('.ls-drive-tip')).to_have_attribute('data-slip', 'start')
    page.mouse.move(*pixels[0])
    page.mouse.down()
    for x, y in pixels[1:]:
        page.mouse.move(x, y)
    page.mouse.up()
    expect(trace).to_have_attribute('aria-valuenow', '100')
    click('Restart seam rehearsal')
    click('Handwheel')
    click('Bobbin')
    page.get_by_label('Turn the handwheel').evaluate("""el=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,0.575);
        el.dispatchEvent(new Event('input',{bubbles:true}))
    }""")
    expect(page.locator('.ls-drive-tip')).to_contain_text('hook catches')
    capture('hook')
    click('Needle')
    click('Trace seam')
    page.set_viewport_size({'width': 390, 'height': 844})
    trace.press('ArrowRight')
    expect(canvas).to_have_attribute('data-needle', '1')
    capture('mobile')
    click('Exit seam rehearsal')
    expect(page.get_by_label('Sewing animation position')).to_have_value(bookmark)
    expect(canvas).to_have_attribute('data-needle', '0')
    assert not errors and not unexpected, (errors, unexpected)
    print('Rehearsed a measured seam, rejected an inaccurate start, inspected the hook and restored playback.')
    browser.close()
