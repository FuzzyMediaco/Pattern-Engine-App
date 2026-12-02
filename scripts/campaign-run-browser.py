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


async def save_output(page, kind, destination, paper="letter"):
    if kind in ('project', 'svg'):
        destination.write_text(await page.evaluate('k => campaign[k]()', kind))
        return
    # Start listening before jsPDF clicks its download link. A gate can reject immediately.
    pending = asyncio.create_task(page.wait_for_event('download', timeout=600_000))
    try:
        await page.evaluate('([kind, paper]) => campaign[kind](paper)', [kind, paper])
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


async def update_tech_pack(browser, item, output, js, bundle_hash):
    # The library can reopen an editable project and export its guide without redrafting.
    dest = output / item['path']
    metrics = dest / 'metrics.json'
    result = json.loads(metrics.read_text())
    if not result.get('files', {}).get('project'):
        return
    context = await browser.new_context(offline=True, accept_downloads=True)
    name = OUTPUTS['techPack']
    temporary = dest / 'tech-pack.pending.pdf'
    try:
        page = await production_page(context, js)
        project = json.loads((dest / result['files']['project']).read_text())
        guide = await page.evaluate('p => campaign.reopen(p)', project)
        result['metrics']['guideRewrites'] = guide['guideRewrites']
        result['selectedGuideChangedAtLastExport'] = guide['wordingChanged']
        if guide['wordingChanged']:
            (dest / result['files']['project']).write_text(await page.evaluate('campaign.project()'))
        await save_output(page, 'techPack', temporary)
        temporary.replace(dest / name)
        result['files']['techPack'] = name
        result['errors'].pop('techPack', None)
    except Exception as error:
        result['errors']['techPack'] = str(error).splitlines()[0]
        result['files'].pop('techPack', None)
        (dest / name).unlink(missing_ok=True)
    finally:
        temporary.unlink(missing_ok=True)
        await context.close()
    result['techPackSourceTreeSha256'] = item['sourceTreeSha256']
    result['techPackBundleSha256'] = bundle_hash
    write_json(metrics, result)
    print(item['path'], 'guide saved' if 'techPack' in result['files'] else 'guide blocked', flush=True)


async def generate(browser, item, output, js, bundle_hash, paper):
    dest = output / item['path']
    dest.mkdir(parents=True, exist_ok=True)
    # A formerly printable project may now be on hold. Remove only generated artifacts for this case.
    outputs = {**OUTPUTS, 'print': 'tiled-' + paper + '.pdf'}
    for name in (*outputs.values(), 'metrics.json', 'pdf-measurements.json'):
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
        for kind, name in outputs.items():
            try:
                await save_output(page, kind, dest / name, paper)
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
    parser.add_argument('--paper', choices=('letter', 'a4', 'a0'), default='letter')
    parser.add_argument('--tech-packs-only', action='store_true')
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
                if args.tech_packs_only:
                    await update_tech_pack(browser, item, args.output, js, bundle_hash)
                else:
                    await generate(browser, item, args.output, js, bundle_hash, args.paper)

        try:
            await asyncio.gather(*(worker() for _ in range(max(1, min(8, args.jobs)))))
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(run())
