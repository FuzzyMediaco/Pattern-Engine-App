import {measureRef} from '../local/graphBuilder';
import type {ConstructionJoin, ConstructionRef, UniversalPatternBundle as Pattern} from '../types/pattern';
import type {AssemblyStatus} from '../utils/assemblyPreview';

const ref=(e:ConstructionRef)=>e.piece+'.'+(e.copy+1);
type Link={to:string;edge:ConstructionJoin;sign:number};

// A traversal of matched rim rails must return to the same fabric face on
// orientable cloth. Report the cycle, not a blanket instruction to reverse
// every seam. Arbitrarily twisted surfaces can be intentional. Overlays and
// interior rails do not glue two mesh boundaries and are not parity edges.
export function conflictingLoop(joins:ConstructionJoin[]){
  const adjacency=new Map<string,Link[]>();
  for(const edge of joins){
    if(edge.a.kind!=='rim'||edge.b.kind!=='rim'||edge.overlay||edge.insertion)continue;
    for(const [u,v] of [[edge.a,edge.b],[edge.b,edge.a]]){
      const from=ref(u);
      if(!adjacency.has(from))adjacency.set(from,[]);
      adjacency.get(from)!.push({to:ref(v),edge,sign:edge.orientation==='same'?-1:1});
    }
  }
  const visited=new Map<string,{sign:number;via?:Link}>();
  const ancestors=(start:string)=>{
    const edges:ConstructionJoin[]=[];
    let link=visited.get(start)?.via;
    while(link){edges.push(link.edge);link=visited.get(link.to)?.via}
    return edges;
  };
  for(const root of adjacency.keys()){
    if(visited.has(root))continue;
    visited.set(root,{sign:1});
    const queue=[root];
    for(const node of queue)for(const {to,sign,edge} of adjacency.get(node)!){
      const next=visited.get(node)!.sign*sign;
      if(!visited.has(to)){
        visited.set(to,{sign:next,via:{to:node,edge,sign}});
        queue.push(to);
      }else if(visited.get(to)!.sign!==next){
        const a=ancestors(node),b=ancestors(to);
        while(a.length&&b.length&&a.at(-1)===b.at(-1)){a.pop();b.pop()}
        return [edge,...b,...a.reverse()];
      }
    }
  }
}

// Feed a rejected assembly back to the same designer. The actual copies and
// stitch spans can differ from the model rows after mirroring and chaining.
export function poseEvidence(p:Pattern, status:AssemblyStatus, previous:string[]=[]){
  const g=p.constructionGraph?.sizes.find(s=>s.size===p.baseSize);
  const d=p.draftSpec?.componentDesign;
  const reason=status.reason.replace(/[.\s]+$/,'').slice(0,235);
  const lines=['The physical assembly could not be reconstructed from this join network: '+reason+'.',
    'Preserve every functional component, lock and explicit direction. Resolve from the actual stitch endpoints.'];
  if(previous.includes(reason))lines.push('This failure recurred. Change the seam strategy. Do not just relabel, recolor or restage the same network.');
  if(!g)return lines.join(' ');
  const missing=new Set(p.pieces.filter(part=>status.missing.includes(part.name)).map(part=>part.pieceKey));
  const local=g.joins.filter(j=>missing.has(j.a.piece)||missing.has(j.b.piece));
  const conflict=conflictingLoop(g.joins);
  const groups=new Set(g.joins.filter(j=>j.overlay).map(j=>ref(j.a)));
  if(conflict){
    lines.push('Walking this seam cycle reverses the fabric face. Unless an intentional twist, check start/end correspondence and copy pairing on this cycle: '+conflict.map(j=>j.id).join('→').slice(0,150)+'.');
  }else if(d?.fill&&!g.finishes.length){
    lines.push('Trace a closed skin around each volume, align corners at the same stations on both sides, and leave the measured turning gap within a closing seam.');
  }else if(groups.size){
    lines.push('Inspect '+[...groups].slice(0,3).join(', ')+'. Trace the attachment through each ply. Distinguish a flat backing from an independent hanging or overlaid part.');
  }else if(status.kind==='technical'){
    lines.push('Only flat seams were reconstructed. Check which joined edges create depth and which edges must stay open.');
  }else if(g.joins.some(j=>j.mechanics==='gather')){
    lines.push('Check the folded run after take-up on each side. Ensure the receiving seam covers the entire gathered span, in order.');
  }else if(g.joins.length){
    lines.push('Walk the corners where two seams meet. Verify each adjoining end goes to the corresponding end on the same physical copy. Check the remaining openings.');
  }
  if(missing.size)lines.push('Unplaced cuts: '+[...missing].slice(0,5).join(', ').slice(0,160)+'.');
  // A rim position is a fractional boundary edge index. Walk the actual
  // stitch path from the origin to the start, then through the seam. A
  // seam crossing the origin can end beyond one perimeter.
  const pieces=new Map(p.pieces.map(c=>[c.pieceKey,c]));
  const edge=(e:ConstructionRef)=>{
    const piece=pieces.get(e.piece);
    if(!piece)return ref(e);
    try{
      const length=measureRef(e,piece);
      if(!Number.isFinite(length))return ref(e);
      if(e.kind==='line')return ref(e)+'[interior '+(+length.toFixed(2))+']';
      const start=e.start===0?0:measureRef({...e,start:0,end:e.start},piece);
      if(!Number.isFinite(start))return ref(e);
      return ref(e)+'['+(+start.toFixed(2))+'→'+(+(start+length).toFixed(2))+']';
    }catch{return ref(e)}
  };
  const list=conflict??(local.length?local:g.joins);
  const format=(j:ConstructionJoin)=>j.id+': '+edge(j.a)+' '+j.orientation+' '+edge(j.b)+(j.overlay?' overlay':'');
  const summary='Stitch stations in mm, copies numbered from 1: ';
  if(list.length&&lines.join(' ').length<1020){
    lines.push(summary);
    for(const j of list.slice(0,7)){
      const s=format(j);
      if(lines.join(' ').length+s.length>1190)break;
      lines.push(s);
    }
  }
  return lines.join(' ').slice(0,1200);
}
