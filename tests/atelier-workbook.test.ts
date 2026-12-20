import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localDesign} from '../src/atelier/localDesign';
import {draftLocalPattern} from '../src/local/construction';
import {constructionTimeline,copyId} from '../src/stitch/timeline';
import {actionDiagrams} from '../src/utils/guideDrawings';
import {markedEnds} from '../src/utils/guideMarkers';
import {paperManifest} from '../src/utils/patternExporter';
import {sewingWorkbook,yardage} from '../src/stitch/kitWorkbook';
import {notionList,stockRows} from '../src/stitch/stockPlan';
import {seamWalk} from '../src/local/sewingGuide';
import {unnamedDraft} from './fixtures/unnamedStudy';

test('shopping lengths are never rounded down, including at exact eighths of a yard',()=>{
  assert.equal(yardage(914.4),'1 yd');
  assert.equal(yardage(915),'1.125 yd');
  for(let n=50;n<25000;n+=50){
    const sold=parseFloat(yardage(n))*914.4;
    assert.ok(sold>=n-.001&&sold<n+114.301);
  }
});

test('registration symbols follow the two corresponding seam ends on reversed rails',()=>{
  const p=draftLocalPattern(localDesign('A tan canvas bomber jacket with corduroy collar silk lining and inside zipper pocket'));
  const {actions}=constructionTimeline(p);
  const a=actions.find(s=>s.join?.orientation==='opposite'&&markedEnds([s]))!;
  const marks=markedEnds([a])!;
  const {a:left,b:right}=seamWalk(p,a.join!)!;
  for(const [i,side] of [left,right].entries()){
    const ends=marks.get(copyId(a.copies[i]))!;
    for(const j of [0,1]){
      const point=side.at(j);
      assert.ok(Math.hypot(point.x-ends[j].x,point.y-ends[j].y)<.002);
    }
  }
  const [svg]=actionDiagrams([a],marks);
  assert.equal(svg.match(/<circle/g)?.length,2);
  assert.equal(svg.match(/<rect/g)?.length,2);
  assert.equal(markedEnds([a,a]),undefined);
  assert.equal(markedEnds([{...a,copies:[a.copies[0],a.copies[0]]}]),undefined);
  assert.equal(markedEnds([{...a,paths:a.paths.map(path=>[...path,path[0]])}]),undefined);
});

test('empty gutter sheets drop out of the A4 index without moving any piece',()=>{
  const p=draftLocalPattern(localDesign('A tan canvas bomber jacket with corduroy collar, silk lining and inside zip pocket'));
  const o={multiSize:false,showSeamAllowance:true};
  const prior=paperManifest(p,'a4',o,true),current=paperManifest(p,'a4',o);
  assert.deepEqual(prior.templates,current.templates);
  assert.equal(prior.registration,current.registration);
  assert.ok(prior.tiles.some(t=>t.code==='E9'));
  assert.ok(!current.tiles.some(t=>t.code==='E9'||t.neighbors.includes('E9')));
  for(const t of prior.tiles.filter(t=>t.interiorOf))
    assert.ok(current.tiles.some(n=>n.code===t.code));
});

test('workbook is passive, step-linked, illustrated and contains only shareable kit data',()=>{
  const p=unnamedDraft(32);
  const {actions}=constructionTimeline(p);
  const steps=p.techPack.assemblySteps;
  const sections=steps.map((step,i)=>{
    const selected=actions.filter(a=>a.lessonIndex===i);
    const ends=markedEnds(selected);
    return {actions:selected,art:actionDiagrams(selected,ends),hasEndpoints:!!ends};
  });
  p.title='My <script>draft</script>';
  p.finishedPreviewCaption='PRIVATE-PHOTO';
  steps[0].instruction+=' Fit a toile using entered measurements 1234 mm.';
  steps[1].instruction+=' <img src="file:///disk" onerror="injected">';
  const book=sewingWorkbook(p,'A7F9C-92A8B',[{title:'Guide',path:'guide.pdf',description:'Instructions'}],
    [{size:p.baseSize,rows:stockRows(p),notions:notionList(p)}],steps.map((_,i)=>i+2),{sections,start:[],finish:[]});
  assert.doesNotMatch(book,/<script|<img|https?:\/\/|PRIVATE-PHOTO|1234 mm|data:image/i);
  assert.match(book,/&lt;script&gt;draft/);
  assert.match(book,/type="checkbox"/);
  assert.match(book,/<svg/);
  assert.equal(book.match(/id="step-/g)?.length,steps.length);
  for(const [i] of steps.entries())assert.ok(book.includes('href="guide.pdf#page='+(i+2)+'"'));
  for(const {item,quantity} of notionList(p))assert.ok(book.includes(item)&&book.includes(quantity));
});
