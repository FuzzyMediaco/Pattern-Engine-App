"""Test a fresh sign-in page and retirement of an already-installed offline shell."""
import argparse
import json
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import Error, expect, sync_playwright


LEGACY_SHELL = b'<h1>Installed legacy studio</h1>'
LEGACY_SW = """
const store = 'workbox-precache-v2-' + self.registration.scope;
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(store);
  await cache.put('/', new Response('<h1>Installed legacy studio</h1>', {
    headers: {'Content-Type':'text/html'}
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(caches.match('/'));
});
"""


@contextmanager
def website(dist):
    """Local HTTP edition switch. Cookies and provider services are unnecessary for sign-in UI."""
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, content, mime):
            self.send_response(200)
            self.send_header('Content-Type', mime)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def do_GET(self):
            path = self.path.split('?', 1)[0]
            if path == '/api/account/session':
                session = {'required': True, 'account': None, 'checkoutAvailable': False}
                self.reply(json.dumps(session).encode(), 'application/json')
            elif self.server.legacy and path == '/':
                self.reply(LEGACY_SHELL, 'text/html')
            elif self.server.legacy and path == '/sw.js':
                self.reply(LEGACY_SW.encode(), 'text/javascript')
            else:
                super().do_GET()

    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(dist))) as server:
        server.legacy = False
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server, f'http://127.0.0.1:{server.server_port}/'
        finally:
            server.shutdown()
            thread.join()


def check_build(dist):
    assert sorted(p.relative_to(dist).as_posix() for p in dist.rglob('*.html')) == ['index.html']
    assert not list(dist.rglob('*.webmanifest')) and not list(dist.rglob('workbox-*.js'))
    assert (dist / 'THIRD-PARTY-NOTICES.txt').stat().st_size > 0
    assert (dist / 'sw.js').is_file()
    private = dist / 'studio-assets'
    for module in ('App-', 'draftJob-', 'drafting.worker-'):
        assert list(private.glob(module + '*.js')), f'{module} missing from private assets'
    public = list((dist / 'assets').glob('*.js'))
    assert len(public) == 1 and public[0].name.startswith('index-'), 'Unexpected public JS'
    assert '/studio-assets/' not in (dist / 'index.html').read_text(), 'HTML preloads private modules'


def run(dist):
    check_build(dist)
    with website(dist) as (server, origin), sync_playwright() as playwright:
        with playwright.chromium.launch() as browser:
            with browser.new_context() as fresh:
                page = fresh.new_page()
                private_requests = []
                page.on('request', lambda req: private_requests.append(req.url) if '/studio-assets/' in req.url else None)
                page.goto(origin)
                expect(page.get_by_role('button', name='Sign in', exact=True)).to_be_visible()
                assert not private_requests, private_requests
                assert not page.evaluate('navigator.serviceWorker.getRegistrations().then(r => r.length)')
                assert page.request.get(origin + 'Pattern-Engine.html').status == 404

            server.legacy = True
            with browser.new_context() as returning:
                page = returning.new_page()
                page.goto(origin)
                page.evaluate("""async () => {
                  await navigator.serviceWorker.register('/sw.js');
                  await navigator.serviceWorker.ready;
                  const cache = await caches.open('unrelated-project-files');
                  await cache.put('/other', new Response('keep'));
                }""")
                page.wait_for_function('!!navigator.serviceWorker.controller')
                returning.set_offline(True)
                page.reload()
                expect(page.get_by_role('heading', name='Installed legacy studio')).to_be_visible()
                returning.set_offline(False)
                server.legacy = False
                # Manually trigger the normal browser worker update; activation itself must
                # remove the old shell and navigate this already-open legacy window.
                page.evaluate('''() => {navigator.serviceWorker.getRegistration().then(r => r.update())}''')
                expect(page.get_by_role('button', name='Sign in', exact=True)).to_be_visible(timeout=15000)
                assert not page.evaluate('navigator.serviceWorker.getRegistrations().then(r => r.length)')
                assert page.evaluate('caches.keys()') == ['unrelated-project-files']
                returning.set_offline(True)
                try:
                    page.reload(wait_until='domcontentloaded', timeout=5000)
                except Error as error:
                    assert 'ERR_INTERNET_DISCONNECTED' in str(error), str(error)
                expect(page.get_by_role('heading', name='Installed legacy studio')).to_have_count(0)
                expect(page.get_by_role('button', name='Generate pattern')).to_have_count(0)
    print('Verified website-only output, public sign-in, private chunk separation, and retirement of a cached install.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dist', type=Path)
    run(parser.parse_args().dist.resolve())
