"""Verify measured fit, fabric study and local save/reopen on the authenticated website."""

import argparse
from pathlib import Path

from hosted_studio_fixture import close_pattern_export, open_pattern_export, open_studio

import fitz
from playwright.sync_api import expect, sync_playwright


def draft(page, description):
    page.get_by_role('textbox', name='Project description').fill(description)
    page.get_by_role('button', name='Send', exact=True).click()
    page.get_by_role('region', name='Component design').wait_for()


def verify(page, target, out, label, width):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    requests = open_studio(page, target)
    assert page.evaluate('navigator.onLine')
    nav = page.get_by_role('navigation', name='Mobile navigation' if width < 768 else 'Main navigation')
    draft(page, 'cross-section plush')
    page.get_by_text('Measured cross-sections', exact=True).click()
    page.get_by_text('Section 2', exact=True).scroll_into_view_if_needed()
    assert page.evaluate('document.documentElement.scrollWidth - innerWidth') <= 1
    page.screenshot(path=out / f'{label}-measured.png')
    page.get_by_role('button', name='Preview pattern', exact=True).click()
    # Drafting and loading the drawing bundle are asynchronous.
    page.get_by_role('button', name='Assembly', exact=True).click(timeout=60000)
    page.get_by_role('button', name='Study fabric', exact=True).click()
    study = page.get_by_role('region', name='Fabric study')
    study.get_by_text('Largest simulated edge stretch', exact=False).wait_for()
    study.get_by_role('button', name='Play drape', exact=True).click()
    expect(study.get_by_label('Time', exact=True)).not_to_have_value('0')
    study.get_by_label('Fabric stiffness').select_option('supple')
    study.get_by_text('Largest simulated edge stretch', exact=False).wait_for()
    page.screenshot(path=out / f'{label}-fabric.png')
    study.get_by_role('button', name='Back to assembly', exact=True).click()
    page.get_by_role('button', name='Library & QA').click()
    page.get_by_role('button', name='Save project', exact=True).click()
    saved = page.get_by_role('button', name='Open Measured cross-section plush', exact=False).first
    saved.wait_for()
    page.reload(wait_until='domcontentloaded')
    page.get_by_role('button', name='Library & QA').click()
    saved.click()
    page.get_by_role('button', name='Export pattern', exact=True).wait_for()
    assert not errors, errors
    assert not requests, requests


def verify_fit(page, target, out):
    requests = open_studio(page, target)
    draft(page, 'fitted skirt')
    page.get_by_role('button', name='Use these measured dimensions', exact=True).click()
    page.get_by_role('button', name='Preview pattern', exact=True).click()
    sheet = open_pattern_export(page, 'svg')
    svg_button = sheet.get_by_role('button', name='Download SVG', exact=True)
    assert svg_button.is_enabled()
    with page.expect_download() as event:
        svg_button.click()
    svg = out / 'confirmed-skirt.svg'
    event.value.save_as(svg)
    assert '<svg' in svg.read_text() and 'mm' in svg.read_text()
    close_pattern_export(page)
    page.get_by_role('navigation', name='Main navigation').get_by_role('button', name='Tech Pack').click()
    page.get_by_role('button', name='Next step', exact=True).click()
    expect(page.get_by_role('status').filter(has_text='Step 2 of')).to_be_visible()
    with page.expect_download(timeout=60000) as event:
        page.get_by_role('button', name='Download Tech Pack PDF', exact=True).click()
    tech = out / 'confirmed-skirt-guide.pdf'
    event.value.save_as(tech)
    with fitz.open(tech) as doc:
        text = '\n'.join(page.get_text() for page in doc)
        assert 'Measurements and ease' in text and 'Physical sample pending' in text and 'invisible zipper' in text.lower()
    assert not requests, requests


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', help='Local studio website URL')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    target = args.url
    with sync_playwright() as playwright:
        browser = playwright.firefox.launch()
        for width, height, theme in [(390, 844, 'light'), (390, 844, 'dark'), (820, 1024, 'light'),
                                      (1440, 900, 'light'), (1440, 900, 'dark')]:
            context = browser.new_context(service_workers='block', viewport={'width': width, 'height': height},
                                          color_scheme=theme, accept_downloads=True)
            page = context.new_page()
            page.set_default_timeout(18000)
            verify(page, target, args.out, f'{width}-{theme}', width)
            print(f'{width}px {theme}: cross-sections, fabric motion and local saves work', flush=True)
            context.close()
        context = browser.new_context(service_workers='block', viewport={'width': 1440, 'height': 900}, accept_downloads=True)
        verify_fit(context.new_page(), target, args.out)
        print('Confirmed fit, SVG, step navigation and PDF guide passed.', flush=True)
        browser.close()
