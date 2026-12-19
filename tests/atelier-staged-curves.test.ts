import { test } from 'node:test';
import assert from 'node:assert/strict';
import {compileProgram, type ProgramTool} from '../src/engineering/program';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';

const dims={width:224,height:107,depth:47};
const check=(id:string,actual:string,target:string|number)=>({id,actual,target,unit:'mm' as const,tolerance:.001});
const sample:ProgramTool={method:'program',panels:[{
 id:'face',form:'disc',size:['width'],transforms:[
  {op:'split',edge:'all',at:'walk(face.all)*0.37',ids:['short','long']},
  {op:'split',edge:'long',at:'walk(face.long)/2',ids:['mid','tail']},
 ]}],finishes:[{edge:'face.short',how:'bind'},{edge:'face.mid',how:'open'},{edge:'face.tail',how:'bind'}],
 constraints:[check('shortArc','walk(face.short)','pi*width*.37'),check('longArc','walk(face.long)','pi*width*.63'),
  check('midArc','walk(face.mid)','pi*width*.315'),check('whole','walk(face.all)','pi*width')]};
test('subdivide a measured perimeter twice at stations on the preceding shape',()=>{
 const d=compileProgram(sample,dims,8);
 assert.equal(d.drafting!.checks.length,4);
 const p=draftLocalPattern(programSpec({...dims,title:'Shape',material:'linen',color:'#ee9696',tool:sample},'mm','prompt'));
 assert.deepEqual(exportBlockers(p),[]);
});
test('station reads on the same path are invalidated after a transform',()=>{
 const s:ProgramTool={method:'program',panels:[{id:'a',form:'rect',size:[140,92],transforms:[
  {op:'translate',by:['xAt(a.top,10)',6]},
  {op:'translate',by:['xAt(a.top,10)',7]},
  {op:'split',edge:'top',at:'walk(a.top)/2',ids:['one','two']},
 ]}],finishes:[{edge:'a.all',how:'bind'}],
 constraints:[check('final','xAt(a.top,10)',40),check('length','walk(a.one)',70)]};
 assert.equal(compileProgram(s,dims,8).drafting!.checks.length,2);
});
test('self-references remain forbidden during construction or through circular dependencies',()=>{
 const cyclic:ProgramTool={...sample,panels:[{...sample.panels[0],size:['walk(face.all)']}]};
 assert.throws(()=>compileProgram(cyclic,dims,8),/circular/);
 const early=structuredClone(sample);
 early.panels[0].transforms=[{op:'split',edge:'all',at:'walk(face.future)',ids:['future','never']}];
 assert.throws(()=>compileProgram(early,dims,8),/Unknown edge future/);
 const other:ProgramTool={...sample,panels:[{...sample.panels[0],transforms:[
  {op:'split',edge:'all',at:'walk(b.top)',ids:['half','remainder']}]},{id:'b',form:'rect',size:['walk(face.half)',20]}]};
 assert.throws(()=>compileProgram(other,dims,8),/circular/);
});

test('an automatic take-up is measured from both physical edges without ignoring a wrong input',()=>{
 const pair:ProgramTool={method:'program',panels:[
   {id:'a',form:'rect',size:[180,74]},{id:'b',form:'rect',size:[90,31]}],
   joins:[{a:'a.top',b:'b.top',kind:'gather',ratio:'auto'}],
   finishes:['a.right:left','b.right:left'].map(edge=>({edge,how:'bind'}))};
 assert.equal(compileProgram(pair,dims,8).joins[0].ratio,2);
 const j=pair.joins![0];
 j.ratio='walk(a.top)/90';
 assert.equal(compileProgram(pair,dims,8).joins[0].ratio,2);
 j.ratio='walk(a.top)/80';
 assert.throws(()=>compileProgram(pair,dims,8),/units/);
 j.ratio=1.8;
 assert.throws(()=>compileProgram(pair,dims,8),/measures/);
 j.ratio='auto';j.kind='ease';
 assert.throws(()=>compileProgram(pair,dims,8),/gather/);
 j.kind='match';
 assert.throws(()=>compileProgram(pair,dims,8));
});

import {assemblyStatus,buildAssemblyPiece} from '../src/utils/assemblyPreview';
import {gatheredAssembly} from '../src/engineering/gatheredSurface';

test('gather a perimeter across unequal supports with coincident seam vertices and independent grain coordinates',()=>{
 const tool:ProgramTool={method:'program',panels:[
  {...sample.panels[0],transforms:sample.panels[0].transforms!.slice(0,1)},
  {id:'under',form:'rect',size:[111,33]},{id:'over',form:'rect',size:[189,33]}],
  joins:[{a:'face.short',b:'under.top',kind:'gather',ratio:'auto'},
   {a:'over.top',b:'face.long',kind:'gather',ratio:'auto'},
   {a:'under.left',b:'over.right'},{a:'over.left',b:'under.right'}],
  finishes:['under.bottom','over.bottom'].map(edge=>({edge,how:'bind'}))};
 const pattern=draftLocalPattern(programSpec({...dims,title:'Gathered surface',material:'cotton',color:'#225577',tool},'mm','prompt'));
 assert.equal(assemblyStatus(pattern).kind,'sewn');
 const [a,b,c]=pattern.pieces.map(p=>buildAssemblyPiece(pattern,p,1));
 const {rimMm,uncompressedMm,liftMm}=a.geometry.userData.gathered;
 assert.equal(rimMm,300);
 assert.ok(liftMm>60&&liftMm<112);
 assert.ok(Math.abs(uncompressedMm-dims.width*Math.PI)<.05);
 const rim=a.seamLineGeometry.getAttribute('position');
 let index=0;
 for (const wall of [b,c]) {
  const pos=wall.geometry.getAttribute('position');
  const paper=wall.geometry.getAttribute('stitchMm');
  assert.equal(pos.count,paper.count);
  for(let i=0;i<pos.count;i+=2){
   for (const prop of ['getX','getY','getZ'] as const) assert.equal(pos[prop](i),rim[prop](index+i/2));
   assert.ok(Math.abs(pos.getY(i)-pos.getY(i+1)-33)<.001);
  }
  index+=pos.count/2-1;
 }
 assert.equal(index,rim.count-1);
 const bad=structuredClone(pattern);
 bad.constructionGraph!.sizes[0].joins.splice(2,1);
 assert.equal(gatheredAssembly(bad,bad.pieces[0],1),undefined);
});
