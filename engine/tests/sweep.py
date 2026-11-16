"""Stress test: drafts every tested design across ~3,800 measurement combinations and checks that\nevery seam still matches and no outline crosses itself. Run after ANY change to drafts.py:\n    python tests/sweep.py      -> last line must read: cases N bad 0"""
import sys, itertools, math; import os; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scripts'))
import drafts
from patternkit import signed_area
def selfx(poly):
    n=len(poly); segs=[(poly[i],poly[(i+1)%n]) for i in range(n)]
    def ccw(a,b,c): return (c[1]-a[1])*(b[0]-a[0])-(b[1]-a[1])*(c[0]-a[0])
    cnt=0
    for i in range(n):
        for j in range(i+2,n):
            if i==0 and j==n-1: continue
            a,b=segs[i]; c,d=segs[j]
            if ccw(a,b,c)*ccw(a,b,d)<-1e-12 and ccw(c,d,a)*ccw(c,d,b)<-1e-12: cnt+=1
    return cnt
bad=0; tot=0
def chk(name,kw,d):
    global bad,tot; tot+=1
    probs=[r[0] for r in d['report'].rows if not r[2]]
    for p in d['pieces']:
        if selfx(p.seamline()): probs.append(p.name+' seamline self-intersects')
        if selfx(p.cutline()): probs.append(p.name+' cutline self-intersects')
    if probs: bad+=1; print(name,kw,probs[:3])
for waist,hip,rise,outseam,hem,ease in itertools.product([22,28,34,42,52,62],[-2,4,10,16],[8.5,10.5,13],[14,26,42],[16,22,30],[2.5,4,6]):
    kw=dict(waist=waist,hip=waist+hip,rise=rise,outseam=outseam,hem_circ=hem,ease=ease)
    if outseam<rise+3: continue
    try: chk('pants',kw,drafts.elastic_pants(**kw))
    except Exception as e: bad+=1; tot+=1; print('pants EXC',kw,repr(e)[:80])
for waist,dh,hd,length,flare in itertools.product([22,26,30,36,44,54,62],[2,5,8,11,15],[7,8.5,10],[16,23,32],[0,1.5,3]):
    kw=dict(waist=waist,hip=waist+dh,hip_depth=hd,length=length,flare=flare)
    try: chk('aline',kw,drafts.aline_skirt(**kw))
    except ValueError as e: pass
    except Exception as e: bad+=1; tot+=1; print('aline EXC',kw,repr(e)[:80])
for waist,dh,length,f in itertools.product([22,30,40,55],[0,6,14],[12,22,36],['full','half']):
    kw=dict(waist=waist,hip=waist+dh,length=length,fullness=f); chk('circle',kw,drafts.circle_skirt(**kw))
for w,h,dp in itertools.product([8,14,20],[8,15,22],[0.01,2,4,7]):
    kw=dict(width=w,height=h,depth=dp); chk('tote',kw,drafts.tote(**kw))
for bust,dh,L,head,ease,bic in itertools.product([30,36,42,50,60],[-2,2,8],[18,23,28],[21.5,23.5],[4,6,9],[None,10,16]):
    kw=dict(bust=bust,hip=bust+dh,top_length=L,head=head,ease=ease,bicep=bic)
    try: chk('top',kw,drafts.boxy_top(**kw))
    except ValueError: pass
    except Exception as e: bad+=1; tot+=1; print('top EXC',kw,repr(e)[:80])
for waist,dh,L,f,pk in itertools.product([22,30,40,55],[0,6,14],[14,24,36],[1.3,1.5,2.0],[True,False]):
    kw=dict(waist=waist,hip=waist+dh,length=L,fullness=f,pockets=pk); chk('gathered',kw,drafts.gathered_skirt(**kw))
from patternkit import cutting_layout
lay=0
for name,dd in [('pants',drafts.elastic_pants()),('circle',drafts.circle_skirt()),('aline',drafts.aline_skirt()),('tote',drafts.tote()),('pillow',drafts.envelope_pillow()),('top',drafts.boxy_top()),('gathered',drafts.gathered_skirt())]:
    for w in (36,44,54,60):
        try: cutting_layout(dd['pieces'],dd['rects'],w); lay+=1
        except ValueError: lay+=1
        except AssertionError as e: bad+=1; print('LAYOUT',name,w,e)
print('layouts',lay)
print('cases',tot,'bad',bad)
