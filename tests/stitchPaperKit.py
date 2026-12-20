"""Run with python tests/stitchPaperKit.py http://127.0.0.1:PORT/ TEMP_DIR after building.
Uses only the repo's local account fixture, real studio, downloads and PDF vectors.
"""
import hashlib
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

import fitz
from playwright.sync_api import expect, sync_playwright

sys.path.insert(0,str(Path(__file__).resolve().parents[1] / "scripts"))
from hosted_studio_fixture import open_studio


def check_zip(path, paper, brief):
    with zipfile.ZipFile(path) as z:
        manifest = json.loads(z.read('manifest.json'))
        issue = manifest['issue']
        assert manifest['paper'] == paper and len(manifest['files']) == 4
        index = z.read('00-START-HERE.html').decode()
        assert len(z.namelist()) == 6 and issue in index
        assert not re.search(r'<script|https?://', index, re.I)
        assert manifest['workbook'] == 1
        assert index.count('<details id="step-') == len(manifest['stepPages'])
        assert re.findall(r'#page=(\d+)', index) == list(map(str, manifest['stepPages']))
        assert 'type="checkbox"' in index and '<figure><svg' in index
        assert len(set(file['id'] for file in manifest['files'])) == 4
        assert manifest['practicePaper'] == ('a4' if paper == 'a0' else paper)
        texts = [index, json.dumps(manifest)]
        for file in manifest['files']:
            name = file['path']
            assert name in index and re.fullmatch('[a-zA-Z0-9.-]+', name)
            payload = z.read(name)
            assert file['bytes'] == len(payload)
            assert hashlib.sha256(payload).hexdigest() == file['sha256']
            if name.endswith('.pdf'):
                with fitz.open(stream=payload, filetype='pdf') as doc:
                    assert len(doc) == file['pages']
                    text = [p.get_text() for p in doc]
                    assert all(issue in page for page in text)
                    texts.extend(text)
                    if 'guide' in name:
                        assert 'Materials and notions' in ''.join(text)
                        assert 'Step 1.' in ''.join(text)
                    if 'pattern-' in name:
                        expected = {'letter':215.9,'a4':210,'a0':841}[paper]
                        assert abs(doc[0].rect.width * 25.4/72 - expected) < .05
            else:
                assert name.endswith('.svg') and f'data-issue="{issue}"' in payload.decode()
                texts.append(payload.decode())
        text = '\n'.join(texts)
        for secret in ['sewing-fixture@example.test','33a13edd-d675-4a78-908c-24cf34e855fd',brief,'data:image/']:
            assert secret not in text
        print('PASS', issue, paper, [f.get('pages') for f in manifest['files']], path.stat().st_size, flush=True)


def test_studio(browser, url, out, paper, brief, width):
    page = browser.new_page(viewport={'width':width,'height':844},color_scheme='dark' if width<750 else 'light',
                            service_workers='block',accept_downloads=True)
    try:
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        unexpected = open_studio(page, url, fixture_owner=True)
        page.get_by_role('textbox',name='Project description').fill(brief)
        page.get_by_role('button',name='Send',exact=True).first.click()
        expect(page.locator('.mech-launch')).to_be_visible(timeout=25000)
        page.get_by_role('button', name='Print',exact=True).first.click()
        page.locator('.mk-print .mk-field select').select_option(paper)
        page.screenshot(path=out / f'{paper}-before.png')
        assert page.evaluate('document.body.scrollWidth<=innerWidth')
        button = page.get_by_role('button', name='Download kit ZIP', exact=True)
        with page.expect_download(timeout=45000) as event:
            button.click()
        path = out / event.value.suggested_filename
        event.value.save_as(path)
        expect(page.get_by_text('Download started.',exact=False).first).to_be_visible()
        assert page.evaluate('document.body.scrollWidth<=innerWidth')
        assert not errors and not unexpected, (errors,unexpected)
        check_zip(path, paper, brief)
        # Render the exact document in isolation. No scripts, service worker
        # or studio state should be necessary to use the downloaded workbook.
        with zipfile.ZipFile(path) as z:
            html = z.read('00-START-HERE.html').decode()
        book = browser.new_page(viewport={'width':width,'height':844},
                                color_scheme='dark' if width < 750 else 'light',
                                java_script_enabled=False, service_workers='block')
        try:
            book.set_content(html)
            section = book.locator('details[id^="step-"]:has(input)').first
            section.locator('summary').click()
            section.locator('input').first.check()
            expect(section.locator('input').first).to_be_checked()
            assert book.evaluate('document.body.scrollWidth <= innerWidth')
            book.screenshot(path=out / f'{paper}-workbook.png')
        finally:
            book.close()
    finally:
        page.screenshot(path=out / f'{paper}-after.png')
        page.close()


if __name__ == '__main__':
    out = Path(sys.argv[2])
    out.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as api:
        b = api.chromium.launch(executable_path=shutil.which('chromium'),args=['--enable-unsafe-swiftshader'])
        test_studio(b,sys.argv[1],out,'a4','A tan canvas bomber jacket with a corduroy collar, green silk lining and two front hand pockets and an inside zipper pocket',390)
        test_studio(b,sys.argv[1],out,'letter','Maternity trousers in soft twill with a buttonhole adjustable waistband',1280)
        test_studio(b,sys.argv[1],out,'a0','A wired backpack with an insulated bottle pocket and a cable channel',360)
        b.close()
