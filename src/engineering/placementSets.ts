import type {UniversalPatternBundle as Pattern} from '../types/pattern';
import type {OpenPlacement} from './placementOpen';
import type {CushionPlacement} from './placement';

const invalid=(detail:string):never=>{throw Error(detail)};
const tag=({piece,copy}:{piece:string;copy:number})=>piece+':'+copy;

// A disconnected cut is an error unless the source program and actual
// sewing graph both give it a separate root. Split *after* drafting, so
// dependencies, placement marks and easing remain as issued on paper.
export function splitSet(p:Pattern){
  const spec=p.draftSpec!,d=spec.componentDesign!,draft=d.drafting!;
  const graph=p.constructionGraph?.sizes.find(g=>g.size===p.baseSize);
  if(!graph||graph.blockers.length||!p.validation.passed||
     !draft.separate.length||draft.separate.length>8||draft.separate.length!==graph.separateItems?.length||
     graph.separateItems.some((root,i)=>root.copy!==0||root.piece!==draft.separate[i]))
    return invalid('Check the independent items against the issued cutting list.');
  const roots=[p.pieces[0].pieceKey,...draft.separate];
  const neighbours=new Map<string,Set<string>>();
  for(const master of p.pieces)for(let i=0;i<master.cutQty;i++)
    neighbours.set(master.pieceKey+':'+i,new Set());
  // A common master spanning several components needs explicit remapping
  // of its copy numbers before it can be solved in isolation.
  for(const {a,b} of graph.joins){
    if(!neighbours.has(tag(a))||!neighbours.has(tag(b)))return invalid('Check the copies in the separate assemblies.');
    neighbours.get(tag(a))!.add(tag(b));neighbours.get(tag(b))!.add(tag(a));
  }
  const component=new Map<string,number>();
  for(const [i,piece] of roots.entries()){
    const pending=new Set([piece+':0']);
    for(const id of pending){
      if(!neighbours.has(id)||component.has(id))return invalid('A separate item has a fixed attachment to another assembly.');
      component.set(id,i);
      for(const other of neighbours.get(id)!)pending.add(other);
    }
  }
  if(component.size!==neighbours.size||p.pieces.some(master=>Array.from({length:master.cutQty},(_,copy)=>
      component.get(master.pieceKey+':'+copy)).some(i=>i!==component.get(master.pieceKey+':0'))))
    return invalid('Use an independent cutting master for each item.');
  const groups=roots.map((_,i)=>{
    const owns=(key:string)=>component.get(key+':0')===i;
    const pieces=p.pieces.filter(q=>owns(q.pieceKey));
    const panels=d.panels.filter(q=>owns(q.id));
    if(panels.length!==pieces.length||d.joins.some(({a,b})=>owns(a.panel)!==owns(b.panel))||
      graph.openings.some(o=>o.refs.some(r=>owns(r.piece))&&!o.refs.every(r=>owns(r.piece))))
      return invalid('Keep all edges of an opening on the same assembly.');
    const design={...d,panels,joins:d.joins.filter(j=>owns(j.a.panel)),finishes:d.finishes.filter(f=>owns(f.edge.panel)),
      drafting:{...draft,separate:[]}};
    if(d.fill&&!design.joins.some(j=>j.turningGapMm))
      return invalid('Provide turning access in each independent filled item.');
    const size={...graph,joins:graph.joins.filter(j=>owns(j.a.piece)),separateItems:[],
      finishes:graph.finishes.filter(f=>owns(f.ref.piece)),openings:graph.openings.filter(o=>o.refs.some(r=>owns(r.piece))),
      brief:{...graph.brief,componentDesign:design}};
    return {...p,pieces,draftSpec:{...spec,componentDesign:design},constructionGraph:{version:1 as const,sizes:[size]}};
  });
  if(groups.reduce((n,s)=>n+s.draftSpec.componentDesign.panels.length,0)!==d.panels.length)
    return invalid('One or more paper panels have no associated item.');
  return groups;
}

// Use an independent coordinate range for each item. Both extrema of the
// relaxation share one translation, so the parts stay apart during playback.
// Do not scale the pieces or let a successful pose stand in for another.
function combine(poses:(OpenPlacement|CushionPlacement)[]){
  const size=poses.reduce((s,p)=>s+p.rest.length,0);
  if(!size||size>3*20000)throw Error('This set exceeds the particle budget for simultaneous display.');
  const rest=new Float32Array(size),finished=new Float32Array(size);
  const metrics={...poses[0].metrics},shift:number[]=[];
  let n=0,right=0,height=0;
  for(const [i,pose] of poses.entries()){
    const final='filled' in pose?pose.filled:pose.draped;
    const m=pose.metrics;
    if(!pose.rest.every(Number.isFinite)||!final.every(Number.isFinite)||pose.rest.length!==final.length||
       final.length!==3*m.particles||m.pressure!==metrics.pressure||m.intersections||m.rmsStrain>.09||m.maxStrain>.8)
      throw Error('Settle every independent surface before showing the set.');
    if(i){
      for(const key of ['maxStrain','rmsStrain','penetrationMm','surfacePenetrationMm','ticks'] as const)
        metrics[key]=Math.max(metrics[key],m[key]);
      for(const key of ['contacts','faceContacts','intersections','corrections','particles'] as const)
        metrics[key]+=m[key];
    }
    let low=Infinity,high=-Infinity,foot=Infinity,top=-Infinity;
    for(let j=0;j<final.length;j+=3){
      foot=Math.min(foot,final[j+1]);top=Math.max(top,final[j+1]);
      low=Math.min(low,pose.rest[j],final[j]);high=Math.max(high,pose.rest[j],final[j]);
    }
    rest.set(pose.rest,n);finished.set(final,n);
    shift.push(n/3);
    const left=right+(i?35:0);
    height=Math.max(height,top-foot);
    for(let j=n;j<n+final.length;j+=3){
      rest[j]+=left-low;finished[j]+=left-low;
      rest[j+1]-=foot;finished[j+1]-=foot;
    }
    right=left+high-low;
    n+=final.length;
  }
  for(let j=0;j<n;j+=3){
    rest[j]-=right/2;finished[j]-=right/2;
    rest[j+1]-=height/2;finished[j+1]-=height/2;
  }
  return {metrics,rest,finished,shift};
}
export function openSet(poses:OpenPlacement[]):OpenPlacement{
  const {metrics,rest,finished,shift}=combine(poses);
  const panels=poses.flatMap((p,i)=>p.panels.map(q=>({...q,particles:q.particles.map(id=>id+shift[i])})));
  return {panels,rest,draped:finished,tolerance:Math.max(...poses.map(s=>s.tolerance)),
    metrics:{...metrics,rims:poses.reduce((n,s)=>n+s.metrics.rims,0),seamGapMm:Math.max(...poses.map(s=>s.metrics.seamGapMm))}};
}
export function closedSet(poses:CushionPlacement[]):CushionPlacement{
  const {metrics,rest,finished,shift}=combine(poses);
  const panels=poses.flatMap((p,i)=>p.panels.map(q=>({...q,particles:q.particles.map(id=>id+shift[i])})));
  return {panels,rest,filled:finished,metrics};
}
