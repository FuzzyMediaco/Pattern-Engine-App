import type {UniversalPatternBundle as Pattern} from '../types/pattern';
import type {SewnPanel} from './placementClosed';

const tau=2*Math.PI;
type Domain={panels:SewnPanel[];count:number;rims:{ids:number[]}[]};

// A casing formed in the hem allowance does not shorten the stitch line.
// Any take-up or separate fastener still needs its own mechanism.
export function revolvedCandidate(pattern:Pattern){
  const d=pattern.draftSpec?.componentDesign;
  return d&&d.panels.length>=2&&d.panels.some(p=>p.form.kind==='frustum')&&
    d.panels.every(p=>['frustum','panel','outline'].includes(p.form.kind))&&
    d.joins.every(j=>j.orientation==='opposite')&&
    !d.drafting?.shaping?.some(s=>s.op!=='casing'&&s.op!=='hem'||s.takeUpMm!==0||
      s.rawMm!==s.finishedMm||!d.finishes.some(f=>f.edge.panel===s.panel&&f.edge.edge===s.edge&&
        f.treatment==='hem'&&f.allowanceMm===s.allowanceMm));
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
    const g=piece.geometry!;
    const {widthMm:w,heightMm:h}=piece;
    let local:{r:number;angle:number;y:number}[];
    if(form.kind==='frustum'&&form.largeDiameter!==form.smallDiameter){
      const arc=g.edges[0];
      if(arc.kind!=='arc'||arc.id!=='largeRimA'||form.smallDiameter<=0)return;
      const {center:c}=arc;
      const a=form.largeDiameter/2,b=form.smallDiameter/2;
      const slant=Math.hypot(form.axialLength,a-b),slope=(a-b)/slant;
      if(Math.abs(arc.radians-Math.PI*slope)>1e-6||
        Math.abs(Math.hypot(c.x-g.start.x,c.y-g.start.y)-a/slope)>.001)return;
      local=panel.paper.map(p=>{
        const dx=p.x-c.x,dy=c.y-p.y,radial=Math.hypot(dx,dy);
        const drop=(a/slope-radial)/slant;
        return {r:radial*slope,angle:Math.PI+Math.atan2(dx,dy)/slope,y:-drop*form.axialLength};
      });
    }else{
      // A straight run can continue the axis as a cylindrical section.
      // A single split cuff keeps its two unsewn side hems distinct.
      if(Math.abs(panel.area-w*h)>.01||piece.verticesMm.some(p=>p.x>.001&&p.x<w-.001&&p.y>.001&&p.y<h-.001))return;
      if(form.kind==='frustum'&&(Math.abs(w-Math.PI*form.largeDiameter)>.001||Math.abs(h-form.axialLength)>.001))return;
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
