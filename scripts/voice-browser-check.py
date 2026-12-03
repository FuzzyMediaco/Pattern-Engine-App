"""Verify the real browser audio import and consent boundary with a local API fixture."""
import argparse
from pathlib import Path
import wave
from playwright.sync_api import sync_playwright, expect
from hosted_studio_fixture import open_studio

parser=argparse.ArgumentParser()
parser.add_argument('base_url')
parser.add_argument('--audio',required=True,type=Path)
parser.add_argument('--chromium',type=Path,help='Use the provided browser executable')
args=parser.parse_args()
token='voice-only-test-pass-never-sent-outside-this-test'
photo=Path('docs/qa/cloud-design/synthetic-reference.jpg')
with sync_playwright() as playwright:
    browser=playwright.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox'])
    page=browser.new_page(service_workers='block',viewport={'width':1150,'height':850})
    net=[]
    def status(route):
        unlocked=route.request.headers.get('authorization')=='Bearer '+token
        route.fulfill(json={'enabled':True,'providers':['cloudflare','anthropic','openai'] if unlocked else ['cloudflare'],
            'transcriptionAvailable':unlocked,'trialAvailable':True})
    def audio(route):
        import io
        req=route.request
        assert req.headers['x-pattern-engine-audio-consent']=='openai' and req.headers['authorization']=='Bearer '+token
        assert req.headers['content-type']=='audio/wav'
        with wave.open(io.BytesIO(req.post_data_buffer)) as reader:
            assert reader.getnchannels()==1 and reader.getframerate()==16000 and reader.getsampwidth()==2
            assert 0<reader.getnframes()/16000<=60
        net.append('audio')
        route.fulfill(json={'provider':'openai','model':'gpt-transcribe','text':'A cream octopus.'})
    def design(route):
        req=route.request.post_data_json
        assert req['provider']==provider and req['photos'] and req['photoConsent'] and req['context']['request']=='A cream octopus. Make it twelve inches tall.'
        net.append('design')
        route.fulfill(json={'stage':'plan','model':'fixture-model','result':{'kind':'question','message':'What arm length would you like?',
            'choices':[],'grounding':{'observations':[],'uncertainties':[]}}})
    page.route('**/api/design/status',status);page.route('**/api/design/transcribe',audio);page.route('**/api/design',design)
    unexpected=open_studio(page,args.base_url)
    page.get_by_role('button',name='Project tools',exact=True).click()
    page.get_by_label('Studio trial pass').fill(token)
    page.get_by_role('button',name='Unlock providers').click()
    page.get_by_role('button',name='Close project tools',exact=True).click()
    for provider in ['anthropic','openai']:
        selector=page.get_by_role('combobox',name='Design service')
        page.get_by_role('button',name='Project tools',exact=True).click()
        selector.select_option(provider)
        page.get_by_role('button',name='Close project tools',exact=True).click()
        page.get_by_role('button',name='Voice input').click()
        page.get_by_label('Choose voice recording').set_input_files(str(args.audio))
        action=page.get_by_role('button',name='Send clip to OpenAI')
        expect(action).to_be_enabled()
        assert not net
        action.click()
        prompt=page.get_by_label('Project description')
        expect(prompt).to_have_value('A cream octopus.')
        assert net==['audio']
        prompt.fill('A cream octopus. Make it twelve inches tall.')
        picker=page.locator('input[type="file"][multiple]').first
        picker.set_input_files(str(photo))
        consent=page.get_by_role('checkbox',name='Send these photos to '+('Anthropic' if provider=='anthropic' else 'OpenAI'),exact=False)
        expect(consent).not_to_be_checked()
        page.get_by_role('button',name='Send',exact=True).click()
        assert net==['audio']
        consent.check();page.get_by_role('button',name='Send',exact=True).click()
        expect(prompt).to_have_value('')
        page.wait_for_function('() => document.body.innerText.includes("What arm length would you like?")')
        assert net==['audio','design']
        net.clear()
    assert not unexpected,unexpected
    browser.close()
print('After sign-in, the browser decoded the file, obtained separate audio and photo consent, and supplied editable text to both test services.')
