"""Verify the compact editor, using actual drafts and a local sign-in fixture."""

import argparse
from io import BytesIO
import re
from pathlib import Path

import fitz
from PIL import Image
from playwright.sync_api import expect, sync_playwright

from hosted_studio_fixture import close_pattern_export, open_pattern_export, open_studio


def control(scope, name):
    return scope.get_by_role('button', name=name, exact=True)


def check_touch_targets(page):
    missing = page.locator('button.studio-icon:visible').evaluate_all("""buttons => buttons.flatMap(button => {
      const box = button.getBoundingClientRect();
      return button.ariaLabel && box.width >= 43.9 && box.height >= 43.9 ? [] : [button.ariaLabel];
    })""")
    assert not missing, missing
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def assembly_ready(page):
    page.locator('.assembly-webgl[data-ready] canvas, .assembly-scene img[alt^="Assembly of"]').wait_for(timeout=60000)
    page.locator('.assembly-scene').evaluate("""async scene => {
      await Promise.allSettled(scene.getAnimations({subtree: true}).map(animation => animation.finished));
    }""")


def check(page, target, output, width, height, theme):
    phone = width < 768
    events = []
    page.on('pageerror', lambda error: events.append(str(error)))
    # Keep the real worker and slow down its start so we can exercise cancellation.
    page.add_init_script("""window.Worker = class extends Worker {
      postMessage(...argumentsToSend) {
        setTimeout(() => super.postMessage(...argumentsToSend), 900);
      }
    };""")
    external = open_studio(page, target)
    nav = page.get_by_role('navigation', name='Mobile navigation' if phone else 'Main navigation')
    prompt = page.get_by_role('textbox', name='Project description')
    page.screenshot(path=output / 'intake.png')
    check_touch_targets(page)

    account_button = control(page, 'Studio account')
    account_button.focus()
    page.keyboard.press('Enter')
    dialog = page.get_by_role('dialog', name='Studio account')
    expect(dialog).to_be_visible()
    page.screenshot(path=output / 'account.png')
    page.keyboard.press('Escape')
    expect(dialog).not_to_be_visible()
    expect(account_button).to_be_focused()

    control(page.locator('#studio-conversation'), 'Choose a project').click()
    quiz = page.get_by_role('dialog', name='Choose your project')
    expect(quiz.get_by_text('Question 1 of 10', exact=True)).to_be_visible()
    quiz.locator('.quiz-options button').first.click()
    expect(quiz.get_by_text('Question 2 of 10', exact=True)).to_be_visible()
    control(quiz, 'Previous Step').click()
    expect(quiz.get_by_text('Question 1 of 10', exact=True)).to_be_visible()
    page.screenshot(path=output / 'quiz.png')
    control(quiz, 'Close quiz').click()
    expect(quiz).not_to_be_visible()

    prompt.fill('Make me a pattern of a stuffed octopus 12 inches tall')
    if phone:
        page.set_viewport_size({'width': width, 'height': height - 240})
        expect(page.locator('html')).to_have_attribute('data-studio-keyboard', '')
        expect(control(page, 'Send')).to_be_in_viewport(ratio=1)
        expect(nav).not_to_be_visible()
        page.screenshot(path=output / 'keyboard-space.png')
        page.set_viewport_size({'width': width, 'height': height})
    control(page, 'Send').click()
    expect(control(page, 'Preview pattern')).to_be_enabled()
    control(page, 'Preview pattern').click()
    logo = page.locator('.pattern-mark-in-motion svg')
    expect(logo).to_be_visible()
    animation = logo.evaluate('(mark) => getComputedStyle(mark).animationName')
    assert (animation == 'none') == (theme == 'dark'), (theme, animation)
    page.screenshot(path=output / 'drafting.png', animations='allow')
    control(page, 'Cancel drafting').click()
    expect(control(page, 'Preview pattern')).to_be_enabled()
    control(page, 'Preview pattern').click()
    control(page, 'Assembly').wait_for(timeout=60000)
    assembly_ready(page)

    show_controls = control(page, 'Show 3D controls')
    if show_controls.count():
        show_controls.click()
        scene = page.locator('.assembly-scene').bounding_box()
        dock = page.get_by_role('group', name='Assembly tools').bounding_box()
        assert scene and dock
        assert scene['height'] >= 200
        assert scene['y'] + scene['height'] <= dock['y'] + 1, (scene, dock)
        control(page, 'Seams').click()
        expect(control(page, 'Spin')).to_have_attribute('aria-pressed', 'false')
        control(page, 'Spin').click()
        expect(control(page, 'Spin')).to_have_attribute('aria-pressed', 'true')
        control(page, 'Spin').click()
    page.screenshot(path=output / 'assembly.png')
    check_touch_targets(page)

    control(page, 'Pattern pieces').click()
    page.screenshot(path=output / 'pattern.png')
    if not phone:
        control(page, '2D + 3D').click()
        control(page, 'Collapse conversation').click()
        inspector = control(page, 'Piece inspector')
        inspector.click()
        expect(page.get_by_role('complementary', name='Piece details')).to_be_visible()
        expect(page.locator('.intake-stream')).not_to_be_visible()
        inspector.click()
        expect(page.get_by_role('complementary', name='Piece details')).not_to_be_visible()
        assembly_ready(page)
        page.screenshot(path=output / 'split.png')
        control(page, 'Expand conversation').click()
    sheet = open_pattern_export(page)
    control(sheet, 'Print PDF').wait_for()
    assert control(sheet, 'Print PDF').is_enabled()
    check_touch_targets(page)
    page.screenshot(path=output / 'export.png')
    if phone and theme == 'light':
        for size in ('letter', 'a4', 'a0'):
            sheet.get_by_role('combobox', name='Print Paper Format').select_option(size)
            count = int(sheet.locator('.export-map summary').inner_text().split(' · ')[1].split()[0])
            with page.expect_download(timeout=90000) as event:
                control(sheet, 'Print PDF').click()
            path = output / f'octopus-{size}.pdf'
            event.value.save_as(path)
            with fitz.open(path) as pdf:
                printed = sum(bool(re.search(r'(?:US Letter|A4|A0)\s+[A-Z]+[0-9]+\s*\|', sheet.get_text())) for sheet in pdf)
                assert count == printed, (size, count, printed)
                assert '100 mm' in pdf[0].get_text() and '4 in' in pdf[0].get_text()
            print(f'{size}: {printed} pattern sheets matched the page map', flush=True)
    close_pattern_export(page)
    expect(control(page, 'Export pattern')).to_be_focused()

    control(nav, 'Tech Pack').click()
    expect(page.get_by_role('status').filter(has_text='Step 1 of')).to_be_visible()
    page.screenshot(path=output / 'guide.png')
    control(page, 'Show all steps').click()
    page.get_by_role('combobox', name='Sewing step').select_option(index=1)
    expect(page.get_by_role('status').filter(has_text='Step 2 of')).to_be_visible()
    control(page, 'Mark step complete').click()
    expect(page.get_by_role('status').filter(has_text='1 complete')).to_be_visible()
    control(page if phone else nav, 'Library & QA').click()
    saved = page.get_by_role('button', name=re.compile('^Open .*octopus', re.IGNORECASE))
    expect(saved).to_have_count(1)
    page.get_by_role('searchbox', name='Search projects').fill('no matching sewing project')
    expect(saved).to_have_count(0)
    page.get_by_role('searchbox', name='Search projects').clear()
    page.get_by_role('button', name=re.compile('^Delete .*octopus', re.IGNORECASE)).click()
    control(page, 'Confirm deletion').click()
    expect(saved).to_have_count(0)
    control(page, 'Undo project deletion').click()
    expect(saved).to_have_count(1)
    page.screenshot(path=output / 'library.png')
    assert not events, events
    assert not external, external


def check_landscape_composer(page, target, output):
    page.route('**/api/design/status', lambda route: route.fulfill(json={'enabled': True, 'providers': ['cloudflare']}))
    external = open_studio(page, target)
    photo = BytesIO()
    Image.new('RGB', (32, 24), '#e2bc91').save(photo, format='PNG')
    page.locator('input[type=file][multiple]').set_input_files([
        {'name': f'angle-{view}.png', 'mimeType': 'image/png', 'buffer': photo.getvalue()}
        for view in range(1, 4)
    ])
    crop = control(page, 'Crop photo 2')
    crop.click()
    expect(page.get_by_role('dialog', name='Crop to the subject')).to_be_visible()
    page.keyboard.press('Escape')
    expect(crop).to_be_focused()
    page.get_by_role('textbox', name='Project description').fill('Sew an octopus from these references.')
    page.set_viewport_size({'width': 667, 'height': 215})
    expect(page.locator('html')).to_have_attribute('data-studio-keyboard', '')
    expect(control(page, 'Send')).to_be_in_viewport(ratio=1)
    consent = page.get_by_role('checkbox', name='Send these photos', exact=False)
    consent.scroll_into_view_if_needed()
    expect(consent).to_be_in_viewport(ratio=1)
    expect(control(page, 'Send')).to_be_in_viewport(ratio=1)
    page.screenshot(path=output / 'landscape-reference-keyboard-space.png')
    assert not external, external


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(args=['--enable-unsafe-swiftshader'])
        for width, height, theme in ((390, 844, 'light'), (1440, 900, 'light'), (390, 844, 'dark'), (1440, 900, 'dark')):
            output = args.out / f'{width}-{theme}'
            output.mkdir(parents=True, exist_ok=True)
            context = browser.new_context(viewport={'width': width, 'height': height}, color_scheme=theme,
                                          reduced_motion='reduce' if theme == 'dark' else 'no-preference',
                                          service_workers='block', accept_downloads=True)
            check(context.new_page(), args.url, output, width, height, theme)
            context.close()
            print(f'{width}px {theme}: compact workspace and recovery checks passed', flush=True)
        context = browser.new_context(viewport={'width': 667, 'height': 375}, has_touch=True, color_scheme='dark',
                                      service_workers='block')
        check_landscape_composer(context.new_page(), args.url, args.out)
        context.close()
        print('Short landscape keyboard space: Send and photo consent stay accessible with three references.', flush=True)
        browser.close()
