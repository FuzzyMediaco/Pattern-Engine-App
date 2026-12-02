"""Exercise the real component editor in the standalone studio with network access disabled."""

import argparse
from pathlib import Path

from playwright.sync_api import sync_playwright


def check(page, target, out, width, theme):
    errors = []
    requests = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda request: requests.append(request.url)
            if request.url.startswith(('https://', 'http://')) else None)
    page.goto(target, wait_until='domcontentloaded')
    page.get_by_role('textbox', name='Project description').fill(
        'Tapered cover large diameter 28 cm small diameter 17 cm axial length 24 cm'
    )
    page.get_by_role('button', name='Send', exact=True).click()
    design = page.get_by_role('region', name='Component design')
    design.wait_for()
    page.get_by_text('Tapered wall', exact=True).first.scroll_into_view_if_needed()
    assert page.evaluate('document.documentElement.scrollWidth - innerWidth') <= 1
    page.screenshot(path=out / f'{width}-{theme}-workbench.png')
    page.get_by_role('button', name='Preview pattern', exact=True).click()

    print_pdf = page.get_by_role('button', name='Print PDF', exact=True)
    print_pdf.wait_for(timeout=60000)
    assert print_pdf.is_enabled()
    page.screenshot(path=out / f'{width}-{theme}-cutting.png')
    with page.expect_download(timeout=60000) as event:
        print_pdf.click()
    result = out / f'{width}-{theme}-pattern.pdf'
    event.value.save_as(result)
    assert result.read_bytes().startswith(b'%PDF-')

    view = page.get_by_role('button', name='Expand assembly preview', exact=True)
    if view.count():
        view.first.click()
        dialog = page.get_by_role('dialog')
        dialog.wait_for()
        page.screenshot(path=out / f'{width}-{theme}-assembly.png')
        page.get_by_role('button', name='Close preview', exact=True).click()

    page.get_by_role('button', name='Edit component design', exact=True).click()
    assert design.is_visible()
    page.get_by_role('button', name='Add component', exact=True).click()
    page.get_by_role('button', name='Undo design edit', exact=True).click()
    assert not page.get_by_text('Panel 3', exact=True).count()
    assert not errors, errors
    assert not requests, requests


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path, help='Path to the built Pattern-Engine.html')
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    target = args.html.resolve(strict=True).as_uri()
    with sync_playwright() as playwright:
        browser = playwright.firefox.launch()
        for width, height in [(390, 844), (1440, 900)]:
            for theme in ['light', 'dark']:
                context = browser.new_context(offline=True, viewport={'width': width, 'height': height},
                                              color_scheme=theme, accept_downloads=True)
                check(context.new_page(), target, args.out, width, theme)
                context.close()
                print(f'{width}px {theme}: draft, physical download and edit/undo passed offline', flush=True)
        browser.close()
