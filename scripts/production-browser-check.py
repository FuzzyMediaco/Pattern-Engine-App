"""Verify measured fit, fabric study and local save/reopen in the offline studio."""

import argparse
from pathlib import Path

import fitz
from playwright.sync_api import sync_playwright


def draft(page, description):
    page.get_by_role('textbox', name='Project description').fill(description)
    page.get_by_role('button', name='Send', exact=True).click()
    page.get_by_role('region', name='Component design').wait_for()


def verify(page, target, out, label, width):
    errors, requests = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda event: requests.append(event.url)
            if event.url.startswith(('http://', 'https://')) else None)
    page.goto(target, wait_until='domcontentloaded')
    assert not page.evaluate('navigator.onLine')
    nav = page.get_by_role('navigation', name='Mobile navigation' if width < 768 else 'Main navigation')
    draft(page, 'cross-section plush')
    page.get_by_text('Section 2', exact=True).scroll_into_view_if_needed()
    assert page.evaluate('document.documentElement.scrollWidth - innerWidth') <= 1
    page.screenshot(path=out / f'{label}-measured.png')
    page.get_by_role('button', name='Preview pattern', exact=True).click()
    page.get_by_role('button', name='Assembly', exact=True).click()
    page.get_by_role('button', name='Study fabric', exact=True).click()
    study = page.get_by_role('region', name='Fabric study')
    study.get_by_text('Largest simulated edge stretch', exact=False).wait_for()
    study.get_by_role('button', name='Play drape', exact=True).click()
    page.wait_for_function("Number(document.querySelector('section[aria-label=\"Fabric study\"] input[type=range]').value)>0")
    study.get_by_label('Fabric stiffness').select_option('supple')
    study.get_by_text('Largest simulated edge stretch', exact=False).wait_for()
    page.screenshot(path=out / f'{label}-fabric.png')
    study.get_by_role('button', name='Back to assembly', exact=True).click()
    nav.get_by_role('button', name='Library & QA').click()
    page.get_by_role('button', name='Save project', exact=True).click()
    saved = page.get_by_role('button', name='Open Measured cross-section plush', exact=False).first
    saved.wait_for()
    page.reload(wait_until='domcontentloaded')
    nav.get_by_role('button', name='Library & QA').click()
    saved.click()
    page.get_by_role('button', name='Print PDF', exact=True).wait_for()
    assert not errors, errors
    assert not requests, requests


def verify_fit(page, target, out):
    page.goto(target, wait_until='domcontentloaded')
    draft(page, 'fitted skirt')
    page.get_by_role('button', name='Use these measured dimensions', exact=True).click()
    page.get_by_role('button', name='Preview pattern', exact=True).click()
    print_button = page.get_by_role('button', name='Print PDF', exact=True)
    print_button.wait_for()
    assert print_button.is_enabled()
    with page.expect_download() as event:
        page.get_by_role('button', name='SVG', exact=True).click()
    svg = out / 'confirmed-skirt.svg'
    event.value.save_as(svg)
    assert '<svg' in svg.read_text() and 'mm' in svg.read_text()
    page.get_by_role('navigation', name='Main navigation').get_by_role('button', name='Tech Pack').click()
    page.get_by_role('button', name='Follow one step at a time', exact=True).click()
    page.get_by_role('button', name='Next step', exact=True).click()
    page.get_by_text('Step 2 of', exact=False).wait_for()
    with page.expect_download(timeout=60000) as event:
        page.get_by_role('button', name='Download Tech Pack PDF', exact=True).click()
    tech = out / 'confirmed-skirt-guide.pdf'
    event.value.save_as(tech)
    with fitz.open(tech) as doc:
        text = '\n'.join(page.get_text() for page in doc)
        assert 'Measurements and ease' in text and 'Physical sample pending' in text and 'invisible zipper' in text.lower()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    target = args.html.resolve(strict=True).as_uri()
    with sync_playwright() as playwright:
        browser = playwright.firefox.launch()
        for width, height, theme in [(390, 844, 'light'), (390, 844, 'dark'), (820, 1024, 'light'),
                                      (1440, 900, 'light'), (1440, 900, 'dark')]:
            context = browser.new_context(offline=True, viewport={'width': width, 'height': height},
                                          color_scheme=theme, accept_downloads=True)
            page = context.new_page()
            page.set_default_timeout(18000)
            verify(page, target, args.out, f'{width}-{theme}', width)
            print(f'{width}px {theme}: cross-sections, fabric motion and local saves work offline', flush=True)
            context.close()
        context = browser.new_context(offline=True, viewport={'width': 1440, 'height': 900}, accept_downloads=True)
        verify_fit(context.new_page(), target, args.out)
        print('Confirmed fit, SVG, step navigation and PDF guide passed offline.', flush=True)
        browser.close()
