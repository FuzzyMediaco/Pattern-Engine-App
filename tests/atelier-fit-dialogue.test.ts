import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {fitAnswer,fitNote} from '../src/atelier/fitDialogue';
import {design,type Order} from '../src/atelier/session';
import {localDesign} from '../src/atelier/localDesign';
import {exportBlockers} from '../src/utils/exportReadiness';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const run=(order:Order)=>design(order,new AbortController().signal,()=>{});
const initial=(text:string):Order=>({entry:{text,photos:[]},provider:null,turns:[],units:'in'});

test('a label can start a sample. A single explicit answer fits the next draft and changes its actual cuts',async()=>{
  const first=await run(initial('I wear a 48R. Make a suit jacket for me.'));
  assert.ok(first.pattern);
  assert.match(first.turns.at(-1)!.text,/chest circumference.*\?$/);
  assert.equal(first.pattern.draftSpec?.options?.confirmedFields,'');
  const order={...initial('48 inches'),prior:first.pattern,turns:first.turns};
  assert.equal(fitAnswer(order),'chest 48 inches');
  for(const text of ['48','48R','42 in or 44 in','new project','1 foot','size 44']){
    assert.equal(fitAnswer({...order,entry:{text,photos:[]}}),undefined);
  }
  assert.equal(fitAnswer({...order,prior:undefined}),undefined);
  assert.equal(fitAnswer({...order,turns:[...first.turns,{by:'maker',text:'Where is my collar?'}]}),undefined);
  const next=await run(order);
  assert.ok(next.pattern);
  const s=next.pattern.draftSpec!;
  assert.equal(s.measurements?.chest,1219.2);
  assert.equal(s.options?.confirmedFields,'chest');
  assert.equal(s.baseSize,'Reference B');
  assert.equal(next.turns.at(-2)?.text,'48 inches');
  assert.match(next.turns.at(-1)!.text,/waist circumference.*\?$/);
  assert.match(next.turns.at(-1)!.text,/chest.*48 in.*sample dimensions/);
  assert.doesNotMatch(next.turns.at(-1)!.text,/body waist from|full hip from/);
  assert.deepEqual(exportBlockers(next.pattern),[]);
  assert.notDeepEqual(next.pattern.pieces[0].verticesMm,first.pattern.pieces[0].verticesMm);
  assert.equal(first.pattern.draftSpec?.measurements?.chest,900);
});

test('a fit question applies across an inside-pocket draft and skirt, and reads the expressed rib test',()=>{
  const q='A 48R lined bomber jacket with an inside zipper pocket. Use 50% tested rib stretch.';
  const base=localDesign(q,undefined,'in');
  assert.match(fitNote('I added the pocket.',base,q,false),/chest circumference/);
  assert.equal(base.componentDesign?.bomber?.declaredStretchPercent,50);
  assert.equal(fitNote('Updated.',base,'Add pockets',false),'Updated.');
  const measured=localDesign('chest 42 in',base,'in');
  assert.doesNotMatch(fitNote('Updated.',measured,'',true),/chest/);
  const skirt=localDesign('A size 14 maxi skirt',undefined,'in');
  assert.match(fitNote('I drafted your skirt.',skirt,'size 14',false),/waist circumference/);
});
