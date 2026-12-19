import * as T from 'three';
import {readSector,rimDepth} from './wrapClosure';
import {textileGeometry,type SewnSurface} from './sewnSurface';
import type {PatternPiece,UniversalPatternBundle} from '../types/pattern';

/** Isometric cylindrical or conical placement from the two cut arcs and the
 * registered banks. The thin radial offset separates layers at the lap.
 * Only registered, full overlays follow this developable surface. */
export function lapSurface(p:UniversalPatternBundle,piece:PatternPiece,unit:number):SewnSurface|undefined{
  const design=p.draftSpec?.componentDesign;
  const banks=design?.features?.filter(f=>f.kind==='wrapClosure');
  if(!design||banks?.length!==1||design.joins.some(j=>!j.overlay)||design.patchPocket||
     design.features!.some(f=>!['lining','interfacing','padding','wrapClosure'].includes(f.kind)))return;
  const bank=banks[0],host=design.panels.find(h=>h.id===bank.panel);
  if(!host||host.quantity!==1||piece.cutQty!==1)return;
  const form=readSector(host.form);
  if(!form)return;
  const seams=design.joins.filter(j=>j.a.panel===piece.pieceKey||j.b.panel===piece.pieceKey);
  if(!seams.length||piece.pieceKey!==host.id&&!seams.some(j=>j.b.panel===host.id))return;
  const tracks=design.motion?.filter(m=>m.panel===host.id&&m.kind==='lap')??[];
  if(tracks.length!==bank.count)return;
  const {top,bottom,slant,flat}=form;
  const coverage=1-bank.overlapMm/Math.min(top,bottom);
  const sweep=Math.PI*2/coverage;
  const rise=Math.sqrt(slant**2-((bottom-top)/sweep)**2);
  if(!Number.isFinite(rise)||rise<=0)return;
  const depth=design.panels.findIndex(panel=>panel.id===piece.pieceKey);
  if(depth<0)return;
  const points:T.Vector3[]=[], indices:number[]=[],paper:{x:number;y:number}[]=[];
  const count=Math.min(280,Math.max(96,Math.ceil(Math.max(top,bottom)/4))),rows=16;
  const us=Array.from({length:count+1},(_,i)=>i/count);
  if(form.trim)us.push(...form.trim.upper.map(o=>o.u),...form.trim.lower.map(o=>o.u));
  const stations=us.sort((a,b)=>a-b).filter((u,i,a)=>!i||u-a[i-1]>1e-7);
  const cols=stations.length-1;
  const bounds=stations.map(u=>form.trim?
    [rimDepth(form.trim.upper,u),rimDepth(form.trim.lower,u)]:[0,1]);
  const vAt=(i:number,j:number)=>bounds[i][0]+j/rows*(bounds[i][1]-bounds[i][0]);
  const row=(i:number,j:number)=>j*(cols+1)+i;
  const thickness=.38*design.panels.length+.25;
  const branch=(u:number,v:number,release:number)=>{
    // Opening the lapped edges re-bends the original sheet. Decrease its
    // angle and increase its radius, preserving both developed arc lengths.
    const arc=sweep*(1-release)+Math.PI*1.34*release;
    const height=Math.sqrt(slant**2-((bottom-top)/arc)**2);
    const angle=(u-.5)*arc+Math.PI;
    const radius=(top+(bottom-top)*v)/arc;
    const lap=Math.max(0,Math.min(1,(u-coverage+.065)/.065));
    const r=radius-.38*depth+thickness*lap*lap*(3-2*lap)*(1-release);
    const normal=new T.Vector3(Math.sin(angle)*height,(bottom-top)/arc,Math.cos(angle)*height).normalize();
    const point=new T.Vector3(r*Math.sin(angle),(.5-v)*height,r*Math.cos(angle));
    return {point:point.multiplyScalar(unit),normal};
  };
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const u=stations[i],v=vAt(i,j);
    points.push(branch(u,v,0).point);
    paper.push(flat(u,v));
    if(i&&j)indices.push(row(i-1,j-1),row(i-1,j),row(i,j),row(i,j),row(i,j-1),row(i-1,j-1));
  }
  if(piece.pieceKey.startsWith('at-lining-'))indices.reverse();
  const partners=p.constructionGraph?.sizes.find(g=>g.size===p.baseSize)?.joins.filter(j=>
    [j.a,j.b].some(ref=>ref.piece===piece.pieceKey&&ref.copy===0)).map(j=>j.id);
  if(!partners?.length)return;
  const geometry=textileGeometry(piece,0,points,paper,indices,partners);
  geometry.userData.closure={rimTopMm:top*coverage,rimBottomMm:bottom*coverage,slantMm:slant,axialMm:rise,settings:tracks.length};
  const border:number[]=[];
  for(let i=0;i<=cols;i++)border.push(row(i,0));
  for(let j=1;j<=rows;j++)border.push(row(cols,j));
  for(let i=cols-1;i>=0;i--)border.push(row(i,rows));
  for(let j=rows-1;j>=0;j--)border.push(row(0,j));
  const seamLineGeometry=new T.BufferGeometry().setFromPoints(border.map(i=>points[i]));
  const buttons:ClosingPart[]=[];
  if(piece.pieceKey===host.id)for(const [index,m] of tracks.entries()){
    const inset=Math.max(15,bank.hardwareMm/2+11);
    const v=(inset+index*(slant-2*inset)/(tracks.length-1))/slant;
    const u=(1-coverage)/2;
    if(Math.hypot(flat(u,v).x-m.axis[0],flat(u,v).y-m.axis[1])>.05)return;
    for(const side of (bank.fastener==='snap'?[0,1]:[0])){
      const exposed=side===1||bank.fastener==='button';
      const capHeight=(exposed?2.5:2)*unit;
      const radius=bank.hardwareMm*(exposed?.5:.31)*unit;
      const base=new T.CylinderGeometry(radius*.91,radius,capHeight,24);
      const color=bank.fastener==='button'?'#5c4036':exposed?'#d9b579':'#88725e';
      const set=(amount:number)=>{
        const {point,normal}=branch(side?1-u:u,v,amount);
        const lift=capHeight*.47+unit*(bank.fastener==='button'?thickness*(1-amount):.04);
        const transform=new T.Matrix4().compose(point.addScaledVector(normal,lift),
          new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),normal),new T.Vector3(1,1,1));
        return transform;
      };
      buttons.push({base,color,set});
    }
  }
  let last=0;
  drivers.set(geometry,{buttons,apply(value){
    if(value===last)return;
    last=value;
    const position=geometry.getAttribute('position'),line=seamLineGeometry.getAttribute('position');
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const q=branch(stations[i],vAt(i,j),value).point;
      position.setXYZ(row(i,j),q.x,q.y,q.z);
    }
    border.forEach((n,i)=>line.setXYZ(i,position.getX(n),position.getY(n),position.getZ(n)));
    line.needsUpdate=position.needsUpdate=true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();seamLineGeometry.computeBoundingSphere();
  }});
  return {geometry,seamLineGeometry,scale:new T.Vector3(1,1,1),
    instances:[{position:new T.Vector3(),rotation:new T.Euler(),explode:new T.Vector3((depth%2?-1:1)*(.3+depth*.12),0,0)}]};
}


type ClosingPart={base:T.CylinderGeometry;color:string;set:(value:number)=>T.Matrix4};
const drivers=new WeakMap<T.BufferGeometry,{buttons:ClosingPart[];apply:(value:number)=>void}>();
export function lapDriver(geometry:T.BufferGeometry){return drivers.get(geometry)}
