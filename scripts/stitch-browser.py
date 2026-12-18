"""Sign-in fixture for the browser only. Drafts, storage, lessons and exports run locally."""
import sys
from pathlib import Path
import re
from hosted_studio_fixture import open_studio
from playwright.sync_api import sync_playwright,expect
base=sys.argv[1] if len(sys.argv)>1 else 'http://localhost:3570/'
out=Path(sys.argv[2] if len(sys.argv)>2 else 'artifacts/stitch')
out.mkdir(parents=True,exist_ok=True)
briefs=[
 ('trousers',"""Make me a sewing pattern for maternity pants that are for a 190 lbs women that's 5'9" 15 weeks pregnant, and make them like have an adjustable size waist band, sort of like a flex waist band but like not just a stretchy waist band but like it flexes or can be adjusted to be larger as she gets bigger with the pregnancy and make it for an inexperienced person who doesn't know how to sew, and make it like they're nice and flowy and soft but don't look like pajamas""","Switch to woven side tabs with no elastic"),
 ('jacket','A tan canvas bomber jacket with a corduroy collar, green silk lining and two front hand pockets and an inside zipper pocket','Make the inside pocket opening half an inch shorter'),
 ('backpack','A backpack with a removable USB-C cable route and a battery pocket','Move the cable exit to the left'),
 ('organizer','A diaper bag with an insulated bottle pocket and a divider','Use thicker insulation'),
 ('hybrid','A wired backpack with a cable channel and an insulated bottle pocket','Move the cable to the left')]
def click(name):
 p.get_by_role('button',name=name,exact=True).first.click()
def snap(key):
 assert p.evaluate('document.body.scrollWidth<=innerWidth')
 p.screenshot(path=out/(key+'.png'),animations='disabled')
def send(s):
 p.get_by_role('textbox',name='Project description').fill(s)
 click('Send')
 expect(p.locator('.at-pending')).to_have_count(0,timeout=25000)
 if p.locator('.at-error').count():raise Exception(p.locator('.at-error').inner_text())
 expect(p.locator('.mech-launch')).to_be_visible(timeout=7000)
 p.wait_for_timeout(450)
def kit(key):
 import zipfile,hashlib,json
 click('Print')
 # Only the single-issue exports from this very browser session are stored.
 select=p.locator('.at-make select').last
 select.select_option('letter')
 with p.expect_download(timeout=50000) as d:
  click('Download kit ZIP')
 path=out/(key+'.zip')
 d.value.save_as(path)
 with zipfile.ZipFile(path) as z:
  manifest=json.loads(z.read('manifest.json'))
  assert manifest['paper']=='letter' and len(manifest['files'])==4
  assert all(hashlib.sha256(z.read(f['path'])).hexdigest()==f['sha256'] for f in manifest['files'])
  return manifest['issue']
def download(key):
 click('Print')
 p.locator('.at-make select').last.select_option('svg')
 with p.expect_download(timeout=15000) as d:
  p.get_by_role('button',name=re.compile('Download SVG|Download pattern|Export SVG|Download cutting',re.I)).first.click(timeout=3000)
 dest=out/(key+'.svg');d.value.save_as(dest)
 assert '<svg' in dest.read_text()
 return dest.read_bytes()
failures=[]
with sync_playwright() as api:
 b=api.chromium.launch(args=['--enable-unsafe-swiftshader'])
 for n,(name,brief,edit) in enumerate(briefs):
  if len(sys.argv)>3 and name not in sys.argv[3:]:continue
  mobile=n in [2,3]
  p=b.new_page(viewport={'width':390,'height':844} if mobile else {'width':1336,'height':870},color_scheme='dark' if n%2==0 else 'light',service_workers='block',accept_downloads=True)
  p.set_default_timeout(8000)
  err=[]
  p.on('pageerror',lambda e:err.append(str(e)))
  p.on('console',lambda m:print('error',m.text[:140],flush=True) if m.type=='error' else None)
  try:
   unexpected=open_studio(p,base,fixture_owner=True)
   send(brief)
   snap(name+'-view')
   p.locator('.mech-launch').click()
   p.wait_for_timeout(1050)
   snap(name+'-study')
   p.keyboard.press('Escape')
   click('Supplies');snap(name+'-supply')
   click('Sew');p.wait_for_timeout(250);snap(name+'-lesson')
   click('Print');snap(name+'-print')
   originalIssue=kit(name+'-initial')
   original=download(name+'-original')
   send(edit)
   revised=download(name+'-revision')
   assert original!=revised
   snap(name+'-changed')
   p.reload()
   click('My projects')
   p.locator('.at-file').first.locator('button').first.click()
   expect(p.locator('.mech-launch')).to_be_visible()
   reopened=download(name+'-reopened')
   assert reopened==revised
   revisedIssue=kit(name+'-updated')
   assert originalIssue!=revisedIssue
   assert not err and not unexpected,(err,unexpected)
   print('PASS',name,len(original),len(revised),flush=True)
  except Exception as exc:
   failures.append(name)
   print('FAIL',name,str(exc)[:420],err,flush=True)
   snap(name+'-error')
  p.close()
 b.close()

if failures: raise SystemExit('Browser checks failed for '+', '.join(failures))
