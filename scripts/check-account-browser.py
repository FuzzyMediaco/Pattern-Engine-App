"""Exercise account and billing screens with a local, non-billing browser fixture."""
import argparse
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('url')
parser.add_argument('--out',type=Path)
args=parser.parse_args()
if args.out: args.out.mkdir(parents=True,exist_ok=True)
member='stitcher@example.test'
owner='owner@example.test'
workspace='1efef45e-89dd-4de8-a8ef-8801a4ea6722'
account=lambda email,role='member',comp=False:{'email':email,'role':role,'complimentary':comp,'plans':[]}

with sync_playwright() as engine:
    browser=engine.chromium.launch()
    ctx=browser.new_context(service_workers='block',viewport={'width':390,'height':844},color_scheme='dark')
    page=ctx.new_page()
    state={'account':None,'member':account(member),'checkout':False}
    def session():
        data={'required':True,'checkoutAvailable':state['checkout'],'account':state['account']}
        if state['account'] and state['account']['role']=='member': data['workspaceId']=workspace
        return data
    def dashboard(members):
        return {'totalAccounts':2,'spending':{'settledMicroUsd':3490000,'heldMicroUsd':1500000},
                'revenueCents':1199,'members':members}
    def handle(route):
        endpoint=route.request.url.split('/api/account/',1)[1].split('?')[0]
        body=route.request.post_data_json if route.request.method=='POST' else {}
        if endpoint=='session':
            if state.get('no_connection'):return route.abort('internetdisconnected')
            if state.get('malformed'):return route.fulfill(json={'account':{},'required':False})
            data=session()
            if state.get('optional'):data['required']=False
            return route.fulfill(json=data)
        if endpoint in ('signup','login'):
            is_owner=body['email']==owner and (body.get('ownerClaim')=='fixture-claim' or state.get('owner_created'))
            required=state.get('owner_password','test-only-password') if is_owner else 'test-only-password'
            if body['password']!=required:
                return route.fulfill(status=401,json={'error':'The email or password is incorrect.'})
            if is_owner:state['owner_created']=True
            state['account']=account(body['email'],'owner' if is_owner else 'member')
            return route.fulfill(json=session())
        if endpoint=='logout':state['account']=None;return route.fulfill(json=session())
        if endpoint=='password':
            assert state['account']['email']==owner
            if body['currentPassword']!='test-only-password':
                return route.fulfill(status=400,json={'error':'The current password is incorrect.'})
            assert body['newPassword']=='test-owner-new-password'
            state['owner_password']=body['newPassword']
            state['account']=None
            return route.fulfill(json=session())
        if endpoint=='admin':
            return route.fulfill(json=dashboard([state['member']] if 'email=' in route.request.url else [state['account'],state['member']]))
        if endpoint=='admin/complimentary':
            assert body['email']==member
            state['member']['complimentary']=body['enabled']
            return route.fulfill(json=dashboard([state['account'],state['member']]))
        if endpoint=='checkout':
            assert body['planId']=='claude-maker'
            state['plan']=body['planId']
            return route.fulfill(json={'url':'https://checkout.stripe.com/c/pay/fixture' if state.get('valid_url') else 'https://invalid-payment.example.test/checkout'})
        if endpoint=='portal':
            return route.fulfill(json={'url':'https://billing.stripe.com/p/session/fixture'})
        raise AssertionError(endpoint)
    ctx.route('**/api/account/**',handle)
    old_marker='pattern-engine-offline-workspace-v1'
    page.add_init_script(f"localStorage.setItem('{old_marker}','legacy:{workspace}')")
    state['optional']=True
    page.goto(args.url)
    expect(page.get_by_role('heading',name='Sign in to your studio')).to_be_visible()
    assert page.evaluate("(key)=>localStorage.getItem(key)",old_marker) is None
    expect(page.get_by_role('navigation',name='Mobile navigation')).to_have_count(0)
    expect(page.get_by_role('link',name='offline',exact=False)).to_have_count(0)
    state.pop('optional')
    state['malformed']=True
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(page.get_by_role('heading',name='Studio access is unavailable')).to_be_visible()
    expect(page.get_by_role('navigation',name='Mobile navigation')).to_have_count(0)
    state.pop('malformed')
    page.get_by_role('button',name='Retry').click()
    expect(page.get_by_role('heading',name='Sign in to your studio')).to_be_visible()
    if args.out:
        page.screenshot(path=str(args.out/'signin-phone-dark.png'))
        page.set_viewport_size({'width':1200,'height':900})
        page.emulate_media(color_scheme='light')
        page.screenshot(path=str(args.out/'signin-desktop-light.png'))
        page.set_viewport_size({'width':390,'height':844})
        page.emulate_media(color_scheme='dark')
    page.get_by_role('button',name='New to Pattern Engine',exact=False).click()
    page.get_by_role('textbox',name='Email',exact=True).fill(member)
    page.locator('input[autocomplete="new-password"]').fill('test-only-password')
    page.get_by_role('button',name='Create account',exact=True).click()
    menu=page.get_by_role('button',name='Studio account',exact=True)
    menu.click()
    dialog=page.get_by_role('dialog')
    expect(dialog.get_by_text('Subscription checkout is currently unavailable.')).to_be_visible()
    expect(dialog.get_by_role('button',name='Choose Claude Maker')).to_be_disabled()
    dialog.get_by_role('combobox',name='Plan provider',exact=True).select_option('openai')
    expect(dialog.get_by_text('OpenAI Pro',exact=True)).to_be_visible()
    expect(dialog.get_by_text('$79.99',exact=True)).to_be_visible()
    expect(dialog.get_by_role('button',name='Owner dashboard')).to_have_count(0)
    if args.out:page.screenshot(path=str(args.out/'membership-phone-dark.png'))
    dialog.get_by_role('button',name='Close account').click()
    assert page.evaluate("(key)=>localStorage.getItem(key)",old_marker) is None
    expect(page.locator('a[href$="Pattern-Engine.html"]')).to_have_count(0)
    expect(page.get_by_role('button',name='Install App')).to_have_count(0)
    # Simulate a captive portal or an unreachable account service even while
    # navigator.onLine still reports true. A previously valid session cannot grant access.
    state['no_connection']=True
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(page.get_by_role('heading',name='Studio access is unavailable')).to_be_visible()
    expect(menu).to_have_count(0)
    state.pop('no_connection')
    page.get_by_role('button',name='Retry').click()
    expect(menu).to_be_visible()
    ctx.set_offline(True)
    expect(page.get_by_role('alert')).to_contain_text('Reconnect to the internet')
    if args.out:page.screenshot(path=str(args.out/'disconnected-phone-dark.png'))
    expect(menu).to_have_count(0)
    expect(page.get_by_role('navigation',name='Mobile navigation')).to_have_count(0)
    ctx.set_offline(False)
    expect(menu).to_be_visible()
    second=ctx.new_page()
    second.goto(args.url)
    expect(second.get_by_role('button',name='Studio account',exact=True)).to_be_visible()
    menu.click()
    dialog.get_by_role('button',name='Sign out').click()
    expect(page.get_by_role('heading',name='Sign in to your studio')).to_be_visible()
    expect(second.get_by_role('heading',name='Sign in to your studio')).to_be_visible()
    expect(second.get_by_role('navigation',name='Mobile navigation')).to_have_count(0)
    second.close()
    page.set_viewport_size({'width':1200,'height':900})
    page.emulate_media(color_scheme='light')
    page.get_by_role('button',name='New to Pattern Engine',exact=False).click()
    page.get_by_role('textbox',name='Email',exact=True).fill(owner)
    page.locator('input[autocomplete="new-password"]').fill('test-only-password')
    page.get_by_text('Have an owner claim?',exact=True).click()
    page.get_by_label('Owner claim',exact=True).fill('fixture-claim')
    page.get_by_role('button',name='Create account',exact=True).click()
    menu.click()
    dialog.get_by_role('button',name='Owner dashboard').click()
    expect(dialog.get_by_text('$3.49',exact=True)).to_be_visible()
    expect(dialog.get_by_text('$1.50',exact=True)).to_be_visible()
    expect(dialog.get_by_text('$11.99',exact=True)).to_be_visible()
    dialog.get_by_label('Find a member by email').fill('stitcher')
    dialog.get_by_role('button',name='Search',exact=True).click()
    dialog.get_by_role('button',name='Grant complimentary access for '+member).click()
    expect(dialog.get_by_role('button',name='Remove complimentary access for '+member)).to_be_visible()
    if args.out:page.screenshot(path=str(args.out/'owner-desktop-light.png'))
    dialog.get_by_text('Change password',exact=True).click()
    dialog.get_by_label('Current password',exact=True).fill('wrong-password')
    dialog.get_by_label('New password',exact=True).fill('test-owner-new-password')
    dialog.get_by_label('Confirm new password',exact=True).fill('another-password')
    dialog.get_by_role('button',name='Update password').click()
    expect(dialog.get_by_role('alert')).to_have_text('The new passwords do not match.')
    dialog.get_by_label('Confirm new password',exact=True).fill('test-owner-new-password')
    dialog.get_by_role('button',name='Update password').click()
    expect(dialog.get_by_role('alert')).to_have_text('The current password is incorrect.')
    dialog.get_by_label('Current password',exact=True).fill('test-only-password')
    dialog.get_by_role('button',name='Update password').click()
    expect(page.get_by_role('status')).to_have_text('Password updated. Sign in with your new password.')
    page.get_by_role('textbox',name='Email',exact=True).fill(owner)
    page.get_by_label('Password',exact=True).fill('test-only-password')
    page.get_by_role('button',name='Sign in',exact=True).click()
    expect(page.get_by_role('alert')).to_have_text('The email or password is incorrect.')
    page.get_by_label('Password',exact=True).fill('test-owner-new-password')
    page.get_by_role('button',name='Sign in',exact=True).click()
    menu.click()
    expect(dialog.get_by_role('button',name='Owner dashboard')).to_be_visible()
    dialog.get_by_role('button',name='Sign out').click()
    state['checkout']=True
    page.get_by_role('textbox',name='Email',exact=True).fill(member)
    page.locator('input[autocomplete="current-password"]').fill('wrong-password')
    page.get_by_role('button',name='Sign in',exact=True).click()
    expect(page.get_by_role('alert')).to_have_text('The email or password is incorrect.')
    page.locator('input[autocomplete="current-password"]').fill('test-only-password')
    page.get_by_role('button',name='Sign in',exact=True).click()
    menu.click()
    dialog.get_by_role('button',name='Choose Claude Maker').click()
    expect(dialog.get_by_role('alert')).to_contain_text('invalid destination')
    assert state['plan']=='claude-maker'
    # Intercept both Stripe origins in the browser; no external transaction or session is created.
    page.route('https://checkout.stripe.com/**',lambda r:r.fulfill(body='Local checkout test'))
    page.route('https://billing.stripe.com/**',lambda r:r.fulfill(body='Local portal test'))
    state['valid_url']=True
    dialog.get_by_role('button',name='Choose Claude Maker').click()
    expect(page).to_have_url('https://checkout.stripe.com/c/pay/fixture')
    state['account']['plans']=['claude-maker']
    page.goto(args.url)
    menu.click()
    expect(dialog.get_by_text('Active plan',exact=True)).to_be_visible()
    dialog.get_by_role('button',name='Manage billing').click()
    expect(page).to_have_url('https://billing.stripe.com/p/session/fixture')
    # A revoked cookie must also lock an already open, focused tab without any user click.
    page.clock.install()
    page.goto(args.url)
    expect(menu).to_be_visible()
    state['account']=None
    page.clock.fast_forward(61000)
    expect(page.get_by_role('heading',name='Sign in to your studio')).to_be_visible()
    expect(menu).to_have_count(0)
    browser.close()
    print('Verified signup, login, password change, signed-in access, disconnect/reconnect, failed session checks, cross-tab logout, both provider catalogs, checkout safeguards and owner member controls.')
