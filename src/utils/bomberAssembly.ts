import * as THREE from 'three';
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

function sampleChain(points: Point[], t: number) {
  const lengths=points.slice(1).map((point,i)=>distance(points[i],point));
  let remaining=unitClamp(t)*lengths.reduce((sum,n)=>sum+n,0);
  for (let i=0;i<lengths.length;i++){
    if (remaining<=lengths[i]) return pt(mix(points[i].x,points[i+1].x,remaining/lengths[i]),
      mix(points[i].y,points[i+1].y,remaining/lengths[i]));
    remaining-=lengths[i];
  }
  return points.at(-1)!;
}

function stitchedPanels(pattern: UniversalPatternBundle, mode: GarmentPoseInput) {
  const design=pattern.draftSpec?.componentDesign, bomber=design?.bomber;
  if (!design || !bomber) return;
  const panels=new Map(design.panels.flatMap(panel=>{
    if(panel.form.kind!=='outline')return [];
    const spec=panel.form.geometry;
    const {points,ranges}=sampleGeometry(spec);
    const edge=(name:string)=>{
      const span=ranges.get(name);
      return span ? [...points.slice(span.start,span.end),points[span.end%points.length]] : [];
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
    const length=(first:number,last:number)=>cap.slice(first+1,last+1).reduce((sum,p,k)=>sum+distance(cap[first+k],p),0);
    const t=(length(start,i-1)+distance(a,b)*at)/length(start,stop);
    const anchor=body(sampleChain(frontCurve?frontHole:backHole,t),!frontCurve,inside);
    const regular=regularArm(u,v,width/(2*Math.PI)-(inside?1.4:0));
    // Keep the entire eased cap on the same armhole. Below it the actual sleeve
    // opens into its tapered tube with the same continuous underarm seam.
    const rise=Math.sin(unitClamp(v/.4)*Math.PI/2);
    return anchor.add(vec(spread*v*60,-drop*v*65,0)).lerp(regular,rise);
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
    return anchor;
  }

  const seamX=innerArmpit.x;
  return {panels, surface(key:string):Surface {
    switch(key){
      case ids.front:return point=>body(point);
      case ids.back:return point=>body(point,true);
      case ids.liningFront:case ids.facing:return point=>body(point,false,true);
      case ids.liningBack:return point=>body(point,true,true);
      case ids.sleeve:return point=>sleeve(point);
      case ids.liningSleeve:return point=>sleeve(point,true);
      case ids.band:case ids.collar:return point=>trim(key,point);
      case ids.cuff:
        return point=>{
          const length=cuff.edge('shell-wrist').at(-1)!.x;
          // The folded cuff's two rails meet the same wrist at opposite fabric faces.
          const fold=1-Math.abs(point.y/cuffFold-1),radius=mix(wrist/(2*Math.PI),ribRadius,fold);
          return regularArm(1-unitClamp(point.x/length),1,radius-(point.y>cuffFold?1.4:0),fold*cuffFold);
        };
      case ids.pocket:
        return point=>{
          const pocket=bomber.pocket!;
          const surface=body(pt(point.x+pocket.left,point.y+pocket.top));
          surface.z+=2+Math.sin(Math.PI*point.x/pocket.width)*Math.sin(Math.PI*point.y/pocket.height)*4;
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
  const rows=body?2*stations:46,columns=sleeve?2*stations:rear?64:32;
  const positions:number[]=[],uv:number[]=[],triangles:number[]=[];
  const neck=panel.edge(rear?'neckRight':key===ids.liningFront?'neckLining':'neck');
  const shoulder=panel.edge(rear?'shoulderRight':'shoulder');
  const hole=panel.edge(rear?'armholeRight':'armhole');
  const side=panel.edge(rear?'sideRight':'side');
  const fore=panel.edge('capFront'),back=panel.edge('capBack'),wrist=panel.edge('wrist');
  function cloth(u:number,v:number,lo:number,hi:number,y:number) {
    if(body){
      const half=rear?Math.abs(2*u-1):u,sign=rear && u<.5?-1:1;
      const top=half<=.5?sampleChain(neck,2*half):sampleChain(shoulder,2*half-1);
      const cx=neck[0].x,shoulderEnd=shoulder.at(-1)!,under=hole.at(-1)!;
      const f=(top.x-cx)/(shoulderEnd.x-cx);
      const t=Math.min(1,v*2);
      const edge=v<=.5?sampleChain(hole,t):sampleChain(side,2*v-1);
      const ordinate=v<=.5?mix(top.y,under.y,t)+f*(edge.y-mix(shoulderEnd.y,under.y,t)):edge.y;
      return pt(sign*mix(cx,edge.x,f),ordinate);
    }
    if(sleeve){
      const cap=u<=.5?sampleChain(fore,u*2):sampleChain(back,2*u-1);
      const row=mix(cap.y,wrist[0].y,v);
      const taper=unitClamp((row-fore[0].y)/(wrist[0].y-fore[0].y));
      const x=mix(wrist.at(-1)!.x,wrist[0].x,cap.x/back.at(-1)!.x);
      return pt(mix(cap.x,x,taper),row);
    }
    return pt(mix(lo,hi,u),y);
  }
  for(let j=0;j<=rows;j++){
    const y=minY+mix(.00001,height-.00001,j/rows);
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
  const seamLineGeometry=new THREE.BufferGeometry().setFromPoints([...points,points[0]].map(p=>surface(p).multiplyScalar(unit)));
  return {geometry,seamLineGeometry,scale:vec(1,1,1),instances:Array.from({length:piece.cutQty},(_,i)=>({
    position:vec(0,0,0),rotation:new THREE.Euler(),explode:vec(i===0?.3:-.3,.12,0),mirrorX:i%2===1,
  }))};
}

export function bomberTopstitch(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number,mode:GarmentPoseInput){
  if(piece.pieceKey!==ids.front && piece.pieceKey!==ids.pocket)return;
  const assembly=stitchedPanels(pattern,mode),panel=assembly?.panels.get(piece.pieceKey);
  if(!assembly || !panel)return;
  const surface=assembly.surface(piece.pieceKey);
  const contrast=new THREE.Color(pattern.primaryColor).lerp(new THREE.Color('#251916'),.68);
  function line(points:THREE.Vector3[],color:string) {
    const geometry=new THREE.BufferGeometry().setFromPoints(points.map(point=>point.multiplyScalar(unit)));
    geometry.userData.threadColor=color;
    return geometry;
  }
  if(piece.pieceKey===ids.pocket){
    const rails=['outside','bottom','inside','mouth'].map(edge=>Array.from({length:17},(_,i)=>{
      const point=surface(sampleChain(panel.edge(edge),i/16));
      point.z+=.9;
      return point;
    }));
    return rails.map(rail=>line(rail,'#'+contrast.getHexString()));
  }
  const tape=panel.edge('zipper'), rib=assembly.panels.get(ids.band)!;
  const layer=assembly.surface(ids.band),bandEdge=rib.edge('end-left');
  const depth=Math.abs(bandEdge[0].y-bandEdge[1].y)/2;
  const band=Array.from({length:9},(_,i)=>{
    const point=layer(pt(1.3,depth*i/8));
    point.z+=1.6;
    return point;
  });
  const shell=Array.from({length:25},(_,i)=>{
    const p=sampleChain(tape,i/24),w=surface(pt(p.x+1.3,p.y));
    w.z+=1.6;
    return w;
  });
  // Follow the printed zipper edge from the marked top stop to the bottom
  // box at the actual waistband fold. The other front mirrors this rail.
  const inset=pattern.draftSpec!.componentDesign!.bomber!.zipperStopInsetMm;
  shell[shell.length-1].y-=inset;
  return [line([...band.reverse(),...shell],'#'+contrast.getHexString())];
}
