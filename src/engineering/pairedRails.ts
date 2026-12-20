import type {Design,Endpoint} from '../local/developable/design';
import {distance,sampleGeometry,type Point} from '../local/developable/geometry';
import type {ProgramTool} from './programSchema';

type Side={key:string;edge:string;path:Point[]};
type Direction='same'|'opposite';
type Joint={a:Side;b:Side;orientation:Direction};
type Conflict={legs:Joint[];first:Joint;second:Joint;miss:number;direction:Direction};
const handle=(s:Side)=>s.key+'.'+s.edge;
const key=(r:Endpoint)=>r.panel+'.'+(r.copy+1);
const mm=.001;

// Gauge a whole set of stitch curves against a *single* rigid development.
// Clockwise paper outlines on opposing faces either have the same traversal
// or require a reflection and the reverse traversal. Never infer from a name,
// equal lengths or one unconstrained rail.
function registers(group:Joint[],direction:Direction){
  const sign=direction==='same'?1:-1;
  const source=group[0].a.path,target=group[0].b.path;
  const p=source[0],q=source.at(-1)!;
  const a=target[sign===1?0:target.length-1],b=target[sign===1?target.length-1:0];
  const span=distance(p,q);
  if(span<1||Math.abs(span-distance(a,b))>mm)return false;
  const u=(q.x-p.x)/span,v=(q.y-p.y)/span;
  const f=(b.x-a.x)/span,g=(b.y-a.y)/span;
  let lateral=0;
  for(const {a:{path:x},b:{path:y}} of group){
    if(x.length!==y.length)return false;
    for(const [i,k] of x.entries()){
      const t=(k.x-p.x)*u+(k.y-p.y)*v,s=sign*((k.y-p.y)*u-(k.x-p.x)*v);
      const r=y[sign===1?i:y.length-1-i];
      if(Math.hypot(a.x+t*f-s*g-r.x,a.y+t*g+s*f-r.y)>mm)return false;
      lateral=Math.max(lateral,Math.abs(s));
    }
  }
  return lateral>1;
}

function conflict(legs:Joint[]):Conflict|undefined{
  if(legs.length<2)return;
  for(let i=0;i<legs.length;i++)for(let j=i+1;j<legs.length;j++){
    const first=legs[i],second=legs[j];
    for(const k of [0,-1]){
      if(distance(first.a.path.at(k)!,second.a.path.at(-1-k)!)>mm)continue;
      const map=(leg:Joint,end:number)=>leg.b.path.at(leg.orientation==='same'?end:-1-end)!;
      const miss=distance(map(first,k),map(second,-1-k));
      if(miss<1)continue;
      // Both sides must have that same shared corner, under exactly
      // one correspondence. A deliberate twist or a free dart is not
      // a correspondence that can be inferred from the adjacent cuts.
      const same=registers(legs,'same'),opposite=registers(legs,'opposite');
      if(same===opposite)return;
      return {legs,first,second,miss,direction:same?'same':'opposite'};
    }
  }
}

function conflicts(d:Design){
  if(!d.finishes.length||d.fill||d.joins.length<2||d.joins.length>180||d.panels.length>24||
     d.joins.some(j=>j.mode!=='match'||j.overlay||j.zipperMm||j.turningGapMm||j.intervals))return [];
  const outlines=new Map<string,ReturnType<typeof sampleGeometry>>();
  for(const p of d.panels){
    if(p.form.kind!=='outline')return [];
    outlines.set(p.id,sampleGeometry(p.form.geometry));
  }
  function side(r:Endpoint){
    const g=outlines.get(r.panel),range=g?.ranges.get(r.edge);
    if(!g||!range||r.through||r.window||r.walk)return;
    const {start,end}=range,path=g.points.slice(start,end);
    path.push(g.points[end%g.points.length]);
    return {key:key(r),edge:r.edge,path};
  }
  const groups=new Map<string,Joint[]>();
  for(const j of d.joins){
    const x=side(j.a),y=side(j.b);
    if(!x||!y||x.key===y.key)return [];
    const [a,b]=x.key<y.key?[x,y]:[y,x];
    const id=a.key+'/'+b.key,legs=groups.get(id)??[];
    legs.push({a,b,orientation:j.orientation});
    groups.set(id,legs);
  }
  return [...groups.values()].map(conflict).filter(r=>!!r);
}

export function cornerDiagnostic(d:Design){
  const [failure]=conflicts(d);
  if(!failure)return;
  const {first,second,miss,direction}=failure;
  return 'The shared corner of '+handle(first.a)+' and '+handle(second.a)+' maps to points '+
    Number(miss.toFixed(2))+' mm apart on '+first.b.key+'. Use orientation "'+direction+
    '" for their matching edges to keep the corner together.';
}

// A proposed seam can omit its traversal. Make the inferred value explicit
// on the editable source before recompiling notches, steps and the 3D mesh.
// Never reinterpret the instructions on an issued or user-edited design.
export function registerPairedRails(tool:ProgramTool,d:Design,request:string){
  if(!tool.joins||tool.joins.length!==d.joins.length||tool.features?.length||tool.states?.length||
    tool.joins.some(j=>j.notches||j.chain||j.a.includes('*')||j.b.includes('next'))||
    /\b(?:twist\w*|offset|stagger\w*|spiral|misalign\w*|reverse\w*|crossed|orientation|registration)\b/i.test(request))return;
  const failures=conflicts(d);
  if(!failures.length)return;
  const canonical=(ref:string)=>{
    const [id,copy,edge]=ref.split('.');
    return edge?ref:id+'.1.'+copy;
  };
  const joins=structuredClone(tool.joins);
  for(const {legs,direction} of failures)for(const leg of legs){
    const [a,b]=[handle(leg.a),handle(leg.b)];
    const match=joins.find(j=>canonical(j.a)===a&&canonical(j.b)===b||canonical(j.a)===b&&canonical(j.b)===a);
    if(!match||match.orientation&&match.orientation!==direction)return;
    match.orientation=direction;
  }
  return {...tool,joins};
}
