import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {sameDraftGeometry} from '../src/ai/draftComparison';
import {conceptOf,construct} from '../src/atelier/construct';
import {conceptSchema,type Concept,turnSchema} from '../src/atelier/contract';
import {localDesign} from '../src/atelier/localDesign';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const inputs={units:'in',source:'prompt',locks:{},request:'Create a new project.'} as const;
const profile:Concept={title:'Curled creature',material:'fleece',color:'#EE9944',width:365,depth:350,height:304.8,
  tool:{method:'volume',sides:10,face:'smile',underside:'#FFFFEA',
    sections:[[0,.9,.9,0,0],[.25,1,1,0,0],[.6,.95,.95,0,0],[.87,.7,.7,0,0],[1,.23,.23,0,0]],
    groups:[{name:'Frond',count:8,length:302,fullness:.92,bend:128,lift:true,taper:.28}]}};
test('custom cross-sections and a measured limb profile result in joined, printable cuts that can be revised',()=>{
  const params={...inputs,locks:{height:304.8},provider:'openai' as const,model:'fixture',observations:Array.from({length:8},(_,i)=>'Cue '+i)};
  const a=construct(profile,params);
  const first=draftLocalPattern(a.spec);
  assert.deepEqual(exportBlockers(first),[]);
  const old=first.draftSpec?.cloudDesign?.proposal.shape;
  assert.ok(old?.kind==='surface'&&old.limbs.length===8&&old.limbs.every(piece=>(piece.shoulderMm??0)>70));
  const update=structuredClone(profile);
  assert.ok(update.tool.method==='volume');
  update.height=365;
  update.tool.groups[0].length=365;
  const b=construct(update,{...params,prior:a.spec});
  assert.equal(b.spec.scaleMm.height,304.8);
  const revised=draftLocalPattern(b.spec);
  assert.deepEqual(exportBlockers(revised),[]);
  assert.ok(!sameDraftGeometry(first,revised));
  const reopened=readProjectJson(JSON.stringify(revised));
  assert.ok(sameDraftGeometry(reopened,revised));
  assert.equal(reopened.draftSpec?.cloudDesign?.grounding.observations.length,6);
});
test('changing only color leaves spatial roots, limb cuts, marks and garment measurements intact',()=>{
  for(const order of ['Orange octopus plush 12 inches tall','Baby turtle plush','A fitted wedding dress','Brown bomber jacket']){
    const spec=localDesign(order);
    const current=conceptOf(spec);
    assert.ok(current,order);
    current.color='#5D6081';
    const input={...inputs,prior:spec,locks:spec.cloudDesign?.locks??{}};
    const {spec:next}=construct(current,input);
    assert.equal(next.options?.atelierKind,spec.options?.atelierKind);
    const a=draftLocalPattern(spec),b=draftLocalPattern(next);
    assert.deepEqual(exportBlockers(b),[]);
    assert.ok(sameDraftGeometry(a,b),order);
  }
});
test('unrecognized model content is data, and only bounded construction parameters are allowed',()=>{
  assert.equal(conceptSchema.safeParse({...profile,source:'<script/>'}).success,false);
  assert.equal(conceptSchema.safeParse({...profile,tool:{method:'outline',contour:'M0 0'}}).success,false);
  assert.equal(turnSchema.safeParse({action:'edit',message:'ok',inferred:[],observed:[],concept:{...profile,tool:{...profile.tool,sides:1e6}}}).success,false);
});
