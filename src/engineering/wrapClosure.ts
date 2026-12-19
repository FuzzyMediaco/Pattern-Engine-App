import {pt,distance,type Point,type Geometry,sampleGeometry} from '../local/developable/geometry';
import type {ComponentForm} from '../local/developable/design';
import type {Feature,FeatureWork} from './featureWork';
import {buildForm} from '../local/developable/forms';
import {mark} from './mechanisms';

/** A developed frustum cut through one generator, with stock for a lap.
 * Top and bottom are the lengths of the actual cut rails BEFORE overlap.
 * The two fastener runs are radial, so the same cone closes at each row. */
export function sector(top:number,bottom:number,slant:number) {
  if(Math.min(top,bottom,slant)<40||Math.max(top,bottom,slant)>3000)
    throw Error('Specify two rim lengths and a slant from 40 to 3000 mm.');
  const angle=(bottom-top)/slant;
  if(Math.abs(angle)>Math.PI-.001||Math.abs(angle)>0&&Math.max(top,bottom)/Math.abs(angle)>25000)
    throw Error('Keep the sector under a half circle and its curve radius below 25 m. For a cylinder specify equal rims.');
  const radius=angle?top/angle:0;
  const raw=(u:number,v:number)=>angle?
    pt((radius+slant*v)*Math.sin((u-.5)*angle),(radius+slant*v)*Math.cos((u-.5)*angle)-radius):
    pt(top*u,slant*v);
  const a=raw(0,0),b=raw(1,0),c=raw(1,1),d=raw(0,1);
  const x0=Math.min(a.x,d.x),y0=Math.min(0,a.y);
  const flat=(u:number,v:number)=>{const p=raw(u,v);return pt(p.x-x0,p.y-y0)};
  const center=pt(0,-radius);
  const form:ComponentForm=angle?{kind:'outline',geometry:{version:1,start:a,edges:[
    {id:'top',kind:'arc',center,radians:-angle,to:b},{id:'right',kind:'line',to:c},
    {id:'bottom',kind:'arc',center,radians:angle,to:d},{id:'left',kind:'line',to:a}
  ]}}:{kind:'panel',width:top,height:slant,corner:0};
  return {top,bottom,slant,angle,flat,form};
}
type Stop={u:number;v:number};
export type LapCut = ReturnType<typeof sector> & {
  // v on the two continuous rails, in the same developed system as flat().
  trim?:{upper:Stop[],lower:Stop[],from:number,to:number};
};

export function rimDepth(stops:Stop[],u:number) {
  let lo=0,hi=stops.length-1;
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(stops[mid].u<=u)lo=mid;
    else hi=mid;
  }
  const a=stops[lo],b=stops[hi];
  return a.v+(b.v-a.v)*Math.min(1,Math.max(0,(u-a.u)/(b.u-a.u)));
}

// Recover the generator lines from the *issued outline*. The uncut bank
// endpoints fix the nominal cone and opening, even after local edge relief.
// Every paper sample must have a single inverse along its generator. A
// non-monotone rail, rotated cut or severed bank has no supported lap pose.
function contouredSector(g:Geometry):LapCut|undefined{
  const right=g.edges.findIndex(e=>e.id==='right'),left=g.edges.length-1;
  if(right<1||left-right<2||g.edges[left].id!=='left'||
     g.edges[left].kind!=='line'||g.edges[right].kind!=='line')return;
  const a=g.start,b=g.edges[right-1].to,c=g.edges[right].to,d=g.edges[left-1].to;
  const angle=2*Math.atan2(c.x-b.x,c.y-b.y);
  const slant=distance(b,c);
  if(Math.abs(angle)>=Math.PI-.001||slant<40)return;
  const factor=angle?angle/(2*Math.sin(angle/2)):1;
  const s=sector(distance(a,b)*factor,distance(d,c)*factor,slant);
  const original=buildForm(s.form).geometry;
  if([a,b,c,d].some((p,i)=>distance(p,i?original.edges[i-1].to:original.start)>.00001))return;
  const {points,ranges}=sampleGeometry(g);
  const rightPos=ranges.get('right')!,leftPos=ranges.get('left')!;
  const radius=angle?s.top/angle:0;
  const invert=({x,y}:Point):Stop=>{
    if(!angle)return {u:x/s.top,v:y/slant};
    const sign=Math.sign(angle);
    return {u:.5+Math.atan2(sign*x,sign*(y+radius))/angle,
      v:(sign*Math.hypot(x,y+radius)-radius)/slant};
  };
  const upper=points.slice(0,rightPos.start+1).map(invert);
  const lower=points.slice(rightPos.end,leftPos.start+1).reverse().map(invert);
  const levels=[...upper,...lower];
  if([upper,lower].some(rail=>rail.some(({u,v},i)=>!Number.isFinite(u+v)||u<-.0001||u>1.0001||
    v<-.0001||v>1.0001||(i>0&&u-rail[i-1].u<1e-8))))return;
  if(levels.some(({u})=>(rimDepth(lower,u)-rimDepth(upper,u))*slant<20))return;
  const off=[...upper.filter(o=>o.v>.0001),...lower.filter(o=>o.v<.9999)];
  const ox=Math.min(...points.map(p=>p.x)),oy=Math.min(...points.map(p=>p.y));
  const ox0=s.flat(0,0).x-a.x,oy0=s.flat(0,0).y-a.y;
  return {...s,flat:(u,v)=>{
    const t=s.flat(u,v);return pt(t.x-ox-ox0,t.y-oy-oy0);
  },trim:{upper,lower,from:Math.min(1,...off.map(o=>o.u)),to:Math.max(0,...off.map(o=>o.u))}};
}

export function readSector(form:ComponentForm):LapCut|undefined{
  if(form.kind==='panel'&&!form.corner)return sector(form.width,form.width,form.height);
  if(form.kind!=='outline')return;
  if(form.geometry.edges.length!==4)return contouredSector(form.geometry);
  const {start,edges}=form.geometry,[a,b,c,d]=edges;
  if(a.kind!=='arc'||b.kind!=='line'||c.kind!=='arc'||d.kind!=='line'||
      distance(a.center,c.center)>.00001||Math.abs(a.radians+c.radians)>.000001)return;
  const top=distance(start,a.center)*Math.abs(a.radians);
  const bottom=distance(b.to,c.center)*Math.abs(c.radians);
  const developed=sector(top,bottom,distance(a.to,b.to));
  const expected=developed.form;
  if(expected.kind!=='outline'||distance(expected.geometry.start,start)>.001||
    !edges.every((e,i)=>distance(e.to,expected.geometry.edges[i].to)<.001))return;
  return developed;
}

export function makeWrapClosure(w:FeatureWork,f:Feature<'wrapClosure'>,index:number){
  const host=f.panel,h=w.hosts.find(p=>p.panel.id===host);
  const cut=h&&readSector(h.panel.form);
  if(!h||!cut||h.panel.quantity!==1||w.base.fill||
    w.base.joins.some(j=>!j.overlay&&(j.a.panel===host||j.b.panel===host)))
    throw Error('Register the wrap on one unjoined sector or square-cornered rectangle and finish its entire perimeter.');
  const {top,bottom,slant,flat}=cut;
  const {count,hardwareMm:diameter,overlapMm:lap,fastener}=f;
  const narrow=Math.min(top,bottom),wide=Math.max(top,bottom),button=fastener==='button';
  const coverage=1-lap/narrow;
  const arcTop=top*coverage,arcBottom=bottom*coverage;
  const pad=diameter/2+5;
  const inset=Math.max(15,pad+6);
  const spacing=(slant-2*inset)/(count-1);
  const chord=2*pad+5;
  if(lap<2*pad+6||coverage<.62||spacing<chord||spacing>220||wide/narrow>3)
    throw Error('Allow at least '+(2*pad+6)+' mm overlap on the narrow rim, at most 38% of its length, and '+chord+'–220 mm between closures.');
  if(cut.trim&&(cut.trim.from<1-coverage||cut.trim.to>coverage))
    throw Error('Keep the full fastener overlap free of relief. Move the scoop away from both ends.');
  const stack=w.fullStack(host);
  if(!stack.some(k=>w.panels.some(p=>p.id===k&&p.material==='Interfacing')||w.base.panels.some(p=>p.id===k&&p.material==='Interfacing')))
    throw Error('Add full interfacing beneath the fastener rows on '+host+'.');
  if((w.thickness.get(host)??0)>Math.min(3,(narrow-lap)/100))
    throw Error('Use thinner backing on the wrap or allow for the bulk in the two rim lengths.');
  const marks:{left:Point;right:Point}[]=[];
  const u=lap/(2*narrow);
  for(let i=0;i<count;i++){
    const v=(inset+spacing*i)/slant;
    const left=flat(u,v),right=flat(1-u,v);
    for(const p of [left,right]){
      if(!w.reserve(h,0,{left:p.x-pad,top:p.y-pad,width:2*pad,height:2*pad},0))
        throw Error('Clear the space around wrap fastener '+(i+1)+'. Increase overlap or move the other attachment.');
    }
    const girth=arcTop+(arcBottom-arcTop)*v;
    marks.push({left,right});
    w.motion.push({kind:'lap',panel:host,copy:0,axis:[left.x,left.y],minMm:girth,maxMm:girth/coverage,
      positionsMm:[girth,girth/coverage],overlapMm:girth/coverage-girth,clearanceMm:Math.min(lap/2-pad,spacing/2-pad),
      hardwareMm:[diameter,diameter],checks:[{label:'Centre spacing less hardware diameter',clearanceMm:spacing-diameter}]});
  }
  const kind=button?'button':'snap',round=(x:number)=>+x.toFixed(1),keys=[host,...stack];
  w.prepare('Transfer the wrap marks '+index,'Use the pattern to mark both fastener rows on '+host+
    '. Work a test closure on the same layers before making any holes. Check that your fasteners suit the combined thickness.',keys);
  w.check('Set the wrap closures '+index,'With the finished outer face up, bring the right edge over the left. Match the rows from the top. '+
    (button?'Work the marked buttonholes through the upper flap. Test each hole with the actual button, then sew buttons to the lower flap.':
      'Set socket halves on the inside of the upper flap and studs facing out on the lower. Use matching dies and back each point as directed by the hardware maker.')+
    ' The closed stitch-line circumferences are '+round(arcTop)+' mm at the top and '+round(arcBottom)+' mm at the bottom.'+
    (cut.trim?' These circumferences describe the supported sections beside the relief. Bind the curved cutout without pulling it straight.':'')+
    ' Check the overlap and ease on a sample before setting hardware.',keys);
  w.hardware.push({item:button?'Wrap buttons':'Wrap snaps',quantity:count+(button?' buttons':' complete sets'),
    spec:diameter+' mm diameter. Match the grip length to the supported cloth. Test on a scrap.'});
  w.declarations.push(g=>{
    marks.forEach(({left,right},i)=>{
      const bar=(p:Point,width:number)=>[pt(p.x-width/2,p.y),pt(p.x+width/2,p.y)];
      mark(g,host,0,(button?'Button':'Stud')+' '+(i+1),bar(left,diameter));
      mark(g,host,0,(button?'Buttonhole':'Socket')+' '+(i+1),bar(right,diameter+(button?2:0)));
    });
    // Every pair is permanent hardware on two banks. It is deliberately not
    // a stitch joining the ends of the developed panel.

  });
}

export function lapDimensions(d:FeatureWork['base']){
  const result=[];
  for(const f of d.features??[]){
    if(f.kind!=='wrapClosure')continue;
    const host=d.panels.find(p=>p.id===f.panel);
    const s=host&&readSector(host.form);
    if(!s)continue;
    const fraction=1-f.overlapMm/Math.min(s.top,s.bottom);
    const a=s.top*fraction,b=s.bottom*fraction;
    const mm=(x:number)=>+x.toFixed(3);
    result.push({panel:f.panel,closedTopMm:mm(a),closedBottomMm:mm(b),slantMm:mm(s.slant),
      axialMm:mm(Math.sqrt(s.slant**2-((b-a)/(2*Math.PI))**2)),
      topLapMm:mm(s.top-a),bottomLapMm:mm(s.bottom-b),fastener:f.fastener,count:f.count});
  }
  return result;
}

/** Develop from finished rim circumferences. The same physical take-up
 * fraction applies at each row. Adding a constant to both flat lengths
 * would silently undersize the wider end of a taper. */
export function developedLap(a:number,b:number,axis:number,lap:number){
  if(Math.min(a,b,axis,lap)<=0)throw Error('Enter positive finished rim lengths, axial length and overlap.');
  const factor=1+lap/Math.min(a,b);
  return sector(a*factor,b*factor,Math.hypot(axis,(b-a)/(Math.PI*2)));
}
