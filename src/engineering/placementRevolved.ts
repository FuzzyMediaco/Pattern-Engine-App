import type {PatternPiece,UniversalPatternBundle as Pattern} from '../types/pattern';
import type {SewnPanel} from './placementClosed';

const tau=2*Math.PI;
type Domain={panels:SewnPanel[];count:number;rims:{ids:number[]}[]};

// A casing formed in the hem allowance does not shorten the stitch line.
// Any take-up or separate fastener still needs its own mechanism.
export function unchangedRims(pattern:Pattern){
  const d=pattern.draftSpec?.componentDesign;
  return !!d&&!d.drafting?.shaping?.some(s=>s.op!=='casing'&&s.op!=='hem'||s.takeUpMm!==0||
    !(s.rawMm>0&&s.rawMm===s.finishedMm)||!d.finishes.some(f=>f.edge.panel===s.panel&&f.edge.edge===s.edge&&
      f.treatment==='hem'&&f.allowanceMm===s.allowanceMm));
}

// Splitting a rail at closure stops produces a custom outline. Recover
// an annular sector from the actual arcs, irrespective of labels. Both
// straight sides may have extra stops but must remain radial.
function sector(piece:PatternPiece){
  const g=piece.geometry;
  if(!g)return;
  const arcs=g.edges.filter(e=>e.kind==='arc');
  if(arcs.length<2)return;
  const c=arcs[0].center,radius=(p:typeof c)=>Math.hypot(p.x-c.x,p.y-c.y);
  let outer=0,inner=0,left=0,right=0;
  let at=g.start,origin:typeof at|undefined;
  let prior=g.edges.at(-1)!;
  for(const e of g.edges){
    if(e.kind==='arc'){
      const r=radius(at);
      if(Math.hypot(c.x-e.center.x,c.y-e.center.y)>.001||Math.abs(radius(e.to)-r)>.001)return;
      if(e.radians>0){
        if(prior.kind==='line'){
          if(origin)return;
          origin=at;
        }
        outer||=r;right+=e.radians;if(Math.abs(r-outer)>.001)return;}
      else{inner||=r;left-=e.radians;if(Math.abs(r-inner)>.001)return;}
    }else if(e.kind!=='line'||Math.abs(radius(at)-radius(e.to))<Math.hypot(at.x-e.to.x,at.y-e.to.y)-1e-6)return;
    at=e.to;prior=e;
  }
  if(!origin||!(outer>inner&&inner>0&&right>0&&right<tau&&Math.abs(right-left)<1e-6))return;
  const slope=right/tau;
  return {c,outer,inner,slope,angle:Math.atan2(origin.x-c.x,c.y-origin.y)};
}
export function revolvedCandidate(pattern:Pattern){
  const d=pattern.draftSpec?.componentDesign;
  return d&&(d.panels.some(p=>p.form.kind==='frustum')||pattern.pieces.some(p=>sector(p)))&&
    d.panels.every(p=>['frustum','panel','outline'].includes(p.form.kind))&&
    d.joins.every(j=>j.orientation==='opposite')&&unchangedRims(pattern);
}

// Recover a radius, angle and axial distance for each material point from
// the flat sector. Joined rims fix the relative spin and axial offset of
// neighbouring sections. Nothing except actual stitch pairs is welded.
export function revolvedSeed(pattern:Pattern,{panels,count,rims}:Domain){
  if(rims.length!==2)return;
  const design=pattern.draftSpec!.componentDesign!;
  const sections=[];
  for(const panel of panels){
    const form=design.panels.find(p=>p.id===panel.piece)!.form;
    const piece=pattern.pieces.find(p=>p.pieceKey===panel.piece)!;
    const {widthMm:w,heightMm:h}=piece;
    let local:{r:number;angle:number;y:number}[];
    const annular=sector(piece);
    if(annular){
      const {c,outer,inner,slope,angle}=annular;
      const rise=Math.sqrt(1-slope*slope);
      if(form.kind==='frustum'&&(Math.abs(form.largeDiameter/2-outer*slope)>.001||
        Math.abs(form.smallDiameter/2-inner*slope)>.001||Math.abs(form.axialLength-(outer-inner)*rise)>.001))return;
      local=panel.paper.map(p=>{
        const dx=p.x-c.x,dy=c.y-p.y,radial=Math.hypot(dx,dy);
        const phi=Math.atan2(dx,dy)-angle;
        return {r:radial*slope,angle:((phi+tau+1e-8)%tau-1e-8)/slope,y:(radial-outer)*rise};
      });
    }else{
      // A straight run can continue the axis as a cylindrical section.
      // A single split cuff keeps its two unsewn side hems distinct.
      if(Math.abs(panel.area-w*h)>.01||piece.verticesMm.some(p=>p.x>.001&&p.x<w-.001&&p.y>.001&&p.y<h-.001))return;
      if(form.kind==='frustum'&&(form.largeDiameter!==form.smallDiameter||Math.abs(w-Math.PI*form.largeDiameter)>.001||Math.abs(h-form.axialLength)>.001))return;
      const split=panel.free.some(i=>Math.abs(panel.paper[panel.outline[i]].y-panel.paper[panel.outline[i+1]].y)>.001);
      const looseAtTop=panel.free.some(i=>panel.paper[panel.outline[i]].y<.001&&panel.paper[panel.outline[i+1]].y<.001);
      local=panel.paper.map(p=>{
        const gap=split?Math.min(.22*(looseAtTop?h-p.y:p.y),w*.03):0;
        const r=(w+gap)/tau;
        return {r,angle:(p.x+gap/2)/r,y:-p.y};
      });
    }
    if(local.some(p=>!(p.r>0&&p.angle>=-.001&&p.angle<=tau+.001)))return;
    sections.push({panel,local});
  }
  const x=Array<number>(3*count).fill(NaN);
  let placed=0;
  while(sections.length){
    const slot=placed?sections.findIndex(s=>s.panel.particles.some(k=>Number.isFinite(x[3*k]))):0;
    if(slot<0)return;
    const {local,panel}=sections.splice(slot,1)[0];
    const first=panel.particles.findIndex(k=>Number.isFinite(x[3*k]));
    const origin=first<0?0:3*panel.particles[first];
    const phase=first<0?0:Math.atan2(x[origin+2],x[origin])-local[first].angle;
    const offset=first<0?0:x[origin+1]-local[first].y;
    if(placed&&new Set(panel.particles.filter(id=>Number.isFinite(x[3*id]))).size<3)return;
    for(const [i,id] of panel.particles.entries()){
      const {r,angle,y}=local[i],k=3*id;
      const u=r*Math.cos(angle+phase),v=y+offset,z=r*Math.sin(angle+phase);
      if(Number.isFinite(x[k])){
        if(Math.hypot(u-x[k],v-x[k+1],z-x[k+2])>.16)return;
      }else{x[k]=u;x[k+1]=v;x[k+2]=z;}
    }
    placed++;
  }
  return x.every(Number.isFinite)?x:undefined;
}
