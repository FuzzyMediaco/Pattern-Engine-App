import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';
import { PDFDocument } from 'pdf-lib';
import { cisMaleAdult38, cisFemaleAdult38, cisMaleAdult48 } from '@freesewing/models';
import { DESIGNS, BY_ID, optionsFor } from '../studio/catalog.mjs';
import { draft, validate, InputError } from '../studio/draft.mjs';
import { tilePlan, makePDF, PT } from '../studio/pdf.mjs';
import worker, { portableHTML } from '../studio/cloudflare-worker.mjs';

const glove={hand:200,palmLength:100,indexLength:75,middleLength:82,ringLength:76,littleLength:58,thumbLength:62,fingerCirc:65,wrist:175};
const req=id=>({design:id,title:'Functional export test',measurements:{...cisMaleAdult38,...glove,garmentLength:1100},options:{}});

test('all exposed construction types draft real finite geometry',()=>{
 for(const d of DESIGNS){
  const r=draft({...req(d.id),custom:[{name:'Custom panel',shape:'rectangle',width:300,height:400,count:2}]});
  assert.ok(r.pieces.length,d.id);assert.ok(r.pieces.every(p=>p.width>0&&p.height>0&&p.svg.includes('<path')),d.id);
  assert.ok(!/\b(?:NaN|Infinity|undefined)\b/.test(r.svg),d.id);
 }
});
test('advanced garment drafts support distinct measured bodies, not a fixed PDF',()=>{
 for(const id of ['jaeger','simon','hugo','paco','teagan']){
  const outputs=[cisMaleAdult38,cisFemaleAdult38,cisMaleAdult48].map(measurements=>draft({design:id,measurements}));
  assert.notEqual(outputs[0].svg,outputs[1].svg,id);assert.notEqual(outputs[0].svg,outputs[2].svg,id);
 }
});
test('no missing measurements are silently filled from a size chart',()=>{
 for(const id of ['kimono','jaeger','hugo','glove'])assert.throws(()=>draft({design:id}),e=>e instanceof InputError&&e.fields.length>0);
});
test('stretch gloves use a narrow seam and usable finger-gap construction',()=>{
 const r=draft(req('glove'));assert.equal(r.request.sa,3);assert.equal(r.pieces.length,1);
 assert.throws(()=>draft({...req('glove'),sa:10}),/3–5 mm/);
 assert.match(r.pieces[0].note,/finger valleys/);
});
test('invalid, non-finite and contradictory measurements are field errors',()=>{
 for(const value of [NaN,Infinity,-100,'100',true])assert.throws(()=>validate({...req('kimono'),measurements:{...req('kimono').measurements,chest:value}}),InputError);
 assert.throws(()=>draft({...req('paco'),measurements:{...cisMaleAdult38,crossSeamFront:2000}}),/must be smaller/);
 assert.throws(()=>draft({...req('tote'),sa:0}),/between 3 and 30/);
 assert.throws(()=>draft({...req('kimono'),options:{sleeveDepth:500},measurements:{...cisMaleAdult38,garmentLength:400}}),/exceed sleeve depth/);
});
test('percentage options preserve actual engine defaults and accept bounded changes',()=>{
 const c=optionsFor(BY_ID.jaeger).find(o=>o.key==='chestEase');assert.equal(c.value,8);assert.equal(c.unit,'%');
 const a=draft(req('jaeger')),b=draft({...req('jaeger'),options:{chestEase:16}});assert.notEqual(a.svg,b.svg);
 assert.throws(()=>draft({...req('jaeger'),options:{chestEase:200}}),/Chest Ease/);
});
test('resolved jacket cut counts replace stale inherited block annotations',()=>{
 const r=draft(req('jaeger'));const front=r.pieces.find(p=>p.name==='Front');
 assert.match(front.svg,/Cut 2 mirrored from fabric/);assert.doesNotMatch(front.svg,/Cut 1 On Fold From Fabric/);
 const back=r.pieces.find(p=>p.name==='Back');assert.match(back.cut,/Cut 2 mirrored from fabric/);assert.match(back.cut,/Cut 2 mirrored from lining/);assert.doesNotMatch(back.svg,/Cut 1 on the fold/);
 assert.match(front.cut,/canvas/);assert.match(front.note,/without seam allowance/);
 assert.match(front.svg,/path\.sa\{stroke-dasharray:none/);
});
test('kimono wrap overlap does not increase the front shoulder seam',()=>{
 const a=draft({...req('kimono'),options:{overlap:50}}),b=draft({...req('kimono'),options:{overlap:200}});
 // The front rectangle widens only towards the centre front. Its back edge,
 // shoulder endpoint and sleeve attachment stay at the same measured location.
 const seam=s=>s.match(/class="seam" d="([^"]+)"/)[1].match(/-?\d+(?:\.\d+)?/g).map(Number);
 const pa=seam(a.pieces[1].svg),pb=seam(b.pieces[1].svg);
 assert.equal(pa[2],pb[2]);assert.equal(pa[4],pb[4]);assert.equal(pa[5],pb[5]);
 assert.notEqual(a.pieces[3].width,b.pieces[3].width,'neck band follows the changed neckline');
});
test('seam allowance changes cut bounds but preserves the stitching outline',()=>{
 const a=draft({...req('tote'),sa:5}),b=draft({...req('tote'),sa:15});
 assert.ok(Math.abs(b.pieces[0].width-a.pieces[0].width-20)<.01);
 const seam=s=>s.match(/class="seam" d="([^"]+)"/)[1];assert.equal(seam(a.pieces[0].svg),seam(b.pieces[0].svg));
 assert.equal(a.pieces[1].width,b.pieces[1].width,'folded strap cut width stays constant');
});
test('tiled sheet windows cover every piece at true size with exactly 5mm overlaps',()=>{
 const r=draft(req('tracksuit'));
 for(const paper of ['letter','a4']){
  r.request.paper=paper;const tiles=tilePlan(r,'tiled');assert.ok(tiles.length>20);
  for(let i=0;i<r.pieces.length;i++){
   const p=r.pieces[i],part=tiles.filter(t=>t.piece===i),last=part.at(-1),first=part[0];
   assert.ok(last.x+last.viewWidth>=p.width);assert.ok(last.y+last.viewHeight>=p.height);
   if(first.cols>1)assert.equal(first.viewWidth-part[1].x,5);
  }
 }
});
test('Letter, A4, A0 and full-size exports are genuine multi-page vector PDFs',async()=>{
 for(const [paper,format]of [['letter','tiled'],['a4','tiled'],['letter','a0'],['letter','full']]){
  const r=draft({...req('tote'),paper,format});const output=await makePDF(r);const pdf=await PDFDocument.load(output.bytes);
  assert.equal(pdf.getPageCount(),output.pages);assert.ok(Math.abs(pdf.getPages()[0].getWidth()-(paper==='a4'?210*PT:612))<.001);
  const firstPattern=pdf.getPages().at(-output.sheets);const expected=format==='full'?(r.pieces[0].width+20)*PT:format==='a0'?841*PT:paper==='a4'?210*PT:612;
  assert.ok(Math.abs(firstPattern.getWidth()-expected)<.001);assert.ok(output.sheets>=2);
 }
});
test('large tailored jacket export completes and remains cancellable',async()=>{
 const r=draft(req('jaeger')),progress=[];const output=await makePDF(r,{onProgress:p=>progress.push(p.completed)});const pdf=await PDFDocument.load(output.bytes);
 assert.ok(output.pages>50);assert.equal(pdf.getPageCount(),output.pages);assert.equal(progress.at(-1),output.sheets);
 const controller=new AbortController();controller.abort();await assert.rejects(makePDF(r,{signal:controller.signal}),e=>e.name==='AbortError');
});
test('API exports PDF content and returns field corrections without HTML errors',async()=>{
 const health=await worker.fetch(new Request('https://pattern.test/api/health'));assert.equal((await health.json()).status,'ok');
 const wrong=await worker.fetch(new Request('https://pattern.test/api/pattern',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"design":"jaeger"}'}));assert.equal(wrong.status,422);assert.ok((await wrong.json()).fields.includes('chest'));
 const response=await worker.fetch(new Request('https://pattern.test/api/pattern',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req('plush'))}));assert.equal(response.status,200);assert.match(response.headers.get('Content-Type'),/application\/pdf/);assert.ok((await response.arrayBuffer()).byteLength>1000);
 const oversize=await worker.fetch(new Request('https://pattern.test/api/pattern',{method:'POST',headers:{'Content-Type':'application/json'},body:' '.repeat(98305)}));assert.equal(oversize.status,422);
});
test('portable HTML embeds valid code after the DOM and has no server dependency',()=>{
 const html=portableHTML(),scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];assert.equal(scripts.length,1);
 assert.ok(html.indexOf('<script>')>html.indexOf('id="app"'));assert.doesNotMatch(html,/<script[^>]+src=/);assert.doesNotMatch(html,/<link[^>]+stylesheet/);
 new vm.Script(scripts[0][1]);assert.match(html,/PATTERN_STANDALONE=true/);
});
test('rendered application has unique control IDs and a separate canvas sizing target',async()=>{
 const {window}=parseHTML('<html><body><div id="app"></div></body></html>');
 window.matchMedia=()=>({matches:false});window.innerWidth=1365;window.requestAnimationFrame=fn=>setTimeout(fn,0);window.location={protocol:'file:'};
 const context=vm.createContext({...window,window,document:window.document,location:window.location,navigator:{},fetch:()=>{throw Error('Network is unavailable in this embedded-engine test');},localStorage:{getItem:()=>null,setItem:()=>{}},setTimeout,clearTimeout,requestAnimationFrame:window.requestAnimationFrame,matchMedia:window.matchMedia,console,URL,Blob,TextDecoder,TextEncoder,crypto:globalThis.crypto});
 context.globalThis=context;context.addEventListener=()=>{};
 const script=await fs.readFile(new URL('../web/studio.js',import.meta.url),'utf8');new vm.Script(script).runInContext(context,{timeout:10000});
 const ids=[...window.document.querySelectorAll('[id]')].map(x=>x.id);assert.equal(new Set(ids).size,ids.length);
 assert.equal(window.document.querySelector('#paper').tagName,'SELECT');assert.equal(window.document.querySelector('#generate').tagName,'BUTTON');
 assert.ok(context.PatternEngine.designs.length>=17);
 const offlineDraft=context.PatternEngine.draft({design:'tote',title:'Embedded engine verification'});
 const offlinePDF=await context.PatternEngine.makePDF(offlineDraft);assert.ok(offlinePDF.bytes.length>1000);assert.ok(offlinePDF.pages>5);
});
