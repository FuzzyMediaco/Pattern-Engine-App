import type {PatternPiece} from '../types/pattern';
import {distance,geometryPath,pt,sampleGeometry,translateGeometry,type Geometry,type Point} from '../local/developable/geometry';
import type {TrouserPlan} from './plan';
import type {WaistPlan} from './trouserWaist';

type Curve=[Point,Point,Point,Point];
function cubic(id:string,[,control1,control2,to]:Curve) {
  return {kind:'cubic' as const,id,control1,control2,to};
}
function straight(id:string,to:Point) {return {kind:'line' as const,id,to}}

// Use a separate numerical approximation while solving, then independently
// measure the canonical adaptive stitch paths in GraphBuilder.
function length(points:Curve) {
  const [a,b,c,d]=points;
  let sum=0,last=a;
  for(let j=1;j<=80;j++){
    const t=j/80,s=1-t;
    const q=pt(...(['x','y'] as const).map(k=>a[k]*s*s*s+3*b[k]*s*s*t+3*c[k]*s*t*t+d[k]*t*t*t) as [number,number]);
    sum+=distance(last,q);
    last=q;
  }
  return sum;
}

function solve(target:number,f:(span:number)=>number,why:string) {
  let lo=0,hi=target;
  if(f(lo)>target+.01)throw Error(why);
  for(let i=0;i<28;i++){
    const m=(lo+hi)/2;
    if(f(m)<target)lo=m; else hi=m;
  }
  return (hi+lo)/2;
}

export function surface(size:string,key:string,name:string,geom:Geometry,qty:number,notes:string,
  grain:[Point,Point],mirror=false,interfacing=false) {
  const pts=sampleGeometry(geom).points;
  const x0=Math.min(...pts.map(p=>p.x)),y0=Math.min(...pts.map(p=>p.y));
  const geometry=translateGeometry(geom,-x0,-y0);
  const {points,ranges}=sampleGeometry(geometry);
  const widthMm=Math.max(...points.map(p=>p.x)),heightMm=Math.max(...points.map(p=>p.y));
  const pathD=geometryPath(geometry);
  const place=(p:Point)=>pt(p.x-x0,p.y-y0);
  const piece:PatternPiece={
    pieceKey:key,name,geometry,pathD,verticesMm:points,widthMm,heightMm,seamAllowancePathD:'',
    cutQty:qty,cutOnFold:false,mirror,
    fabricZone:interfacing?'Interfacing':'Main',...(interfacing&&{materialSpec:'Lightweight woven fusible or sew-in cotton support'}),
    grainlineStart:place(grain[0]),grainlineEnd:place(grain[1]),
    notches:[],darts:[],seamEdges:[],sewingNotes:notes,
    gradedContours:[{sizeLabel:size,dashArray:'none',strokeColor:'#432A38',points,pathD,geometry}]
  };
  return {piece,ranges,place};
}
export function strip(size:string,key:string,label:string,w:number,h:number,qty:number,note:string,support=false){
  const a=pt(0,0);
  return surface(size,key,label,{version:1,start:a,edges:[
    straight('outer',pt(w,0)),straight('right',pt(w,h)),straight('inner',pt(0,h)),straight('left',a)
  ]},qty,note,[pt(w*.18,h/2),pt(w*.82,h/2)],qty>1,support);
}
export type Surface=ReturnType<typeof surface>;

/** Draft two distinct leg shapes over common side & inseam rails. Each rise
 * is measured around its hook, rather than treated as a vertical drop. */
export function trouserBlock(size:string,m:TrouserPlan,w:WaistPlan) {
  const hip=m.seat+m.ease;
  const thigh=Math.max(m.thigh+.8*m.ease,hip/2+.104*m.seat);
  const extra=thigh-hip*.5;
  if(extra>.225*m.seat || thigh-m.thigh>.36*m.thigh)
    throw Error('Recheck the fullest circumference of one upper thigh against the seat. The leg and seat need compatible walking ease.');
  const hipLift=Math.min(100,m.seat*.079,(m.frontRise-w.depth)*.36,(m.backRise-w.depth)*.33);
  const amount=(thigh-m.hem)*.5;
  const inShift=amount*.57, outShift=amount-inShift, straightHem=42;
  const scoop=Math.min(m.inseam*.037,19);
  // Final vertical land allows the actual 30 mm hem to turn without taper.
  const inseam=(x:number,h:number):Curve=>[pt(x,0),pt(x+inShift*.56+scoop,h*.19),pt(x+inShift,h*.64),pt(x+inShift,h)];
  const H=solve(m.inseam-straightHem,h=>length(inseam(0,h)),'This flare needs a longer inseam.');
  const outer=(x:number):Curve=>[pt(x,0),pt(x,H*.25),pt(x-outShift,H*.67),pt(x-outShift,H)];
  function rise(rear:boolean){
    const riseLength=(rear?m.backRise:m.frontRise)-w.depth;
    const waist=(rear?w.rear:w.front)*.5;
    const hipWidth=hip*(rear?.258:.242);
    const fork=extra*(rear?.655:.345);
    const tilt=rear?Math.min(33,Math.max(6,(hipWidth-waist)*.25+23)):Math.min(13,Math.max(-4,(hipWidth-waist)*.2));
    // Keep the rise tangent to its lower hook, curving gently into the seat.
    const hook=(h:number):Curve=>[pt(-fork,0),pt(-fork*.40,0),pt(-tilt*.20,-hipLift+h*.20),pt(0,-hipLift)];
    const upper=solve(riseLength,h=>length(hook(h))+Math.hypot(h,tilt),
      'Measure the '+(rear?'back':'front')+' rise along the crotch seam up to the top of the band.');
    if(upper<55) throw Error('This combination leaves insufficient room above the crotch curve. Check both rise lengths along a comfortable trouser seam.');
    return {rear,waist,hipWidth,fork,center:pt(tilt,-hipLift-upper),hook:hook(upper),upper};
  }
  const front=rise(false),back=rise(true);
  const sideLength=(front.upper+back.upper)/2 + 7;
  function leg(section: ReturnType<typeof rise>){
    const {rear,waist,hipWidth,fork,center,hook}=section;
    const bad='These rise and waist measurements would make an abrupt side seam. Check the band circumference, seat and both rises along a pair of trousers.';
    const top=(x:number,y:number):Curve=>[center,pt(center.x+x*.34,center.y),pt(center.x+x*.66,y),pt(center.x+x,y)];
    const side=(x:number,drop:number):Curve=>[
      pt(x,-hipLift-drop),pt(x,-hipLift-.66*drop),pt(hipWidth,-hipLift-.3*drop),pt(hipWidth,-hipLift)];
    // Walk both waist and outer curve without unequal side seams. The centre
    // can dip or rise independently of the side, using the confirmed rises.
    let drop=sideLength, dx=waist;
    for(let i=0;i<10;i++){
      dx=solve(waist,x=>length(top(x,-hipLift-drop)),bad);
      drop=solve(sideLength,h=>length(side(center.x+dx,h)),bad);
    }
    if(drop<sideLength*.5 || dx<waist*.77) throw Error(bad);
    const waistLine=top(dx,-hipLift-drop),sideLine=side(center.x+dx,drop);
    if(Math.abs(length(waistLine)-waist)>.05) throw Error(bad);
    const inner=inseam(-fork,H), outerLine=outer(hipWidth);
    const hemY=H+straightHem, innerHem=pt(inner[3].x,hemY),outerHem=pt(outerLine[3].x,hemY);
    const crease=(outerHem.x+innerHem.x)/2;
    const geometry:Geometry={version:1,start:center,edges:[
      cubic('waist',waistLine),cubic('hip',sideLine),straight('seat',pt(hipWidth,0)),
      cubic('outer',outerLine),straight('outerLand',outerHem),straight('hem',innerHem),
      straight('innerLand',inner[3]),cubic('inner',[inner[3],inner[2],inner[1],inner[0]]),
      cubic('fork',hook),straight('rise',center)
    ]};
    const s=surface(size,rear?'trouserBack':'trouserFront',rear?'B · Back leg':'A · Front leg',geometry,2,
      'Cut one mirrored pair. Transfer waist, hip, crotch and knee checks. The plain hem includes 30 mm. Press the grain crease below the seat.',
      [pt(crease,H*.12),pt(crease,H*.78)],true);
    return {...s, hipLine:[s.place(pt(0,-hipLift)),s.place(pt(hipWidth,-hipLift))],
      thighLine:[s.place(pt(-fork,0)),s.place(pt(hipWidth,0))],crease:[s.place(pt(crease,6)),s.place(pt(crease,hemY))]};
  }
  return {front:leg(front),back:leg(back),hip,thigh};
}
