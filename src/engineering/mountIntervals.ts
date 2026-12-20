import type {Point} from '../local/developable/geometry';

export type Area={left:number;top:number;width:number;height:number};
type Interval=[number,number];
type Outline={points:Point[];width:number;height:number};
type Search={
  host:Outline;used:Area[];corners:number[];width:number;height:number;pad:number;
  minLeft:number;left?:number;top?:number;spend:(cost:number)=>boolean;
};

// The mounting frame is the stitch outline, with the *un-padded* upper left
// corner of the attachment as its moving origin. Configuration obstacles
// are open intervals: the pads may touch but never overlap.
function free(lo:number,hi:number,exclude:Interval[]){
  const spans:Interval[]=[];
  for(const [a,b] of exclude.sort(([a],[b])=>a-b)){
    if(b<=lo)continue;
    if(a>hi)break;
    if(a>=lo)spans.push([lo,a]);
    lo=b;
    if(lo>hi)break;
  }
  if(lo<=hi)spans.push([lo,hi]);
  return spans.sort(([a,b],[c,d])=>(d-c)-(b-a)||a-c);
}

function stations(bounds:Interval,contacts:number[]){
  const [lo,hi]=bounds;
  const inside=contacts.filter(x=>x>lo&&x<hi);
  const sorted=[...new Set([lo,...inside,hi])].sort((a,b)=>a-b);
  const mid=(lo+hi)/2;
  const gaps=sorted.slice(1).map((x,i)=>(x+sorted[i])/2);
  return new Set([mid,...sorted,...gaps].sort((a,b)=>Math.abs(a-mid)-Math.abs(b-mid)||a-b));
}

// At this station a boundary segment crossing the padded strip rules out
// one continuous interval of origins. Clip each segment to the strip first,
// including spans that would pass between all four corners of the footprint.
function boundaryIntervals(points:Point[],from:number,to:number,w:number,pad:number,blocked:Interval[]){
  for(let i=0;i<points.length;i++){
    let a=points[i],b=points[(i+1)%points.length];
    if(a.y>b.y)[a,b]=[b,a];
    if(b.y<=from||a.y>=to)continue;
    const at=(y:number)=>a.x+(b.x-a.x)*((y-a.y)/(b.y-a.y));
    const x=a.y<from?at(from):a.x,end=b.y>to?at(to):b.x;
    blocked.push([Math.min(x,end)-w-pad,Math.max(x,end)+pad]);
  }
}

// A narrow diagonal channel can fit only where opposing walls meet two
// different footprint corners. Intersect translated finite spans, never
// their infinite lines. Axial spans and vertices are covered by stations.
function* obliqueContacts(points:Point[],width:number,height:number,pad:number,spend:Search['spend']){
  const traces=[];
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length],dx=b.x-a.x,dy=b.y-a.y;
    if(!dx||!dy)continue;
    for(const x of [a.x+pad,a.x-width-pad])for(const y of [a.y+pad,a.y-height-pad]){
      for(const q of traces){
        if(!spend(1))return;
        const d=dx*q.dy-dy*q.dx;
        if(Math.abs(d)<1e-10)continue;
        const t=((q.x-x)*q.dy-(q.y-y)*q.dx)/d,u=((q.x-x)*dy-(q.y-y)*dx)/d;
        if(t>0&&t<1&&u>0&&u<1)yield y+t*dy;
      }
      traces.push({x,y,dx,dy});
    }
  }
}

/** Candidate coordinates only. The caller always rechecks the whole closed
 * footprint against the original contour, occupied areas, copy and folds. */
export function* mountingOrigins(search:Search){
  const {host,used,corners,width,height,pad,minLeft,left,top,spend}=search;
  const x:Interval=[Math.max(pad,minLeft),host.width-width-pad],y:Interval=[pad,host.height-height-pad];
  if(x[1]<x[0]||y[1]<y[0]||left!==undefined&&top!==undefined)return;
  if(!spend(host.points.length+used.length+corners.length+1))return;
  const verticals:Interval[]=corners.map(c=>[c-width,c]);
  const blocks=used.map(b=>({
    x:[b.left-width-pad,b.left+b.width+pad] as Interval,
    y:[b.top-height-pad,b.top+b.height+pad] as Interval,
  }));
  for(const axis of ['y','x','oblique'] as const){
    const transpose=axis==='x';
    if(transpose&&top!==undefined||!transpose&&left!==undefined||axis==='oblique'&&top!==undefined)continue;
    const points=transpose?host.points.map(p=>({x:p.y,y:p.x})):host.points;
    const [w,h,range,parallel,locked]=transpose?[height,width,x,y,left] as const:[width,height,y,x,top] as const;
    const norm=transpose?'x':'y',along=transpose?'y':'x';
    const levels=locked!==undefined?[locked]:axis==='oblique'?obliqueContacts(points,w,h,pad,spend):
      stations(range,[...points.flatMap(p=>[p.y+pad,p.y-h-pad]),...blocks.flatMap(b=>b[norm]),...(transpose?verticals.flat():[])]);
    for(const v of levels){
      if(v<range[0]||v>range[1]||transpose&&verticals.some(([a,b])=>a<v&&v<b))continue;
      if(!spend(points.length+blocks.length+verticals.length+1))return;
      const blocked=blocks.filter(b=>b[norm][0]<v&&v<b[norm][1]).map(b=>b[along]);
      if(!transpose)blocked.push(...verticals);
      boundaryIntervals(points,v-pad,v+h+pad,w,pad,blocked);
      for(const [a,b] of free(parallel[0],parallel[1],blocked)){
        for(const u of new Set([(a+b)/2,a,b])){
          if(!spend(points.length+1))return;
          yield transpose?{left:v,top:u}:{left:u,top:v};
        }
      }
    }
  }
}
