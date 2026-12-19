import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {localDesign} from '../src/atelier/localDesign';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
import {checkConstruction,measureRef} from '../src/local/constructionGraph';
import type {ConfirmedDraftSpec} from '../src/types/pattern';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {tailoringItems} from '../src/local/tailoringParts';
import {readProjectJson} from '../src/local/libraryFormat';
import {adjustWearable,assertSkirtRevision} from '../src/atelier/wearables';
import {assertRevision} from '../src/atelier/revisionChecks';
import {missingConstruction,correctedChange} from '../src/atelier/evidence';
import {waistPlan} from '../src/stitch/trouserWaist';
import {conceptOf,construct} from '../src/atelier/construct';
import {sameDraftGeometry} from '../src/ai/draftComparison';
import {issueCode} from '../src/stitch/issue';
import {buildAssemblyPiece,pieceColor} from '../src/utils/assemblyPreview';
import {skirtFit,skirtSpans} from '../src/stitch/sizing';

function draft(text:string,prior?:ConfirmedDraftSpec) {
  const result=draftLocalPattern(localDesign(text,prior));
  assert.deepEqual(exportBlockers(result),[],text);
  return result;
}

test('landmarks change the physical skirt cuts and all gores are attached',()=>{
  const [mini,maxi,circle]=['mini skirt','maxi skirt','a circle maxi skirt'].map(prompt=>draft(prompt));
  assert.ok(maxi.pieces[0].heightMm-mini.pieces[0].heightMm>350);
  assert.notEqual(maxi.pieces[0].seamAllowancePathD,circle.pieces[0].seamAllowancePathD);
  for(const p of [mini,maxi,circle]){
    const graph=p.constructionGraph!.sizes[0];
    const skirt=p.pieces.find(piece=>piece.pieceKey==='gore')!;
    const band=p.pieces.find(piece=>piece.pieceKey==='band')!;
    assert.ok(skirt.cutQty>=4&&skirt.cutQty<=8);
    const ring=graph.joins.filter(j=>j.a.piece==='gore'&&j.b.piece==='gore');
    for(let copy=0;copy<skirt.cutQty;copy++){
      assert.ok(ring.some(j=>j.a.copy===copy&&j.b.copy===(copy+1)%skirt.cutQty));
      assert.ok(graph.joins.some(j=>j.a.piece==='gore'&&j.a.copy===copy&&j.b.piece==='band'));
    }
    assert.ok(graph.openings.some(o=>o.minimumMm>=p.draftSpec!.measurements!.hip));
    const [waist,hem]=['waist','hem'].map(id=>skirt.geometry!.edges.find(e=>e.id===id)!);
    if(p===circle){
      assert.ok(waist.kind==='arc'&&hem.kind==='arc');
      assert.ok(Math.abs(Math.abs(hem.radians)*skirt.cutQty-2*Math.PI)<1e-6);
      const radius=(edge:typeof hem)=>Math.hypot(edge.center.x-edge.to.x,edge.center.y-edge.to.y);
      assert.ok(Math.abs(radius(hem)-radius(waist)+band.heightMm/2-p.draftSpec!.scaleMm.height)<.01);
    }else{
      assert.equal(skirt.heightMm+band.heightMm/2,p.draftSpec!.scaleMm.height);
    }
  }
});

test('a correction and more flare preserve confirmed finished length and hip landmarks',()=>{
  const a=draft('maxi skirt');
  const b=draft('what the heck is that, that’s not a maxi skirt',a.draftSpec);
  assert.notEqual(a.pieces[0].pathD,b.pieces[0].pathD);
  const c=draft('Lock a 990 mm waist-to-hem measurement, waist 78 cm, hips 102 cm',b.draftSpec);
  const d=draft('increase the flare by 200 mm',c.draftSpec);
  const measure=(p:typeof c,label:string)=>{
    const result=checkConstruction(p).checks.find(q=>q.name===label);
    assert.ok(result?.passed,label);
    return result.actual!;
  };
  for(const p of [c,d]){
    assert.equal(p.draftSpec!.measurements!.waist,780);
    assert.equal(p.draftSpec!.measurements!.hip,1020);
    assert.equal(measure(p,'Waist to finished hem'),990);
    assert.equal(measure(p,'Finished waist'),800);
    assert.equal(measure(p,'Full hip'),1070);
    const zip=p.constructionGraph!.sizes[0].openings.find(q=>q.label==='Zipper travel')!;
    assert.ok(Math.abs(zip.refs.reduce((sum,ref)=>sum+measureRef(ref,p.pieces.find(piece=>piece.pieceKey===ref.piece)!),0)-zip.minimumMm)<.01);
  }
  assert.ok(Math.abs(measure(d,'Hem sweep')-measure(c,'Hem sweep')-200)<.1);
  assert.throws(()=>draft('zipper length 50 mm',d.draftSpec),/zipper|opening/i);
});


Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});

test('vertical landmarks do not override horizontal body measurements',()=>{
  const a=localDesign('maxi skirt with waist to full hip 19 cm');
  assert.equal(a.measurements!.waistToHip,190);
  assert.equal(a.options!.confirmedFields,'waistToHip');
  const b=localDesign('tailored waistcoat with high shoulder to back waist 41 cm');
  assert.equal(b.measurements!.hpsToWaistBack,410);
  assert.equal(b.options!.confirmedFields,'hpsToWaistBack');
});

test('waist and hip corrections are checked against the registered skirt edges, including on a later edit',()=>{
  const a=draft('maxi skirt, waist 76 cm, hip 98 cm');
  const edit='Change the waist to 80 cm and increase the full hip by 2 cm';
  const b=draft(edit,a.draftSpec);
  assert.doesNotThrow(()=>assertSkirtRevision(a,b,edit));
  assert.match(correctedChange(a.draftSpec,b.draftSpec,'mm')!,/body waist from 760 mm to 800 mm/);
  const spans=skirtSpans(b);
  assert.ok(Math.abs(spans.waist-820)<.1);
  assert.ok(Math.abs(spans.hip-1050)<.1);
  const c=draft('increase flare by 120 mm',a.draftSpec);
  assert.throws(()=>assertSkirtRevision(a,c,edit),/waist/);
  assert.throws(()=>assertSkirtRevision(a,c,'widen the hips'),/hip/);
  const stale=structuredClone(b);
  stale.pieces.find(p=>p.pieceKey==='gore')!.verticesMm=a.pieces.find(p=>p.pieceKey==='gore')!.verticesMm;
  assert.throws(()=>assertSkirtRevision(a,stale,edit),/waist|hip/);
});

test('only the requested skirt property changes and a locked length survives profile edits',()=>{
  const a=localDesign('a maxi skirt waist to floor 107 cm, hip 98 cm, waist 79 cm');
  assert.equal(a.scaleMm.height,1020);
  const b=localDesign('shorten by 3 cm',a);
  assert.equal(b.scaleMm.height,990);
  const c=localDesign('make the zipper 5 cm longer',b);
  assert.equal(c.scaleMm.height,990);
  assert.equal(Number(c.options!.openingMm)-Number(b.options!.openingMm),50);
  const d=localDesign('widen the hem by 20 cm',c);
  assert.equal(Number(d.options!.hemSweepMm)-Number(c.options!.hemSweepMm),200);
  const e=adjustWearable(d,{waistToFloor:1040,seamAllowanceMm:12},a.primaryColor);
  assert.equal(e.scaleMm.height,990);
  assert.equal(skirtFit(e).hip,skirtFit(a).hip);
  const p=draftLocalPattern(d), q=draftLocalPattern(e);
  assert.equal(p.pieces[0].pathD,q.pieces[0].pathD);
  assert.notEqual(p.pieces[0].seamAllowancePathD,q.pieces[0].seamAllowancePathD);
  assert.deepEqual(exportBlockers(q),[]);
  assert.ok(missingConstruction(e,'make it a pleated maxi skirt with pockets'));
});

test('the three-part suit survives a jacket correction then a one-sided lapel change',()=>{
  const a=draft('A three-piece wool suit with a linen waistcoat');
  const correction='I meant a real suit jacket, not a bomber.';
  const b=draft(correction,a.draftSpec);
  assert.doesNotThrow(()=>assertRevision(a,b,correction));
  assert.match(correctedChange(a.draftSpec,b.draftSpec,'mm')!,/waistcoat keeps its original cut/);
  const edit='Widen one lapel by 15 mm';
  const c=draft(edit,b.draftSpec);
  assert.doesNotThrow(()=>assertRevision(b,c,edit));
  assert.match(correctedChange(b.draftSpec,c.draftSpec,'mm')!,/left lapel extension from 0 mm to 15 mm/);
  const item=tailoringItems(c);
  assert.deepEqual(item.map(x=>x.id),['jaeger','waistcoat','stitch-trousers']);
  assert.equal(item[0].bundle.draftSpec!.measurements!.chest,item[1].bundle.draftSpec!.measurements!.chest);
  assert.equal(item[2].bundle.draftSpec!.stitch!.trousers!.seat,c.draftSpec!.measurements!.seat);
  assert.equal(item[1].bundle.draftSpec!.fabricType,'linen');
  assert.deepEqual(item.filter(x=>x.id!=='waistcoat').map(x=>x.bundle.draftSpec!.fabricType),['wool','wool']);
  assert.ok(c.techPack.materials.some(m=>/linen/.test(m.spec)));
  const graph=c.constructionGraph!.sizes[0];
  assert.equal(graph.separateItems!.length,2);
  for(const {id,label,bundle} of item){
    assert.ok(bundle.pieces.length>5);
    assert.ok(bundle.techPack.assemblySteps.length>=10);
    for(const piece of bundle.pieces){
      const key=id+'.'+piece.pieceKey;
      for(let copy=0;copy<piece.cutQty;copy++){
        const joined=graph.joins.filter(j=>[j.a,j.b].some(ref=>ref.piece===key&&ref.copy===copy));
        assert.ok(joined.length,label+' '+key+' copy '+copy);
        assert.ok(joined.every(j=>[j.a,j.b].every(ref=>ref.piece.startsWith(id+'.'))));
        assert.ok(joined.every(j=>c.techPack.assemblySteps.some(s=>s.title===j.step&&s.pieceKeysUsed?.includes(key))));
      }
    }
  }
  assert.ok(graph.joins.some(j=>/shell armhole/.test(j.id)));
  for(const hand of ['left','right'])for(const layer of ['shell','lining']){
    const observed=(name:string)=>{
      const measure=graph.measures.find(m=>m.label==='Jacket · '+hand+' '+layer+' '+name)!;
      return measure.terms.reduce((sum,{ref})=>sum+measureRef(ref,c.pieces.find(p=>p.pieceKey===ref.piece)!),0);
    };
    const cap=observed('sleeve cap'),armhole=observed('armhole');
    assert.ok(armhole>400&&cap>armhole&&cap<=armhole*1.06);
  }
  assert.ok(graph.joins.some(j=>/vent facing/.test(j.id)));
  assert.ok(graph.joins.some(j=>/lapel roll basting/.test(j.id)));
  assert.ok(graph.joins.some(j=>/Breast welt/.test(j.id)));
  assert.ok(graph.openings.some(o=>/Waistcoat.*welt pocket/.test(o.label)));
  assert.equal(graph.openings.filter(o=>/^Jacket.*pocket/.test(o.label)).length,4);
  const turn=graph.openings.find(o=>o.label==='Jacket · Left lining turning gap')!;
  const close=graph.joins.find(j=>j.id.endsWith('left lining lower back side panel turning gap'))!;
  assert.equal(turn.minimumMm,180);
  assert.notEqual(turn.step,close.step);
  assert.deepEqual(turn.refs,[close.a]);
  for(const ref of [close.a,close.b]){
    const cut=c.pieces.find(p=>p.pieceKey===ref.piece)!;
    assert.ok(Math.abs(measureRef(ref,cut)-180)<.01);
    assert.equal(cut.fabricZone,'Lining');
  }
  const changed=c.pieces.filter(piece=>{
    const previous=b.pieces.find(p=>p.pieceKey===piece.pieceKey)!;
    return piece.pathD!==previous.pathD||piece.seamAllowancePathD!==previous.seamAllowancePathD;
  });
  assert.deepEqual(changed.map(p=>p.name).sort(),['Jacket · Front','Jacket · Front Facing','Jacket · Front canvas']);
  for(const piece of changed){
    const prior=b.pieces.find(p=>p.pieceKey===piece.pieceKey)!;
    assert.notEqual(piece.pathD,prior.pathD);
    assert.notEqual(piece.seamAllowancePathD,prior.seamAllowancePathD);
    assert.ok(piece.catalogDrawing!.svg.includes('d="'+piece.pathD+'"'));
  }
  for(const measure of graph.measures.filter(m=>m.label.includes('lapel notch edge'))){
    const prev=b.constructionGraph!.sizes[0].measures.find(m=>m.label===measure.label)!;
    const diff=measure.label.includes('Left')?15:0;
    assert.ok(Math.abs(measure.targetMm-prev.targetMm-diff)<.001);
  }
  const reopened=readProjectJson(JSON.stringify(c));
  assert.deepEqual(exportBlockers(reopened),[]);
  assert.deepEqual(reopened.pieces.map(p=>p.pathD),c.pieces.map(p=>p.pathD));
  assert.ok(sameDraftGeometry(c,reopened));
  assert.equal(issueCode(c),issueCode(readProjectJson(JSON.stringify(reopened))));
  assert.deepEqual(tailoringItems(reopened).map(x=>x.id),item.map(x=>x.id));
  const layers=reopened.pieces.filter(piece=>/^Jacket · Front(?: Facing| canvas)?(?: right)?$/.test(piece.name));
  assert.equal(layers.length,6);
  for(const piece of layers){
    const right=piece.name.endsWith(' right');
    const {geometry,seamLineGeometry,instances,schematic}=buildAssemblyPiece(reopened,piece,1,'construction');
    assert.ok(!schematic,piece.name);
    assert.equal(instances.length,1,piece.name);
    assert.equal(Boolean(instances[0].mirrorX),right,piece.name);
    assert.equal(Boolean(piece.flipForLayout),right,piece.name);
    assert.equal(seamLineGeometry.getAttribute('position').count,piece.verticesMm.length+1,piece.name);
    const positions=geometry.getAttribute('position');
    assert.ok(positions.count>3&&positions.array.every(Number.isFinite),piece.name);
  }
  const rolls=reopened.constructionGraph!.sizes[0].joins.filter(j=>j.id.endsWith('lapel roll basting'));
  assert.equal(rolls.length,2);
  for(const join of rolls){
    const [front,canvas]=[join.a,join.b].map(ref=>layers.find(p=>p.pieceKey===ref.piece)!);
    assert.equal(front.name.endsWith(' right'),canvas.name.endsWith(' right'));
    assert.equal(join.a.kind,'line');
    assert.equal(join.b.kind,'line');
    const length=measureRef(join.a,front);
    assert.ok(length>100&&Math.abs(length-measureRef(join.b,canvas))<.1,join.id);
  }
  assert.ok(missingConstruction(localDesign('a bomber jacket'),'a three-piece suit'));
  assert.ok(missingConstruction(localDesign('a bomber jacket'),'I meant a real suit jacket'));
});

test('a deep blue silk waistcoat changes only the four main shell templates and its fabric order',()=>{
  const a=draft('A charcoal twill three piece suit');
  const request='Keep the whole suit. Change just the waistcoat fabric to deep blue silk.';
  const b=draft(request,a.draftSpec);
  assert.doesNotThrow(()=>assertRevision(a,b,request));
  assert.equal(b.primaryColor,a.primaryColor);
  assert.equal(b.draftSpec!.fabricType,'twill');
  assert.equal(b.draftSpec!.options!.waistcoatFabric,'silk');
  assert.equal(b.draftSpec!.options!.waistcoatColor,'#183E7A');
  assert.equal(b.draftSpec!.options!.waistcoatShade,'deep blue');
  assert.match(correctedChange(a.draftSpec,b.draftSpec,'mm')!,/waistcoat fabric from twill to deep blue silk/);
  assert.deepEqual(tailoringItems(b).map(t=>t.bundle.draftSpec!.fabricType),['twill','silk','twill']);
  assert.equal(b.techPack.materials.filter(m=>m.spec==='deep blue silk suiting').length,1);
  assert.ok(sameDraftGeometry(a,b));
  const edited=[];
  for(const p of b.pieces){
    const old=a.pieces.find(q=>q.pieceKey===p.pieceKey)!;
    if(p.materialSpec!==old.materialSpec){
      assert.equal(p.fabricZone,'Main');
      assert.equal(p.materialSpec,'deep blue silk suiting');
      assert.equal(pieceColor(p,b),'#183E7A');
      edited.push(p.pieceKey);
    }else{
      assert.equal(pieceColor(p,b),pieceColor(old,a));
      assert.equal(p.materialGroup,old.materialGroup);
    }
  }
  assert.deepEqual(edited.sort(),['waistcoat.vestBack','waistcoat.vestFacing','waistcoat.vestFront','waistcoat.vestWelt']);
  const original=conceptOf(a.draftSpec)!;
  const cloud=construct({...original,material:'satin',color:'#183E7A'},
    {request,prior:a.draftSpec,units:'mm',source:'prompt',locks:{}});
  assert.equal(cloud.spec.primaryColor,a.primaryColor);
  assert.equal(cloud.spec.fabricType,'twill');
  assert.equal(cloud.spec.options!.waistcoatFabric,'silk');
  const saved=readProjectJson(JSON.stringify(b));
  assert.deepEqual(exportBlockers(saved),[]);
  assert.equal(pieceColor(saved.pieces.find(p=>p.pieceKey==='waistcoat.vestFront')!,saved),'#183E7A');
});

test('waistcoat facing, lining, pockets and darts all follow the shared body on block B',()=>{
  const spec=localDesign('a tailored waistcoat on block B, chest 110 cm, waist 92 cm');
  const larger=adjustWearable(spec,{waist:950,chest:1120},spec.primaryColor);
  const a=draftLocalPattern(spec),b=draftLocalPattern(larger);
  for(const p of [a,b]){
    assert.deepEqual(exportBlockers(p),[]);
    assert.ok(p.pieces.find(p=>p.pieceKey.endsWith('vestFront'))!.darts.length===2);
    assert.equal(p.pieces.find(p=>p.pieceKey.endsWith('vestSupport'))!.fabricZone,'Interfacing');
    assert.equal(p.pieces.find(p=>p.pieceKey.endsWith('vestLining'))!.fabricZone,'Lining');
  }
  for(const suffix of ['vestFront','vestLining','vestBack','vestFacing','vestSupport'])
    assert.notEqual(a.pieces.find(p=>p.pieceKey.endsWith(suffix))!.pathD,b.pieces.find(p=>p.pieceKey.endsWith(suffix))!.pathD);
  assert.equal(b.constructionGraph!.sizes[0].measures.find(m=>m.label.endsWith('Waist after shaping'))!.targetMm,994);
  assert.throws(()=>adjustWearable(localDesign('three-piece suit'),{vestEaseMm:120},spec.primaryColor),/room over the waistcoat/);
});

test('office trousers add 40 mm of woven tab travel at a fixed hem and retain under-bump rise',()=>{
  const prompt='Beginner-friendly maternity office trousers, 15 weeks pregnant, 190 lbs, 5\'9"';
  const a=draft(prompt);
  const b=draft('Extend adjustment by 40 mm total without changing the hem',a.draftSpec);
  const start=a.draftSpec!.stitch!.trousers!,end=b.draftSpec!.stitch!.trousers!;
  assert.deepEqual(start.confirmed,[]);
  assert.equal(start.adjuster,'tabs');
  assert.equal(end.position,'under');
  assert.equal(start.hem,end.hem);
  assert.equal(start.inseam,end.inseam);
  const before=waistPlan(start),after=waistPlan(end);
  assert.equal(after.settings[0],before.settings[0]);
  assert.equal(after.settings.at(-1)!-before.settings.at(-1)!,40);
  assert.equal(after.tabLength-before.tabLength,20);
  assert.equal(after.settings.length,before.settings.length+1);
  assert.ok(after.released>=end.seat+50);
  assert.ok(after.take-end.travel/2>=12);
  assert.ok(after.anchor<after.rear/2);
  const front=b.pieces.find(p=>p.pieceKey==='trouserFront')!;
  assert.ok(front.geometry!.start.y>front.geometry!.edges[0].to.y);
  for(const p of b.pieces.filter(p=>p.pieceKey.startsWith('trouser')))
    assert.equal(p.pathD,a.pieces.find(q=>q.pieceKey===p.pieceKey)!.pathD);
  const concept=conceptOf(a.draftSpec)!;
  const result=construct({...concept,operations:[{op:'button-elastic',mm:null}]},{request:prompt,units:'mm',source:'prompt',locks:{}});
  assert.equal(result.spec.stitch!.trousers!.adjuster,'tabs');
  const measured=localDesign('Band circumference 95 cm, seat 111 cm, upper thigh 64 cm, inseam 77 cm, front rise 31 cm, back rise 41 cm',b.draftSpec);
  assert.deepEqual(new Set(measured.stitch!.trousers!.confirmed),new Set(['travel','band','seat','thigh','inseam','frontRise','backRise']));
  assert.deepEqual(exportBlockers(draftLocalPattern(measured)),[]);
});

test('a valid planner sample survives corrections, then the confirmed waist-to-hem overrides future suggestions',()=>{
  const concept=conceptOf(localDesign('maxi skirt'))!;
  const first=construct({...concept,height:990},{request:'maxi skirt',units:'mm',source:'prompt',locks:{}});
  assert.equal(first.spec.scaleMm.height,990);
  assert.equal(first.spec.options!.lengthConfirmed,false);
  assert.equal(first.concept.height,990);
  const revised=construct({...concept,height:710},{request:'what the heck is that, that’s not a maxi skirt',units:'mm',source:'prompt',locks:{},prior:first.spec});
  assert.equal(revised.spec.scaleMm.height,990);
  assert.notEqual(revised.spec.options!.hemSweepMm,first.spec.options!.hemSweepMm);
  const locked=construct({...concept,height:730},{request:'Lock waist-to-hem at 990 mm',units:'mm',source:'prompt',locks:{height:990},prior:revised.spec});
  const updated=construct({...concept,height:640},{request:'Increase flare by 120 mm',units:'mm',source:'prompt',locks:{height:990},prior:locked.spec});
  assert.equal(updated.spec.options!.lengthConfirmed,true);
  assert.equal(updated.concept.height,990);
  assert.equal(skirtFit(updated.spec).hip,skirtFit(first.spec).hip);
  assert.equal(skirtFit(updated.spec).sweep-skirtFit(locked.spec).sweep,120);
  assert.throws(()=>localDesign('make this a mini skirt',updated.spec),/locked 990 mm/);
});
