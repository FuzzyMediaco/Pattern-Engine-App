import {buildForm} from '../local/developable/forms';
import {sampleGeometry,type Point} from '../local/developable/geometry';
import type {Design,Endpoint} from '../local/developable/design';
import type {Concept,Locks} from '../atelier/contract';
import {compileProgram,type ProgramTool} from './program';

type Box={left:number;right:number;top:number;bottom:number};
const near=(a:number,b:number)=>Math.abs(a-b)<.001;

// Register finished stitch outlines, never cutting bounds or the draped pose.
// Only infer the axes when the pieces tile without folding, rotation, overlaps,
// easing or separate subassemblies. Unproven spans stay with the designer.
export function joinedSpan(d:Design){
  if(!d.drafting||d.panels.length<2||d.joins.length!==d.panels.length-1||d.fill||d.features?.length||
    d.drafting.shaping?.length||d.drafting.separate.length||d.drafting.states?.length||
    !d.finishes.length||d.finishes.some(f=>f.treatment!=='bind'))return;
  const tiles=new Map<string,ReturnType<typeof sampleGeometry>>();
  for(const p of d.panels){
    if(p.quantity!==1||p.mirror||!['panel','outline'].includes(p.form.kind))return;
    tiles.set(p.id,sampleGeometry(buildForm(p.form).geometry));
  }
  function ends(e:Endpoint){
    if(e.walk||e.window||e.through||e.copy)return;
    const s=tiles.get(e.panel),r=s?.ranges.get(e.edge);
    if(!s||!r||r.end!==r.start+1)return;
    const a=s.points[r.start],b=s.points[r.end%s.points.length];
    if(!near(a.x,b.x)&&!near(a.y,b.y))return;
    return [a,b];
  }
  const graph=new Map<string,{to:string;shift:Point}[]>();
  function link(id:string,to:string,from:Point,dest:Point){
    const list=graph.get(id)??[];
    list.push({to,shift:{x:from.x-dest.x,y:from.y-dest.y}});
    graph.set(id,list);
  }
  for(const j of d.joins){
    if(j.mode!=='match'||j.orientation!=='opposite'||j.overlay||j.zipperMm||j.turningGapMm||
      j.intervals?.length||j.ratio&&j.ratio!==1)return;
    const a=ends(j.a),b=ends(j.b);
    if(!a||!b||!near(a[1].x-a[0].x,b[0].x-b[1].x)||!near(a[1].y-a[0].y,b[0].y-b[1].y))return;
    link(j.a.panel,j.b.panel,a[0],b[1]);
    link(j.b.panel,j.a.panel,b[1],a[0]);
  }
  const offsets=new Map([[d.panels[0].id,{x:0,y:0}]]);
  const bounds:Box[]=[];
  for(const [id,point] of offsets){
    for(const {to,shift} of graph.get(id)??[]){
      if(!offsets.has(to))offsets.set(to,{x:point.x+shift.x,y:point.y+shift.y});
    }
    const vertices=tiles.get(id)!.points;
    const x=vertices.map(p=>p.x+point.x),y=vertices.map(p=>p.y+point.y);
    const box={left:Math.min(...x),right:Math.max(...x),top:Math.min(...y),bottom:Math.max(...y)};
    if(bounds.some(b=>Math.min(box.right,b.right)-Math.max(box.left,b.left)>.001&&
        Math.min(box.bottom,b.bottom)-Math.max(box.top,b.top)>.001))return;
    bounds.push(box);
  }
  if(bounds.length!==tiles.size)return;
  const span=(a:keyof Box,b:keyof Box)=>Math.round((Math.max(...bounds.map(t=>t[b]))-Math.min(...bounds.map(t=>t[a])))*100)/100;
  return {width:span('left','right'),height:span('top','bottom')};
}

// A literal panel edit can leave the parent's design measurements in place.
// Require a proven parent measurement, then recompile at the measured values
// and compare the physical construction so a formula never scales twice.
export function reconcileSpan(c:Concept,prior:Design,current:Design,locks:Locks,allowance:number,notes:string[]){
  if(c.tool.method!=='program'||!prior.drafting)return current;
  const prev=joinedSpan(prior),next=joinedSpan(current);
  if(!prev||!next)return current;
  const measure={width:c.width,height:c.height,depth:c.depth};
  const changes:string[]=[];
  for(const axis of ['width','height'] as const){
    const old=prior.drafting.dimensions[axis],value=next[axis],fixed=locks[axis];
    if(Math.abs(prev[axis]-old)>.08)continue;
    if(fixed!==undefined&&Math.abs(value-fixed)>.08)
      throw Error('Joined '+axis+' is '+value+' mm. Keep the confirmed '+fixed+' mm by adjusting the contributing panels.');
    if(Math.abs(value-c[axis])<=.08)continue;
    if(Math.abs(old-c[axis])>.08||value<20||value>1800)
      throw Error('Joined '+axis+' is '+value+' mm. Reconcile the actual stitch lines with the requested size.');
    measure[axis]=fixed??value;
    changes.push(axis+' '+old+' → '+measure[axis]+' mm');
  }
  if(!changes.length)return current;
  const updated=compileProgram(c.tool as ProgramTool,measure,allowance,c.material);
  const cuts=(d:Design)=>JSON.stringify({...d,drafting:undefined});
  if(cuts(current)!==cuts(updated))
    throw Error('The panels depend on the overall size. Update the dimension formula and the affected panel together.');
  Object.assign(c,measure);
  notes.push('Measured the joined outline from its stitch lines. '+changes.join(', ')+'.');
  return updated;
}
