import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser,DOMImplementation,XMLSerializer} from '@xmldom/xmldom';
import {conceptOf,construct} from '../src/atelier/construct';
import {missingConstruction} from '../src/atelier/evidence';
import {localDesign} from '../src/atelier/localDesign';
import {draftLocalPattern} from '../src/local/construction';
import {sewingEvidence} from '../src/ai/sewingEvidence';
import {measureRef,traceRef} from '../src/local/graphBuilder';
import {bomberIds as ids} from '../src/local/developable/bomber';
import {readProjectJson} from '../src/local/libraryFormat';
import {assemblyStatus,buildAssemblyPiece} from '../src/utils/assemblyPreview';
import {exportBlockers} from '../src/utils/exportReadiness';
import type {UniversalPatternBundle as Pattern} from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,DOMImplementation,XMLSerializer,document:{implementation:new DOMImplementation()}});
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<.02, a+' vs '+b);
const part=(p:Pattern,key:string)=>p.pieces.find(piece=>piece.pieceKey===key)!;
const request='A tan canvas bomber with silk lining, two slanted patch hand pockets backed with cotton poplin, corduroy collar and an inside zip pocket';
function check(p:Pattern){
  assert.deepEqual(exportBlockers(p),[]);
  assert.equal(assemblyStatus(p).kind,'sewn');
  const data=p.draftSpec!.componentDesign!.bomber!;
  const {slant,width,left,top,backing}=data.pocket!;
  assert.ok(slant&&backing);
  const patch=part(p,ids.pocket),liner=part(p,ids.pocketBacking);
  assert.deepEqual(liner.verticesMm,patch.verticesMm);
  assert.equal(patch.verticesMm.length,5);
  for(const q of [patch,liner]){
    assert.equal(q.mirror,true);assert.equal(q.cutQty,2);
    const surface=buildAssemblyPiece(p,q,1);
    assert.equal(surface.instances.length,2);assert.equal(surface.instances[1].mirrorX,true);
    assert.equal(surface.schematic,undefined);
    const xy=surface.geometry.getAttribute('stitchMm');
    for(let i=0;i<xy.count;i++)assert.ok(xy.getY(i)+.01>=(xy.getX(i)-slant.upperMm)*slant.dropMm/(width-slant.upperMm));
  }
  const graph=p.constructionGraph!.sizes[0];
  for(const copy of [0,1]){
    const label='Pocket '+(copy+1)+' ';
    const gap=graph.openings.find(o=>o.label===label+'turning gap')!;
    const closeGap=graph.joins.find(j=>j.id===gap.label)!;
    assert.deepEqual(gap.refs,[closeGap.a]);
    close(measureRef(closeGap.a,patch),backing.gapMm);
    close(measureRef(closeGap.b,liner),backing.gapMm);
    const access=graph.openings.find(o=>o.label==='Open pocket mouth '+(copy+1))!;
    close(measureRef(access.refs[0],patch),Math.hypot(width-slant.upperMm,slant.dropMm));
    const mouth=graph.joins.find(j=>j.id===label+'backing mouth')!;
    assert.deepEqual(mouth.a,access.refs[0]);
    assert.equal(mouth.b.piece,ids.pocketBacking);
    const mounts=graph.joins.filter(j=>j.a.piece===ids.pocket&&j.a.copy===copy&&j.b.piece===ids.front);
    assert.equal(mounts.length,4);
    for(const mount of mounts){
      assert.equal(mount.b.copy,copy);
      assert.notDeepEqual(mount.a,mouth.a);
      assert.equal(mount.overlay,'both');
      const path=traceRef(mount.a,patch),host=traceRef(mount.b,part(p,ids.front));
      for(const [i,q] of path.entries()){
        close(q.x+left,host[i].x);close(q.y+top,host[i].y);
      }
    }
    const order=[mouth.step,closeGap.step,mounts[0].step].map(key=>p.techPack.assemblySteps.findIndex(t=>t.title===key));
    assert.ok(order[0]>=0&&order[0]<order[1]&&order[1]<order[2]);
  }
  assert.equal(sewingEvidence(p)?.pockets?.filter(q=>q.construction.includes('slanted')).length,2);
}

test('two turned patches use their own pocketing and protect both diagonals through an unrelated edit',()=>{
  const issue=draftLocalPattern(localDesign(request));
  check(issue);
  assert.equal(part(issue,ids.pocketBacking).materialGroup,'Pocketing');
  assert.match(part(issue,ids.pocketBacking).materialSpec!,/cotton poplin/i);
  assert.match(part(issue,ids.liningFront).materialSpec!,/silk/i);
  const saved=readProjectJson(JSON.stringify(issue));
  const next=draftLocalPattern(localDesign('Lengthen the sleeves by 20 mm',saved.draftSpec));
  check(next);
  assert.equal(part(next,ids.pocket).pathD,part(issue,ids.pocket).pathD);
  const damaged=structuredClone(next);
  damaged.pieces=damaged.pieces.filter(q=>q.pieceKey!==ids.pocketBacking);
  assert.equal(assemblyStatus(damaged).failure,'topology');
});

test('an explicit slanted patch request overrides a fitted proposal that omitted outside pockets',()=>{
  const old=localDesign('A silk lined bomber jacket with no patch pockets');
  const proposal=conceptOf(old)!;
  assert.ok(proposal.tool.method==='fitted'&&!proposal.tool.pockets);
  assert.ok(missingConstruction(old,request)?.missing.includes('a diagonal patch pocket opening'));
  const rebuilt=construct(proposal,{units:'mm',provider:'openai',request,source:'prompt',locks:{}});
  assert.equal(missingConstruction(rebuilt.spec,request),undefined);
  check(draftLocalPattern(rebuilt.spec));
  const other=draftLocalPattern(localDesign('A large bomber with angled front patch pockets lined with linen'));
  check(other);
  assert.match(part(other,ids.pocketBacking).materialSpec!,/linen/i);
  assert.notEqual(part(other,ids.pocketBacking).materialGroup,'Pocketing');
});

test('a garment lining alone preserves the original hemmed patch, and removing patches removes their backing',()=>{
  const ordinary=draftLocalPattern(localDesign('A lined bomber jacket with patch pockets'));
  assert.equal(part(ordinary,ids.pocket).verticesMm.length,4);
  assert.ok(!part(ordinary,ids.pocketBacking));
  const turned=localDesign('A bomber with diagonal patch pockets');
  const removed=draftLocalPattern(localDesign('Remove both patch pockets',turned));
  assert.ok(!part(removed,ids.pocket)&&!part(removed,ids.pocketBacking));
  assert.deepEqual(exportBlockers(removed),[]);
  assert.throws(()=>localDesign('A bomber with unlined slanted patch pockets'),/turned backing/);
});
