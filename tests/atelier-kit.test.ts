import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { draftLocalPattern } from '../src/local/construction';
import { localDesign } from '../src/atelier/localDesign';
import { planCuttingLayout, transformPoint } from '../src/local/materialLayout';
import { alternateStock, purchaseCheck, readKitSettings, saveKitSettings } from '../src/stitch/shopping';
import { buildIntakeSpec } from '../src/local/intake';
import { fittedSkirt } from '../src/local/developable/fit';
import { issueCode, lessonIssue } from '../src/stitch/issue';
import { buildPatternPdf, buildStandaloneSvg, buildTechPackPdf, paperManifest, pieceDrawing, planReprint } from '../src/utils/patternExporter';
import { constructionTimeline } from '../src/stitch/timeline';
import { actionDiagrams } from '../src/utils/guideDrawings';
import { buildRecord, projectProblems } from '../src/engineering/project';
import { readProjectJson } from '../src/local/libraryFormat';
import { libraryCopy, libraryTitle } from '../src/local/library';
import { buildIssueKit, serializeKitPdf } from '../src/stitch/kit';
import { buildPracticePdf } from '../src/stitch/practice';
import { impact, reportPocket, updatePhysical } from '../src/stitch/progress';
import { windowIds } from '../src/stitch/jacketWindow';
import { exportBlockers } from '../src/utils/exportReadiness';

const store = new Map<string, string>();
Object.assign(globalThis, {DOMParser, XMLSerializer, document:{implementation:new DOMImplementation()}});
Object.defineProperty(globalThis, 'localStorage', { value:{
  getItem:(k:string)=>store.get(k)??null, setItem:(k:string,v:string)=>store.set(k,v),
}});
const jacket = () => draftLocalPattern(localDesign('A tan canvas bomber jacket with corduroy collar, silk lining and inside zip pocket'));
const options = {multiSize:false,showSeamAllowance:true};

test('guide links distinguish missing and malformed issue codes from ordinary navigation',()=>{
  assert.equal(lessonIssue('#sew=0P6M7-A1234'),'0P6M7-A1234');
  for(const hash of ['','#help','#sewing'])assert.equal(lessonIssue(hash),undefined);
  for(const hash of ['#sew','#sew=','#sew=abcde-12345','#sew=AAAAA-99999&x=1','#sew=12345'])
    assert.equal(lessonIssue(hash),null);
});

test('duplicate private imports have separate library IDs while preserving the reviewed paper issue',()=>{
  const p=draftLocalPattern(localDesign('A zip pouch'));
  p.atelier={version:1,project:crypto.randomUUID(),source:'device',turns:[],locks:{},
    observations:[],assumptions:[],repairs:[]};
  p.atelier.record=buildRecord(p,p.atelier,crypto.randomUUID(),'Example','issued','sewn',[]);
  const first=readProjectJson(JSON.stringify(libraryCopy(p)));
  const second=libraryCopy(first);
  assert.equal(new Set([p.id,first.id,second.id]).size,3);
  assert.equal(libraryTitle(p),p.title);
  for(const copy of [first,second]){
    assert.equal(libraryTitle(copy),p.title+' (copy)');
    assert.equal(copy.title,p.title);
    assert.equal(issueCode(copy),p.atelier.record.issue);
    assert.deepEqual(projectProblems(copy),[]);
    assert.equal(buildStandaloneSvg(copy,options),buildStandaloneSvg(p,options));
  }
});

test('reimporting a private revision reproduces the same practice PDF bytes across time zones',async()=>{
  const p=draftLocalPattern(localDesign('A zip pouch'));
  p.createdAt='2026-05-08T18:09:17-06:00';
  const restored=readProjectJson(JSON.stringify(p));
  const zone=process.env.TZ;
  try{
    process.env.TZ='America/Denver';
    const a=await serializeKitPdf(buildPracticePdf(p,'letter'),p,issueCode(p)+'-practice-letter');
    process.env.TZ='Asia/Kathmandu';
    const b=await serializeKitPdf(buildPracticePdf(restored,'letter'),restored,issueCode(restored)+'-practice-letter');
    assert.equal(Buffer.compare(a,b),0);
    assert.ok(Buffer.from(a).includes("/CreationDate (D:20260509000917+00'00')"));
  }finally{
    if(zone===undefined)delete process.env.TZ;
    else process.env.TZ=zone;
  }
});

test('quote covers every physical copy, oriented repeats and the actual practice materials',()=>{
  const p=jacket(), units=p.pieces.reduce((n,v)=>n+v.cutQty,0);
  const rows=purchaseCheck(p,{},5,{across:90,along:110});
  assert.equal(rows.reduce((n,r)=>n+r.placements.length,0),units);
  const lining=rows.find(r=>r.zone==='Lining')!;
  const sample=lining.practice[0];
  assert.equal(sample.width,190); // 170 mm zipper plus 10 mm clearance each end.
  assert.equal(sample.height,59.525);
  assert.equal(rows.find(r=>r.zone==='Organza')!.practice[0].width,170.05);
  for(const row of rows){
    assert.ok(row.ok,row.problem);
    assert.ok(row.length*.95 >= row.lengthMm+row.practiceMm);
    assert.ok(row.cutAreaMm2>0 && row.scrapAreaMm2>=0);
    for(const {bounds,transform,piece} of row.placements){
      assert.equal(bounds.top%110,0);assert.equal(bounds.left%90,0);
      assert.ok(bounds.right<=row.width && bounds.bottom<=row.lengthMm);
      const a=transformPoint(piece.grainlineStart,transform),b=transformPoint(piece.grainlineEnd,transform);
      assert.ok(Math.abs(a.x-b.x)<.001 && a.y<b.y);
    }
  }
  assert.equal(planCuttingLayout(p.pieces).length,rows.length);
});

test('roll mismatch blocks the actual output until the roll or layout changes',async()=>{
  const p=jacket();
  const narrow={widths:{Main:100},shrink:3};
  const row=purchaseCheck(p,narrow.widths,narrow.shrink).find(r=>r.zone==='Main')!;
  assert.ok(!row.ok && !row.length);
  assert.throws(()=>buildStandaloneSvg(p,{...options,stock:narrow}), /width|roll/);
  assert.throws(()=>buildPracticePdf(p,'a4',narrow), /width|roll/);
  await assert.rejects(buildTechPackPdf(p,true,narrow),/width|roll/);
  await assert.rejects(buildPatternPdf(p,'a0',{...options,stock:narrow}),/width|roll/);
  assert.throws(()=>planReprint(p,p,'letter',{...options,stock:narrow}),/width|roll/);
  await assert.rejects(buildIssueKit(p,'letter',{...options,stock:narrow}),/width|roll/);
  const wide=purchaseCheck(p,{Main:1500},3).find(r=>r.zone==='Main')!;
  assert.ok(wide.ok && wide.length>0 && wide.scrapAreaMm2>0);
});

test('off-origin folds keep their reflection axis and a single right-hand template flips on cloth',()=>{
  const source=jacket().pieces[0];
  const piece={...source,cutQty:1,mirror:false,cutOnFold:true,
    grainlineStart:{x:20,y:5},grainlineEnd:{x:20,y:35},
    foldEdgeStart:{x:55,y:0},foldEdgeEnd:{x:55,y:40},
    seamAllowanceVerticesMm:[{x:5,y:0},{x:55,y:0},{x:55,y:40},{x:5,y:40}]};
  const folded=planCuttingLayout([piece],100)[0].placements[0];
  assert.equal(folded.bounds.right,100);
  assert.deepEqual(transformPoint(piece.foldEdgeEnd,folded.unfolded!),transformPoint(piece.foldEdgeEnd,folded.transform));
  assert.equal(transformPoint(piece.seamAllowanceVerticesMm[0],folded.unfolded!).x,100);
  const flipped=planCuttingLayout([{...piece,cutOnFold:false,flipForLayout:true}],50)[0].placements[0];
  assert.equal(transformPoint(piece.seamAllowanceVerticesMm[0],flipped.transform).x,50);
  assert.equal(transformPoint(piece.seamAllowanceVerticesMm[1],flipped.transform).x,0);
});

test('zero-allowance supports print one contour even if curve rounding and closing commands differ',()=>{
  const points=[{x:0,y:0},{x:110,y:6.5790507},{x:55,y:255},{x:0,y:200}];
  const p={...jacket().pieces[0],verticesMm:points,constructionMarks:[],
    seamAllowanceVerticesMm:[...points.slice(1),points[0]].map(q=>({...q,y:+q.y.toFixed(4)})),
    pathD:'M 0 0 L 110 6.5790507 L 55 255 L 0 200 L 0 0 Z',
    seamAllowancePathD:'M 110 6.5791 L 55 255 L 0 200 L 0 0 Z'};
  const svg=pieceDrawing(p,options);
  assert.ok(svg.includes(p.seamAllowancePathD));
  assert.ok(!svg.includes(p.pathD));
  assert.match(svg,/no extra allowance/);
  p.seamAllowanceVerticesMm[0].y+=.01;
  assert.ok(pieceDrawing(p,options).includes(p.pathD));
});

test('fabric and paper settings survive mode changes only for this account and project',()=>{
  const pattern=jacket(),owner=crypto.randomUUID(),other=crypto.randomUUID();
  const key='pe:material:v1:'+JSON.stringify([owner,pattern.id]);
  store.set(key,JSON.stringify({Main:1425}));
  const settings=readKitSettings(pattern,owner);
  assert.equal(settings.stock.widths.Main,1425);
  settings.stock={widths:{Main:765},shrink:6,repeat:{across:75,along:80}};
  settings.paper='a0';
  saveKitSettings(pattern,owner,settings);
  assert.deepEqual(readKitSettings(pattern,owner),settings);
  for(const account of [other,null,undefined])assert.deepEqual(readKitSettings(pattern,account).stock.widths,{});
  assert.deepEqual(readKitSettings({...pattern,id:crypto.randomUUID()},owner).stock.widths,{});
});

test('each nested size has its own cut, transfer marks, binding, measured roll and symmetric registration map',()=>{
  const fit={bodyWaist:760,bodyHip:980,waistEase:20,hipEase:50,length:620,hipDrop:190,zipper:200,confirmed:true};
  const p=draftLocalPattern({...buildIntakeSpec('components','component design','mm'),
    gradingStyle:'multi-size',componentDesign:fittedSkirt(fit),
    componentSizes:[{label:'Larger',design:fittedSkirt({...fit,bodyWaist:850,bodyHip:1080})}]});
  assert.deepEqual(exportBlockers(p),[]);
  const larger=alternateStock(p)[0];
  assert.equal(larger.size,'Larger');
  assert.equal(larger.rows[0].placements.length,4);
  assert.notEqual(larger.notions.find(n=>n.item==='Bias binding')!.quantity,
    p.techPack.notions.find(n=>n.item==='Bias binding')!.quantity);
  const stock={widths:{Main:290},shrink:0};
  const nested={...options,multiSize:true};
  assert.doesNotThrow(()=>buildStandaloneSvg(p,{...options,stock}));
  assert.throws(()=>buildStandaloneSvg(p,{...nested,stock}),/Larger/);
  const svg=buildStandaloneSvg(p,nested);
  for(const piece of p.pieces)for(const g of piece.gradedContours){
    assert.ok(svg.includes(g.cutPathD!));
    assert.ok(svg.includes(g.marksPathD!));
  }
  const {tiles}=paperManifest(p,'letter',nested);
  assert.ok(tiles.some(t=>t.interiorOf));
  for(const t of tiles)for(const n of t.neighbors)
    assert.ok(tiles.find(other=>other.code===n)?.neighbors.includes(t.code));
});

test('all five clipping paths stay visible on both layers of the measured pocket',()=>{
  const p=jacket();
  const actions=constructionTimeline(p).actions.filter(a=>a.kind==='clip');
  const [art]=actionDiagrams(actions);
  assert.ok(art.includes('Lining') && art.includes('Pocketing'));
  assert.equal(art.match(/stroke-dasharray="3 2"/g)?.length,10);
  p.techPack.notions.find(n=>n.item==='Lightweight fusible stay tape')!.quantity='10 mm';
  assert.match(exportBlockers(p).join(' '),/stay tape/);
});

test('private revisions compare paper instructions and bindings without expiring older records',()=>{
  const p=jacket();
  p.atelier={version:1,project:crypto.randomUUID(),source:'device',turns:[],locks:{},
    observations:[],assumptions:[],repairs:[]};
  p.atelier.record=buildRecord(p,p.atelier,crypto.randomUUID(),'Example','issued','sewn',[]);
  const original=readProjectJson(JSON.stringify(p));
  assert.deepEqual(projectProblems(original),[]);
  const inherited=structuredClone(original);
  delete inherited.atelier!.record!.paper;
  assert.deepEqual(projectProblems(inherited),[]);
  for(const change of [
    (q:typeof p)=>{q.techPack.fabricSummary='Unrelated fabric';},
    (q:typeof p)=>{q.techPack.assemblySteps[0].binding={techniques:['cut first'],finishes:[],openings:[]};},
    (q:typeof p)=>{q.techPack.assemblySteps[0].piecesUsed=['Another part'];},
  ]){
    const changed=structuredClone(original);
    change(changed);
    assert.ok(projectProblems(changed).length);
    assert.throws(()=>buildStandaloneSvg(changed,options),/Printing is on hold/);
  }
});

test('the same cut must not silently change its hardware or opening walk',()=>{
  const p=draftLocalPattern(localDesign('A zip pouch'));
  assert.deepEqual(exportBlockers(p),[]);
  const old=issueCode(p);
  const changed=structuredClone(p);
  changed.constructionGraph!.sizes[0].openings[0].minimumMm+=10;
  assert.notEqual(issueCode(changed),old);
  const stale=structuredClone(p);stale.techPack.notions.find(n=>n.item==='Zipper')!.quantity='1, 110 mm between end seams';
  assert.match(exportBlockers(stale).join(' '),/zipper/i);
  assert.throws(()=>buildStandaloneSvg(stale,options), /zipper/i);
  assert.throws(()=>planReprint(p,stale,'letter',options), /zipper/i);
});

test('protect an opened slit across generic stage changes and distinguish affected copies',()=>{
  const before=jacket();
  const w=crypto.randomUUID();
  const after=draftLocalPattern(localDesign('Make the inside zipper window half an inch shorter',before.draftSpec));
  after.id=before.id;
  assert.ok(reportPocket(before,w,'slit'));
  assert.ok(updatePhysical(before,windowIds.lining,1,'sewn',w));
  assert.equal(updatePhysical(before,windowIds.lining,0,'marked',w),false);
  assert.equal(updatePhysical(after,windowIds.lining,0,'cut',w),false);
  const [left,right]=impact(after,w);
  assert.equal(left.disposition,'replace');
  assert.match(left.advice,/146\.05 → 133\.35/);
  assert.equal(right.disposition,'keep');
  assert.equal(impact(before,w)[0].opening,'slit');
  assert.equal(impact(before,w)[0].disposition,'keep');
});

test('a single stale 146.05 mm transfer blocks the 133.35 mm issue despite prior validation',async()=>{
  const before=jacket();
  const after=draftLocalPattern(localDesign('Make the inside zipper window half an inch shorter',before.draftSpec));
  const bag=(p:typeof after)=>p.pieces.find(piece=>piece.pieceKey===windowIds.bag)!;
  const marks=bag(before).constructionMarks!;
  const width=(p:typeof after)=>{
    const xs=bag(p).constructionMarks!.find(mark=>mark.label==='Sew box' && mark.points.length===5)!.points.map(q=>q.x);
    return Math.max(...xs)-Math.min(...xs);
  };
  assert.ok(Math.abs(width(before)-146.05)<.001 && Math.abs(width(after)-133.35)<.001);
  bag(after).constructionMarks=structuredClone(marks);
  assert.equal(after.validation.passed,true);
  assert.match(exportBlockers(after).join(' '),/box/);
  assert.throws(()=>buildStandaloneSvg(after,options),/Printing is on hold/);
  assert.throws(()=>buildPracticePdf(after,'letter'),/Printing is on hold/);
  await assert.rejects(buildTechPackPdf(after,true),/Printing is on hold/);
  await assert.rejects(buildIssueKit(after,'a4',options),/Printing is on hold/);
  for(const format of ['letter','a4','a0'] as const)
    await assert.rejects(buildPatternPdf(after,format,options),/Printing is on hold/);
});
