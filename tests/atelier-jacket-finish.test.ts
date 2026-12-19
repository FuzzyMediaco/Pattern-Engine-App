import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser,DOMImplementation,XMLSerializer} from '@xmldom/xmldom';
import {localDesign} from '../src/atelier/localDesign';
import {conceptOf,construct} from '../src/atelier/construct';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {bomberIds as ids} from '../src/local/developable/bomber';
import {edgeLength} from '../src/local/developable/setInBlock';
import {measureRef,traceRef} from '../src/local/graphBuilder';
import {bomberAssembly,bomberTopstitch} from '../src/utils/bomberAssembly';
import {assemblyStatus} from '../src/utils/assemblyPreview';
import {exportBlockers} from '../src/utils/exportReadiness';
import {windowIds} from '../src/stitch/jacketWindow';
import type {UniversalPatternBundle as Pattern} from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,DOMImplementation,XMLSerializer,document:{implementation:new DOMImplementation()}});
const draft=(text:string)=>draftLocalPattern(localDesign(text));
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<.01,a+' vs '+b);
const panel=(p:Pattern,key:string)=>p.pieces.find(q=>q.pieceKey===key)!;
const graph=(p:Pattern)=>p.constructionGraph!.sizes[0];
const data=(p:Pattern)=>p.draftSpec!.componentDesign!.bomber!;
const issue=draft('A lined canvas bomber, 1 1/2 in center-back ease pleat, 8 mm collar setback, slanted patch pockets backed with poplin, 3/8 in pocket bar tacks, inside zipper pocket');

test('a spread back adds the requested width with no change to any neckline, hem, side or sleeve rail',()=>{
  const p=readProjectJson(JSON.stringify(issue));
  assert.deepEqual(exportBlockers(p),[]);
  assert.equal(assemblyStatus(p).kind,'sewn');
  const a=panel(p,ids.back),b=panel(p,ids.liningBack);
  const pleat=data(p).backPleat!;
  near(pleat.intakeMm,38.1);
  near(b.widthMm-a.widthMm,pleat.intakeMm);
  for(const rail of a.geometry!.edges)near(edgeLength(a.geometry!,rail.id),edgeLength(b.geometry!,rail.id));
  for(const end of ['upper','lower']){
    const secure=graph(p).joins.find(j=>j.id==='Secure '+end+' pleat')!;
    const anchor=graph(p).joins.find(j=>j.id==='Anchor '+end+' pleat')!;
    assert.equal(secure.orientation,'opposite');
    assert.equal(anchor.orientation,'same');
    for(const ref of [secure.a,secure.b])near(measureRef(ref,b),pleat.intakeMm/2);
    for(const ref of [anchor.a,anchor.b])near(measureRef(ref,b),pleat.anchorMm);
    near(traceRef(anchor.b,b)[0].x-traceRef(anchor.a,b)[0].x,pleat.intakeMm);
  }
  const fold=b.constructionMarks!.filter(m=>m.label==='Center back fold');
  assert.equal(fold.length,1);
  near(fold[0].points[0].x,b.widthMm/2);
  for(const mode of ['relaxed','construction'] as const){
    const mesh=bomberAssembly(p,b,1,mode)!.geometry;
    const paper=mesh.getAttribute('stitchMm'),xyz=mesh.getAttribute('position');
    const along=(x:number)=>Array.from({length:paper.count},(_,i)=>i).filter(i=>Math.abs(paper.getX(i)-x)<.001);
    const left=along(b.widthMm/2-pleat.intakeMm/2),right=along(b.widthMm/2+pleat.intakeMm/2);
    const crease=along(b.widthMm/2);
    assert.ok(crease.length>25);
    assert.equal(left.length,right.length);
    assert.equal(left.length,crease.length);
    for(const [i,l] of left.entries()){
      const r=right[i];
      near(xyz.getX(l),xyz.getX(r));near(xyz.getY(l),xyz.getY(r));near(xyz.getZ(l),xyz.getZ(r));
      assert.ok(xyz.getX(crease[i])-xyz.getX(l)>15);
    }
  }
  const corrupt=structuredClone(p);
  graph(corrupt).joins=graph(corrupt).joins.filter(j=>j.id!=='Secure upper pleat');
  assert.equal(assemblyStatus(corrupt).kind,'unavailable');
});

test('neck stays travel from shoulder to center on each cut, including the collar setback',()=>{
  const p=issue;
  const tracks=graph(p).measures.filter(m=>m.markLabel?.startsWith('Staystitch'));
  assert.equal(tracks.length,4);
  near(data(p).collarSetbackMm!,8);
  for(const m of tracks){
    const ref=m.terms[0].ref,cut=panel(p,ref.piece),pts=traceRef(ref,cut);
    assert.ok(pts.length>10);
    near(measureRef(ref,cut),m.targetMm);
    const center=ref.piece===ids.front?0:cut.widthMm/2;
    assert.ok(Math.abs(pts[0].x-center)>50);
    assert.ok(Math.abs(pts.at(-1)!.x-center)<.1);
    assert.ok(cut.constructionMarks!.some(q=>q.label===m.markLabel&&q.copy===ref.copy));
  }
  const titles=p.techPack.assemblySteps.map(s=>s.title);
  assert.ok(titles.indexOf('Staystitch the shell neckline')<titles.indexOf('Join the shell shoulders'));
});

test('four matched bar tacks follow the retained edges, leaving the hand openings free',()=>{
  for(const p of [issue,draft('An unlined bomber with ordinary patch pockets')]){
    const pocket=data(p).pocket!,patch=panel(p,ids.pocket),front=panel(p,ids.front);
    const tacks=graph(p).joins.filter(j=>j.id.startsWith('Pocket ')&&j.id.endsWith('bar tack'));
    assert.equal(tacks.length,4);
    const renders=bomberTopstitch(p,patch,1,'relaxed')!.filter(g=>g.userData.joinId);
    assert.equal(renders.length,2);
    for(const t of tacks){
      assert.equal(t.a.piece,ids.front);assert.equal(t.b.piece,ids.pocket);
      assert.equal(t.a.copy,t.b.copy);
      const path=traceRef(t.b,patch),host=traceRef(t.a,front);
      assert.ok(path.length>8);
      const xs=path.map(q=>q.x),ys=path.map(q=>q.y);
      const dx=Math.max(...xs)-Math.min(...xs),dy=Math.max(...ys)-Math.min(...ys);
      near(Math.max(dx,dy),pocket.slant?9.525:10);near(Math.min(dx,dy),2);
      for(const [i,pt] of path.entries()){
        near(pt.x+pocket.left,host[i].x);near(pt.y+pocket.top,host[i].y);
        const mouth=pocket.slant?Math.max(0,pt.x-pocket.slant.upperMm)*pocket.slant.dropMm/(pocket.width-pocket.slant.upperMm):0;
        assert.ok(pt.y>mouth);
      }
    }
    const titles=p.techPack.assemblySteps.map(s=>s.title);
    assert.ok(titles.indexOf('Reinforce the pocket openings')>titles.indexOf('Apply the front pockets'));
  }
});

test('inside zipper perimeter sits 2 mm outside the turned window and both hand bars clear the stops',()=>{
  const w=data(issue).window!;
  const joins=graph(issue).joins.filter(j=>j.id.startsWith('Window '));
  assert.equal(joins.length,3);
  const lining=panel(issue,windowIds.lining),bag=panel(issue,windowIds.bag);
  for(const j of joins){
    assert.equal(j.a.piece,windowIds.lining);assert.equal(j.a.copy,0);
    assert.equal(j.b.piece,windowIds.bag);assert.equal(j.b.copy,0);
    near(measureRef(j.a,lining),measureRef(j.b,bag));
    for(const q of traceRef(j.a,lining)){
      const offset=Math.abs(q.x-w.cx);
      assert.ok(offset<w.zipMm/2);
      if(j.id==='Window edgestitch'){
        near(offset,w.widthMm/2+2);
        near(Math.abs(q.y-w.cy),w.heightMm/2+2);
      }else{
        assert.match(j.insertion!,/^Hand tack/);
        assert.ok(offset>w.widthMm/2);
      }
    }
  }
  assert.equal(bomberTopstitch(issue,bag,1,'relaxed')!.filter(g=>g.userData.joinId).length,3);
});

test('local and planned revisions preserve, resize or remove ease without changing the shell',()=>{
  const start=localDesign('A lined bomber, back pleat depth 18 mm');
  const revised=localDesign('Increase the back pleat by 6 mm',start);
  const a=draftLocalPattern(start),b=draftLocalPattern(revised);
  near(data(a).backPleat!.intakeMm,36);near(data(b).backPleat!.intakeMm,42);
  assert.equal(panel(a,ids.back).pathD,panel(b,ids.back).pathD);
  const concept=conceptOf(start)!;
  const request='A lined bomber with no back ease pleat';
  const next=construct(concept,{units:'mm',source:'prompt',request,locks:{},prior:start});
  const c=draftLocalPattern(next.spec);
  assert.equal(data(c).backPleat,undefined);
  near(panel(c,ids.liningBack).widthMm,panel(c,ids.back).widthMm);
  assert.deepEqual(exportBlockers(c),[]);
  const d=draft('An unlined bomber jacket without pockets');
  assert.equal(data(d).pocket,undefined);assert.equal(data(d).backPleat,undefined);
  assert.throws(()=>draft('An unlined bomber with a 40 mm back ease pleat'),/lined jacket/);
  assert.throws(()=>draft('A lined bomber with a 115 mm back ease pleat'),/12–80 mm/);
});

test('front topstitching continues through each folded waistband after the lining gap is closed',()=>{
  for(const p of [issue,draft('A lined bomber with 36 mm woven end tabs and 1/4 inch front zipper topstitch')]){
    const tabbed=!!data(p).waistTabWidthMm,end=panel(p,tabbed?ids.bandTab:ids.band);
    const inset=tabbed?6.35:6;
    near(data(p).zipperTopstitchMm!,inset);
    const steps=p.techPack.assemblySteps;
    const turned=steps.findIndex(s=>s.instruction.includes('ladder stitch'));
    assert.ok(turned>0&&steps.findIndex(s=>s.title==='Topstitch the zipper edges')>turned);
    for(const copy of [0,1]){
      const prefix='Zipper topstitch '+(copy+1);
      const front=graph(p).joins.find(j=>j.id===prefix+' front')!;
      const band=graph(p).joins.find(j=>j.id===prefix+' waistband')!;
      assert.equal(front.a.copy,copy);assert.equal(front.b.copy,copy);
      assert.equal(band.a.piece,end.pieceKey);assert.equal(band.a.copy,tabbed?copy:0);
      near(traceRef(front.a,panel(p,ids.front))[0].x,inset);
      near(traceRef(band.a,end)[0].x,!tabbed&&copy?end.widthMm-inset:inset);
      near(measureRef(band.a,end),end.heightMm/2);
      near(measureRef(front.a,panel(p,ids.front))+measureRef(band.a,end),
        data(p).zipperMm+data(p).zipperStopInsetMm);
    }
    const stitches=bomberTopstitch(p,end,1,'construction')!.filter(g=>g.userData.joinId);
    assert.equal(stitches.length,tabbed?1:2);
  }
});

test('an unrelated trim edit on a legacy jacket cannot add a pleat, tacks or extra zipper stitching',()=>{
  const prior=localDesign('A lined bomber with patch pockets');
  const shape=prior.cloudDesign!.proposal.shape;
  assert.ok(shape.kind==='garment');
  delete shape.backPleatMm;delete shape.neckStaystitch;delete shape.pocketTackMm;delete shape.zipperTopstitchMm;
  const trim=localDesign('Set collar height to 34 mm',prior);
  const p=draftLocalPattern(trim);
  assert.equal(data(p).backPleat,undefined);
  assert.equal(data(p).pocket?.tackMm,undefined);
  assert.equal(data(p).staystitch,undefined);
  assert.equal(data(p).zipperTopstitchMm,undefined);
  near(panel(p,ids.liningBack).widthMm,panel(p,ids.back).widthMm);
  const changed=draftLocalPattern(localDesign('Add 40 mm back ease pleat',trim));
  near(data(changed).backPleat!.intakeMm,40);
  assert.equal(data(changed).pocket?.tackMm,undefined);
  assert.equal(data(changed).zipperTopstitchMm,undefined);
});
