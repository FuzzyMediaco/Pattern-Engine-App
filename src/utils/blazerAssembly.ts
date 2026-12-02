import * as THREE from 'three';
import { catalogAnnotation } from '../local/catalogDrawing';
import type { ConstructionRef, PatternPiece, Point2D, UniversalPatternBundle } from '../types/pattern';
import type { FabricPose } from './sewnForms';

type MapPoint = (p: Point2D) => THREE.Vector3;
const clamp = (v:number, low:number, high:number) => Math.max(low,Math.min(high,v));

function bounds(piece:PatternPiece) {
  const xs=piece.verticesMm.map(p=>p.x), ys=piece.verticesMm.map(p=>p.y);
  return {left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)};
}

/** Evaluate a point on the same fractional stitch-line edge the seam walker uses. */
function end(ref:ConstructionRef, piece:PatternPiece, last=false):Point2D {
  if(ref.kind==='line') return ref.points[last ? ref.points.length-1 : 0];
  const index=last ? ref.end : ref.start, points=piece.verticesMm;
  const i=Math.floor(index), fraction=index-i;
  const a=points[i%points.length], b=points[(i+1)%points.length];
  return {x:a.x+(b.x-a.x)*fraction,y:a.y+(b.y-a.y)*fraction};
}

/** Translate and rotate a canvas/layer exactly onto its two known basting landmarks. */
function align(source:Point2D[],target:Point2D[]) {
  const angle=(pair:Point2D[])=>Math.atan2(pair[1].y-pair[0].y,pair[1].x-pair[0].x);
  const turn=angle(target)-angle(source), c=Math.cos(turn),s=Math.sin(turn);
  return (p:Point2D)=>({x:target[0].x+c*(p.x-source[0].x)-s*(p.y-source[0].y),
    y:target[0].y+s*(p.x-source[0].x)+c*(p.y-source[0].y)});
}

function placements(pattern:UniversalPatternBundle) {
  const joins=pattern.constructionGraph?.sizes[0]?.joins;
  const sizes=pattern.draftSpec?.measurements;
  if(!sizes || !joins) return;
  const byName=new Map(pattern.pieces.map(p=>[p.name,p]));
  const get=(name:string)=>byName.get(name);
  const refs=(id:string)=>joins.find(j=>j.id===id);
  const front=get('Front'),side=get('Side'),back=get('Back'),top=get('Topsleeve'),under=get('Undersleeve');
  const frontSide=refs('left shell front side-panel chest curve'), backSide=refs('left shell back side-panel chest curve'),
    shoulder=refs('left shell shoulder'), forearm=refs('left shell sleeve forearm seam');
  if(!front || !side || !back || !top || !under || !frontSide || !backSide || !shoulder || !forearm) return;
  const f=end(frontSide.a,front), s=end(frontSide.b,side,true), r=end(backSide.b,side), b=end(backSide.a,back);
  const shoulderOuter=end(shoulder.a,front), shoulderNeck=end(shoulder.a,front,true);
  const fBox=bounds(front), bBox=bounds(back);
  // Arc distances at the actual waist seams place front, side and back in order.
  const frontArc=f.x-fBox.left+5, sideArc=r.x-s.x, backArc=b.x-bBox.left;
  const halfCirc=frontArc+sideArc+backArc;
  if(halfCirc<100 || !sizes.shoulderToShoulder) return;
  const shoulderWidth=sizes.shoulderToShoulder;
  const lateral=shoulderWidth/2, depth=halfCirc/Math.PI*.72;
  const waistHeight=f.y, underarm=end(frontSide.a,front,true).y;
  const body=(arc:number,y:number,layer=0)=>{
    const angle=arc/halfCirc*Math.PI;
    // The shoulder ridge brings matching front/back shoulder edges together.
    const shoulderSlope=clamp((y-shoulderOuter.y)/(underarm-shoulderOuter.y),0,1);
    const aboveWaist=clamp((waistHeight-y)/(waistHeight-underarm),0,1);
    const belowWaist=clamp((y-waistHeight)/(fBox.bottom-waistHeight),0,1);
    const waistShaping= .9+.1*aboveWaist+.08*belowWaist;
    return new THREE.Vector3(Math.sin(angle)*(lateral*waistShaping+layer),
      fBox.bottom-y, Math.cos(angle)*(depth*waistShaping*(.10+.90*Math.sqrt(shoulderSlope))+layer));
  };

  let roll:Point2D[]|undefined;
  if(front.catalogDrawing) {
    try { roll=catalogAnnotation(front,['fabric','help'],1); } catch { /* Older projects may omit the printed roll line. */ }
  }
  const frontMap=(p:Point2D, layer=0, fold=true)=>{
    let {x,y}=p, raised=0;
    // Fold the cloth to the outside about the printed lapel roll line.
    if(roll && fold) {
      const [bottom,neck]=roll[0].y>roll[1].y ? roll : [...roll].reverse();
      const length=Math.hypot(neck.x-bottom.x,neck.y-bottom.y);
      const nx=(bottom.y-neck.y)/length, ny=(neck.x-bottom.x)/length;
      const along=(x-bottom.x)*nx+(y-bottom.y)*ny;
      if(along<0 && y<bottom.y) {
        const distance=-along;
        x+=1.83*distance*nx; y+=1.83*distance*ny; raised=distance*.29;
      }
    }
    const point=body(x-fBox.left+5,y,layer);
    point.z+=raised;
    return point;
  };
  const maps=new Map<string,MapPoint>();
  maps.set('Front',p=>frontMap(p)); maps.set('Front Facing',p=>frontMap(p,-2));
  const lining=get('Front Lining');
  const liningSeam=refs('left lining front side-panel chest curve');
  if(lining && liningSeam) {
    const anchor=end(liningSeam.a,lining);
    maps.set(lining.name,p=>frontMap({x:p.x-anchor.x+f.x,y:p.y-anchor.y+f.y},-6,false));
  }
  for(const [name,inset] of [['Side',0],['Side lining',-6]] as const)
    maps.set(name,p=>body(frontArc+p.x-s.x,p.y-s.y+f.y,inset));
  for(const [name,inset] of [['Back',0],['Back lining',-6]] as const)
    maps.set(name,p=>body(frontArc+sideArc+b.x-p.x,p.y-b.y+f.y,inset));
  for(const [child,parent,id] of [['Front canvas','Front','left front canvas shoulder basting'],
    ['Chest Piece','Front canvas','left chest shield shoulder basting']] as const) {
    const seam=refs(id), a=get(child), t=get(parent), parentMap=maps.get(parent);
    if(!seam||!a||!t||!parentMap) continue;
    const intoParent=align([end(seam.a,a),end(seam.a,a,true)],[end(seam.b,t),end(seam.b,t,true)]);
    maps.set(child,p=>parentMap(intoParent(p)).add(new THREE.Vector3(0,0,-2)));
  }
  const topBounds=bounds(top),underBounds=bounds(under);
  const topAnchor=end(forearm.a,top), underAnchor=end(forearm.b,under);
  const upperWidth=topBounds.right-topBounds.left,underWidth=underBounds.right-underBounds.left;
  const sleeveCirc=upperWidth+underWidth;
  const sleeveLength=topBounds.bottom-topBounds.top;
  const byKey=new Map(pattern.pieces.map(p=>[p.pieceKey,p]));
  const along=(ref:ConstructionRef, host:PatternPiece,t:number)=>{
    if(ref.kind!=='rim')return end(ref,host);
    return end({...ref,start:ref.start+(ref.end-ref.start)*t},host);
  };
  for(const [part,isTop,lining] of [['Topsleeve',true,false],['Topsleeve lining',true,true],['Undersleeve',false,false],['Undersleeve lining',false,true]] as const) {
    const host=isTop?top:under;
    const cap:{flat:Point2D;target:THREE.Vector3}[]=[];
    for(const join of joins.filter(j=>j.id.startsWith('left shell armhole ') && j.a.piece===host.pieceKey)) {
      const mate=byKey.get(join.b.piece),place=mate&&maps.get(mate.name);
      if(!mate||!place)continue;
      for(let i=0;i<=12;i++) {
        const t=i/12, companion=join.orientation==='opposite'?1-t:t;
        cap.push({flat:along(join.a,host,t),target:place(along(join.b,mate,companion))});
      }
    }
    cap.sort((a,b)=>a.flat.x-b.flat.x);
    const hostBox=bounds(host),cuff=hostBox.bottom;
    const rowWidths=new Map<number,[number,number]>();
    const rightHand=(p:Point2D)=>{
      // Map the two long seams to the same generators of the upper and lower sleeve.
      const y=clamp(p.y,hostBox.top+.001,cuff-.001);
      let span=rowWidths.get(y);
      if(!span) {
        const xs:number[]=[];
        for(let i=0;i<host.verticesMm.length;i++){
          const a=host.verticesMm[i],b=host.verticesMm[(i+1)%host.verticesMm.length];
          if((a.y<=y&&b.y>y)||(b.y<=y&&a.y>y)) xs.push(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y));
        }
        span=xs.length>1 ? [Math.min(...xs),Math.max(...xs)] : [hostBox.left,hostBox.right];
        rowWidths.set(y,span);
      }
      return clamp((p.x-span[0])/Math.max(.001,span[1]-span[0]),0,1);
    };
    maps.set(part,p=>{
      const drop=p.y+(isTop?0:topAnchor.y-underAnchor.y)-topBounds.top;
      const level=clamp(drop/sleeveLength,0,1);
      const angle=rightHand(p)*(isTop?upperWidth:-underWidth)/sleeveCirc*2*Math.PI;
      const radius=(sleeveCirc/(2*Math.PI))*(.94-.28*level)-(lining?2:0);
      const axisX=lateral+level*lateral*.25+radius*.50;
      const regular=new THREE.Vector3(axisX+radius*Math.sin(angle),fBox.bottom-shoulderOuter.y-drop,radius*Math.cos(angle));
      if(!cap.length)return regular;
      const j=cap.findIndex(item=>item.flat.x>=p.x);
      const left=cap[j<0?cap.length-1:Math.max(0,j-1)],right=cap[j<0?cap.length-1:j];
      const mix=clamp((p.x-left.flat.x)/Math.max(.001,right.flat.x-left.flat.x),0,1);
      const capY=left.flat.y+(right.flat.y-left.flat.y)*mix;
      const target=left.target.clone().lerp(right.target,mix);
      // Pull each panel up to its actual cap seam, fading this extra shaping
      // below the upper arm. Hem, forearm seams and elbow retain their pose.
      const gap=Math.max(0,p.y-capY);
      const blend=Math.exp(-gap/Math.max(30,sleeveLength*.09));
      target.y-=gap;
      return regular.lerp(target,blend);
    });
  }

  for(const [name,inset] of [['Collar Stand',-3],['Collar',2],['Under Collar',0],['Under Collar canvas',-2]] as const) {
    const piece=get(name); if(!piece) continue;
    const bb=bounds(piece), middle=(bb.left+bb.right)/2;
    const width=bb.right-bb.left;
    maps.set(name,p=>{
      const angle=(p.x-middle)/width*4.7, drop=p.y-bb.top;
      const radius=width/4.7 + drop*.35+inset;
      return new THREE.Vector3(Math.sin(angle)*radius, fBox.bottom-shoulderNeck.y+20-drop,
        -Math.cos(angle)*radius*.70);
    });
  }
  const patch=refs('Patch 1 attachment 0'), pocket=get('Pocket'), pocketLining=get('Pocket Lining');
  if(patch && pocket && pocketLining) {
    const placement=end(patch.b,front),bb=bounds(pocket),liningBox=bounds(pocketLining);
    const turnover=Math.max(0,(bb.bottom-bb.top-liningBox.bottom+liningBox.top)/2);
    for(const [name,box,fold] of [['Pocket',bb,turnover],['Pocket Lining',liningBox,0]] as const)
      maps.set(name,p=>frontMap({x:placement.x+p.x-box.left,y:placement.y+Math.abs(p.y-box.top-fold)},name==='Pocket'?5:3,false));
  }
  for(const [name,id,inset] of [['Chest Pocket Welt','Breast welt lower lip',4],['Chest Pocket Bag','Breast bag upper lip',-8],
    ['Inner Pocket Bag','Inside bag end at slit 1',-9],['Inner Pocket Welt','Inside welt 1 lip',-7]] as const) {
    const piece=get(name),seam=refs(id); if(!piece||!seam||seam.b.kind!=='line') continue;
    const anchor=end(seam.b,front),bb=bounds(piece);
    maps.set(name,p=>frontMap({x:anchor.x+p.x-bb.left,y:anchor.y+p.y-bb.top},inset,false));
  }
  return maps;
}

const cache=new WeakMap<UniversalPatternBundle,ReturnType<typeof placements>>();
/** Preposition real Jaeger pieces for inspection. The seam graph supplies
 * attachment landmarks. This approximate pose does not predict cloth drape. */
export function blazerAssembly(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number) {
  if(pattern.draftSpec?.constructionId!=='jaeger' || !piece.verticesMm?.length) return;
  if(!cache.has(pattern)) cache.set(pattern,placements(pattern));
  const position=cache.get(pattern)?.get(piece.name);
  if(!position) return;
  const points=piece.verticesMm, bb=bounds(piece);
  const geometry=new THREE.BufferGeometry();
  const vertices:number[]=[],uv:number[]=[];
  const add=(p:Point2D)=>{
    vertices.push(...position(p).multiplyScalar(unit).toArray());
    uv.push(p.x/120,p.y/120);
  };
  // Tessellate horizontal strips in the actual cutting-plane coordinates.
  // Include every local extremum to preserve lapel notches and vent corners.
  const heights=new Set([bb.top,bb.bottom]);
  for(let y=bb.top+16;y<bb.bottom;y+=16) heights.add(y);
  points.forEach((p,i)=>{
    const a=points[(i+points.length-1)%points.length],b=points[(i+1)%points.length];
    if((a.y-p.y)*(b.y-p.y)>=0) heights.add(p.y);
  });
  const levels=[...heights].sort((a,b)=>a-b);
  for(let k=1;k<levels.length;k++){
    const low=levels[k-1],high=levels[k],mid=(low+high)/2;
    if(high-low<.00001)continue;
    const edgeX=(a:Point2D,b:Point2D,y:number)=>a.x+(y-a.y)*(b.x-a.x)/(b.y-a.y);
    const intervals=(y:number)=>{
      const result:number[]=[];
      points.forEach((a,i)=>{
        const b=points[(i+1)%points.length];
        if((a.y<=y && y<b.y)||(b.y<=y && y<a.y)) result.push(edgeX(a,b,y));
      });
      return result.sort((a,b)=>a-b);
    };
    const lower=intervals(low+(mid-low)*1e-5),upper=intervals(high-(high-mid)*1e-5);
    if(lower.length!==upper.length) continue;
    for(let i=0;i+1<lower.length;i+=2) {
      const cols=Math.max(1,Math.ceil(Math.max(lower[i+1]-lower[i],upper[i+1]-upper[i])/16));
      const interp=(a:number[],t:number)=>a[i]+(a[i+1]-a[i])*t;
      for(let col=0;col<cols;col++){
        const first=col/cols,next=(col+1)/cols;
        const a={x:interp(lower,first),y:low},b={x:interp(lower,next),y:low};
        const c={x:interp(upper,first),y:high},d={x:interp(upper,next),y:high};
        for(const vertex of [a,c,b,b,c,d]) add(vertex);
      }
    }
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.computeVertexNormals();
  const seamLineGeometry=new THREE.BufferGeometry().setFromPoints([...points,points[0]].map(p=>position(p).multiplyScalar(unit)));
  const instances:FabricPose[]=Array.from({length:piece.cutQty},(_,index)=>({
    // The two inner welts form the two lips of one pocket on the left facing.
    position:new THREE.Vector3(0,piece.name==='Inner Pocket Welt' && index===1 ? -(bb.bottom-bb.top)*unit : 0,0),
    rotation:new THREE.Euler(),mirrorX:piece.mirror&&piece.name!=='Inner Pocket Welt'&&index%2===1,
    explode:new THREE.Vector3(index%2===0?.14:-.14,.02,piece.fabricZone==='Main'?.12:-.12),
  }));
  return {geometry,seamLineGeometry,instances,scale:new THREE.Vector3(1,1,1)};
}
