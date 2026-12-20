import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import * as T from 'three';
import {programSpec} from '../src/engineering/workspace';
import {mountedHardware} from '../src/engineering/mountedHardware';
import {draftLocalPattern} from '../src/local/construction';
import {buildAssemblyPiece} from '../src/utils/assemblyPreview';

function study(){
  const p=draftLocalPattern(programSpec({title:'Test cloth',width:200,height:165,depth:80,
    material:'cotton',color:'#245e78',tool:{method:'program',panels:[{id:'q',form:'rect',size:[140,180],copies:4}],
      joins:[{a:'q.*.right',b:'q.next.left'}],finishes:[{edge:'q.*.top',how:'bind'},{edge:'q.*.bottom',how:'bind'}]}},
    'mm','prompt',6));
  assert.ok(p.validation.passed);
  const design=p.draftSpec!.componentDesign!;
  function route(reverse=false){
    return {diameterMm:3,tailMm:150,mm:560,
      legs:[0,1,2,3].map(copy=>({panel:'q',copy,mm:140,edge:reverse?'bottom':'top',reverse}))};
  }
  function read(r:ReturnType<typeof route>,unit=1){
    Object.assign(design.drafting!,{drawcord:r});
    const view=buildAssemblyPiece(p,p.pieces[0],unit);
    assert.equal(view.copies?.length,4);
    return view.copies!.flatMap(({geometry,seamLineGeometry})=>{
      const parts=mountedHardware(geometry,unit);
      geometry.dispose();seamLineGeometry.dispose();
      return parts.map(part=>part.geometry);
    });
  }
  return {route,read};
}

test('a bound free loop seats the channel and two measured tails on the requested edge and copy',()=>{
  const {route,read}=study();
  for(const reverse of [false,true]){
    const unit=.01;
    const parts=read(route(reverse),unit);
    const get=(id:string)=>parts.filter(g=>g.userData.drawcordKind===id);
    assert.equal(get('channel').length,4);
    assert.equal(get('lock').length,1);
    assert.equal(get('tail').length,2);
    const exits=get('tail').map(g=>{
      const {path,radius}=(g as T.TubeGeometry).parameters;
      assert.ok(Math.abs(path.getLength()-150)<1e-5);
      assert.equal(radius,1.5);
      return path.getPoint(0);
    });
    assert.ok(Math.abs(exits[0].distanceTo(exits[1])-12)<1.2);
    for(const g of parts){
      assert.ok(g.getAttribute('position').array.every(Number.isFinite));
      g.computeBoundingBox();
      if(g.userData.drawcordKind==='channel'){
        const box=g.boundingBox!;
        assert.ok(Math.abs((box.max.y-box.min.y)/unit-20)<3);
        assert.ok(reverse?box.max.y/unit<-140:box.min.y/unit>-35);
      }
      g.dispose();
    }
  }
});

test('a disconnected, reversed, duplicate or incorrectly measured route cannot display a cord',()=>{
  const {route,read}=study();
  const wrong=route();wrong.legs[0].reverse=true;
  const duplicate=route();duplicate.legs[1].copy=0;
  const skip=route();skip.legs=[skip.legs[0],skip.legs[2],skip.legs[1],skip.legs[3]];
  const seam=route();seam.legs[0].edge='right';
  for(const bad of [wrong,duplicate,skip,seam,{...route(),mm:510}])assert.deepEqual(read(bad),[]);
});

test('a mirrored two-ply opening follows opposite free-edge directions',()=>{
  const p=draftLocalPattern(programSpec({title:'Fold test',width:170,height:155,depth:60,
    material:'cotton',color:'#245e78',tool:{method:'program',panels:[{id:'a',form:'rect',copies:2,mirror:true,size:[170,155]}],
      joins:['left','bottom','right'].map(e=>({a:'a.1.'+e,b:'a.2.'+e,orientation:'same' as const})),
      finishes:[{edge:'a.*.top',how:'bind'}]}},'mm','prompt',6));
  assert.ok(p.validation.passed);
  const drawcord={diameterMm:3,tailMm:150,mm:340,legs:[0,1].map(copy=>({
    panel:'a',copy,mm:170,edge:'top',reverse:copy===1}))};
  Object.assign(p.draftSpec!.componentDesign!.drafting!,{drawcord});
  const view=buildAssemblyPiece(p,p.pieces[0],1);
  assert.equal(view.copies?.length,2);
  for(const {geometry,seamLineGeometry} of view.copies!){
    assert.ok(geometry.userData.freeEdges?.length>0);
    assert.ok(geometry.userData.drawcord);
    geometry.dispose();seamLineGeometry.dispose();
  }
});
