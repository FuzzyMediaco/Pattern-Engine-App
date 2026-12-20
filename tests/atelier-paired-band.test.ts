import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {localDesign} from '../src/atelier/localDesign';
import {construct,conceptOf} from '../src/atelier/construct';
import {adjustWearable} from '../src/atelier/wearables';
import {assertRevision} from '../src/atelier/revisionChecks';
import {correctedChange,missingConstruction} from '../src/atelier/evidence';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {checkConstruction} from '../src/local/constructionGraph';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {exportBlockers} from '../src/utils/exportReadiness';
import {skirtSpans} from '../src/stitch/sizing';
import {studies} from '../src/stitch/spatial';
import {spatialModel} from '../src/stitch/spatialModel';
import {tabKinematics} from '../src/stitch/tabStudy';
import {placeRing} from '../src/engineering/placement';
import {blankPanel,machineryDraft} from './fixtures/machinery';
Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const prompt='Maxi skirt, waist 78 cm, hips 102 cm, waist-to-hem 990 mm';
const original=localDesign(prompt,undefined,'mm');
const basic=localDesign(prompt+', adjustable waistband, 80 mm total travel, 20 mm pitch',undefined,'mm');

test('Changing a host from a fixed band to adjustable tabs retains the base fit and releases real fabric',()=>{
 const bare=draftLocalPattern(original);
 const concept=conceptOf(original)!;
 const operation=construct({...concept,operations:[{op:'side-tabs',mm:null},{op:'travel',mm:80},{op:'pitch',mm:20}]},
   {prior:original,request:'Add side tabs',source:'prompt',units:'mm',locks:{height:990}});
 const adjusted=draftLocalPattern(operation.spec);
 const waist=(p:typeof bare)=>checkConstruction(p).checks.find(c=>c.name==='Finished waist')!.actual;
 assert.equal(waist(adjusted),800);
 assert.equal(waist(bare),800);
 assert.equal(skirtSpans(adjusted).waist,880);
 assert.equal(skirtSpans(adjusted).hip,1070);
 assert.equal(adjusted.draftSpec!.scaleMm.height,990);
 assertRevision(bare,adjusted,'add side tabs');
 assert.equal(missingConstruction(adjusted.draftSpec!,'add side tabs'),undefined);
 assert.ok(missingConstruction(original,'add side tabs'));
 assert.deepEqual(exportBlockers(adjusted),[]);
 const p=readProjectJson(JSON.stringify(adjusted));
 assert.deepEqual(exportBlockers(p),[]);
 assert.equal(p.techPack.notions.filter(n=>n.item==='Button').length,2);
 assert.equal(p.pieces.filter(q=>q.pieceKey.startsWith('rail-')).reduce((n,p)=>p.cutQty+n,0),6);
 const svg=buildStandaloneSvg(p,{showSeamAllowance:true,multiSize:false});
 assert.match(svg,/Adjustment tab 1/);
 assert.notEqual(bare.pieces[0].pathD,p.pieces[0].pathD);
 const more=draftLocalPattern(localDesign('Increase travel by 40 mm',p.draftSpec,'mm'));
 assertRevision(p,more,'Increase travel by 40 mm');
 assert.equal(skirtSpans(more).waist,920);
 assert.equal(waist(more),800);
 assert.match(String(correctedChange(p.draftSpec,more.draftSpec,'mm')),/120 mm/);
 assert.equal(more.draftSpec!.scaleMm.height,990);
 const removed=draftLocalPattern(localDesign('Remove the side tabs',more.draftSpec,'mm'));
 assert.equal(skirtSpans(removed).waist,800);
 assert.equal(removed.pieces.length,bare.pieces.length);
});

test('The same indexed adjustment study comes from registered marks on a block and arbitrary panels',()=>{
 const band=draftLocalPattern(basic);
 for(const p of [band,...(['button','snap'] as const).map(fastener=>machineryDraft([
   {kind:'tab',widthMm:26,travelMm:40,hardwareMm:12,overlapMm:40,fastener,pitchMm:20}],blankPanel))]){
   const study=studies(p).find(s=>s.kind==='indexed')!;
   assert.equal(study.max,2);
   const t=study.tab!;
   const model=spatialModel(p.draftSpec!,study);
   for(const i of [0,.25,1,1.6,2,0]){
     const k=tabKinematics(t,i);
     model.pose(i/2);
     assert.ok(Math.abs(Math.hypot(k.dx,k.z)-k.leaf)<.0001);
     assert.equal(model.groups[2].position.x,k.x);
     assert.equal(k.active,Number.isInteger(i));
     if(k.active)assert.equal(k.x,t.slots[i]);
   }
   model.dispose();
 }
 const ring=placeRing(band)!;
 assert.equal(ring.surfaces.length,band.pieces.reduce((n,p)=>n+p.cutQty,0));
 for(const s of ring.surfaces.filter(s=>s.piece.startsWith('rail-'))){
   assert.equal(s.seams.length,1);
   assert.ok(s.bandStations?.every(t=>t>0&&t<ring.width));
   assert.ok(s.particles.every(k=>Number.isFinite(ring.draped[k*3])));
 }
});

test('Fold depth, hardware pitch, anchor registration, notion count and sewing order are binding',()=>{
 assert.throws(()=>draftLocalPattern(adjustWearable(basic,{bandDepthMm:26},'#654321')),/band depth/);
 assert.throws(()=>adjustWearable(basic,{bandPitchMm:15},'#654321'),/whole intervals/);
 const p=draftLocalPattern(basic);
 assert.deepEqual(exportBlockers(p),[]);
 for(const tamper of [
   (p:ReturnType<typeof draftLocalPattern>)=>p.techPack.notions.shift(),
   (p:ReturnType<typeof draftLocalPattern>)=>p.constructionGraph!.sizes[0].joins.shift(),
   (p:ReturnType<typeof draftLocalPattern>)=>p.techPack.assemblySteps.find(s=>s.title==='Set adjuster 2')!.instruction='Skip both anchors.',
   (p:ReturnType<typeof draftLocalPattern>)=>p.constructionGraph!.sizes[0].joins.splice(p.constructionGraph!.sizes[0].joins.findIndex(j=>j.id==='Tab 2 box'),1)
 ]){
  const copy=structuredClone(p);tamper(copy);
  assert.ok(exportBlockers(copy).length);
 }
});
