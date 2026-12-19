import type {ConstructionRef, PatternPiece, Point2D, UniversalPatternBundle as Pattern} from '../types/pattern';
import {locateRef,measureRef} from '../local/graphBuilder';

// Compare source contours in mm. Changing a polygon's start, drawing direction,
// point density, name or inventory order must not manufacture an alternative.
function profile(points:Point2D[]){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const {x,y} of points){
    left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
  }
  return {x:left,y:top,w:right-left,h:bottom-top,vs:points.map(p=>({x:p.x-left,y:p.y-top}))};
}
function leavesBoundary(a:Point2D[],b:Point2D[],mm:number){
  const r=mm*mm;
  // Include midpoints so moving an inward edge cannot hide between common vertices.
  const samples=Math.min(a.length,384);
  for(let k=0;k<samples;k++){
    const i=Math.floor(k*a.length/samples),p=a[i],next=a[(i+1)%a.length];
    samplesLoop:for(const f of [0,.5]){
      const x=p.x+(next.x-p.x)*f,y=p.y+(next.y-p.y)*f;
      for(let j=0;j<b.length;j++){
        const v=b[j],w=b[(j+1)%b.length];
        if(x<Math.min(v.x,w.x)-mm||x>Math.max(v.x,w.x)+mm||y<Math.min(v.y,w.y)-mm||y>Math.max(v.y,w.y)+mm)continue;
        const dx=w.x-v.x,dy=w.y-v.y;
        const t=Math.min(1,Math.max(0,((x-v.x)*dx+(y-v.y)*dy)/(dx*dx+dy*dy||1)));
        if((x-v.x-t*dx)**2+(y-v.y-t*dy)**2<=r)continue samplesLoop;
      }
      return true;
    }
  }
  return false;
}
function role(p:PatternPiece){return [p.fabricZone,p.cutQty,+p.mirror,+p.cutOnFold].join('/')}
function marks(p:PatternPiece,mm:number){
  const chain=(pts:Point2D[])=>pts.map(v=>[Math.round(v.x/mm),Math.round(v.y/mm)].join(',')).sort().join(';');
  return [p.darts.map(x=>chain([x.tip,x.leg1,x.leg2])).sort(),
    (p.constructionMarks??[]).filter(x=>x.kind==='placement'||x.kind==='opening').map(x=>[x.kind,x.copy,chain(x.points)].join(':')).sort()];
}
function seamMap(p:Pattern,labels:Map<string,number>){
  const pieces=new Map(p.pieces.map(x=>[x.pieceKey,x]));
  const mm=(n:number)=>Math.round(n*10);
  function interval(ref:ConstructionRef){
    const part=pieces.get(ref.piece);
    if(!part)throw Error('A seam lost its piece.');
    const points=[0,.5,1].map(f=>locateRef(ref,part,f).point).map(v=>mm(v.x)+','+mm(v.y)).sort();
    return [labels.get(ref.piece),ref.copy,mm(measureRef(ref,part)),...points].join('/');
  }
  const size=p.constructionGraph?.sizes[0];
  return JSON.stringify([size?.joins.map(j=>[...[interval(j.a),interval(j.b)].sort(),j.mechanics,j.orientation,j.easeRatio,j.overlay].join('|')).sort(),
    size?.finishes.map(f=>[interval(f.ref),f.kind,f.allowanceMm].join('|')).sort()]);
}
export function constructionDifference(prior:Pattern,next:Pattern,alternative=false){
  const old=prior.pieces,now=next.pieces;
  const aIndex=new Map(old.map((p,i)=>[p.pieceKey,i]));
  const bIndex=new Map<string,number>();
  const unused=new Set(old.map((_,i)=>i));
  let outlines=0,details=0;
  for(const b of now){
    let i=aIndex.get(b.pieceKey);
    if(i===undefined||!unused.has(i)){
      i=[...unused].find(n=>role(old[n])===role(b)&&Math.abs(old[n].widthMm-b.widthMm)<.1&&Math.abs(old[n].heightMm-b.heightMm)<.1);
    }
    if(i===undefined){outlines++;continue}
    unused.delete(i);
    bIndex.set(b.pieceKey,i);
    const a=old[i];
    if(a===b)continue;
    const tolerance=alternative?Math.max(.5,Math.min(a.widthMm,a.heightMm)*.006):.05;
    if(JSON.stringify(marks(a,tolerance))!==JSON.stringify(marks(b,tolerance)))details++;
    if(role(a)!==role(b)){outlines++;continue}
    if(a.pathD===b.pathD)continue;
    const p=profile(a.verticesMm),q=profile(b.verticesMm);
    if(Math.abs(p.w-q.w)>tolerance||Math.abs(p.h-q.h)>tolerance||
      leavesBoundary(p.vs,q.vs,tolerance)||leavesBoundary(q.vs,p.vs,tolerance))outlines++;
  }
  const topology=unused.size>0||bIndex.size!==now.length||seamMap(prior,aIndex)!==seamMap(next,bIndex);
  return {outlines,removed:unused.size,details,topology,changed:!!(outlines||unused.size||topology||details)};
}
