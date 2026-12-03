import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import { svgPathProperties } from 'svg-path-properties';
import { bodyInputs, searchCorpus, type CorpusIndex } from '../worker/corpusSearch';
import { generateCorpusDraft } from '../worker/corpusDraft';
import { corpusEvidence, verifyCorpusDecision } from '../worker/corpusAssist';

const index:CorpusIndex=JSON.parse(readFileSync('public/_pattern-corpus/index.json','utf8'));
const lookup=(description:string,measurements='')=>searchCorpus(index,{description,measurements});
const draft=(description:string,measurements:string,scale?:number)=>{
  const offer=lookup(description,measurements).find(match=>match.draft);
  assert.ok(offer?.draft);
  return generateCorpusDraft(index,index.records.find(r=>r.id===offer.id)!,offer.draft,scale);
};

test('existing corpus preserves 1000 unique IDs and delivers vetted original SVGs',()=>{
  assert.equal(index.sourceSha256,'0f21f93a8992e2dc5a9c94bdbf29513eaac16218b3aa359a33b5818e1f842c5a');
  assert.equal(index.records.length,1000);
  assert.equal(new Set(index.records.map(r=>r.id)).size,1000);
  assert.equal(index.records.filter(r=>r.pdf).length,362);
  assert.equal(index.records.filter(r=>r.svg).length,637);
  assert.ok(!index.records.find(r=>r.id==='PE275')!.svg);
  assert.ok(!JSON.stringify(index).includes('drive.google.com'));
  const [part,offset,length]=index.records.find(r=>r.id==='PE263')!.svg!;
  const original=gunzipSync(readFileSync('public/_pattern-corpus/svg-'+part+'.bin').subarray(offset,offset+length)).toString();
  assert.match(original,/<svg\b[\s\S]+width="[\d.]+mm"/);
});

test('corpus rankings preserve the prototype search targets and abstain on unsupported text',()=>{
  const cases=[
    ['I want a sleeveless knit top for a 42 inch chest',/^FreeSewing — Aaron/],
    ['A stuffed animal with a rounded shell and soft flippers',/Turtle Plush/],
    ['A small handbag with a zipper and carry straps',/Hortensia/],
    ['A full circle skirt with a waistband, waist 77 cm',/Sandy/],
    ['An everyday modular backpack with shoulder straps and lining',/Backpack/],
    ['A protective neoprene sleeve for a laptop',/Neoprene Laptop Sleeve/],
    ['A short-sleeve jersey T-shirt for a 42 inch chest',/Teagan/],
    ['A round octopus plush with tapered arms',/Octoplushy/],
    ['A reversible kitchen apron with pockets',/Apron/i],
  ] as const;
  for (const [query,title] of cases) assert.ok(lookup(query).slice(0,3).some(r=>title.test(r.title)),query);
  assert.deepEqual(lookup('A waterproof rocket parachute for reentry'),[]);
  assert.equal(lookup('A handbag with a zipper and a hood').some(m=>m.draft),false);
  assert.equal(lookup('12 inches tall stuffed octopus').some(m=>m.draft),false);
  assert.deepEqual(bodyInputs({description:'a 42 inch chest T-shirt',measurements:'hips=110 cm'}),{chest:1066.8,hips:1100});
  assert.throws(()=>bodyInputs({description:'chest 90 cm',measurements:'chest=100 cm'}),/conflict/);
  assert.throws(()=>bodyInputs({description:'a tee',measurements:'chest=42'}),/cm/);
});

test('all five author presets produce measurable SVGs and only available metric scores',()=>{
  const cases=[
    ['A short-sleeve jersey T-shirt','chest=42 in',undefined,3],
    ['A full circle skirt','waist=30 in',undefined,2],
    ['I want a sleeveless knit top for a 42 inch chest','',undefined,4],
    ['A handbag with a zipper','',60,6],
    ['A stuffed octopus','',115,2],
  ] as const;
  for (const [description,measurements,scale,count] of cases) {
    const generated=draft(description,measurements,scale);
    assert.equal(generated.pieceCount,count);
    assert.ok(generated.comparison.similarity!>80);
    assert.ok(generated.comparison.outlinePairs>0);
    assert.equal(generated.comparison.scores.tagged_seams,null);
    const root=new DOMParser().parseFromString(generated.svg,'image/svg+xml').documentElement!;
    const [,,w,h]=root.getAttribute('viewBox')!.split(' ').map(Number);
    assert.equal(root.getAttribute('width'),w+'mm');
    assert.equal(root.getAttribute('height'),h+'mm');
    const calibration=Array.from(root.getElementsByTagName('g')).find(g=>g.getAttribute('id')==='pe-print-scale')!;
    assert.equal(calibration.getElementsByTagName('rect')[0].getAttribute('width'),'50');
    assert.equal(calibration.getElementsByTagName('rect')[0].getAttribute('height'),'50');
    assert.equal(new svgPathProperties(calibration.getElementsByTagName('path')[0].getAttribute('d')!).getParts()[0].length,100);
  }
});

test('independent octopus scale changes outline lengths and retains the allowance repair',()=>{
  const octo=(n:number)=>draft('A stuffed octopus','',n);
  const original=octo(100),scaled=octo(115);
  assert.ok(original.adjustments.some(note=>note.includes('crossed')));
  const base=(svg:string)=>{
    const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
    const head=Array.from(doc.getElementsByTagName('g')).find(g=>g.getAttribute('id')?.endsWith('-part-octoplushy.headSection1'))!;
    const p=Array.from(head.getElementsByTagName('path')).find(p=>p.getAttribute('class')==='fabric')!;
    return new svgPathProperties(p.getAttribute('d')!).getTotalLength();
  };
  assert.ok(base(scaled.svg)>1.12*base(original.svg));
  assert.notEqual(scaled.comparison.similarity,original.comparison.similarity);
});

test('provider context is bounded and rejects unsupported citations and plans',()=>{
  const query='A handbag with zipper';
  const packet=corpusEvidence('anthropic',query,lookup(query));
  assert.ok(JSON.stringify(packet).length<10_500);
  assert.equal(packet.records[0].id,'PE263');
  const real=packet.facts.filter(f=>f.recordId==='PE263' && (f.kind==='relevance'||f.kind==='pieces')).map(f=>f.id);
  const valid=verifyCorpusDecision(packet,{status:'match',referenceId:'PE263',citations:real},'test');
  assert.equal(valid.status,'match');
  assert.match(valid.statements.join(' '),/6 printed templates/);
  assert.equal(verifyCorpusDecision(packet,{status:'match',referenceId:'PE000',citations:real},'test').status,'low_confidence');
  assert.equal(verifyCorpusDecision(packet,{status:'adaptation',referenceId:'PE263',citations:real},'test').status,'low_confidence');
});
