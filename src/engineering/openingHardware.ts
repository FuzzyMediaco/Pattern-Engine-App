import * as T from 'three';
import type { OpeningTrack } from './layerPlacement';

const clamp = (v:number) => Math.max(0,Math.min(v,1));

/** Each path starts at its own open stop. Both tapes, the coil and slider
 * share the same swept frame, even for opposite sides of a hinged opening. */
export function createOpenings(geometry:T.BufferGeometry,unit:number) {
  const group=new T.Group();
  const tracks:OpeningTrack[]=geometry.userData.openings??[];
  const move:((progress:number)=>void)[]=[];
  const materials=new Set<T.Material>();
  const geometries=new Set<T.BufferGeometry>();
  const instances:T.InstancedMesh[]=[];
  for (const {index,mm,path,across,normals,width} of tracks){
    const count=path.length;
    if(count<2||count!==normals.length||count!==across.length||!(unit>0&&mm>0&&width>0))continue;
    const hardware=new T.Group();
    hardware.name='Opening '+(index+1);
    hardware.userData={opening:index,travelMm:mm};
    group.add(hardware);
    const web=new T.MeshStandardMaterial({color:'#313440',roughness:.94,side:T.DoubleSide});
    const metal=new T.MeshStandardMaterial({color:'#c8a675',metalness:.54,roughness:.36});
    const dark=new T.MeshStandardMaterial({color:'#8c744e',metalness:.5,roughness:.46});
    for(const m of [web,metal,dark])materials.add(m);
    const box=(a:number,b:number,c:number)=>{
      const g=new T.BoxGeometry(a*unit,b*unit,c*unit);
      geometries.add(g);
      return g;
    };
    const length=mm+14;
    const pitch=length/(count-1);
    const stations=path.map((p,i)=>{
      const tangent=path[Math.min(count-1,i+1)].clone().sub(path[Math.max(0,i-1)]).normalize();
      const side=normals[i].clone().cross(tangent).normalize();
      return {p,tangent,side};
    });
    const matrix=new T.Matrix4(),point=new T.Vector3();
    function frame(at:number) {
      const station=clamp(at/length)*(count-1);
      const a=Math.min(count-2,Math.floor(station)),t=station-a;
      const along=stations[a].tangent.clone().lerp(stations[a+1].tangent,t).normalize();
      const z=normals[a].clone().lerp(normals[a+1],t).normalize();
      const y=z.clone().cross(along).normalize();
      return matrix.makeBasis(along,y,along.clone().cross(y)).setPosition(point.lerpVectors(path[a],path[a+1],t));
    }
    const stops=box(1.7,Math.min(6,width/unit-1),1.8);
    for(const at of [.85,length-.85]){
      const stop=new T.Mesh(stops,dark);
      stop.applyMatrix4(frame(at));
      hardware.add(stop);
    }
    // A 14 mm envelope leaves the same travel shown on the cutting sheet.
    const slider=new T.Group();
    slider.name='Slider';
    const size=Math.min(8,width/unit-1);
    const body=new T.Mesh(box(10,size,2.8),metal);
    const arch=new T.Mesh(box(5,size*.44,1.8),dark);
    const pull=new T.Mesh(box(11,size*.6,.95),metal);
    body.position.z=unit;
    arch.position.z=3*unit;
    pull.position.set(1.5*unit,0,4*unit);
    pull.rotation.y=.12;
    slider.add(body,arch,pull);
    hardware.add(slider);
    const ribbons=new T.BufferGeometry();
    geometries.add(ribbons);
    const positions=new T.BufferAttribute(new Float32Array(count*4*3),3).setUsage(T.DynamicDrawUsage);
    const faces:number[]=[];
    for(let i=0;i<count-1;i++)for(const a of [i*4,i*4+2])
      faces.push(a,a+4,a+1,a+1,a+4,a+5);
    ribbons.setAttribute('position',positions);
    ribbons.setIndex(faces);
    const tape=new T.Mesh(ribbons,web);
    const teeth=new T.InstancedMesh(box(.68*pitch,1.5,1.1),metal,count);
    teeth.instanceMatrix.setUsage(T.DynamicDrawUsage);
    teeth.frustumCulled=false;
    instances.push(teeth);
    hardware.add(tape,teeth);
    move.push(progress=>{
      const at=7+mm*(1-progress);
      frame(at).decompose(slider.position,slider.quaternion,slider.scale);
      hardware.userData.positionMm=progress*mm;
      for(let i=0;i<count;i++){
        const {p,tangent,side}=stations[i];
        const distance=i*pitch;
        // The teeth diverge gradually behind the slider but stay attached
        // to the closed end stops. The opposite half of a hinge runs back.
        const opening=clamp((distance-at)/12)*clamp((length-distance)/9);
        const gap=opening*(width/2-1.1*unit);
        const edges=[-width/2-.28*unit,-gap,gap,width/2+.28*unit];
        for(let j=0;j<4;j++){
          point.copy(p).addScaledVector(across[i],edges[j]).addScaledVector(normals[i],-.3*unit);
          positions.setXYZ(i*4+j,point.x,point.y,point.z);
        }
        point.copy(p).addScaledVector(across[i],(i%2?1:-1)*(gap+.35*unit));
        teeth.setMatrixAt(i,matrix.makeBasis(tangent,side,normals[i]).setPosition(point));
      }
      positions.needsUpdate=true;
      ribbons.computeVertexNormals();
      ribbons.computeBoundingSphere();
      teeth.instanceMatrix.needsUpdate=true;
    });
  }
  const set=(progress:number)=>move.forEach(control=>control(Number.isFinite(progress)?clamp(progress):0));
  set(0);
  return {group,set,dispose(){
    for(const mesh of instances)mesh.dispose();
    for(const g of geometries)g.dispose();
    for(const m of materials)m.dispose();
    group.clear();
    move.length=0;
  }};
}
