import {traceRef} from '../local/graphBuilder';
import type {UniversalPatternBundle} from '../types/pattern';
import type {Surface,quadMesh} from './placement';

// Walk an outer band by its stitch-line coordinates. The actual registered
// box on each pad or tab must give a pure translation onto that surface.
// Rest pose represents the released stop, without gathering the band.
export function mountBandSurfaces(pattern:UniversalPatternBundle,surfaces:Surface[],closed:number[],
  draped:number[],thickness:number,mesh:typeof quadMesh){
  const strips=pattern.pieces.filter(p=>p.pieceKey.startsWith('rail-'));
  if(!strips.length)return true;
  const band=surfaces.find(s=>s.piece==='band'), graph=pattern.constructionGraph?.sizes.find(s=>s.size===pattern.baseSize);
  const piece=pattern.pieces.find(p=>p.pieceKey===band?.piece);
  if(!band||!graph||!piece)return false;
  const depth=piece.heightMm/2;
  const lap=band.paper.slice(0,band.columns+1).map(p=>p.x);
  for(const p of strips)for(let copy=0;copy<p.cutQty;copy++){
    const joins=graph.joins.filter(j=>j.a.piece===p.pieceKey&&j.a.copy===copy&&j.b.piece===band.piece&&
      j.b.copy===band.copy&&j.orientation==='same'&&j.overlay==='both');
    if(joins.length!==1||p.verticesMm.length!==4)return false;
    const {a,b}=joins[0],from=traceRef(a,p),to=traceRef(b,piece);
    if(from.length!==to.length||from.length<4)return false;
    const x=to[0].x-from[0].x,y=to[0].y-from[0].y;
    if(from.some((p,i)=>Math.hypot(p.x+x-to[i].x,p.y+y-to[i].y)>.01)||
        x<=0||y<0||x+p.widthMm>piece.widthMm||y+p.heightMm>depth)return false;
    const stations:number[]=[];
    const columns=Math.max(4,Math.ceil(p.widthMm/6));
    const shape=mesh(2,columns,(i,j)=>{
      const u=p.widthMm*j/columns,v=p.heightMm*i/2;
      const h=y+v;
      const k=lap.findIndex(value=>value>=x+u);
      const t=(x+u-lap[k-1])/(lap[k]-lap[k-1]);
      stations[j]=k-1+t;
      const id=closed.length/3;
      const offset=thickness*(p.fabricZone==='Interfacing'?-.6:2-h/depth);
      for(const space of [closed,draped]){
        const coord=(axis:number)=>space[band.particles[k-1]*3+axis]*(1-t)+space[band.particles[k]*3+axis]*t;
        const a=coord(0),b=coord(2),r=Math.hypot(a,b)||1;
        const d=(offset-thickness)/r;
        space.push(a*(1+d),-depth+h,b*(1+d));
      }
      return [id,{x:u,y:v}];
    });
    shape.triangles.reverse();
    surfaces.push({...shape,bandStations:stations,piece:p.pieceKey,copy,seams:[joins[0].id]});
  }
  return true;
}
