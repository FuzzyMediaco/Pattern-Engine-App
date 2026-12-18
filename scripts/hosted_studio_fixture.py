"""Sign in through the real studio UI against an in-memory account on a local test server."""
from urllib.parse import urlsplit

from playwright.sync_api import expect


def open_pattern_export(page, format='pdf'):
    panel = page.get_by_role('dialog', name='Export pattern', exact=True)
    if not panel.is_visible():
        page.get_by_role('button', name='Export pattern', exact=True).click(timeout=60000)
    panel.get_by_label('File format', exact=True).select_option(format)
    return panel


def close_pattern_export(page):
    page.get_by_role('button', name='Close export pattern', exact=True).click()


def open_studio(page, url, *, fixture_owner=False):
    target = urlsplit(url)
    if target.scheme not in ('http', 'https') or target.hostname not in ('localhost', '127.0.0.1', '::1'):
        raise ValueError('Start the local studio web server and pass its HTTP URL.')
    if target.username or target.password:
        raise ValueError('The local test URL cannot contain credentials.')
    email = 'sewing-fixture@example.test'
    password = 'test-only-sewing-fixture'
    account = {'email': email, 'role': 'owner' if fixture_owner else 'member', 'complimentary': False, 'plans': []}
    signed_in = False
    unexpected = []

    def session():
        return {'required': True, 'checkoutAvailable': False, 'account': account if signed_in else None,
                **({'workspaceId': '33a13edd-d675-4a78-908c-24cf34e855fd'} if signed_in else {})}

    def route_request(route):
        nonlocal signed_in
        req = route.request
        parsed = urlsplit(req.url)
        if (parsed.scheme, parsed.netloc) != (target.scheme, target.netloc):
            unexpected.append(req.url)
            return route.abort()
        if parsed.path == '/api/account/session' and req.method == 'GET':
            return route.fulfill(json=session())
        if parsed.path == '/api/account/login' and req.method == 'POST':
            if req.post_data_json != {'email': email, 'password': password}:
                return route.fulfill(status=401, json={'error': 'Incorrect test account credentials.'})
            signed_in = True
            return route.fulfill(json=session())
        if parsed.path == '/api/design/status' and req.method == 'GET' and signed_in:
            return route.fulfill(json={'enabled': False, 'providers': []})
        if parsed.path.startswith('/studio-assets/') and not signed_in:
            unexpected.append(f'Unauthenticated request for {parsed.path}')
            return route.fulfill(status=401)
        if parsed.path.startswith('/api/'):
            unexpected.append(f'{req.method} {parsed.path}')
            return route.fulfill(status=404, json={'error': 'Unexpected test request.'})
        return route.continue_()

    # More specific page routes can provide explicitly configured inference fixtures.
    page.context.route('**/*', route_request)
    page.goto(url, wait_until='domcontentloaded')
    expect(page.get_by_role('heading', name='Sign in to your studio')).to_be_visible()
    expect(page.get_by_role('textbox', name='Project description')).to_have_count(0)
    page.get_by_role('textbox', name='Email', exact=True).fill(email)
    page.locator('input[autocomplete="current-password"]').fill(password)
    page.get_by_role('button', name='Sign in', exact=True).click()
    expect(page.get_by_role('textbox', name='Project description')).to_be_visible()
    assert signed_in
    return unexpected
