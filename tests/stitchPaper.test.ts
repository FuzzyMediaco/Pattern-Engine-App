import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { inflateSync } from 'node:zlib';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { localDesign } from '../src/atelier/localDesign';
import { draftLocalPattern } from '../src/local/construction';
import { readProjectJson } from '../src/local/libraryFormat';
import { issueCode } from '../src/stitch/issue';
import { buildIssueKit } from '../src/stitch/kit';
import { buildPracticePdf } from '../src/stitch/practice';
import { buildStandaloneSvg, exportReprintPdf, planReprint } from '../src/utils/patternExporter';
import type { UniversalPatternBundle } from '../src/types/pattern';

Object.assign(globalThis, { DOMParser, XMLSerializer, document: { implementation: new DOMImplementation() } });
const options = { multiSize:false, showSeamAllowance:true };
const make = (brief:string, previous?:UniversalPatternBundle) => draftLocalPattern(localDesign(brief, previous?.draftSpec));
const jacket = () => make('A tan bomber jacket with a corduroy collar, green silk lining and an inside zipper pocket');
const shrink = (old:UniversalPatternBundle) => make('Make the inside pocket opening half an inch shorter', old);

// Read vector commands from the serialized PDF streams in physical points.
// A changed caption on a stale exercise must fail.
function pagesFor(pattern:UniversalPatternBundle,format:'letter'|'a4'='letter') {
  const file = Buffer.from(buildPracticePdf(pattern,format).output('arraybuffer')).toString('latin1');
  const pages = [...file.matchAll(/\bstream\n([\s\S]*?)\nendstream/g)].map(m =>
    inflateSync(Buffer.from(m[1],'latin1')).toString('latin1'));
  assert.ok(pages.length);
  for (const page of pages) {
    assert.ok(page.includes('Issue '+issueCode(pattern)));
    assert.match(page,/\s72\.?0* -72\.?0* re\nS/); // Physical one inch square
  }
  return pages;
}
function widthOfWindow(page:string){
  const box = page.match(/([-\d.]+) ([-\d.]+) m\n([-\d.]+) ([-\d.]+) l\n([-\d.]+) ([-\d.]+) l\n([-\d.]+) ([-\d.]+) l\n([-\d.]+) ([-\d.]+) l\nS/);
  assert.ok(box);
  const [x,y,x2,y2,x3,y3,x4,y4,x5,y5]=box.slice(1).map(Number);
  assert.deepEqual([x,y,x2,y3,x5,y5],[x4,y2,x3,y4,x,y]);
  assert.ok(Math.abs(y-y3-27)<.001);
  return (x2-x)*25.4/72;
}

test('practice PDF changes in physical units on both paper sizes, matching the actual SVG transfer marks',()=>{
  const before=jacket(), after=shrink(before);
  for(const [pattern,width] of [[before,146.05],[after,133.35]] as const){
    for(const format of ['letter','a4'] as const){
      const pages=pagesFor(pattern,format);
      for(const pg of pages)assert.ok(Math.abs(widthOfWindow(pg)-width)<.001);
      if(pages.length>1)assert.ok(pages.every(p=>p.includes('Overlap by 10 mm')));
    }
    const svg=buildStandaloneSvg(pattern,options);
    assert.ok(svg.includes('data-issue="'+issueCode(pattern)+'"'));
    const paths=[...svg.matchAll(/<title>Sew box<\/title><path d="M ([-\d.]+) [-\d.]+ L ([-\d.]+).*?\/>/g)];
    assert.equal(paths.length,2);
    for(const path of paths){
      assert.ok(Math.abs(Number(path[2])-Number(path[1])-width)<.001);
      assert.ok(!path[0].includes('dasharray'));
    }
    assert.ok(svg.includes('Clip after sewing'));
    assert.ok(svg.includes('Sew box '+width+' × 9.525 mm'));
  }
});

test('sheet replacement respects registration, unchanged settings, project boundaries and stale edits',async()=>{
  const before=jacket(), after=shrink(before);
  assert.notEqual(issueCode(after),issueCode(before));
  const restored=readProjectJson(JSON.stringify(after));
  assert.equal(issueCode(restored),issueCode(after));
  const plan=planReprint(before,restored,'letter',options);
  assert.equal(plan.mode,'some');
  assert.ok(plan.codes.length>0 && plan.codes.length<plan.total);
  assert.equal(new Set(plan.codes).size,plan.codes.length);
  assert.equal(planReprint(before,after,'a0',options).mode,'all');
  assert.equal(planReprint(after,restored,'letter',options).mode,'none');
  assert.equal(planReprint(make('Orange octopus plush'),after,'letter',options).mode,'all');
  const mark = restored.pieces.find(p=>p.pieceKey==='bomber-window-bag')!.constructionMarks!
    .find(m=>m.label==='Sew box' && m.points.length===5)!;
  mark.points[1].x+=12.7;
  assert.throws(()=>buildPracticePdf(restored),/Printing is on hold/);
  assert.throws(()=>buildStandaloneSvg(restored,options),/Printing is on hold/);
  await assert.rejects(exportReprintPdf(before,restored,'letter',options),/Printing is on hold/);
  await assert.rejects(buildIssueKit(restored,'a4',options),/Printing is on hold/);
});

test('portable issue labels survive the schema and every mechanism makes a calibrated exercise',()=>{
  for(const [brief,expect] of [
    ['Maternity trousers with an adjustable waist', ['Thread the adjustable band']],
    ['Flowy pants with adjustable side tabs and no elastic', ['Fit a button through the tab']],
    ['A wired backpack with an insulated bottle pocket, a wipes pocket and a cable channel', ['Pass the plug through','Bind a loaded rim','Turn the wipe opening']],
    ['Orange octopus plush', ['Match two stitch lines']],
  ] as const){
    const p=make(brief);
    const loaded=readProjectJson(JSON.stringify(p));
    assert.equal(issueCode(p),issueCode(loaded));
    const stream=pagesFor(loaded);
    assert.equal(stream.length,expect.length);
    for(const [ix,heading] of expect.entries())assert.ok(stream[ix].includes(heading),heading);
    if(p.draftSpec?.stitch?.route){
      const svg=buildStandaloneSvg(loaded,options);
      for(const name of ['Wipe window','Exit rectangle 1','Stabilized exit']){
        const marks=[...svg.matchAll(new RegExp('<title>'+name+'</title><path[^>]*>','g'))];
        assert.ok(marks.length>=2,name);
        assert.ok(marks.every(m=>!m[0].includes('dasharray')));
      }
      assert.equal(svg.split('Dash · clip after sewing').length-1,2);
      assert.match(svg,/<title>Cut only after sewing box<\/title><path [^>]*stroke-dasharray="0.85 0.75"/);
    }
  }
});
