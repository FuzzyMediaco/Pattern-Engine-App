import type {Concept,Locks} from '../atelier/contract';
import {traceGeometry,type Freeform} from '../local/developable/freeform';
import {sampleGeometry,type Geometry} from '../local/developable/geometry';
import {lengthMm,lengthQuantity,normalizeFractions} from '../local/intakeDimensions';
import type {ConfirmedDraftSpec,UnitSystem,UniversalPatternBundle as Pattern} from '../types/pattern';

type Spec=ConfirmedDraftSpec;
type Side={sign:number;upper:boolean;mm:number};
const distance=String.raw`(\b${lengthQuantity})\s*[- ]?\s*(mm\b|cm\b|inches\b|inch\b|in\b|["″”])`;

// A relative displacement of a named end is neither a scale change
// nor a target for the bounding box. Require an unambiguous side and
// amount. The opposite extremum is measured against the fixed spine.
function reach(text:string,units:UnitSystem){
  const request=normalizeFractions(text);
  const move=/\b(top|upper|bottom|lower)\b/i.exec(request);
  if(!move||!/\b(?:extend|reach|push|move|lengthen|stretch|project|pull|outward|f[au]rther)\b/i.test(request)||
      !/\b(?:keep|leave|preserve|hold|fixed|unchanged|stay|only|without moving)\b/i.test(request)||
      /\b(?:shorter|less|inward|towards?|downward|upward|approximately|roughly|about|rotate|wide|tall|height|depth)\b/i.test(request))return;
  const measures=[...request.matchAll(new RegExp(distance,'gi'))];
  if(measures.length!==1)return;
  const mm=lengthMm(measures[0][1],measures[0][2],units);
  const upper=/top|upper/i.test(move[0]);
  const sign=/\bleft(?:ward)?\b/i.test(request)?-1:/\bright(?:ward)?\b/i.test(request)?1:0;
  if(mm>0&&Number.isFinite(mm)&&(sign||/\b(?:out|outward|outwards)\b/i.test(request)))
    return {upper,mm,sign};
}
function reachOf(g:Geometry,side:Side){
  const points=sampleGeometry(g).points;
  const xs=points.map(p=>side.sign*p.x),ys=points.map(p=>p.y);
  const origin=Math.min(...xs),low=Math.min(...ys),span=Math.max(...ys)-low;
  const pole=(upper:boolean)=>Math.max(...points.filter(p=>upper?p.y<=low+.42*span:p.y>=low+.58*span)
    .map(p=>side.sign*p.x))-origin;
  return {tip:pole(side.upper),fixed:pole(!side.upper),width:Math.max(...xs)-origin,span};
}
function profile(prior?:Spec){
  const design=prior?.componentDesign;
  if(!design?.freeform)return;
  const face=design.panels.find(p=>p.id==='face')?.form;
  if(face?.kind==='outline')return face.geometry;
}
const fartherProblem='Change only the selected end. Check the reach at the stitching line and keep the opposite end stationary.';
function verified(a:Geometry,b:Geometry,side:Side){
  const before=reachOf(a,side),after=reachOf(b,side);
  return [after.tip-before.tip-side.mm,after.fixed-before.fixed,after.span-before.span].every(d=>Math.abs(d)<=.02);
}
export function verifyReach(before:Pattern,after:Pattern,text:string){
  const side=reach(text,before.unitSystem);
  if(!side||!profile(before.draftSpec))return;
  const a=before.pieces.find(p=>p.pieceKey==='face')?.geometry;
  const b=after.pieces.find(p=>p.pieceKey==='face')?.geometry;
  if(!a||!b||!(side.sign?[side.sign]:[1,-1]).some(sign=>verified(a,b,{...side,sign})))throw Error(fartherProblem);
}

export function fitReach(c:Concept,prior:Spec|undefined,text:string,locks:Locks,notes:string[]){
  const t=c.tool;
  if(!prior||t.method!=='outline')return;
  const s=reach(text,prior.unitSystem),a=profile(prior);
  if(!s||!a)return;
  const shape:Freeform={kind:'freeform',contour:t.contour,smooth:t.smooth,construction:t.build,seamMm:6,openingMm:0};
  const b=traceGeometry(shape,c.width,c.height);
  if(!s.sign){
    // The designer picks which side points outwards. Compare displacement
    // relative to the other end so a global translation cannot decide it.
    const signal=(sign:number)=>{
      const u=reachOf(a,{...s,sign}),v=reachOf(b,{...s,sign});
      return v.tip-u.tip-(v.fixed-u.fixed);
    };
    const d=signal(1)-signal(-1);
    if(Math.abs(d)<s.mm*.3)throw Error('Indicate the direction of the local extension in the contour.');
    s.sign=Math.sign(d);
  }
  if(verified(a,b,s))return;
  const soft=a.edges.every(e=>e.kind==='quadratic');
  if((!soft&&a.edges.some(e=>e.kind!=='line'))||a.edges.length>44||t.details.length||
     prior.componentDesign?.ornaments?.length||t.build!==prior.componentDesign?.freeform)throw Error(fartherProblem);
  const controls=a.edges.map(e=>e.kind==='quadratic'?e.control:e.to);
  const y0=Math.min(...controls.map(p=>p.y)),y1=Math.max(...controls.map(p=>p.y));
  const old=reachOf(a,s);
  const origin=Math.min(...sampleGeometry(a).points.map(p=>s.sign*p.x));
  // Propagate movement to nearby handles of the same lobe. Preserve
  // the opposite half of the path, including its quadratic controls.
  const weights=controls.map(p=>{
    const y=(p.y-y0)/(y1-y0),along=s.upper?y:1-y;
    const ramp=Math.max(0,1-along/.44);
    const edge=Math.max(0,1-Math.max(0,old.tip-(p.x*s.sign-origin))/(.38*old.width));
    return ramp*edge;
  });
  const tryShift=(step:number)=>{
    const pts=controls.map((p,i)=>({x:p.x+step*weights[i]*s.sign,y:p.y}));
    const x0=Math.min(...pts.map(p=>p.x)),x1=Math.max(...pts.map(p=>p.x));
    const contour=pts.map(({x,y}):[number,number]=>[(x-x0)/(x1-x0),(y-y0)/(y1-y0)]);
    // Recover the true envelope, accounting for smoothing at the tip.
    const target={...shape,contour,smooth:soft};
    const geom=traceGeometry(target,x1-x0,y1-y0);
    const raw=soft?pts.map((p,i)=>{
      const q=pts[(i+1)%pts.length];
      return {x:(p.x+q.x)/2,y:(p.y+q.y)/2};
    }):pts;
    const curve=soft?{...geom,start:raw.at(-1)!,edges:pts.map((p,i)=>({
      id:'q'+i,kind:'quadratic' as const,control:p,to:raw[i]}))}:geom;
    const width=reachOf(curve,s).width;
    const next=traceGeometry(target,width,old.span);
    return {contour,width,next,delta:reachOf(next,s).tip-old.tip};
  };
  let lo=0,hi=s.mm*1.4,trial=tryShift(hi);
  while(trial.delta<s.mm&&hi<4*s.mm){hi*=1.4;trial=tryShift(hi)}
  for(let i=0;i<16&&!verified(a,trial.next,s);i++){
    const step=(lo+hi)/2;
    trial=tryShift(step);
    if(trial.delta<s.mm)lo=step;else hi=step;
  }
  if(!verified(a,trial.next,s)||trial.width>1800||
     (locks.width!==undefined&&Math.abs(trial.width-locks.width)>.1)||
     (locks.height!==undefined&&Math.abs(old.span-locks.height)>.1))throw Error(fartherProblem);
  c.width=trial.width;c.height=old.span;t.smooth=soft;t.contour=trial.contour;
  notes.push('Adjusted the selected end by '+s.mm+' mm on the stitch curve and checked the opposite reach.');
}
