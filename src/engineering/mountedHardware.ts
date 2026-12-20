import * as T from 'three';
import type {PatternPiece} from '../types/pattern';
import type {Backing} from './placementClosed';

// The tab is displayed at the released stop. Use exactly the buttonhole
// and socket bars sent to the cutting sheet. This also works on the
// relaxed pose: find the material triangle, then lift its paper position
// onto the three corresponding draped vertices.
export function mountedHardware(g:T.BufferGeometry,unit:number){
  const result:{geometry:T.BufferGeometry;color:string}[]=[];
  const layer=g.userData.backing as Backing|undefined;
  const marks=g.userData.marks as PatternPiece['constructionMarks'];
  if(layer?.level!==1||!marks||!g.index)return result;
  const paper=g.getAttribute('stitchMm'),world=g.getAttribute('position');
  if(!paper||!world)return result;
  const bars=marks.filter(m=>m.kind==='placement'&&/^(snap|button) · /.test(m.label)&&m.points.length===2)
    .sort((a,b)=>a.points[0].x-b.points[0].x);
  if(bars.length<2||bars.length>33)return result;
  for(const [i,m] of bars.entries()){
    const [start,end]=m.points;
    const station=new T.Vector3((start.x+end.x)/2,(start.y+end.y)/2,0);
    const diameter=Math.abs(end.y-start.y)-2;
    if(!(diameter>=4&&near(start.x,end.x)))continue;
    const button=m.label.startsWith('button');
    for(let k=0;k<g.index.count;k+=3){
      const ids=[k,k+1,k+2].map(j=>g.index!.getX(j));
      const [a,b,c]=ids.map(id=>new T.Vector3(paper.getX(id),paper.getY(id),0));
      const weights=T.Triangle.getBarycoord(station,a,b,c,new T.Vector3());
      if(!weights||Math.min(weights.x,weights.y,weights.z)<-1e-6)continue;
      const [u,v,w]=ids.map(id=>new T.Vector3().fromBufferAttribute(world,id));
      const point=u.clone().multiplyScalar(weights.x).addScaledVector(v,weights.y).addScaledVector(w,weights.z);
      const normal=T.Triangle.getNormal(u,v,w,new T.Vector3()).negate();
      // Tangent to the (vertical) bar in the deformed triangle.
      const along=v.clone().sub(u).multiplyScalar(a.x-c.x).addScaledVector(w.clone().sub(u),b.x-a.x).normalize();
      const lateral=along.clone().cross(normal).normalize();
      const axes=new T.Matrix4().makeBasis(lateral,along,normal);
      const put=(geometry:T.BufferGeometry,color:string,offset:number)=>{
        geometry.applyMatrix4(axes.clone().setPosition(point.clone().addScaledVector(normal,offset*unit)));
        result.push({geometry,color});
      };
      if(button&&i<bars.length-1){
        put(new T.BoxGeometry(1.3*unit,(diameter+2)*unit,.4*unit),'#492f36',.2);
      }else{
        const r=diameter*unit/2;
        put(new T.CylinderGeometry(.92*r,r,2*unit,24).rotateX(Math.PI/2),button?'#533c39':'#b8905c',1);
        if(!button)put(new T.TorusGeometry(.62*r,.11*r,5,24),'#edd3a1',2);
      }
      break;
    }
  }
  return result;
}
function near(a:number,b:number){return Math.abs(a-b)<.001;}
