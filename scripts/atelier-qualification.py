"""Seal a release candidate, bind a private independent set and run paired journeys.
All paths are local. Use only synthetic, non-personal test media. Separate explicit
opt-in is required to contact providers. Keep all run directories outside Git.

python scripts/atelier-qualification.py freeze /absolute/proof
python scripts/atelier-qualification.py seal /absolute/proof
python scripts/atelier-qualification.py run /absolute/proof --live-providers --wait
python scripts/atelier-qualification.py summary /absolute/proof
"""
import argparse
from collections import Counter
from pathlib import Path
import hashlib
import json
import subprocess
import sys
import time
from atelier_playback import lesson_evidence


def encoded(data):
    return json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def command(*args):
    return subprocess.check_output(list(args), text=True).strip()


def save(path, data):
    tmp = path.with_suffix('.'+str(__import__('os').getpid())+'.partial')
    tmp.write_bytes(json.dumps(data,ensure_ascii=False,indent=2).encode())
    tmp.replace(path)


def meter():
    return json.loads(command('node', '--import', 'tsx', 'scripts/atelier-meter.mjs'))


def files(root):
    return {str(p.relative_to(root)): digest(p.read_bytes()) for p in sorted(root.rglob('*')) if p.is_file()}


def fingerprint():
    targets=['src','worker','public','scripts','package.json','package-lock.json','vite.config.ts',
             'tsconfig.json','tsconfig.worker.json','index.html']
    paths = command('git', 'ls-files', '--', *targets).splitlines()
    if command('git', 'status', '--porcelain', '--untracked-files=all', '--', *targets):
        raise ValueError('Freeze committed source, including scripts, before defining any challenge')
    if not Path('dist/index.html').is_file():
        raise FileNotFoundError('Build dist first')
    bundles={p:digest(Path(p).read_bytes()) for p in paths}
    return dict(source=digest(encoded(bundles)), assets=digest(encoded(files(Path('dist')))),
                prompts={k:v for k,v in bundles.items() if k in ['worker/atelier.ts','worker/providerSchema.ts',
                    'src/engineering/programSchema.ts','worker/providers.ts','worker/methodResearch.ts','package-lock.json']},
                engine=command('node','--version'),
                models=json.loads(command('node','--import','tsx','--input-type=module','-e',
                    "import {externalModels} from './worker/providers.ts';console.log(JSON.stringify(externalModels))")),
                sharedWrites=False,blank={'methods':False,'catalog':False,'research':False,'retrieval':False},
                authority='synthetic-only',rateLimit=720,capMicroUSD=60000000)


def freeze(out):
    out.mkdir(parents=True,exist_ok=True)
    if any(out.iterdir()):
        raise ValueError('Use an empty proof directory, independent of all existing prompts')
    build=fingerprint()
    usage=meter()
    manifest=dict(build=build,sha=digest(encoded(build)),commit=command('git','rev-parse','HEAD'),
                  created=int(time.time()),pilot={k:v for k,v in usage.items() if k!='rows'})
    save(out/'build.json',manifest)
    print('Frozen', manifest['sha'])


def validate(out, sealing=False):
    f=json.loads((out/'build.json').read_text())
    if digest(encoded(fingerprint()))!=f['sha']:
        raise ValueError('Build changed. Do not mix attempts across versions.')
    base=out/'independent'
    archive=files(base)
    data=json.loads((base/'cases.json').read_bytes())
    if len(data)!=60 or len({x['id'] for x in data})!=60 or len({x['turns'][0].casefold() for x in data})!=60:
        raise ValueError('Require 60 distinct jobs')
    if sorted(Counter(x['category'] for x in data).values())!=[6]*10:
        raise ValueError('Balance categories before looking at any results')
    schedule=[]
    for i,x in enumerate(data):
        if x['id']!=f'U{i+1:02}' or len(x['turns'])!=3 or len(x['expected'])!=3 or not all(
                isinstance(s,str) and 0<len(s)<=1500 for s in x['turns']+x['expected']):
            raise ValueError('Provide consecutive IDs, three prompts and three expected outcomes')
        if not x.get('synthetic') or len(x.get('images',[]))>3:
            raise ValueError('Only synthetic, consented media')
        media=[x[k] for k in ('sketch','voice') if k in x]+[p['path'] for p in x.get('images',[])]
        for p in media:
            if p not in archive or not (base/p).resolve().is_relative_to(base.resolve()):
                raise ValueError('Media must be included in the private seal')
        # Balanced within each category, balanced order over the whole suite.
        provider=['openai','anthropic'][i%2]
        for blank in ([False, True] if ((i//2+i)%2)==0 else [True, False]):
            schedule.append(dict(id=x['id'],provider=provider,blank=blank))
    seal=dict(build=f['sha'],set=digest(encoded(archive)),schedule=schedule)
    target=out/'seal.json'
    if sealing and not target.exists() and not (out/'attempts').exists():
        save(target,seal)
        print('Sealed',seal['set'])
    if json.loads(target.read_text())!=seal:
        raise ValueError('Independent cases or scheduling changed')
    return {x['id']:x for x in data},schedule


def name(row):
    return row['id']+('-blank' if row['blank'] else '-normal')


def report(out):
    usage=meter()
    seal=json.loads((out/'seal.json').read_bytes())
    rows=[]
    for row in seal['schedule']:
        folder=out/'attempts'/name(row)
        path=folder/'events.jsonl'
        state={**row,'status':'unrun'}
        if folder.is_dir():
            logs=[]
            if path.exists():
                for line in path.read_text().splitlines():
                    try: logs.append(json.loads(line))
                    except ValueError: break
            trial=next((e['trial'] for e in logs if e.get('type')=='setup'),None)
            paid=[c for c in usage['rows'] if trial and c['info'].get('session')==trial]
            turns=[e for e in logs if e.get('type')=='turn']
            passed=len(turns)==3 and all(t.get('verdict')=='consistent' and t.get('pose')=='sewn' and
                t.get('measured') and not t.get('interrupted') for t in turns)
            edits=len(turns)==3 and 'geometry' in turns[1].get('changes',[]) and bool(turns[2].get('changes'))
            browser=any(e.get('type')=='browser' and not e.get('errors') for e in logs)
            opened,playback=lesson_evidence(logs)
            clean=paid and not any(e.get('http')!=200 or e['info'].get('mode',('blank' if row['blank'] else 'normal'))!=
                        ('blank' if row['blank'] else 'normal') for e in paid)
            status='needs review' if passed and edits and browser and playback and clean else 'incomplete'
            if not (folder/'exit.json').exists(): status='interrupted or active'
            state.update(status=status,turns=len(turns),calls=len(paid),costMicroUSD=sum(c['actual'] or 0 for c in paid),
                        heldMicroUSD=sum(c['hold'] for c in paid if c['actual'] is None),
                        seconds=sum(t.get('seconds',0) for t in turns),
                        repairs=sum(bool(e.get('feedback')) for e in logs if e.get('type')=='request'),
                        reason=next((e.get('interrupted') or e.get('issues') for e in turns if e.get('interrupted') or e.get('issues')),None),
                        lessonOpened=opened,playback=playback,edits=edits,browser=browser,measured=sum(bool(t.get('measured') and not t.get('interrupted')) for t in turns))
        rows.append(state)
    counts=dict(Counter(x['status'] for x in rows))
    save(out/'summary.json',dict(build=seal['build'],set=seal['set'],counts=counts,
         usage={k:v for k,v in usage.items() if k!='rows'},sessions=rows,
         limits='No automatic pass. An independent reviewer must inspect all three revisions and media before any success.'))
    print(counts,usage['settled'],usage['held'],flush=True)


def run(out,wait,limit,lanes=1,lane=0):
    cases,schedule=validate(out)
    attempted=0
    for row in schedule[lane::lanes]:
        folder=out/'attempts'/name(row)
        if folder.exists():
            if not (folder/'exit.json').exists():
                raise RuntimeError('Review interruption before continuing. Never replay a paid attempt automatically.')
            continue
        if attempted>=limit: break
        while True:
            usage=meter()
            if usage['held']+usage['settled']>=usage['budget']-400000:
                print('Insufficient reservation margin. Stopping before a new attempt.')
                return
            # Leave room for bounded repairs. The adapter remains authoritative.
            if usage['recent']<=700: break
            if not wait:
                print('Pause at the hourly limit. Resume against the same seal.')
                return
            next_window=usage['rows'][-701]['at']/1000+3601
            seconds=max(2,next_window-time.time())
            print('Waiting for rolling window',round(seconds),'s',flush=True)
            time.sleep(seconds)
        validate(out)
        base=out/'independent'
        case=cases[row['id']]
        cmd=[sys.executable, 'scripts/atelier-sessions.py','dist','--out',str(folder),'--provider',row['provider'],
             '--live-providers','--lesson']
        if row['blank']: cmd.append('--blank')
        if int(row['id'][1:])%3==0: cmd.extend(['--mobile','--theme','dark'])
        for key in ['sketch','voice']:
            if key in case: cmd.extend(['--'+key,str(base/case[key])])
        for image in case.get('images',[]):
            cmd.extend(['--photo',str(base/image['path']),'--view',image['angle']])
        folder.mkdir(parents=True)
        started=time.time()
        with (folder/'run.log').open('wb') as log:
            try: rc=subprocess.run(cmd+['--']+case['turns'],stdout=log,stderr=subprocess.STDOUT,timeout=1650).returncode
            except subprocess.TimeoutExpired: rc=124
        save(folder/'exit.json',dict(code=rc,seconds=round(time.time()-started,2)))
        attempted+=1
        report(out)
        if rc:
            print('Session exited unexpectedly. Inspect the saved evidence before continuing.')
            return

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('action',choices=['freeze','seal','run','summary'])
    p.add_argument('out',type=Path)
    p.add_argument('--live-providers',action='store_true')
    p.add_argument('--wait',action='store_true')
    p.add_argument('--limit',type=int,default=120)
    p.add_argument('--lanes',type=int,choices=range(1,5),default=1)
    p.add_argument('--lane',type=int,default=0)
    a=p.parse_args()
    dest=a.out.resolve()
    if dest.is_relative_to(Path.cwd()): p.error('Store private proof outside the repo')
    if a.action=='freeze': freeze(dest)
    elif a.action=='seal': validate(dest,True)
    elif a.action=='summary': report(dest)
    elif not a.live_providers: p.error('Run requires explicit --live-providers and authorized spending')
    else:
        if a.lane<0 or a.lane>=a.lanes: p.error('Choose a zero-based lane below the lane count.')
        try: run(dest,a.wait,a.limit,a.lanes,a.lane)
        finally:
            if (dest/'seal.json').exists(): report(dest)
