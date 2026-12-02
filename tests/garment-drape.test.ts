import assert from 'node:assert/strict';
import {test} from 'node:test';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {Vector3} from 'three';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {readProjectJson} from '../src/local/libraryFormat';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {garmentAssembly} from '../src/utils/garmentAssembly';
import {supportsGarmentPose} from '../src/utils/garmentPose';
import {relaxedBridal} from '../src/utils/bridalAssembly';
import {relaxedSleeve} from '../src/utils/sleeveDrape';
import {blousonBody} from '../src/utils/elasticAssembly';
import type {Row} from '../src/local/developable/panelStrip';
Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const project=(key:string)=>readProjectJson(gunzipSync(readFileSync('docs/qa/live-provider-gallery/'+key+'/project.json.gz')).toString());
const at=(row:Row,u:number)=>new Vector3(...row[0]).lerp(new Vector3(...row[1]),u);
function walk(path:(t:number)=>Vector3,n=256){
  let last=path(0),d=0;for(let i=1;i<=n;i++){const p=path(i/n);d+=p.distanceTo(last);last=p;}return d;
}

test('wearing poses preserve exported cuts and move genuine cloth in the two archived Claude garment samples',()=>{
  for(const [style,id] of [['bomber','arm1s1'],['wedding-dress','gore3']]){
    const garment=project(style),piece=garment.pieces.find(p=>p.pieceKey===id)!;
    assert.equal(supportsGarmentPose(garment),true);
    const options={showSeamAllowance:true,multiSize:false};
    const svg=buildStandaloneSvg(garment,options);
    const raw=garmentAssembly(garment,piece,1,'construction')!.geometry;
    const relaxed=garmentAssembly(garment,piece,1,'relaxed')!.geometry;
    raw.computeBoundingBox();relaxed.computeBoundingBox();
    assert.ok(raw.boundingBox!.min.distanceTo(relaxed.boundingBox!.min)>7);
    assert.equal(buildStandaloneSvg(garment,options),svg);
    assert.equal(raw.getAttribute('position').count,garmentAssembly(garment,piece,1,false)!.geometry.getAttribute('position').count);
    raw.dispose();relaxed.dispose();
  }
});

test('the fitted bridal hem walks every printed gore and the new flutes blend continuously into the upper skirt',()=>{
  const garment=project('wedding-dress'),shared=new Map<string,Vector3>();
  const cuts=garment.draftSpec!.componentDesign!.panels.filter(p=>p.id.startsWith('gore'));
  let yMin=Infinity,yMax=-Infinity,hemTotal=0;
  for(const p of cuts){
    if(p.form.kind!=='developed-strip')throw Error();
    const rows=p.form.rows,pose=relaxedBridal(garment,p.id)!;
    const measured=walk(u=>{
      const result=pose(at(rows[0],u),u,0);
      yMin=Math.min(yMin,result.y);yMax=Math.max(yMax,result.y);return result;
    });
    const printed=at(rows[0],0).distanceTo(at(rows[0],1));
    assert.ok(Math.abs(measured-printed)<.05,p.id+' true hem length');
    hemTotal+=measured;
    for(const side of [0,1]){
      const bottom=at(rows[0],side),upper=at(rows[1],side);
      const sewn=walk(t=>pose(bottom.clone().lerp(upper,t),side,t));
      assert.ok(Math.abs(sewn/bottom.distanceTo(upper)-1)<.005);
      const signature=bottom.toArray().join('/'),edge=pose(bottom,side,0);
      if(shared.has(signature))assert.ok(edge.distanceTo(shared.get(signature)!)<.001);
      shared.set(signature,edge);
    }
  }
  assert.ok(Math.abs(hemTotal-1850)<.15);
  assert.ok(yMax-yMin>8 && yMax-yMin<20);
});

test('lowered bomber sleeves keep registered armholes, cuff positions, longitudinal seams and elbow widths consistent',()=>{
  const garment=project('bomber');const shared=new Map<string,Vector3>();
  let maxCuffShift=0;
  for(const p of garment.draftSpec!.componentDesign!.panels){
    if(p.form.kind!=='developed-strip')continue;
    const rows=p.form.rows;
    if(p.id.startsWith('shell')){
      const body=blousonBody(garment,p.id)!;
      for(const j of [1,2]){
        const actual=walk(t=>body(at(rows[j],t),t,j));
        assert.ok(Math.abs(actual-at(rows[j],0).distanceTo(at(rows[j],1)))<.05);
      }
    }
    if(!p.id.startsWith('arm'))continue;
    const arm=relaxedSleeve(garment,p.id)!;
    const sleeveAt=(row:number,u:number)=>at(rows[row],u).add(arm.offset(u,row));
    for(const [i,row] of rows.entries()){
      const width=walk(t=>sleeveAt(i,t));
      assert.ok(Math.abs(width/at(row,0).distanceTo(at(row,1))-1)<.002,`${p.id} row ${i}`);
      for(const u of [0,1]){
        const raw=at(row,u),placed=sleeveAt(i,u),key=raw.toArray().join('/');
        if(i===0)assert.ok(placed.distanceTo(raw)<.001);
        if(i===2)maxCuffShift=Math.max(maxCuffShift,placed.distanceTo(raw));
        if(shared.has(key))assert.ok(placed.distanceTo(shared.get(key)!)<.001);
        shared.set(key,placed);
        if(i===2)continue;
        const end=at(rows[i+1],u),length=walk(t=>raw.clone().lerp(end,t).add(arm.offset(u,i+t)),64);
        assert.ok(Math.abs(length/raw.distanceTo(end)-1)<.002,`${p.id} seam ${i},${u}`);
      }
    }
  }
  assert.ok(maxCuffShift>120);
});
