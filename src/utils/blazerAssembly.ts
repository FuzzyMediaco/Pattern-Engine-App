import * as THREE from 'three';
import { catalogAnnotation, catalogButtonCenters, catalogButtonDisplayDiameterMm } from '../local/catalogDrawing';
import {fitBlazerCollar} from './blazerCollarPose';
import {isRelaxedPose,type GarmentPoseInput} from './garmentPose';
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

function placements(pattern:UniversalPatternBundle,worn:boolean) {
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
  const buttonCenters=catalogButtonCenters(front);
  const centerFront=buttonCenters[0]?.x ?? fBox.left-5;
  const centerBackSeam=refs('shell centre-back seam above vent');
  const centerBack=centerBackSeam ? end(centerBackSeam.a,back,true).x : bBox.left;
  const centerRef=centerBackSeam?.a;
  const centerCurve=centerRef?.kind==='rim'
    ? [end(centerRef,back),...back.verticesMm.slice(Math.ceil(centerRef.start),Math.floor(centerRef.end)+1),end(centerRef,back,true)]
      .sort((a,b)=>a.y-b.y) : [];
  const centerAt=(y:number)=>{
    if (!centerCurve.length) return centerBack;
    const i=centerCurve.findIndex(point=>point.y>=y);
    if (i<0) return centerCurve.at(-1)!.x;
    if (i===0) return centerCurve[0].x;
    const a=centerCurve[i-1],b=centerCurve[i];
    return a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y);
  };
  const frontArc=f.x-centerFront, sideArc=r.x-s.x, backArc=b.x-centerBack;
  const halfCirc=frontArc+sideArc+backArc;
  if(halfCirc<100 || !sizes.shoulderToShoulder) return;
  const shoulderWidth=sizes.shoulderToShoulder;
  const lateral=shoulderWidth/2, depth=halfCirc/Math.PI*.72;
  const waistHeight=f.y, underarm=end(frontSide.a,front,true).y;
  const options=pattern.draftSpec?.options;
  const girth=(key:'chest'|'waist'|'hips',fallback:number)=>{
    const ease=Number(options?.[key+'Ease']??0);
    return sizes[key]>0 ? sizes[key]*(1+(Number.isFinite(ease)?ease:0)/100) : fallback;
  };
  const smooth=(t:number)=>{const v=clamp(t,0,1);return v*v*(3-2*v);};
  const chest=girth('chest',halfCirc*2),waist=girth('waist',chest*.9),hip=girth('hips',chest);
  const neckRadius=(sizes.neck || shoulderWidth*.9)/(2*Math.PI);
  const body=(arc:number,y:number,layer=0)=>{
    const angle=arc/halfCirc*Math.PI;
    // The shoulder ridge brings matching front/back shoulder edges together.
    const shoulderSlope=clamp((y-shoulderOuter.y)/(underarm-shoulderOuter.y),0,1);
    const aboveWaist=clamp((waistHeight-y)/(waistHeight-underarm),0,1);
    const belowWaist=clamp((y-waistHeight)/(fBox.bottom-waistHeight),0,1);
    if(worn) {
      const waistToHip=smooth((y-waistHeight)/(sizes.waistToHips || fBox.bottom-waistHeight));
      const girthHere=waist+(chest-waist)*smooth(aboveWaist)+(hip-waist)*waistToHip;
      const ratio=.70+.03*(1-aboveWaist);
      // Ramanujan's ellipse circumference gives the wearing block its actual
      // eased girth at chest, waist and hip, without rescaling cutting paths.
      const rx=girthHere/(Math.PI*(3*(1+ratio)-Math.sqrt((3+ratio)*(1+3*ratio))));
      const chestDepth=rx*ratio;
      const shoulderT=smooth(shoulderSlope);
      const rz=neckRadius*.9+(chestDepth-neckRadius*.9)*Math.sqrt(shoulderT);
      const relief=3.4*waistToHip*Math.sin(angle*4)*Math.sin(angle);
      return new THREE.Vector3(Math.sin(angle)*(rx+(lateral-rx)*(1-shoulderT)+layer+relief),fBox.bottom-y,
        Math.cos(angle)*(rz+layer+relief));
    }
    const waistShaping= .9+.1*aboveWaist+.08*belowWaist;
    return new THREE.Vector3(Math.sin(angle)*(lateral*waistShaping+layer),
      fBox.bottom-y, Math.cos(angle)*(depth*waistShaping*(.10+.90*Math.sqrt(shoulderSlope))+layer));
  };

  let roll:Point2D[]|undefined;
  if(front.catalogDrawing) {
    try { roll=catalogAnnotation(front,['fabric','help'],1); } catch { /* Older projects may omit the printed roll line. */ }
  }
  const rollSeam=refs('Left lapel roll basting')?.a;
  if((!roll||roll.length<2)&&rollSeam?.kind==='line')roll=rollSeam.points;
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
    const point=body(x-centerFront,y,layer);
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
    maps.set(name,p=>body(frontArc+sideArc+backArc*(b.x-p.x)/(b.x-centerAt(p.y)),p.y-b.y+f.y,inset));
  if(worn) {
    // Both physical shoulders are sewn together before the collar and sleeve.
    // Register the shared upper ridge on the body's measured neck and actual
    // shoulder seam. Its influence fades below the upper chest and back.
    const ridge=(host:PatternPiece,seam:ConstructionRef,map:MapPoint):MapPoint=>{
      const one=end(seam,host),two=end(seam,host,true);
      const outer=one.x>two.x?one:two,inner=one.x>two.x?two:one;
      const length=Math.hypot(outer.x-inner.x,outer.y-inner.y);
      const dy=outer.y-inner.y;
      return p=>{
        const t=clamp((p.x-inner.x)/(outer.x-inner.x),0,1);
        const sample={x:inner.x+(outer.x-inner.x)*t,y:inner.y+dy*t};
        const base=map(p),dist=Math.hypot(p.x-sample.x,p.y-sample.y);
        if(dist>=85)return base;
        const target=new THREE.Vector3(lateral-(1-t)*Math.sqrt(Math.max(1,length*length-dy*dy)),
          fBox.bottom-shoulderNeck.y-t*(shoulderOuter.y-shoulderNeck.y),-4+6*t);
        const preserveCenter=host===back?smooth(Math.abs(p.x-centerAt(p.y))/45):1;
        return base.addScaledVector(target.sub(map(sample)),(1-smooth(dist/85))*preserveCenter);
      };
    };
    for(const part of ['Front','Front Facing','Back','Back lining']) {
      const host=part.startsWith('Front')?front:back;
      const seam=host===front?shoulder.a:shoulder.b;
      const map=maps.get(part);
      if (map) maps.set(part,ridge(host,seam,map));
    }
    if (lining && liningSeam) {
      const anchor=end(liningSeam.a,lining);
      const corrected=ridge(front,shoulder.a,p=>frontMap(p,-6,false));
      maps.set(lining.name,p=>{
        const v=corrected({x:p.x-anchor.x+f.x,y:p.y-anchor.y+f.y});
        v.y-=2;return v;
      });
    }
  }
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
  const sliceCache=new Map<PatternPiece,Map<number,[number,number]>>();
  const spanAt=(panel:PatternPiece,y:number):[number,number]=>{
    let rows=sliceCache.get(panel);
    if(!rows) {rows=new Map();sliceCache.set(panel,rows);}
    let span=rows.get(y);
    if(!span){
      const xs:number[]=[];
      for(let i=0;i<panel.verticesMm.length;i++){
        const a=panel.verticesMm[i],b=panel.verticesMm[(i+1)%panel.verticesMm.length];
        if((a.y<=y&&b.y>y)||(b.y<=y&&a.y>y))xs.push(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y));
      }
      const box=panel===top?topBounds:underBounds;
      span=xs.length>1?[Math.min(...xs),Math.max(...xs)]:[box.left,box.right];
      rows.set(y,span);
    }
    return span;
  };
  const finish=(panel:PatternPiece)=>{
    const seam=refs('left '+panel.name+' cuff return');
    if(!seam) return;
    const near=end(seam.a,panel),far=end(seam.a,panel,true);
    let vent:Point2D[]|undefined;
    try {vent=catalogAnnotation(panel,['stroke-sm','help'],1).sort((a,b)=>a.y-b.y);} catch { /* Legacy drawings can lack a vent fold. */ }
    const foldX=(y:number)=>vent && y>=vent[0].y ?
      vent[0].x+(vent[1].x-vent[0].x)*(y-vent[0].y)/(vent[1].y-vent[0].y) : Infinity;
    const arc=Math.hypot(Math.min(far.x,foldX(far.y))-near.x,far.y-near.y);
    return {near,far,foldX,arc};
  };
  const topFinish=finish(top),underFinish=finish(under);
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
    const rightHand=(p:Point2D)=>{
      // Map the two long seams to the same generators of the upper and lower sleeve.
      const y=clamp(p.y,hostBox.top+.001,cuff-.001);
      const span=spanAt(host,y);
      return clamp((p.x-span[0])/Math.max(.001,span[1]-span[0]),0,1);
    };
    maps.set(part,p=>{
      const finish=isTop?topFinish:underFinish;
      const hem=finish ? finish.near.y+(finish.far.y-finish.near.y)*(p.x-finish.near.x)/(finish.far.x-finish.near.x) : cuff;
      const turned=worn && p.y>hem;
      const sewnY=turned ? 2*hem-p.y : p.y;
      const drop=sewnY+(isTop?0:topAnchor.y-underAnchor.y)-topBounds.top;
      const level=clamp(drop/sleeveLength,0,1);
      const angle=rightHand(p)*(isTop?upperWidth:-underWidth)/sleeveCirc*2*Math.PI;
      const radius=(sleeveCirc/(2*Math.PI))*(.94-.28*level)-(lining?2:0);
      const axisX=lateral+level*lateral*.25+radius*.50;
      const regular=new THREE.Vector3(axisX+radius*Math.sin(angle),fBox.bottom-shoulderOuter.y-drop,radius*Math.cos(angle));
      if(worn) {
        // Let the shoulder carry the sleeve head. The upper arm falls close
        // to the body and the forearm pitches forward from the measured elbow.
        const elbow=clamp((sizes.shoulderToElbow || sleeveLength*.52)/sleeveLength,.35,.72);
        const upperDrop=Math.min(drop,elbow*sleeveLength),lowerDrop=Math.max(0,drop-upperDrop);
        const forward=upperDrop*.045+lowerDrop*.24;
        const outward=upperDrop*.12-lowerDrop*.035;
        const row=clamp(drop,topAnchor.y-topBounds.top,sleeveLength*.90)+topBounds.top;
        const topSpan=spanAt(top,row),underSpan=spanAt(under,row-topAnchor.y+underAnchor.y);
        const atCuff=smooth((level-.84)/.10);
        const topWidth=Math.min(topSpan[1],topFinish?.foldX(row)??Infinity)-topSpan[0];
        const underWidthHere=Math.min(underSpan[1],underFinish?.foldX(row-topAnchor.y+underAnchor.y)??Infinity)-underSpan[0];
        const topArc=topWidth*(1-atCuff)+(topFinish?.arc??topWidth)*atCuff;
        const underArc=underWidthHere*(1-atCuff)+(underFinish?.arc??underWidthHere)*atCuff;
        const ventX=finish?.foldX(sewnY)??Infinity, ventTurn=p.x>ventX;
        const r=(topArc+underArc)/(2*Math.PI)-(lining?3:0)-(turned||ventTurn?1.5:0);
        const span=spanAt(host,clamp(sewnY,hostBox.top+.001,cuff-.001));
        const fraction=clamp(((ventTurn?2*ventX-p.x:p.x)-span[0])/(Math.min(span[1],ventX)-span[0]||1),0,1);
        const around=fraction*(isTop?topArc:-underArc)/(topArc+underArc)*2*Math.PI;
        const z=r*Math.cos(around),pitch=.045+.195*smooth((level-elbow+.07)/.14);
        regular.set(lateral+r*.38+outward+r*Math.sin(around),
          fBox.bottom-shoulderOuter.y-upperDrop*.9917-lowerDrop*.9701+z*pitch,
          forward+z*Math.sqrt(1-pitch*pitch));
      }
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
      target.y-=gap+(lining?2.5:0);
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
  if (worn) {
    // A unilateral lapel edit creates an independent right cut. Its neck
    // still registers to the same continuous collar as the left side.
    for(const base of ['Front','Front Facing']){
      const map=maps.get(base);
      if(map&&get(base+' right'))maps.set(base+' right',p=>{
        const q=map(p);q.x=-q.x;return q;
      });
    }
    fitBlazerCollar(pattern.pieces,joins,maps);
  }
  const patch=refs('Patch 1 attachment 0'), pocket=get('Pocket'), pocketLining=get('Pocket Lining');
  if(patch && pocket && pocketLining) {
    const placement=end(patch.b,front),bb=bounds(pocket),liningBox=bounds(pocketLining);
    const turnover=Math.max(0,(bb.bottom-bb.top-liningBox.bottom+liningBox.top)/2);
    maps.set('Pocket',p=>frontMap({x:placement.x+p.x-bb.left,y:placement.y+Math.abs(p.y-bb.top-turnover)},5,false));
    maps.set('Pocket Lining',p=>frontMap({x:placement.x+p.x-liningBox.left,y:placement.y+turnover+p.y-liningBox.top},2,false));
  }
  const welt=get('Chest Pocket Welt'), lip=refs('Breast welt lower lip'), folded=refs('Breast welt folded return');
  if (welt && lip?.b.kind==='line' && folded) {
    // Both long cut edges stitch into one sloping opening, and the welt folds
    // halfway between those edges. Keep both lips on the registered seam.
    const start=end(lip.a,welt), finish=end(lip.a,welt,true);
    const backEdge=end(folded.a,welt);
    const intoHost=align([start,finish],[end(lip.b,front),end(lip.b,front,true)]);
    const depth=Math.abs(backEdge.y-start.y);
    maps.set(welt.name,p=>{
      const across=Math.abs(p.y-start.y);
      const rise=Math.min(across,depth-across);
      return frontMap(intoHost({x:p.x,y:start.y-rise}),4+.08*rise,false);
    });
  }
  for(const [name,id,inset] of [['Chest Pocket Bag','Breast bag upper lip',-8],
    ['Inner Pocket Bag','Inside bag end at slit 1',-9],['Inner Pocket Welt','Inside welt 1 lip',-7]] as const) {
    const piece=get(name),seam=refs(id); if(!piece||!seam||seam.b.kind!=='line') continue;
    const anchor=end(seam.b,front),bb=bounds(piece);
    maps.set(name,p=>frontMap({x:anchor.x+p.x-bb.left,y:anchor.y+p.y-bb.top},inset,false));
  }
  return maps;
}

const constructionCache=new WeakMap<UniversalPatternBundle,ReturnType<typeof placements>>();
const relaxedCache=new WeakMap<UniversalPatternBundle,ReturnType<typeof placements>>();
function surfaces(pattern:UniversalPatternBundle,pose:GarmentPoseInput) {
  const worn=isRelaxedPose(pose),cache=worn?relaxedCache:constructionCache;
  if (!cache.has(pattern)) cache.set(pattern,placements(pattern,worn));
  return cache.get(pattern);
}
/** Hanger-view hardware is a nominal 20 mm button. Position and spacing are
 * taken from the printed center marks; select the actual button at fitting. */
export function blazerStitches(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number,pose:GarmentPoseInput='relaxed') {
  if (pattern.draftSpec?.constructionId!=='jaeger' || !['Front','Chest Pocket Welt'].includes(piece.name)) return;
  const mount=surfaces(pattern,pose)?.get(piece.name);
  if (!mount) return [];
  if (piece.name==='Chest Pocket Welt') {
    const joins=pattern.constructionGraph?.sizes[0]?.joins;
    const first=joins?.find(j=>j.id==='Breast welt lower lip'),second=joins?.find(j=>j.id==='Breast welt folded return');
    if (!first || !second) return [];
    const a=end(first.a,piece),b=end(first.a,piece,true),y=(a.y+end(second.a,piece).y)/2;
    const crease=Array.from({length:25},(_,i)=>mount({x:a.x+(b.x-a.x)*i/24,y}).add(new THREE.Vector3(0,0,.8)).multiplyScalar(unit));
    const line=new THREE.BufferGeometry().setFromPoints(crease);
    // The folded top edge catches a narrow highlight in both preview engines.
    line.userData.threadColor=new THREE.Color(pattern.primaryColor).lerp(new THREE.Color('#c1b3ad'),.2).getStyle();
    return [line];
  }
  return catalogButtonCenters(piece).flatMap(mark=>{
    const radius=catalogButtonDisplayDiameterMm/2;
    const anchor=mount(mark);
    const x=mount({x:mark.x+1,y:mark.y}).sub(anchor).normalize();
    const up=mount({x:mark.x,y:mark.y-1}).sub(anchor);
    up.addScaledVector(x,-up.dot(x)).normalize();
    const normal=x.clone().cross(up).normalize();
    const offsetNormal=new THREE.Vector3(normal.x,0,normal.z).normalize();
    const point=(a:number,b:number,lift:number)=>anchor.clone().addScaledVector(x,a).addScaledVector(up,b)
      .addScaledVector(isRelaxedPose(pose)?offsetNormal:normal,lift).multiplyScalar(unit);
    const line=(samples:THREE.Vector3[],color:string)=>{
      const shape=new THREE.BufferGeometry().setFromPoints(samples);
      shape.userData.threadColor=color;
      return shape;
    };
    const fill=Array.from({length:145},(_,i)=>{
      const t=i/144,turn=t*2*Math.PI*8;
      return point(radius*t*Math.cos(turn),radius*t*Math.sin(turn),3.5+1.2*(1-t*t));
    });
    const rim=Array.from({length:41},(_,i)=>point(radius*Math.cos(i*Math.PI/20),radius*Math.sin(i*Math.PI/20),4.5));
    return [line(fill,'#51443b'),line(rim,'#a08b75'),line([point(-2,-2,5),point(2,2,5)],'#221c1a')];
  });
}
/** Preposition real Jaeger pieces for inspection. The seam graph supplies
 * attachment landmarks. This approximate pose does not predict cloth drape. */
export function blazerAssembly(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number,pose:GarmentPoseInput='relaxed') {
  if(pattern.draftSpec?.constructionId!=='jaeger' || !piece.verticesMm?.length) return;
  const right=/^Front(?: Facing| canvas)? right$/.test(piece.name);
  const position=surfaces(pattern,pose)?.get(right?piece.name.slice(0,-6):piece.name);
  if(!position) return;
  const {geometry,seamLineGeometry}=mappedCloth(piece,position,unit,pose);
  const bb=bounds(piece);
  const instances:FabricPose[]=Array.from({length:piece.cutQty},(_,index)=>({
    // The two inner welts form the two lips of one pocket on the left facing.
    position:new THREE.Vector3(0,piece.name==='Inner Pocket Welt' && index===1 ? -(bb.bottom-bb.top)*unit : 0,
      piece.name==='Front' && index===0 ? 2.5*unit : 0),
    rotation:new THREE.Euler(),mirrorX:right||piece.mirror&&piece.name!=='Inner Pocket Welt'&&index%2===1,
    explode:new THREE.Vector3(!right&&index%2===0?.14:-.14,.02,piece.fabricZone==='Main'?.12:-.12),
  }));
  return {geometry,seamLineGeometry,instances,scale:new THREE.Vector3(1,1,1)};
}

/** Project horizontal strips clipped to the issued stitch contour. Each
 * vertex retains its original millimetre coordinates for sewing playback. */
export function mappedCloth(piece:PatternPiece,position:MapPoint,unit:number,pose:GarmentPoseInput){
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
  // Keep a common column count on either side of each horizontal row.
  // Otherwise the more finely split side can project through its neighbour.
  const spacing=piece.name.includes('Collar')?5:16;
  const columns=Math.max(1,Math.ceil((bb.right-bb.left)/spacing));
  for(let y=bb.top+spacing;y<bb.bottom;y+=spacing) heights.add(y);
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
      const cols=lower.length===2?columns:Math.max(1,Math.ceil(Math.max(lower[i+1]-lower[i],upper[i+1]-upper[i])/spacing));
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
  geometry.setAttribute('stitchMm',new THREE.Float32BufferAttribute(uv.map(v=>v*120),2));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.computeVertexNormals();
  if (isRelaxedPose(pose) && ['Front','Front right','Side','Back','Topsleeve','Undersleeve','Pocket','Pointed front','Shaped back'].includes(piece.name)) {
    // Take the
    // tangent on the same continuous cloth surface, preserving the lapel roll
    // and cuff folds instead of shading each tessellation strip as a facet.
    const normals=geometry.getAttribute('normal'),normalCache=new Map<string,THREE.Vector3>();
    for (let i=0;i<normals.count;i++) {
      const x=uv[i*2]*120,y=uv[i*2+1]*120,key=x.toFixed(2)+','+y.toFixed(2);
      let normal=normalCache.get(key);
      if (!normal) {
        const dx=position({x:x+.18,y}).sub(position({x:x-.18,y}));
        const dy=position({x,y:y+.18}).sub(position({x,y:y-.18}));
        normal=dy.cross(dx).normalize();
        if(!normal.lengthSq())normal.fromBufferAttribute(normals,i);
        normalCache.set(key,normal);
      }
      normals.setXYZ(i,normal.x,normal.y,normal.z);
    }
  }
  const seamLineGeometry=new THREE.BufferGeometry().setFromPoints([...points,points[0]].map(p=>position(p).multiplyScalar(unit)));
  return {geometry,seamLineGeometry};
}
