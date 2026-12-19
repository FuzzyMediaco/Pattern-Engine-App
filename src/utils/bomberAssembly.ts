import * as THREE from 'three';
import { bagInsetMm, windowIds } from '../stitch/jacketWindow';
import { bomberIds as ids } from '../local/developable/bomber';
import { distance, pt, sampleGeometry, type Point } from '../local/developable/geometry';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';
import type { GarmentPoseInput } from './garmentPose';
import { isRelaxedPose } from './garmentPose';

type Surface = (point: Point) => THREE.Vector3;
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x,y,z);
const unitClamp = (t: number) => Math.max(0,Math.min(1,t));
const mix = (a: number,b: number,t: number) => a + (b-a)*t;

function section(points: Point[], y: number) {
  let lo=Infinity,hi=-Infinity;
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    if((a.y>y)===(b.y>y))continue;
    const x=mix(a.x,b.x,(y-a.y)/(b.y-a.y));
    lo=Math.min(lo,x);hi=Math.max(hi,x);
  }
  return [lo,hi] as const;
}

const distances=new WeakMap<Point[],number[]>();
function stationsFor(points:Point[]){
  let stations=distances.get(points);
  if(!stations){
    stations=[0];
    for(let i=1;i<points.length;i++)stations.push(stations[i-1]+distance(points[i-1],points[i]));
    distances.set(points,stations);
  }
  return stations;
}
function sampleChain(points:Point[],t:number){
  const d=stationsFor(points),target=unitClamp(t)*d.at(-1)!;
  let i=0,j=points.length-1;
  while(i+1<j){
    const k=(i+j)>>1;
    if(d[k]<target)i=k;else j=k;
  }
  const f=(target-d[i])/(d[j]-d[i]||1);
  return pt(mix(points[i].x,points[j].x,f),mix(points[i].y,points[j].y,f));
}

function stitchedPanels(pattern: UniversalPatternBundle, mode: GarmentPoseInput) {
  const design=pattern.draftSpec?.componentDesign, bomber=design?.bomber;
  if (!design || !bomber) return;
  const panels=new Map(design.panels.flatMap(panel=>{
    if(panel.form.kind!=='outline')return [];
    const spec=panel.form.geometry;
    const {points,ranges}=sampleGeometry(spec);
    const edges=new Map<string,Point[]>();
    const edge=(name:string)=>{
      const span=ranges.get(name);
      if(!span)return [];
      if(!edges.has(name))edges.set(name,[...points.slice(span.start,span.end),points[span.end%points.length]]);
      return edges.get(name)!;
    };
    return [[panel.id,{spec,points,edge,minX:Math.min(...points.map(p=>p.x)),minY:Math.min(...points.map(p=>p.y))}] as const];
  }));
  const front=panels.get(ids.front),back=panels.get(ids.back),arm=panels.get(ids.sleeve);
  const band=panels.get(ids.band),cuff=panels.get(ids.cuff);
  if(!front || !back || !arm || !band || !cuff)return;
  const underarm=front.edge('armhole').at(-1)!,shoulder=front.edge('shoulder').at(-1)!,neck=front.edge('neck').at(-1)!;
  const hem=front.edge('side').at(-1)!;
  const bodyLength=hem.y, fullLength=bomber.shoulderToHemMm;
  const frontSide=front.edge('side');
  function outlineWidth(y:number) {
    if(y<=underarm.y)return underarm.x;
    const i=frontSide.findIndex(p=>p.y>=y);
    if(i<=0)return hem.x;
    const a=frontSide[i-1],b=frontSide[i];
    return mix(a.x,b.x,(y-a.y)/(b.y-a.y));
  }
  function body(point: Point, rear=false, inside=false) {
    const side=outlineWidth(point.y),angle=point.x/side*Math.PI/2;
    const shoulderLine=shoulder.y*unitClamp((Math.abs(point.x)-neck.x)/(shoulder.x-neck.x));
    const chestLevel=unitClamp((point.y-shoulderLine)/(underarm.y-shoulderLine));
    const depth=side*(rear?.48:.59);
    const fullness=isRelaxedPose(mode)?2.4*Math.sin(7*angle)*Math.sin(Math.PI*unitClamp(point.y/bodyLength)):0;
    // Inset an interior face in the depth direction too. A radial
    // offset alone brings the lining through the shell at the armhole.
    const z=Math.cos(angle)*(depth+fullness)*Math.sin(chestLevel*Math.PI/2);
    return vec(Math.sin(angle)*(side*.72-(inside?1:0)),fullLength-point.y-(inside?1:0),
      (rear?-1:1)*(inside?Math.max(0,z-3.2):z));
  }

  const capFront=arm.edge('capFront'),capBack=arm.edge('capBack');
  const bicep=capBack.at(-1)!.x, capDepth=capFront[0].y, wristY=arm.edge('wrist')[0].y;
  const wrist=distance(...(arm.edge('wrist') as [Point,Point]));
  const frontHole=[...front.edge('armhole')].reverse(),backHole=back.edge('armholeRight');
  // Register the same physical length below each pitch, then absorb
  // the remaining cap ease linearly in the upper part only.
  const pitch=bomber.sleevePitchMm??0;
  function register(t:number,frontCurve:boolean,from:Point[],to:Point[]){
    const source=stationsFor(from).at(-1)!,target=stationsFor(to).at(-1)!;
    const d=(frontCurve?t:1-t)*source;
    const moved=d<=pitch?d:pitch+(d-pitch)*(target-pitch)/(source-pitch);
    return frontCurve?moved/target:1-moved/target;
  }
  const cap=[...capFront,...capBack.slice(1)];
  const shoulderMid=body(shoulder),innerArmpit=body(underarm);
  const drop=isRelaxedPose(mode)? .94 : .82, spread=Math.sqrt(1-drop*drop);
  const cuffFold=(cuff.edge('lining-wrist')[0].y - cuff.edge('shell-wrist')[0].y)/2;
  const ribRadius=distance(...(cuff.edge('shell-wrist') as [Point,Point]))/(2*Math.PI);
  function regularArm(u: number,v: number,radius:number,extension=0) {
    const d=v*wristY+extension;
    const x=shoulderMid.x+spread*d, y=shoulderMid.y-drop*d, z=7*v;
    const angle=u*2*Math.PI;
    return vec(x-drop*radius*Math.cos(angle),y-spread*radius*Math.cos(angle),z+radius*Math.sin(angle));
  }
  function sleeve(point:Point,inside=false){
    const taper=unitClamp((point.y-capDepth)/(wristY-capDepth));
    const width=mix(bicep,wrist,taper);
    const u=unitClamp((point.x-(bicep-width)/2)/width), capX=u*bicep;
    let i=cap.findIndex(p=>p.x>=capX);
    if(i<=0)i=i===0?1:cap.length-1;
    const a=cap[i-1],b=cap[i];
    const at=unitClamp((capX-a.x)/(b.x-a.x));
    const capY=mix(a.y,b.y,at);
    const v=unitClamp((point.y-capY)/(wristY-capY));
    const frontCurve=i<capFront.length;
    const start=frontCurve?0:capFront.length-1;
    const stop=frontCurve?capFront.length-1:cap.length-1;
    const stations=stationsFor(cap);
    const length=(first:number,last:number)=>stations[last]-stations[first];
    const t=(length(start,i-1)+distance(a,b)*at)/length(start,stop);
    const host=frontCurve?frontHole:backHole;
    const anchor=body(sampleChain(host,register(t,frontCurve,frontCurve?capFront:capBack,host)),!frontCurve,inside);
    const regular=regularArm(u,v,width/(2*Math.PI)-(inside?1.4:0));
    // Keep the entire eased cap on the same armhole. Below it the actual sleeve
    // opens into its tapered tube with the same continuous underarm seam.
    const rise=Math.sin(unitClamp(v/.4)*Math.PI/2);
    return anchor.add(vec(spread*v*60,-drop*v*65,0)).lerp(regular,rise);
  }

  // Measure the actual angular station on the curved stand. The inner rail
  // has extra divisions at the facing seams but follows the same neckline.
  function stand(key:string,point:Point) {
    const stored=panels.get(key)!.spec,outer=panels.get(ids.collar)!.spec;
    const arc=stored.edges[0];
    if(arc.kind!=='arc') throw Error('The woven stand needs a curved neck rail.');
    const radius=distance(stored.start,arc.center);
    const angle=(p:Point)=>Math.atan2(p.x-arc.center.x,p.y-arc.center.y);
    let station=angle(point)-angle(stored.start);
    const rail=outer.edges.filter(e=>e.id.startsWith('shell-') && e.kind==='arc');
    let at=0, fraction=0;
    for(const edge of rail) {
      if(edge.kind!=='arc') continue;
      const span=Math.abs(edge.radians);
      fraction=unitClamp(station/span);
      if(station<=span || at===rail.length-1)break;
      station-=span;
      at++;
    }
    const backSide=at===1 || at===2;
    const chain=backSide?back!.edge(at===1?'neckRight':'neckLeft'):front!.edge('neck');
    const anchor=body(sampleChain(chain,at===0?fraction:1-fraction),backSide);
    if(at===3)anchor.x*=-1;
    const depth=radius-distance(point,arc.center);
    const layer=key===ids.collar?0:key===ids.undercollar?1:.5;
    const shrink=1-depth/radius-.009*layer;
    anchor.x*=shrink;
    // Each short end is turned onto the undercollar, never sewn to the
    // other front. Let the free ends open while holding the neckline fixed.
    if(at===0 || at===3) {
      const towardsEnd=at===0 ? 1-fraction : fraction;
      anchor.x+=(at===0?1:-1)*depth*.42*towardsEnd**3;
    }
    anchor.z*=shrink;
    anchor.y+=depth-.7*layer;
    return anchor;
  }

  function trim(key:string,point:Point){
    const panel=panels.get(key)!;
    const upper=panel.spec.edges.filter(edge=>edge.id.startsWith('shell-'));
    const span=upper.at(-1)!.to.x, x=point.x;
    const step=Math.max(0,upper.findIndex(edge=>edge.to.x >= x));
    const rail=upper[step], left=upper[step-1]?.to.x ?? 0;
    const fraction=unitClamp((x-left)/(rail.to.x-left));
    const names = ['front0','backRight','backLeft','front1'];
    const which=names.indexOf(rail.id.slice('shell-'.length));
    const rear=which===1 || which===2, mirror=which===3;
    const neckline=key===ids.collar;
    const name=neckline?'neck':'hem';
    const host=rear?back!:front!;
    const hostEdge=host.edge(name+(rear?(which===1?'Right':'Left'):''));
    const reverse=neckline?which!==0:which===0;
    const pointOnHost=sampleChain(hostEdge,reverse?1-fraction:fraction);
    const anchor=body(pointOnHost,rear);
    if(mirror)anchor.x*=-1;
    const depth=(panel.spec.edges.find(edge=>edge.id==='end-right')?.to.y ?? 0)/2;
    const fold=1-Math.abs(point.y/depth-1), inside=point.y>depth;
    const taper=neckline?Math.min(1,.24+Math.min(x,span-x)/(span*.16)) : 1;
    anchor.y+=(neckline?1:-1)*depth*fold*taper;
    const shrink=1-(neckline?.11:.075)*fold-(inside?.012:0);
    anchor.x*=shrink;anchor.z*=shrink;
    if(neckline) {
      const free=1-unitClamp(Math.min(x,span-x)/(span*.14));
      anchor.x+=(x<span/2?1:-1)*depth*fold*.31*free**2;
    }
    return anchor;
  }

  // Keep the spread width in cloth space. The two anchor legs return to
  // center back. Between them the two plies lie folded to one side on
  // the wrong side of the lining, inside the shell-to-lining clearance.
  const pleat=bomber.backPleat;
  const pleatTop=back.edge('neckRight')[0].y;
  function liningBack(p:Point) {
    if(!pleat)return body(p,true,true);
    const half=pleat.intakeMm/2,offset=Math.abs(p.x)-half;
    if(offset>=0)return body(pt(Math.sign(p.x)*offset,p.y),true,true);
    const fold=-offset/half;
    const anchor=pleat.anchorMm;
    const free=unitClamp((p.y-pleatTop-anchor)/(bodyLength-pleatTop-2*anchor));
    const relief=isRelaxedPose(mode)?Math.sin(Math.PI*free):0;
    const bent=body(pt(-offset,p.y),true,true);
    const face=p.x<0?1:-1;
    bent.z-=1.7*fold*(1+(.54+.23*relief)*face*(1-fold));
    return bent;
  }

  const seamX=innerArmpit.x;
  return {panels, capAt(t:number,front:boolean){
    const chain=front?capFront:capBack;
    return sampleChain(chain,register(t,front,front?frontHole:backHole,chain));
  }, surface(key:string):Surface {
    switch(key){
      case ids.front:return point=>body(point);
      case ids.back:return point=>body(point,true);
      case ids.liningFront:case ids.facing:return point=>body(point,false,true);
      case ids.facingSupport:return point=>{
        const support=body(point,false,true);
        support.z+=1;
        return support;
      };
      case ids.liningBack:return liningBack;
      case ids.sleeve:return point=>sleeve(point);
      case ids.liningSleeve:return point=>sleeve(point,true);
      case ids.undercollar:case ids.collarSupport:case ids.collar:
        return panels.get(key)?.spec.edges[0].kind==='arc' ? point=>stand(key,point) : point=>trim(key,point);
      case ids.band:return point=>trim(key,point);
      case ids.bandTab:return point=>{
        const depth=fullLength-bodyLength;
        const fold=1-Math.abs(point.y/depth-1);
        const anchor=body(pt(point.x,bodyLength));
        const shrink=1-.075*fold-(point.y>depth?.012:0);
        anchor.x*=shrink;anchor.z*=shrink;
        anchor.y-=fold*depth;
        return anchor;
      };
      case windowIds.bag:case windowIds.support:
        return point=>{
          const w=bomber.window!,support=key===windowIds.support;
          const lining=panels.get(ids.liningFront)!;
          const x=lining.minX+w.cx+point.x-(support ? (w.widthMm+24) : w.bagWidthMm)/2;
          const y=lining.minY+w.cy+(support ? point.y-(w.heightMm+24)/2 :
            Math.min(point.y,2*w.dropMm-point.y)-bagInsetMm);
          const mapped=body(pt(x,y),false,true);
          mapped.z+=support?.4:point.y>w.dropMm?1.95:1.05;
          return mapped;
        };
      case ids.cuff:
        return point=>{
          const length=cuff.edge('shell-wrist').at(-1)!.x;
          // The folded cuff's two rails meet the same wrist at opposite fabric faces.
          const fold=1-Math.abs(point.y/cuffFold-1),radius=mix(wrist/(2*Math.PI),ribRadius,fold);
          return regularArm(1-unitClamp(point.x/length),1,radius-(point.y>cuffFold?1.4:0),fold*cuffFold);
        };
      case ids.pocket:case ids.pocketBacking:
        return point=>{
          const pocket=bomber.pocket!;
          const surface=body(pt(point.x+pocket.left,point.y+pocket.top));
          // The open edge stands off the garment. Both plies share each
          // station and the lip follows the actual slope on the paper.
          const y=unitClamp(point.y/pocket.height),x=unitClamp(point.x/pocket.width);
          const slant=pocket.slant,upper=slant?.upperMm??0;
          const along=unitClamp((point.x-upper)/(pocket.width-upper));
          const offEdge=unitClamp((point.y-along*(slant?.dropMm??0))/(pocket.height-along*(slant?.dropMm??0)));
          const lip=7*Math.sin(Math.PI*along)*(1-offEdge)**3;
          const lift=(key===ids.pocketBacking?1:2)+4*Math.sin(Math.PI*x)*Math.sin(Math.PI*y)+lip;
          const theta=(point.x+pocket.left)/outlineWidth(point.y+pocket.top)*Math.PI/2;
          surface.x+=lift*Math.sin(theta);
          surface.z+=lift*Math.cos(theta);
          return surface;
        };
      default:return point=>vec(point.x+seamX,point.y,0);
    }
  }};
}

/** Tessellate the actual stitch outline on horizontal sections before mapping it
 * to the presentation pose. The mapping shows seam registration and placement.
 * It approximates drape and does not solve a worn fit or fabric strain. */
export function bomberAssembly(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number, mode:GarmentPoseInput) {
  const assembled=stitchedPanels(pattern,mode), panel=assembled?.panels.get(piece.pieceKey);
  if(!assembled || !panel)return;
  const {points,minY,minX}=panel, height=Math.max(...points.map(p=>p.y))-minY;
  const surface=assembled.surface(piece.pieceKey);
  // Walk the same count of stations on a cap and its matching armhole,
  // so the sleeve and shell share vertices along each curved seam.
  // A horizontal scan alone would also bridge the two back shoulders.
  const key=piece.pieceKey;
  const rear=key===ids.back || key===ids.liningBack;
  const body=rear || key===ids.front || key===ids.liningFront;
  const sleeve=key===ids.sleeve || key===ids.liningSleeve;
  const stations=32;
  // Preserve the original shoulder and armhole stations on both sides.
  // Give the new fabric its own columns at both legs and the fold.
  const tuck=key===ids.liningBack&&panel.edge('pleatNeckRight').length?6:0;
  const rows=body?2*stations:46,columns=sleeve?2*stations:rear?2*(stations+tuck):32;
  const positions:number[]=[],uv:number[]=[],triangles:number[]=[];
  const neck=[...panel.edge('neckLead').slice(0,-1),...panel.edge(rear?'neckRight':key===ids.liningFront?'neckLining':'neck')];
  const shoulder=panel.edge(rear?'shoulderRight':'shoulder');
  const hole=panel.edge(rear?'armholeRight':'armhole');
  const side=panel.edge(rear?'sideRight':'side');
  const fore=panel.edge('capFront'),back=panel.edge('capBack'),wrist=panel.edge('wrist');
  function cloth(u:number,v:number,lo:number,hi:number,y:number) {
    if((key===ids.collar || key===ids.undercollar || key===ids.collarSupport) &&
        panel!.spec.edges[0].kind==='arc'){
      const center=panel!.spec.edges[0].center;
      const initial=panel!.spec.start;
      const top=panel!.spec.edges.find(e=>e.id==='top')!;
      const angle=(p:Point)=>Math.atan2(p.x-center.x,p.y-center.y);
      const a=mix(angle(initial),angle(panel!.spec.edges.find(e=>e.id==='end-right')!.to),u);
      const radius=mix(distance(center,initial),distance(center,top.to),v);
      return pt(center.x+radius*Math.sin(a),center.y+radius*Math.cos(a));
    }
    if(body){
      const column=Math.abs(u-.5)*columns;
      const half=rear?Math.max(0,(column-tuck)/stations):u,sign=rear && u<.5?-1:1;
      const top=half<=.5?sampleChain(neck,2*half):sampleChain(shoulder,2*half-1);
      const cx=neck[0].x,shoulderEnd=shoulder.at(-1)!,under=hole.at(-1)!;
      const f=(top.x-cx)/(shoulderEnd.x-cx);
      const t=Math.min(1,v*2);
      const edge=v<=.5?sampleChain(hole,t):sampleChain(side,2*v-1);
      const ordinate=v<=.5?mix(top.y,under.y,t)+f*(edge.y-mix(shoulderEnd.y,under.y,t)):edge.y;
      if(tuck&&column<tuck)return pt(sign*cx*column/tuck,ordinate);
      return pt(sign*mix(cx,edge.x,f),ordinate);
    }
    if(sleeve){
      const cap=assembled!.capAt(u<=.5?u*2:2*u-1,u<=.5);
      const row=mix(cap.y,wrist[0].y,v);
      const taper=unitClamp((row-fore[0].y)/(wrist[0].y-fore[0].y));
      const x=mix(wrist.at(-1)!.x,wrist[0].x,cap.x/back.at(-1)!.x);
      return pt(mix(cap.x,x,taper),row);
    }
    return pt(mix(lo,hi,u),y);
  }
  const corner=(key===ids.pocket||key===ids.pocketBacking)?pattern.draftSpec?.componentDesign?.bomber?.pocket?.slant?.dropMm:undefined;
  const division=corner?Math.max(1,Math.min(rows-1,Math.round(rows*corner/height))):0;
  for(let j=0;j<=rows;j++){
    const y=minY+(corner?(j<=division?mix(.00001,corner,j/division):
      mix(corner,height-.00001,(j-division)/(rows-division))):mix(.00001,height-.00001,j/rows));
    const [lo,hi]=section(points,y);
    if(!Number.isFinite(lo)||!Number.isFinite(hi))return;
    for(let i=0;i<=columns;i++){
      const p=cloth(i/columns,j/rows,lo,hi,y);
      positions.push(...surface(p).multiplyScalar(unit).toArray());
      uv.push((p.x-minX)/100,(p.y-minY)/100);
      if(i<columns&&j<rows){
        const a=j*(columns+1)+i,b=a+columns+1;
        triangles.push(a,a+1,b,a+1,b+1,b);
      }
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('stitchMm',new THREE.Float32BufferAttribute(uv.map(v=>v*100),2));
  geometry.setIndex(triangles);geometry.computeVertexNormals();
  // A straight stitch line in the flat draft can be very curved once sewn.
  // Preserve the canonical vertex numbers used by seam registration, append
  // intermediate stations, then walk the rail in sewing order in both views.
  const boundary=[...points,points[0]].map(p=>surface(p).multiplyScalar(unit));
  const order:number[]=[];
  points.forEach((a,i)=>{
    order.push(i);
    const b=points[(i+1)%points.length];
    const samples=Math.min(96,Math.ceil(distance(a,b)/8));
    for(let step=1;step<samples;step++) {
      const t=step/samples;
      order.push(boundary.length);
      boundary.push(surface(pt(mix(a.x,b.x,t),mix(a.y,b.y,t))).multiplyScalar(unit));
    }
  });
  order.push(points.length);
  const seamLineGeometry=new THREE.BufferGeometry().setFromPoints(boundary).setIndex(order);
  return {geometry,seamLineGeometry,scale:vec(1,1,1),instances:Array.from({length:piece.cutQty},(_,i)=>({
    position:vec(0,0,0),rotation:new THREE.Euler(),explode:vec(i===0?.3:-.3,.12,key===ids.pocket?.18:key===ids.pocketBacking?.06:0),mirrorX:i%2===1,
  }))};
}

export function bomberTopstitch(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number,mode:GarmentPoseInput){
  const key=piece.pieceKey;
  if(key!==ids.front && key!==ids.band && key!==ids.bandTab && key!==ids.liningBack && key!==ids.pocket && key!==ids.collar && key!==windowIds.bag)return;
  const assembly=stitchedPanels(pattern,mode),panel=assembly?.panels.get(piece.pieceKey);
  if(!assembly || !panel)return;
  const surface=assembly.surface(piece.pieceKey);
  const cloth=new THREE.Color(pattern.primaryColor);
  const dark=.2126*cloth.r+.7152*cloth.g+.0722*cloth.b<.10;
  const contrast=cloth.clone().lerp(new THREE.Color(dark?'#e5dbce':'#251916'),dark?.18:.68);
  function line(points:THREE.Vector3[],color:string) {
    const geometry=new THREE.BufferGeometry().setFromPoints(points.map(point=>point.multiplyScalar(unit)));
    geometry.userData.threadColor=color;
    return geometry;
  }
  const joins=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize)?.joins??[];
  if(piece.pieceKey===windowIds.bag){
    const w=pattern.draftSpec!.componentDesign!.bomber!.window!;
    const rails=[-w.heightMm/2,0,w.heightMm/2].map((dy,j)=>line(Array.from({length:25},(_,i)=>{
      const point=surface(pt(w.bagWidthMm/2+(i/24-.5)*w.widthMm,bagInsetMm+dy));
      point.z-=2.5;
      return point;
    }),j===1?'#ba9251':'#3e302f'));
    for(const join of joins){
      if(join.b.piece!==key||join.b.kind!=='line'||!join.id.startsWith('Window '))continue;
      const path=join.b.points;
      const stitches=path.flatMap((p,i)=>{
        const q=path[i+1];
        const n=q?Math.max(1,Math.ceil(distance(p,q)/5)):1;
        return Array.from({length:n},(_,j)=>{
          const v=surface(q?pt(mix(p.x,q.x,j/n),mix(p.y,q.y,j/n)):p);
          v.z-=2.8;
          return v;
        });
      });
      const rail=line(stitches,'#503d38');
      rail.userData.joinId=join.id;
      rails.push(rail);
    }
    return rails;
  }

  // A single WebGL line is one physical pixel regardless of the camera.
  // Sweep a visible-width ink stroke between two stations on the same cut,
  // so the trim follows the sewn surface and separates with its own piece.
  // Widths and colors represent contrast in this teaching view only.
  const shade='#'+contrast.clone().multiplyScalar(dark?1.5:.34).getHexString();
  function stroke(edge:string,color:string,count:number,at:(t:number,side:number)=>Point,layer=1.1) {
    const vertices:number[]=[],index:number[]=[];
    for (let i=0;i<=count;i++) {
      for (const side of [0,1]) {
        const p=surface(at(i/count,side));
        p.z+=layer;
        vertices.push(...p.multiplyScalar(unit).toArray());
      }
      if(i<count) {
        const j=2*i;
        index.push(j,j+1,j+2,j+2,j+1,j+3);
      }
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    g.setIndex(index);
    g.userData={threadColor:color,trimEdge:edge};
    return g;
  }
  if(key===ids.liningBack){
    const anchors:THREE.BufferGeometry[]=[];
    for(const j of joins){
      if(j.a.piece!==key||j.a.kind!=='line'||j.b.piece!==key||!/^Anchor .+ pleat$/.test(j.id))continue;
      anchors.push(line(j.a.points.map(q=>{
        const v=surface(pt(q.x+panel.minX,q.y+panel.minY));
        v.z+=.7;
        return v;
      }),'#654d45'));
    }
    return anchors;
  }
  if(key===ids.pocket){
    const pocket=pattern.draftSpec!.componentDesign!.bomber!.pocket!;
    const rails=[...(pocket.slant?['upper']:[]),'outside','bottom','inside'].map(edge=>line(Array.from({length:33},(_,i)=>{
      const point=surface(sampleChain(panel.edge(edge),i/32));
      point.z+=1;
      return point;
    }),'#'+contrast.clone().multiplyScalar(.54).getHexString()));
    // The second physical copy mirrors both the patch and the thread.
    for(const j of joins){
      if(j.b.piece!==key||j.b.copy!==0||j.b.kind!=='line'||!j.id.endsWith('bar tack'))continue;
      const bar=line(j.b.points.map(p=>{
        const v=surface(p);
        v.z+=1.35;
        return v;
      }),shade);
      bar.userData.joinId=j.id;
      rails.push(bar);
    }
    const mouth=panel.edge('mouth');
    if(pocket.backing){
      const length=distance(mouth[0],mouth[1]),dx=(mouth[1].x-mouth[0].x)/length,dy=(mouth[1].y-mouth[0].y)/length;
      rails.push(stroke('mouth',shade,40,(t,side)=>{
        const p=sampleChain(mouth,t),mm=side*1.45;
        return pt(p.x-dy*mm,p.y+dx*mm);
      }));
      const seam=joins.find(j=>j.id==='Pocket 1 mouth topstitch')?.a;
      if(seam?.kind==='line')rails.push(line(Array.from({length:41},(_,i)=>{
        const v=surface(sampleChain(seam.points,i/40));v.z+=1;return v;
      }),'#'+contrast.getHexString()));
      return rails;
    }
    // The hem is double turned by 10 mm. Show its upper edge and hem stitch.
    rails.push(stroke('mouth',shade,40,(t,side)=>{
      const p=sampleChain(mouth,t);
      return pt(p.x,p.y+side*3.2);
    }));
    rails.push(line(Array.from({length:41},(_,i)=>{
      const p=sampleChain(mouth,i/40);
      const v=surface(pt(p.x,p.y+10));
      v.z+=1;
      return v;
    }),'#'+contrast.getHexString()));
    return rails;
  }
  if(key===ids.collar){
    return ['end-left','end-right'].map((edge,i)=>{
      const chain=panel.edge(edge);
      const woven=panel.spec.edges[0].kind==='arc';
      return stroke(edge,'#38211b',20,(t,side)=>{
        const p=sampleChain(chain,woven?t:i===0?1-t/2:t/2);
        return pt(p.x+(i===0?1:-1)*side*1.8,p.y);
      });
    });
  }
  // Each tape ends at its own fold. Woven ends are separate mirrored
  // copies, while a continuous knit has both ends on one cut piece.
  function zipper(edge:string,start:Point,end:Point,sign:number) {
    const length=distance(start,end);
    if(!Number.isFinite(length)||length<=0)return [];
    const n=Math.min(240,Math.ceil(length/4));
    const path=(t:number,dx:number)=>pt(start.x+sign*dx,mix(start.y,end.y,t));
    const tape=stroke(edge,'#392722',n,(t,k)=>path(t,k*5.6));
    const teeth=stroke(edge,'#c0945a',n,(t,k)=>path(t,k*2.2),1.55);
    // Signed travel is from the waist seam to either the stop or box.
    const lock=stroke(edge,'#a16d35',3,(t,k)=>path(1-(1-t)*Math.min(1,6/length),k*3.8),2);
    const rails=[tape,teeth,lock];
    const join=joins.find(q=>q.a.piece===key&&q.a.copy===0&&q.id.startsWith('Zipper topstitch '+(sign<0?2:1)));
    if(join?.a.kind==='line'){
      const path=join.a.points;
      const seam=line(Array.from({length:n+1},(_,i)=>{
        const q=sampleChain(path,i/n);
        const v=surface(pt(q.x+panel!.minX,q.y+panel!.minY));
        v.z+=1.8;
        return v;
      }),shade);
      seam.userData.joinId=join.id;
      rails.push(seam);
    }
    return rails;
  }
  if(key===ids.bandTab){
    const chain=panel.edge('end-left');
    return zipper('end-left',chain.at(-1)!,sampleChain(chain,.5),1);
  }
  if(key===ids.band){
    if(assembly.panels.has(ids.bandTab))return [];
    return ['end-left','end-right'].flatMap((edge,i)=>{
      const chain=panel.edge(edge);
      return zipper(edge,i===0?chain.at(-1)!:chain[0],sampleChain(chain,.5),i===0?1:-1);
    });
  }
  const tape=panel.edge('zipper'), end=tape.at(-1)!;
  const inset=pattern.draftSpec!.componentDesign!.bomber!.zipperStopInsetMm;
  const neck=panel.edge('neck');
  const join=stroke('neck',shade,48,(t,k)=>{
    const p=sampleChain(neck,t);
    return pt(p.x,p.y+2.1*k);
  });
  return [...zipper('zipper',tape[0],pt(end.x,end.y+inset),1),join];
}
