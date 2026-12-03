"""Verify imports, assembly, print, and persistence of the v2 geometry on a signed-in fixture."""
import json
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from hosted_studio_fixture import open_studio, open_pattern_export, close_pattern_export
import fitz

parser=argparse.ArgumentParser()
parser.add_argument('--artifacts',required=True,type=Path)
parser.add_argument('--url',default='http://localhost:3077/')
args=parser.parse_args()
root=args.artifacts
browser_dir=root/'browser'
browser_dir.mkdir(exist_ok=True)
cases=[('KERNEL-A',1440,960,'light','chromium'),('KERNEL-B',390,844,'dark','chromium'),('KERNEL-A',390,844,'light','firefox'),
 ('KERNEL-C',1440,960,'dark','chromium'),('KERNEL-D',390,844,'light','chromium')]
results=[]
with sync_playwright() as pw:
 for case,width,height,theme,engine in cases:
  browser=getattr(pw,engine).launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] if engine=='chromium' else [])
  ctx=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,has_touch=width<768,
    service_workers='block', accept_downloads=True,reduced_motion='reduce')
  page=ctx.new_page()
  page.set_default_timeout(18000)
  errors=[]
  page.on('pageerror',lambda error:errors.append(str(error)))
  stem=f'{case}-{width}-{theme}-{engine}'
  unexpected=open_studio(page,args.url)
  page.get_by_role('button',name='Library & QA',exact=True).click()
  bundle=root/'letter'/'after'/case
  page.get_by_label('Import project JSON').set_input_files(bundle/'project.json')
  page.get_by_role('button',name='Preview assembled object' if width<768 else 'Assembly',exact=True).click()
  ready=page.locator('.assembly-webgl[data-ready="true"]')
  preview=ready if case in ('KERNEL-C','KERNEL-D') else page.locator(
   '.assembly-webgl[data-ready="true"]:visible, .assembly-placeholder[alt]:not([alt=""]):visible').first
  expect(preview).to_be_visible(timeout=60000)
  if case in ('KERNEL-C','KERNEL-D'):
   expect(page.get_by_text('Seam-constrained preview',exact=True)).to_be_visible()
  interactive=ready.is_visible()
  page.screenshot(path=browser_dir/(stem+'-assembly.png'),animations='disabled')
  if width<768:
   page.get_by_role('navigation',name='Mobile navigation').get_by_role('button',name='Print or export',exact=True).click()
  panel=open_pattern_export(page)
  panel.get_by_label('Print Paper Format').select_option('a4')
  page.screenshot(path=browser_dir/(stem+'-export.png'),animations='disabled')
  with page.expect_download(timeout=24000) as event:
   panel.get_by_role('button',name='Print PDF',exact=True).click()
  pdf=browser_dir/(stem+'.pdf')
  event.value.save_as(pdf)
  with fitz.open(pdf) as doc:
   assert '100 mm' in doc[0].get_text()
   pages=len(doc)
  close_pattern_export(page)
  panel=open_pattern_export(page,'svg')
  with page.expect_download(timeout=24000) as event:
   panel.get_by_role('button',name='Download SVG',exact=True).click()
  before=Path(event.value.path()).read_bytes()
  close_pattern_export(page)
  reopened=False
  if width>=768:
   page.get_by_role('navigation',name='Main navigation').get_by_role('button',name='Library & QA').click()
   page.get_by_role('button',name='Save project',exact=True).click()
   expect(page.get_by_text('Project saved on this device.',exact=True)).to_be_visible()
   page.reload(wait_until='domcontentloaded')
   page.get_by_role('navigation',name='Main navigation').get_by_role('button',name='Library & QA').click()
   name=json.loads((bundle/'project.json').read_text())['draftSpec']['objectName']
   page.get_by_role('button',name='Open '+name,exact=False).first.click()
   panel=open_pattern_export(page,'svg')
   with page.expect_download(timeout=24000) as event:
    panel.get_by_role('button',name='Download SVG',exact=True).click()
   assert before==Path(event.value.path()).read_bytes()
   reopened=True
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
  assert not errors,errors
  assert not unexpected,unexpected
  result=dict(case=case,viewport=width,theme=theme,browser=engine,signInFixture=True,interactiveWebgl=interactive,a4Pages=pages,reopenedSameSvg=reopened)
  print(result,flush=True)
  results.append(result)
  ctx.close()
  browser.close()
(browser_dir/'results.json').write_text(json.dumps(results,indent=2)+'\n')
