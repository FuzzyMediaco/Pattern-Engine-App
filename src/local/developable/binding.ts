import {measureRef,rim} from '../graphBuilder';
import type {PatternPiece} from '../../types/pattern';
import type {Design,Endpoint} from './design';

type Rail={piece:PatternPiece;ref:ReturnType<typeof rim>};

// Match stations on occupied seam banks without ever linking two cuts
// because they happen to touch in a layout. Each separate opening needs
// its own pair of tails. Copies, partial seams and wraps retain identity.
export function bindingSchedule(d:Design,locate:(e:Endpoint)=>Rail){
  const edges=d.finishes.filter(f=>f.treatment==='bind');
  if(!edges.length)return;
  const parent=new Map<string,string>();
  function root(k:string){
    let node=k;
    while(parent.has(node))node=parent.get(node)!;
    if(k!==node)parent.set(k,node);
    return node;
  }
  function link(a:string,b:string){
    const p=root(a),q=root(b);
    if(p!==q)parent.set(p,q);
  }
  function ends({piece,ref}:Rail){
    const n=piece.verticesMm.length;
    return [ref.start,ref.end].map(v=>[ref.piece,ref.copy,Math.round((v%n)*1e6)%(n*1e6)].join(':'));
  }
  for(const j of d.joins){
    if(j.overlay||j.zipperMm||j.a.window||j.b.window)continue;
    const a=ends(locate(j.a)),b=ends(locate(j.b));
    if(j.orientation==='opposite')b.reverse();
    link(a[0],b[0]);link(a[1],b[1]);
  }
  const spans=edges.map(f=>{
    const rail=locate(f.edge);
    const [a,b]=ends(rail);
    link(a,b);
    return {a,length:measureRef(rail.ref,rail.piece)};
  });
  const runs=new Map<string,number>();
  for(const s of spans){
    const id=root(s.a);
    runs.set(id,(runs.get(id)??0)+s.length);
  }
  const length=spans.reduce((s,v)=>s+v.length,0);
  const endsMm=80*runs.size;
  const stockMm=50*Math.ceil((length+endsMm)/50);
  return {lengthMm:+length.toFixed(2),lengthsMm:[...runs.values()].map(n=>+n.toFixed(2)),endsMm,stockMm};
}
