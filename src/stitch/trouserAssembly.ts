import * as THREE from 'three';
import type {PatternPiece,Point2D,UniversalPatternBundle} from '../types/pattern';
import {isRelaxedPose,type GarmentPoseInput} from '../utils/garmentPose';
import type {buildAssemblyPiece} from '../utils/assemblyPreview';
import {traceRef,rim} from '../local/graphBuilder';
import {sampleGeometry,pt,distance} from '../local/developable/geometry';
import {waistPlan} from './trouserWaist';

const mix=THREE.MathUtils.lerp,pi=Math.PI;
const ease=(t:number)=>t*t*(3-2*t);
const vec=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const between=(a:Point2D,b:Point2D,t:number)=>pt(mix(a.x,b.x,t),mix(a.y,b.y,t));
type Sample={flat:Point2D,world:THREE.Vector3};

/** Paired rails run from centre to side and from waist to hem. Retain both
 * coordinates for the animated cut view. A draped illustration, not a body scan. */
function rails(p:PatternPiece){
  const ranges=sampleGeometry(p.geometry!).ranges;
  function rail(edge:string,end=edge,reverse=false) {
    const points=traceRef(rim(p.pieceKey,0,ranges.get(edge)!.start,ranges.get(end)!.end),p);
    if(reverse)points.reverse();
    const lengths=[0];
    for(let j=1;j<points.length;j++)lengths.push(lengths[j-1]+distance(points[j-1],points[j]));
    return (q:number)=>{
      const s=lengths.at(-1)!*q;
      let l=0,r=lengths.length-1;
      while(r>l+1){
        const j=(l+r)>>1;
        if(lengths[j]<s)l=j;
        else r=j;
      }
      return between(points[l],points[r],(s-lengths[l])/(lengths[r]-lengths[l]));
    };
  }
  const waist=rail('waist'),hip=rail('hip'),seat=rail('seat'),rise=rail('rise','rise',true),fork=rail('fork','fork',true);
  const outer=rail('outer','outerLand'),inner=rail('innerLand','inner',true);
  const hem=outer(1).y;
  return {waist,hip,seat,rise,fork,outer,inner,hem};
}

function mesh(piece:PatternPiece,unit:number,cols:number,rows:number,sample:(u:number,v:number)=>Sample) {
  const cuts:number[]=[],positions:number[]=[],faces:number[]=[];
  const bounds:THREE.Vector3[][]=[[],[],[],[]];
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const {world,flat}=sample(i/cols,j/rows);
    positions.push(...world.multiplyScalar(unit).toArray());
    cuts.push(flat.x,flat.y);
    if(i<cols&&j<rows){
      const a=j*(cols+1)+i,b=a+cols+1;
      faces.push(a,b,a+1,a+1,b,b+1);
    }
    if(!j)bounds[0].push(world);
    if(i===cols)bounds[1].push(world);
    if(j===rows)bounds[2].push(world);
    if(!i)bounds[3].push(world);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('stitchMm',new THREE.Float32BufferAttribute(cuts,2));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(cuts.map(v=>v/100),2));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  const seamLineGeometry=new THREE.BufferGeometry().setFromPoints([...bounds[0],...bounds[1],...bounds[2].reverse(),...bounds[3].reverse()]);
  const band=piece.pieceKey.startsWith('waist');
  const rear=piece.pieceKey.endsWith('Back');
  const instances=Array.from({length:piece.cutQty},(_,i)=>({
    position:vec(),rotation:new THREE.Euler(),mirrorX:!!i,explode:vec(piece.cutQty===2?(i?-.28:.28):0,band?.22:0,rear?-.24:.24)
  }));
  return {geometry,seamLineGeometry,instances,scale:vec(1,1,1)};
}

export function trouserAssembly(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number,pose:GarmentPoseInput='relaxed'):ReturnType<typeof buildAssemblyPiece>|undefined {
  const t=pattern.draftSpec?.stitch?.trousers;
  const graph=pattern.constructionGraph?.sizes[0];
  if(!t||!pattern.validation.passed||!graph)return;
  const find=(key:string)=>pattern.pieces.find(p=>p.pieceKey===key);
  const a=find('trouserFront'),b=find('trouserBack'),c=find('waistFront'),d=find('waistBack');
  if(!a?.geometry||!b?.geometry||!c||!d||!graph.joins.some(j=>j.a.piece===piece.pieceKey||j.b.piece===piece.pieceKey))return;
  const A=rails(a),B=rails(b),w=waistPlan(t);
  const relaxed=isRelaxedPose(pose),fabricTabs=t.adjuster==='tabs';
  const open=c.widthMm+d.widthMm;
  const circumference=relaxed?w.closed:open;
  // Elliptic sections use the Ramanujan perimeter for a 0.78 depth ratio.
  const circumferenceFactor=pi*(3*1.78-Math.sqrt(3.78*3.34));
  const radius=circumference/circumferenceFactor;
  const sideY=(A.hem-A.waist(1).y+B.hem-B.waist(1).y)*.5;
  const seatRadius=2*(A.seat(0).x-A.fork(0).x+B.seat(0).x-B.fork(0).x)/circumferenceFactor;
  function bandOrigin(u:number,rear:boolean){
    const body=rear?B:A,q=body.waist(u);
    const a=u*pi*.5;
    const y=body.hem-q.y+(sideY-(body.hem-body.waist(1).y))*ease(u);
    const gather=relaxed&&rear?Math.min(2.3,w.take*.025)*Math.sin(43*u)*Math.sin(pi*u):0;
    return vec((radius+gather)*Math.sin(a),y,(rear?-1:1)*(radius*.78+gather)*Math.cos(a));
  }
  function lower(u:number,v:number,rear:boolean):Sample{
    const ai=A.inner(v),ao=A.outer(v),bi=B.inner(v),bo=B.outer(v);
    const af=ao.x-ai.x,bf=bo.x-bi.x;
    const r=(af+bf)/(2*pi);
    const q=pi*u,s=Math.sin(q),h=-Math.cos(q),sign=rear?-1:1;
    const leg=rear?B:A;
    const gap=(relaxed?23:9)*ease(v);
    const fall=relaxed?ease(Math.min(1,4*v)):0;
    const crease=relaxed?5*Math.exp(-((u-.5)**2)*520):0;
    const fold=fall*1.25*(r*.088*Math.sin(5.5*q+sign*v*1.6)+5*Math.sin(8*q-v*2)+crease);
    const x=gap+r*(1+h)+fold*h*s;
    const z=s*(r*(rear?bf:af)*2/(af+bf)+fold)*sign;
    const flat=rear?between(bi,bo,u):between(ai,ao,u);
    const y=leg.hem-flat.y+fall*2.4*Math.sin(5*q)*s;
    return {flat,world:vec(x,y,z)};
  }
  function top(u:number,v:number,rear:boolean):Sample{
    const leg=rear?B:A;
    const upper=v<=.6;
    const k=upper?v/.6:(v-.6)/.4;
    const inside=upper?leg.rise(k):leg.fork(k),outside=upper?leg.hip(k):leg.seat(k);
    const flat=between(inside,outside,u);
    // Transfinite patch preserves the curved waist and side endpoints.
    const delta=between(leg.waist(0),leg.waist(1),u),waist=leg.waist(u);
    flat.x+=(waist.x-delta.x)*(upper?1-k:0);
    flat.y+=(waist.y-delta.y)*(upper?1-k:0);
    const a=u*pi/2;
    const theta=mix(.78,rear?.83:.68,ease(Math.min(1,v/.6)));
    const outerY=(A.hem-(upper?A.hip(k):A.seat(k)).y+B.hem-(upper?B.hip(k):B.seat(k)).y)/2;
    const targetY=leg.hem-flat.y+ease(u)*(outerY-(leg.hem-outside.y));
    const hip=vec(seatRadius*Math.sin(a),targetY,(rear?-1:1)*seatRadius*theta*Math.cos(a));
    const world=upper?bandOrigin(u,rear).lerp(hip,ease(k)):hip;
    // Start dividing the body before the fork so fullness flows down each
    // leg instead of forming an abrupt horizontal ledge at the seat.
    const atFork=lower(u,0,rear).world;
    const extent=ease(v);
    world.x=mix(world.x,atFork.x,extent);
    world.z=mix(world.z,atFork.z,ease(Math.pow(v,1+.5*(1-u)**2)));
    world.y=targetY;
    if(relaxed&&rear){
      const amplitude=Math.min(6,w.take*.08)*Math.sin(pi*v)*Math.sin(pi*u);
      world.z+=amplitude*(fabricTabs?Math.sin(7*pi*u):Math.sin(43*u+v*2));
    }
    return {world,flat};
  }
  const id=piece.pieceKey;
  if(id==='trouserFront'||id==='trouserBack'){
    const rear=id==='trouserBack';
    return mesh(piece,unit,40,80,(u,v)=>v<=.375?top(u,v/.375,rear):lower(u,(v-.375)/.625,rear));
  }
  const fabric=(u:number,v:number)=>pt(u*piece.widthMm,v*piece.heightMm);
  if(id==='waistFront'||id==='waistBack'){
    const rear=id==='waistBack';
    return mesh(piece,unit,80,10,(u,v)=>{
      const t=(2*u-1)*(rear?-1:1),world=bandOrigin(Math.abs(t),rear);
      world.x*=Math.sign(t);
      world.y+=(.5-Math.abs(v-.5))*piece.heightMm;
      if(v>.5){world.x*=.988;world.z*=.988}
      return {flat:fabric(u,v),world};
    });
  }
  if(id==='waistTab'||id==='tabBacking'||id==='buttonBacking'||id==='buttonShield'){
    const tabs=fabricTabs;
    return mesh(piece,unit,42,5,(u,v)=>{
      const flat=fabric(u,v),x=flat.x;
      const run=id==='waistTab'||id==='tabBacking'?x-w.anchor+(relaxed?w.take:0):id==='buttonBacking'?w.button+x-15:x;
      const world=bandOrigin(Math.max(0,1-4*Math.abs(run)/circumference),run<0);
      world.y+=w.depth/2+piece.heightMm/2-flat.y;
      const offset=id==='buttonBacking'?.994:id==='tabBacking'?1.012:tabs?1.02:.97;
      world.x*=offset;world.z*=offset;
      return {flat,world};
    });
  }
}
