import * as T from 'three';
import {TessellateModifier} from 'three/examples/jsm/modifiers/TessellateModifier.js';
import {smooth,measurePath} from '../engineering/stitchMotion';
import type {ConstructionAction} from '../stitch/timeline';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';
import {box,brass,cloth,dark,group,line,mat,mesh,paper,point,rod,steel,tube,v,weave,type Stage} from './LessonRig';
import {workStage} from './Worktable';

function pressingIron(parent:T.Group){
  const iron=group(parent);
  const sole=new T.Shape();
  sole.moveTo(-27,52);sole.lineTo(27,52);sole.quadraticCurveTo(32,-8,0,-53);sole.quadraticCurveTo(-32,-8,-27,52);
  for(const [height,depth,color] of [[1,3,steel],[5,15,paper],[20,2,0x9b4055]]){
    const geo=new T.ExtrudeGeometry(sole,{depth,bevelSize:.5,bevelThickness:.4});geo.rotateX(Math.PI/2);
    mesh(iron,geo,mat(color,height===1?.52:.1,.3),0,height+depth);
  }
  tube(iron,[v(0,20,32),v(0,38,24),v(0,39,-16),v(0,20,-25)],6,dark);
  rod(iron,brass,v(0,23,5),v(0,27,5),7);
  return iron;
}

// Walk the actual pressing stations under a transparent protective cloth.
// No stitch is generated. The press remains stationary under load.
export function fusingStage(pattern:Pattern,a:ConstructionAction):Stage{
  const root=new T.Group(),[host,support]=a.copies;
  const w=host.piece.widthMm,h=host.piece.heightMm;
  const shown=new T.Group();
  root.add(shown);
  const rotate=h>w;
  if(rotate)shown.rotation.y=Math.PI/2;
  const stack=group(shown,-w/2,0,-h/2);
  if(host.piece.mirror&&host.copy%2){stack.scale.x=-1;stack.position.x=w/2;}
  const base=cloth(stack,pattern,host,true,true);
  const adhesive=cloth(stack,pattern,support,false,true);
  const cover=group(stack,w/2,4,h/2);
  const coverMaterial=mat(0xf6ead2);
  coverMaterial.transparent=true;coverMaterial.opacity=.56;coverMaterial.depthWrite=false;
  box(cover,coverMaterial,[w+70,1,h+55],[0,0,0]);
  line(cover,[[-1,-1],[1,-1],[1,1],[-1,1],[-1,-1]].map(([x,z])=>v(x*(w/2+30),.8,z*(h/2+23))),0x985b49,4);
  const iron=pressingIron(stack);
  const stations=a.paths[0];
  const width=(rotate?h:w)+175,height=(rotate?w:h)+165;
  box(root,0x41695f,[width,8,height],[0,-6,0],3);
  return {root,width,height,eye:v(0,1,.36),at:v(),
    update({f},peel){
      const align=smooth(f/.22);
      adhesive.position.set((w+25)*(1-align),1.8+12*Math.sin(align*Math.PI)+(peel?28:0),0);
      base.position.y=0;
      cover.visible=f>.19&&f<.95;
      cover.position.y=4+26*(1-smooth((f-.19)/.09))+(peel?42:0);
      iron.visible=!peel&&f>=.26&&f<.91;
      const k=Math.max(0,Math.min(stations.length,((f-.26)/.65)*stations.length));
      const i=Math.min(stations.length-1,Math.floor(k)),phase=k-i;
      const next=stations[Math.min(i+1,stations.length-1)];
      const move=smooth((phase-.66)/.27);
      const loc=point(stations[i]).lerp(point(next),move);
      loc.y=5.4+23*(1-smooth(phase/.14)+smooth((phase-.47)/.17));
      iron.position.copy(loc);
    }};
}

// The removable band is the region between two measurements along
// the same normals, the raw cut edge and the remaining seam allowance.
export function gradingStage(pattern:Pattern,a:ConstructionAction):Stage{
  const grade=a.grade!;
  const stage=workStage(pattern,{...a,kind:'cut'});

  let panel:T.Object3D|undefined;
  stage.root.traverse(node=>{
    if(node.userData.copy!==a.copies[0]||!node.parent||!(node instanceof T.Mesh))return;
    panel=node.parent;
    const outline=new T.Shape(grade.outline.map(p=>new T.Vector2(p.x,p.y)));
    node.geometry.dispose();
    node.geometry=new T.ShapeGeometry(outline).rotateX(Math.PI/2);
    for(const child of node.children)child.visible=false;
    line(node,[...grade.outline,grade.outline[0]].map(p=>point(p,.33)),0x754333);
  });
  if(!panel)return stage;
  const shape=new T.BufferGeometry(),coords:number[]=[],triangles:number[]=[];
  for(let i=0;i<grade.trim.length;i++){
    const inner=grade.trim[i],outer=grade.outside[i];
    coords.push(inner.x,0,inner.y,outer.x,0,outer.y);
    const j=i*2;
    if(i>0)triangles.push(j-2,j-1,j,j-1,j+1,j);
  }
  shape.setAttribute('position',new T.Float32BufferAttribute(coords,3));shape.setIndex(triangles);shape.computeVertexNormals();
  const strip=mesh(panel,shape,mat(0xd88d55),0,1);
  const path=measurePath(grade.trim);
  line(panel,grade.seam.map(p=>point(p,1.1)),0x623441,3.4);
  const update=stage.update;
  return {...stage,update(frame,peel){
    update(frame,peel);
    const pos=shape.getAttribute('position');
    for(let j=0;j<pos.count;j++){
      const i=Math.floor(j/2);
      const released=smooth((frame.f-(path.distances[i]/path.total)*.93)/.07);
      const dir=point(grade.outside[i]).sub(point(grade.trim[i])).normalize();
      pos.setXYZ(j,coords[j*3]+dir.x*released*6,released*(7+Math.sin(i*.22)*2),coords[j*3+2]+dir.z*released*6);
    }
    pos.needsUpdate=true;strip.geometry.computeVertexNormals();
  }};
}

// Roll a two-layer edge open at the unsewn side. Use the stitched
// contour, so the turn preserves the actual curved profile.
export function turningEdgeStage(pattern:Pattern,a:ConstructionAction):Stage{
  const root=new T.Group(),w=a.copies[0].piece.widthMm,h=a.copies[0].piece.heightMm;
  const stack=group(root,-w/2,0,-h/2);
  const layers=a.copies.map((c,i)=>{
    const shape=new T.Shape(c.piece.verticesMm.map(p=>new T.Vector2(p.x,p.y)));
    const original=new T.ShapeGeometry(shape);
    original.rotateX(Math.PI/2);
    const geo=new TessellateModifier(Math.max(4,w/55),5).modify(original);
    original.dispose();
    const panel=mesh(stack,geo,weave(pattern,c,!!i));
    panel.userData.copy=c;
    const pos=geo.getAttribute('position'),rest=pos.clone();
    // Along each strip across the piece, locate the open lip by casting
    // a line into the lower seam. Rotate each strip about that lip.
    const rim=new Float32Array(rest.count);
    const vertices=c.piece.verticesMm;
    for(let j=0;j<rest.count;j++){
      const x=rest.getX(j);
      rim[j]=rest.getZ(j);
      for(const [k,p] of vertices.entries()){
        const q=vertices[(k+1)%vertices.length];
        if((p.x>x)===(q.x>x))continue;
        rim[j]=Math.max(rim[j],p.y+(x-p.x)*(q.y-p.y)/(q.x-p.x));
      }
    }
    return {panel,rest,pos,geo,rim};
  });
  const seam=line(stack,a.paths[0].map(p=>point(p,3)),0x833745,3);
  return {root,width:w*1.18,height:Math.max(h*2.6,w*.46),at:v(),eye:v(.12,1,.39),
    update({f},peel){
      layers.forEach(({panel,rest,pos,geo,rim},i)=>{
        const side=i===0?1:-1;
        for(let n=0;n<rest.count;n++){
          const x=rest.getX(n),z=rest.getZ(n);
          const t=smooth((f-(x/w)*.6)/.4);
          const angle=1.24*Math.sin(Math.PI*t),depth=rim[n]-z;
          pos.setXYZ(n,x,side*(1+depth*Math.sin(angle)),rim[n]-depth*Math.cos(angle)+i*t*1.2);
        }
        panel.position.y=peel?side*h*.28:0;
        pos.needsUpdate=true;geo.computeVertexNormals();
      });
      seam.visible=f>.93;
    }};
}
