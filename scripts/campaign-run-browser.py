"""Draft and export projects through the application's production functions in offline Chromium."""

import argparse
import asyncio
import hashlib
import json
import os
import shutil
from contextlib import suppress
from pathlib import Path

from playwright.async_api import async_playwright


OUTPUTS = {
    'project': 'project.json',
    'svg': 'pattern.svg',
    'print': 'tiled-letter.pdf',
    'techPack': 'tech-pack.pdf',
}
LOOPBACK = 'http://localhost/campaign'


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + '\n')


async def save_output(page, kind, destination):
    if kind in ('project', 'svg'):
        destination.write_text(await page.evaluate('k => campaign[k]()', kind))
        return
    # Start listening before jsPDF clicks its download link. A gate can reject immediately.
    pending = asyncio.create_task(page.wait_for_event('download', timeout=600_000))
    try:
        await page.evaluate('k => campaign[k]()', kind)
        download = await pending
        await download.save_as(destination)
    finally:
        if not pending.done():
            pending.cancel()
            with suppress(asyncio.CancelledError):
                await pending


async def production_page(context, js):
    page = await context.new_page()
    # The production UUID API needs a secure origin. Fulfill this empty page entirely in memory.
    await page.route(LOOPBACK, lambda req: req.fulfill(body='<!doctype html><html></html>', content_type='text/html'))
    await page.goto(LOOPBACK)
    if not await page.evaluate('window.isSecureContext'):
        raise RuntimeError('The app UUID API needs a secure loopback context.')
    await page.add_script_tag(content=js)
    return page


async def generate(browser, item, output, js, bundle_hash):
    dest = output / item['path']
    dest.mkdir(parents=True, exist_ok=True)
    # A formerly printable project may now be on hold. Remove only generated artifacts for this case.
    for name in (*OUTPUTS.values(), 'metrics.json', 'pdf-measurements.json'):
        (dest / name).unlink(missing_ok=True)
    result = {
        'id': item['id'], 'slot': item['slot'], 'browserBundleSha256': bundle_hash,
        'sourceTreeSha256': item['sourceTreeSha256'], 'runtimeSha256': item.get('runtimeSha256'), 'brief': item['spec'], 'drafted': False, 'files': {}, 'errors': {},
    }
    write_json(dest / 'brief.json', item['spec'])
    context = await browser.new_context(offline=True, accept_downloads=True)
    try:
        page = await production_page(context, js)
        result['metrics'] = await page.evaluate('spec => campaign.draft(spec)', item['spec'])
        result['drafted'] = True
        for kind, name in OUTPUTS.items():
            try:
                await save_output(page, kind, dest / name)
                result['files'][kind] = name
            except Exception as error:
                result['errors'][kind] = str(error).splitlines()[0]
    except Exception as error:
        result['errors']['draft'] = str(error).splitlines()[0]
    finally:
        await context.close()
    write_json(dest / 'metrics.json', result)
    print(item['path'], 'drafted' if result['drafted'] else 'unresolved',
          'blocked/failed: '+', '.join(result['errors']) if result['errors'] else 'all outputs saved', flush=True)


async def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cases', type=Path)
    parser.add_argument('bundle', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--jobs', type=int, default=3)
    args = parser.parse_args()
    js = args.bundle.read_text()
    bundle_hash = hashlib.sha256(js.encode()).hexdigest()
    cases = iter(json.loads(args.cases.read_text()))
    async with async_playwright() as playwright:
        executable = os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or shutil.which('google-chrome')
        browser = await playwright.chromium.launch(
            executable_path=executable, headless=True,
            args=['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--disable-webgl'],
        )

        async def worker():
            for item in cases:
                await generate(browser, item, args.output, js, bundle_hash)

        try:
            await asyncio.gather(*(worker() for _ in range(max(1, min(8, args.jobs)))))
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(run())
