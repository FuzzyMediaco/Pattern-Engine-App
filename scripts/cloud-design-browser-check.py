"""Test the studio boundary with deterministic responses. This sends no inference."""
import argparse
import json
import subprocess
from runpy import run_path
from pathlib import Path

from hosted_studio_fixture import open_studio

from PIL import Image, ImageDraw
from playwright.sync_api import expect, sync_playwright

helpers = run_path(str(Path(__file__).with_name('generative-browser-check.py')))
capture, open_design, draft, send, shapes = (helpers[name] for name in ('capture','open_design','draft','send','shapes'))


def design(tall, curl, reach, root, color='#b67b4a'):
    return {
        'version': 1, 'name': 'Reef octopus', 'material': 'fleece', 'color': color,
        'dimensions': {'height': 304.8, 'width': 252, 'depth': 252},
        'shape': {
            'kind': 'surface', 'sides': 8, 'contrast': True, 'gap': 90,
            'stations': [[0, .88, .88, 0, 0], [.23, 1, 1, 0, 0], [.58, .97 if tall else 1, .93, 0, 0],
                         [.83, .62 if tall else .81, .6 if tall else .77, 0, 0], [1, .15, .15, 0, 0]],
            'limbs': [{'name': f'Arm {sector + 1}', 'sector': sector,
                       'center': .49 if sector % 2 else .51, 'root': root,
                       'reach': reach + sector * 3, 'tip': .3, 'curl': curl + sector}
                      for sector in range(8)],
        },
    }


def reference(path):
    image = Image.new('RGB', (400, 320), '#fdf7ee')
    draw = ImageDraw.Draw(image)
    for i in range(8):
        x = 46 + i * 41
        draw.arc((x-9, 138, x+52, 230+i%3*15), 17, 211, '#bc8060', width=23)
    draw.ellipse((117, 30, 283, 185), '#bc8060')
    draw.ellipse((165, 100, 173, 111), '#33251f')
    draw.ellipse((231, 100, 239, 111), '#33251f')
    image.save(path, format='JPEG')


def run(browser, target, out, width, theme):
    out.mkdir(parents=True, exist_ok=True)
    photo = out / 'synthetic-reference.jpg'
    reference(photo)
    context = browser.new_context(viewport={'width': width, 'height': 900}, color_scheme=theme,
                                  accept_downloads=True, service_workers='block', reduced_motion='reduce')
    page = context.new_page()
    page.set_default_timeout(25000)
    trial_pass = 'fixture-owner-pass-used-only-by-this-local-browser-test'
    billing_pause = width < 768
    def status(route):
        unlocked = route.request.headers.get('authorization') == 'Bearer ' + trial_pass
        providers = ['cloudflare','openai','anthropic'] if unlocked else ['cloudflare']
        result = {'enabled': True, 'providers': providers, 'trialAvailable': True}
        if unlocked and billing_pause:
            providers.remove('openai')
            result['pausedProviders'] = ['openai']
        route.fulfill(json=result)
    page.route('**/api/design/status', status)
    calls, errors = [], []
    correction_ticket = "3410d050-a473-4e15-b3b3-4494503b9ae5"
    page.on('pageerror',lambda error:errors.append(str(error)))

    def answer(route):
        request = route.request.post_data_json
        calls.append(request)
        assert request['provider'] in ('openai', 'anthropic')
        assert route.request.headers.get('authorization') == 'Bearer ' + trial_pass
        assert trial_pass not in route.request.post_data
        if request['stage'] == 'review':
            assert request['renders']
            assert all(pic['mimeType'] == 'image/jpeg' for pic in request['renders'])
            if 'longer' in request['context']['request'] and request['ticket'] != correction_ticket:
                route.fulfill(json={'stage':'review','model':'test fixture','ticket':correction_ticket,
                                    'result':{'verdict':'revise','findings':['Increase limb reach.']},
                                    'replacement':design(False,85,266,.9)})
            else:
                route.fulfill(json={'stage':'review','model':'test fixture','result':{
                    'verdict':'pass','findings':['Fixture visual review response.']}})
            return

        context = request['context']
        prompt = context['request']
        assert context['locks']['height'] == 304.8
        if 'machine-washable spacesuit' in prompt:
            route.fulfill(json={'stage':'plan','model':'test fixture','result':{
                'kind':'unsupported','message':'Use the component studio to plan separate fabric panels.',
                'choices': [],'grounding': {'observations': [], 'uncertainties': []}}})
            return
        if 'like this' in prompt:
            assert request['photoConsent'] and len(request['photos']) == 1
            assert context['prior']['proposal']['name'] == 'Reef octopus'
            proposal = design(False, 76, 234, .84)
            observations = ['Tan reference with eight arms and a contrasting underside.']
        elif 'longer' in prompt:
            assert context['prior']['proposal']['shape']['limbs'][0]['reach'] == 202
            proposal = design(False, 85, 255, .9)
            observations = []
        else:
            assert not request['photos']
            proposal = design(True, 28, 202, .72)
            observations = []
        route.fulfill(json={'stage':'plan','model':'test fixture','ticket':'894248e2-9fd1-4b09-a57c-ded246bf34e9',
                            'result':{'kind':'plan','proposal':proposal,'changes':['Changed limb and body proportions.'],
                                      'grounding': {'observations':observations,'uncertainties':[]}}})

    page.route('**/api/design', answer)
    unexpected = open_studio(page, target)
    nav = page.get_by_role('navigation', name='Mobile navigation' if width<768 else 'Main navigation')
    page.get_by_role('button',name='Project tools',exact=True).click()
    selector = page.get_by_role('combobox',name='Design service')
    expect(selector).to_have_value('cloudflare')
    if billing_pause:
        page.get_by_label('Studio trial pass').fill(trial_pass)
        page.get_by_role('button',name='Unlock providers').click()
        pause_notice = page.get_by_text('OpenAI paused for billing.', exact=True)
        page.get_by_role('button',name='Lock provider trial').wait_for()
        expect(pause_notice).to_be_visible()
        expect(selector).to_have_value('on-device')
        expect(selector.locator('option[value="openai"]')).to_have_js_property('disabled', True)
        selector.select_option('anthropic')
        expect(selector).to_have_value('anthropic')
        page.get_by_role('button',name='Lock provider trial').click()
        expect(pause_notice).to_have_count(0)
        assert not calls
        billing_pause = False
    page.get_by_label('Studio trial pass').fill(trial_pass)
    page.get_by_role('button',name='Unlock providers').click()
    expect(selector).to_have_value('openai')
    page.get_by_role('button',name='Close project tools',exact=True).click()
    page.screenshot(path=out/'intake.png')
    send(page,'Design a stuffed octopus 12 inches tall')
    draft(page)
    first = capture(page,nav,out,'initial',width>=768)
    open_design(nav)
    send(page,'Give it longer, curled arms and a less round head')
    changes=page.locator('details.intake-design-details').filter(has_text='Revised 8 appendage patterns.')
    changes.locator('summary').click()
    changes.get_by_text('Revised 8 appendage patterns.',exact=False).wait_for()
    page.screenshot(path=out/'revision.png')
    draft(page)
    revised = capture(page,nav,out,'revised',width>=768)
    assert shapes(first) != shapes(revised)
    assert first['validation']['seamParityChecks'] != revised['validation']['seamParityChecks']
    assert revised['draftSpec']['scaleMm']['height'] == 304.8
    assert revised['draftSpec']['cloudDesign']['review']['status'] == 'passed'
    assert revised['draftSpec']['cloudDesign']['proposal']['shape']['limbs'][0]['reach'] == 266
    assert len([call for call in calls if call.get('ticket') == correction_ticket]) == 1
    assert sum(j.get('registerEnds',False) for j in revised['constructionGraph']['sizes'][0]['joins']) == 16
    open_design(nav)
    page.locator('input[type=file][multiple]').set_input_files(photo)
    expect(page.get_by_role('checkbox',name='Send these photos',exact=False)).to_be_visible()
    before = len(calls)
    send(page,'Make it like this')
    expect(page.get_by_text('Allow OpenAI to analyze',exact=False)).to_be_visible()
    assert len(calls) == before
    page.get_by_role('checkbox',name='Send these photos to OpenAI',exact=False).check()
    page.get_by_role('button',name='Project tools',exact=True).click()
    selector.select_option('anthropic')
    page.get_by_role('button',name='Close project tools',exact=True).click()
    consent = page.get_by_role('checkbox',name='Send these photos to Anthropic',exact=False)
    expect(consent).not_to_be_checked()
    send(page,'Make it like this')
    expect(page.get_by_text('Allow Anthropic to analyze',exact=False)).to_be_visible()
    assert len(calls) == before
    consent.check()
    send(page,'Make it like this')
    notes=page.locator('details.intake-design-details').filter(has_text='Tan reference with eight arms')
    notes.locator('summary').click()
    notes.get_by_text('Tan reference with eight arms',exact=False).wait_for()
    page.screenshot(path=out/'photo-intake.png')
    draft(page)
    pictured = capture(page,nav,out,'reference',width>=768)
    assert {call['provider'] for call in calls[before:]} == {'anthropic'}
    assert all(call['photoConsent'] and len(call['photos']) == 1 for call in calls[before:])
    assert pictured['draftSpec']['cloudDesign']['provider'] == 'anthropic'
    assert trial_pass not in json.dumps(pictured)
    assert shapes(revised) != shapes(pictured)
    assert pictured['draftSpec']['cloudDesign']['proposal']['shape']['contrast']
    open_design(nav)
    send(page,'Make a machine-washable spacesuit')
    page.get_by_text('Use the component studio to plan separate fabric panels.',exact=True).wait_for()
    assert not unexpected, unexpected
    assert not errors, errors
    context.close()
    if width>=768:
        for name in ('initial','revised','reference'):
            measurement = out/(name+'-measurements.json')
            subprocess.run(['python','scripts/measure-pattern-pdf.py','--pdf',str(out/(name+'.pdf')),
                            '--svg',str(out/(name+'.svg')),'--project',str(out/(name+'.json')),
                            '--output',str(measurement)],check=True)
            result = json.loads(measurement.read_text())
            assert result['passed'],result['issues']


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--chromium', type=Path,help='Use the provided browser executable')
    parser.add_argument('--out', type=Path,required=True)
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium)
        for width, theme in ((1400,'light'),(390,'dark')):
            run(browser,args.url,args.out/f'{width}-{theme}',width,theme)
