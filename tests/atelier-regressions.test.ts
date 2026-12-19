import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {localDesign} from '../src/atelier/localDesign';
import {assertRevision} from '../src/atelier/revisionChecks';
import {sameDraftGeometry} from '../src/ai/draftComparison';
import {construct} from '../src/atelier/construct';
import {exportBlockers} from '../src/utils/exportReadiness';
import {conceptSchema} from '../src/atelier/contract';
Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});

function custom(dip:number) {
  const points=[[0,0],[35,0],...Array.from({length:16},(_,i)=>{
    const t=i/16,v=(i+1)/16;
    const x=(u:number)=>35+170*u,y=(u:number)=>dip/2*(1-Math.cos(Math.PI*2*u)),dy=(u:number)=>dip*Math.PI*Math.sin(2*Math.PI*u);
    return [x(t)+170/48,y(t)+dy(t)/48,x(v)-170/48,y(v)-dy(v)/48,x(v),y(v)];
  }),[240,0],[240,140]];
  return conceptSchema.parse({title:'Exercise',material:'canvas',color:'#563921',width:240,height:140,depth:45,
    tool:{method:'program',panels:[{id:'face',form:'path',points,copies:2}],joins:[{a:'face.1.all',b:'face.2.all',gap:55}],fill:true}});
}
test('A more sculpted edge is a real variation with fixed bounds and join count',()=>{
  const [a,b]=[0,32].map(n=>draftLocalPattern(programSpec(custom(n),'mm','prompt')));
  assert.equal(sameDraftGeometry(a,b),false);
  assert.doesNotThrow(()=>assertRevision(a,b,'Reshape the top edge'));
  assert.doesNotThrow(()=>assertRevision(a,b,'Make a different design but keep the overall dimensions'));
  const copy=structuredClone(a);
  copy.title='New style';copy.primaryColor='#123456';
  assert.throws(()=>assertRevision(a,copy,'Make another one'));
  assert.doesNotThrow(()=>assertRevision(a,copy,'Recolor only'));
  const reordered=structuredClone(a);
  reordered.constructionGraph!.sizes[0].joins.reverse();
  assert.throws(()=>assertRevision(a,reordered,'Make another one'));
});
test('Local skirt requests change the silhouette and the distance to the hem',()=>{
  const [short,long,circle]=['mini skirt','maxi skirt','a circle maxi skirt'].map(t=>draftLocalPattern(localDesign(t,undefined,'in')));
  assert.ok(!sameDraftGeometry(short,long));
  assert.ok(!sameDraftGeometry(long,circle));
  assert.ok(Math.max(...long.pieces.map(p=>p.heightMm))>Math.max(...short.pieces.map(p=>p.heightMm))+220);
  for(const result of [short,long,circle])assert.deepEqual(exportBlockers(result),[]);
});
test('Lining on a custom curved object contributes physical pieces',()=>{
  const concept=conceptSchema.parse({...custom(32),operations:[{op:'cotton-lining',mm:null}]});
  const {spec}=construct(concept,{units:'mm',source:'prompt',request:'Add a cotton lining',locks:{}});
  const pattern=draftLocalPattern(spec);
  assert.ok(pattern.pieces.some(p=>p.fabricZone==='Lining'));
  assert.deepEqual(exportBlockers(pattern),[]);
});
