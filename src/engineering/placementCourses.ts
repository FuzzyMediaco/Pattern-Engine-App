import type {UniversalPatternBundle as Pattern,PatternPiece,ConstructionRef} from '../types/pattern';
import {registeredCutsMatch,type OpenPlacement} from './placementOpen';
import {relaxCloth,type Swatch} from '../local/developable/clothRelax';
import type {quadMesh} from './placement';

// Walk the physical stitch intervals to recover connected bands of fabric.
// Side seams orient each course. Only a named gather can change the length
// between neighbouring courses. A panel can span all or a fraction of a turn.
type Patch={piece:PatternPiece;copy:number;seams:string[];next?:Patch;below?:Patch;above?:Patch};
export function placeCourses(pattern:Pattern,swatch:Swatch,mesh:typeof quadMesh):OpenPlacement|undefined{
  const d=pattern.draftSpec?.componentDesign;
  const g=pattern.constructionGraph?.sizes.find(s=>s.size===pattern.baseSize);
  if(!g||!pattern.validation.passed||!d?.drafting||d.fill||d.fit||d.freeform||d.patchPocket||
    d.features?.length||d.motion?.length||d.lofts?.length||d.insertFrame||d.ornaments?.length||
    d.embroidery?.length||d.drafting.separate.length||d.drafting.states?.length||pattern.draftSpec?.closures?.length||
    d.joins.some(j=>j.zipperMm||j.turningGapMm||j.orientation!=='opposite'||j.overlay||j.a.window||j.b.window)||
    d.drafting.shaping?.some(s=>s.takeUpMm!==0||!['hem','casing'].includes(s.op)||!d.finishes.some(f=>
      f.edge.panel===s.panel&&f.edge.edge===s.edge&&f.treatment==='hem'&&f.allowanceMm===s.allowanceMm))||
    !registeredCutsMatch(pattern,false,undefined,true))return;
  const patches:Patch[]=[];
  for(const piece of pattern.pieces){
    const {widthMm:w,heightMm:h,verticesMm:v}=piece;
    if(v.length!==4||w<40||h<20||v.some((p,i)=>Math.abs(p.x-(i===1||i===2?w:0))>.001||Math.abs(p.y-(i>1?h:0))>.001))return;
    for(let copy=0;copy<piece.cutQty;copy++)patches.push({piece,copy,seams:[]});
  }
  if(!patches.length||patches.length>24)return;
  const claimed=new Set<string>();
  const resolve=(r:ConstructionRef)=>{
    if(r.kind!=='rim'||r.start+1!==r.end||!Number.isInteger(r.start)||r.start<0||r.start>3)return;
    const key=[r.piece,r.copy,r.start].join('/');
    if(claimed.has(key))return;
    claimed.add(key);
    return patches.find(p=>p.piece.pieceKey===r.piece&&p.copy===r.copy);
  };
  for(const j of g.joins){
    const {a,b}=j;
    const A=resolve(a),B=resolve(b);
    if(!A||!B||a.kind!=='rim'||b.kind!=='rim'||Math.abs(a.start-b.start)!==2)return;
    A.seams.push(j.id);if(A!==B)B.seams.push(j.id);
    const [first,last]=a.start<b.start?[A,B]:[B,A];
    if(a.start%2){
      if(j.mechanics!=='match'||Math.abs(A.piece.heightMm-B.piece.heightMm)>.001)return;
      first.next=last;
    }else{
      const ratio=A.piece.widthMm/B.piece.widthMm;
      if(Math.abs(ratio-j.easeRatio)>1e-5||first.piece.widthMm<last.piece.widthMm||
        first.piece.widthMm>last.piece.widthMm*4||(ratio!==1&&j.mechanics!=='gather'))return;
      first.above=last;last.below=first;
    }
  }
  for(const {ref} of g.finishes)if(!resolve(ref)||ref.kind!=='rim'||ref.start%2)return;
  if(claimed.size!==4*patches.length)return;
  const courses:Patch[][]=[],seen=new Set<Patch>();
  let start=patches.find(p=>!p.above);
  while(start){
    const row:Patch[]=[];
    let p:Patch|undefined=start;
    const prev=courses.at(-1);
    do{
      if(!p||seen.has(p)||p.above!==prev?.[row.length]||p.piece.widthMm!==start.piece.widthMm||
        !!p.below!==!!start.below)return;
      seen.add(p);row.push(p);p=p.next;
    }while(p!==start);
    if(prev&&prev.length!==row.length)return;
    courses.push(row);start=start.below;
  }
  if(seen.size!==patches.length||courses.length<2)return;
  const n=courses[0].length;
  // The top of the next row shares the previous hem particle for particle.
  // The folds below it recover the uncompressed length of the cloth. Seed
  // four nodes per pleat, solving the radial excursion from the chord.
  const cols=4*Math.max(3,Math.min(Math.ceil(25/n),Math.ceil(courses.at(-1)![0].piece.widthMm/88)));
  const count=cols*n,half=Math.PI/count;
  const initial:number[]=[],fixed=new Set<number>(), panels:OpenPlacement['panels']=[];
  let y=courses.reduce((s,row)=>s+row[0].piece.heightMm,0)*.5;
  let radius=courses[0][0].piece.widthMm/cols/(2*Math.sin(half));
  let last:number[]=[];
  for(const [i,row] of courses.entries()){
    const {widthMm:w,heightMm:h}=row[0].piece;
    const rest=w/cols,previous=i?courses[i-1][0].piece.widthMm:w;
    const r0=radius;
    const rows=Math.max(3,Math.min(28,Math.ceil(h/Math.max(18,rest*1.45))));
    radius=Math.min(w/cols/(2*Math.sin(half)),r0+h*.33);
    const drop=Math.sqrt(h*h-(radius-r0)**2);
    if((initial.length/3+(rows+1)*count)>8000)return;
    const stations:number[][]=[];
    for(let k=0;k<=rows;k++){
      if(k===0&&i){stations.push(last);continue}
      const layer:number[]=[],fraction=k/rows;
      const r=r0+(radius-r0)*fraction;
      const amplitude=Math.sqrt(Math.max(0,rest**2-(2*r*Math.sin(half))**2));
      if(amplitude>=r*.7)return;
      for(let c=0;c<count;c++){
        const t=2*half*c,rim=r+Math.cos(c*Math.PI/2)*amplitude;
        const id=initial.length/3;
        layer.push(id);initial.push(rim*Math.sin(t),y-drop*fraction,rim*Math.cos(t));
        if(!k)fixed.add(id);
      }
      stations.push(layer);
    }
    for(const [u,{piece,copy,seams}] of row.entries()){
      const grid=mesh(rows,cols,(k,c)=>[stations[k][(u*cols+c)%count],{x:c*w/cols,y:k*h/rows}]);
      const grain={x:piece.grainlineEnd.x-piece.grainlineStart.x,y:piece.grainlineEnd.y-piece.grainlineStart.y};
      const free=grid.outline.flatMap((_,index)=>(i===0&&index<cols||i===courses.length-1&&index>=cols+rows&&index<cols*2+rows)?[index]:[]);
      panels.push({...grid,piece:piece.pieceKey,copy,seams,grain,side:0,free,area:w*h,
        ...(previous<w?{gatheredTop:previous/w}:{})});
    }
    y-=drop;last=stations.at(-1)!;
  }
  const ref=relaxCloth(initial,panels,swatch,{fixed,ticks:12,refine:true});
  const result=relaxCloth([...ref.position],panels,swatch,{fixed,ticks:16,refine:true});
  for(const m of [ref.metrics,result.metrics]){
    if(m.intersections||m.rmsStrain>.06||m.maxStrain>.5)throw Error('Gathered folds need more clearance or a smaller take-up.');
  }
  return {panels,rest:Float32Array.from(ref.position),draped:Float32Array.from(result.position),tolerance:0,
    metrics:{...result.metrics,seamGapMm:0,rims:2}};
}
