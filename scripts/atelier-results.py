"""Make a shareable run ledger from an atelier-qualification.py output directory.

python scripts/atelier-results.py ../atelier-run/unseen ../reports/blind.json

Reads synthetic session events locally. Uses an allowlist to exclude briefs,
IDs tied to accounts, media, full rejected proposals and screen contents.
Never submits requests and never changes a qualification result.
"""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import re
import statistics
from atelier_playback import lesson_evidence

def read_rows(folder):
    path = folder/'events.jsonl'
    if not path.exists():
        return []
    events=[]
    for line in path.read_text().splitlines():
        try:
            events.append(json.loads(line))
        except ValueError:
            break
    return events

def area(feedback):
    text=feedback.lower()
    for name,pattern in [
        ('placement','assembly could not|sewn pose|sewn surface|solver|placement|cloth'),
        ('review','review of|image|silhouette|visual'),
        ('coverage','lacks|requested feature.*missing|lining pieces'),
        ('parameters','dependenc|constraint|measurement|declared bounds|ratio|units'),
        ('access','turning|hardware|slot|clearance|zipper|opening|fastener'),
        ('topology','panel|join|edge|detached|copy|attachment|interval'),
        ('revision','unchanged|previous cuts|repeats|patch'),
        ('geometry','collapsed|shaping|outline|cross|offset|points|curve')]:
        if re.search(pattern,text):
            return name
    return 'other'

def summarize(row,folder):
    data={k:row[k] for k in ('id','provider','blank','status','turns','calls','costMicroUSD',
        'heldMicroUSD','seconds','repairs','edits','browser','measured') if k in row}
    events=read_rows(folder)
    data['lessonOpened'],data['playback']=lesson_evidence(events)
    if row['status'] not in ('incomplete','needs review'):
        return data
    turns=[e for e in events if e.get('type')=='turn']
    replies=[e for e in events if e.get('type')=='answer']
    attempts=[e for e in events if e.get('event')=='design-inference']
    failed=[e for e in attempts if e.get('valid') is False]
    repairs=[area(e['feedback']) for e in events if e.get('type')=='request' and e.get('feedback')]
    data.update(repairTopics=repairs,invalidResponses=len(failed),outputLimit=sum(
        (e.get('outputTokens') or 0)>=3000 for e in failed),
        visualChecks=[t['verdict'] for t in turns if t.get('verdict') in ('uncertain','consistent','revise')],
        issued=sum(t.get('state')=='issued' and bool(t.get('id')) and not t.get('interrupted') for t in turns))
    final=replies[-1] if replies else {}
    intent=(final.get('turn') or {}).get('action')
    last=turns[-1] if turns else {}
    if row['status']=='needs review' and data['playback']:
        stop='independent review needed'
    elif final.get('status',200)>=400:
        stop='provider schema' if failed else 'service'
    elif not row['browser'] and not turns:
        stop='browser or input'
    elif intent in ('question','limit','answer') and not last.get('measured'):
        stop={'question':'clarification','limit':'declared limitation','answer':'no draft'}[intent]
    elif 'distinct revision' in str(row.get('reason')):
        stop='unchanged revision'
    elif last.get('issues'):
        stop='artifact check'
    elif last.get('interrupted') or last.get('state')=='working':
        stop='held after '+(repairs[-1] if repairs else 'draft')
    elif any(t.get('verdict')!='consistent' for t in turns):
        stop='incomplete visual check'
    elif len(turns)<3:
        stop='incomplete turns'
    elif not row['edits']:
        stop='revision evidence'
    elif not data['playback']:
        stop='lesson opened only' if data['lessonOpened'] else 'lesson evidence'
    elif not row['browser']:
        stop='browser'
    else:
        stop='other incomplete evidence'
    data['stop']=stop
    return data

def group(rows):
    subset=[r for r in rows if r.get('stop')]
    costs=sum(r['costMicroUSD'] for r in subset)
    latency=[r['seconds'] for r in subset if r['seconds']>0]
    return dict(status=Counter(r['status'] for r in rows),attempted=len(subset),
        lessonsOpened=sum(r['lessonOpened'] for r in subset),playbackVerified=sum(r['playback'] for r in subset),
        turns=sum(r['turns'] for r in subset),calls=sum(r['calls'] for r in subset),
        costMicroUSD=costs,heldMicroUSD=sum(r['heldMicroUSD'] for r in subset),
        meanAttemptMicroUSD=round(costs/len(subset)) if subset else None,
        medianSeconds=round(statistics.median(latency),2) if latency else None,
        p95Seconds=sorted(latency)[math.ceil(.95*len(latency))-1] if latency else None,
        issued=sum(r['issued'] for r in subset),measured=sum(r['measured'] for r in subset),
        repairs=sum(r['repairs'] for r in subset),
        invalidResponses=sum(r['invalidResponses'] for r in subset),
        outputLimit=sum(r['outputLimit'] for r in subset),
        stops=Counter(r['stop'] for r in subset),repairTopics=Counter(t for r in subset for t in r['repairTopics']))

def report(base):
    data=json.loads((base/'summary.json').read_bytes())
    seal=json.loads((base/'seal.json').read_bytes())
    if any(data[k]!=seal[k] for k in ['build','set']) or [
        {k:r[k] for k in ['id','blank','provider']} for r in data['sessions']]!=seal['schedule']:
        raise ValueError('Schedule or sealed identity mismatch')
    rows=[summarize(r,base/'attempts'/(r['id']+('-blank' if r['blank'] else '-normal'))) for r in data['sessions']]
    return dict(build=data['build'],set=data['set'],allLocalTrials=data['usage'],challenge=group(rows),
        modes={name:group([r for r in rows if r['blank']==blank]) for blank,name in enumerate(['normal','blank'])},
        providers={name:group([r for r in rows if r['provider']==name]) for name in ['anthropic','openai']},
        scope=['Approximate stop classification from the final response and feedback. A clarification may be reasonable.',
         'Issued and measured count individual turns, including attempts that did not finish the session.',
         'Latency sums timed turns per attempt. Excludes quota waits and attempts without turn timing.',
         'The allLocalTrials ledger includes pilots, exploration and challenge calls. Costs use millionths of a US dollar.',
         'The outputLimit field counts invalid responses that reached 3,000 output tokens.',
         'Archived statuses are unchanged. Playback requires advancing time and two distinct visible canvas captures. Older lessons show opening only.',
         'No automatic pass. Every eligible result still needs a separate independent review.'],
        sessions=rows)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run',type=Path)
    parser.add_argument('out',type=Path)
    args=parser.parse_args()
    result=report(args.run)
    if args.out.resolve().is_relative_to(args.run.resolve()):
        raise ValueError('Write outside the sealed challenge directory')
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result['challenge']))
