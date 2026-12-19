import {BufferGeometry,Float32BufferAttribute,Vector3} from 'three';

// The solved cloth stores its rim as an ordered loop of particle IDs. Only
// the free runs receive binding. Never bridge two corners across a seam.
export function bindingMesh(surface:BufferGeometry,mm:number){
  const {boundary,freeEdges}=surface.userData;
  if(!Array.isArray(boundary)||!Array.isArray(freeEdges)||!freeEdges.length||!(mm>0))return;
  const position=surface.getAttribute('position'),normal=surface.getAttribute('normal');
  const count=boundary.length-1,exposed=new Set<number>(freeEdges);
  if(count<3||count>260||boundary[0]!==boundary[count]||!position||!normal)return;
  const point=(i:number)=>new Vector3().fromBufferAttribute(position,boundary[(i+count)%count]);
  const vertices:number[]=[],faces:number[]=[],stitches:number[]=[];
  const next=(i:number)=>(i+1)%count;
  const width=6*mm;
  function fold(i:number){
    const p=point(i),n=new Vector3().fromBufferAttribute(normal,boundary[i]).normalize();
    const left=p.clone().sub(point(i-1)).normalize(),right=point(i+1).sub(p).normalize();
    if(!exposed.has((i+count-1)%count))left.copy(right);
    if(!exposed.has(i))right.copy(left);
    // Miter at joins and cap the projection on acute points.
    const travel=left.clone().add(right).normalize();
    const inward=n.clone().cross(travel).normalize().multiplyScalar(width/Math.max(.55,travel.dot(right)));
    const outer=p.clone().addScaledVector(n,-mm*.46);
    const thread=outer.clone().addScaledVector(n,-mm*.24).addScaledVector(inward,5/6);
    return {outer,inner:outer.clone().add(inward),thread,roll:p.clone().addScaledVector(n,mm*.46)};
  }
  const stations=Array.from({length:count},(_,i)=>fold(i));
  for(const i of exposed){
    if(!Number.isInteger(i)||i<0||i>=count)return;
    const a=stations[i],b=stations[next(i)],base=vertices.length/3;
    for(const v of [a.outer,a.inner,b.outer,b.inner,a.roll,b.roll])vertices.push(v.x,v.y,v.z);
    for(const k of [0,2,1,1,2,3,4,5,0,0,5,2])faces.push(base+k);
    const n=Math.max(1,Math.ceil(a.thread.distanceTo(b.thread)/(mm*3)));
    if(n>1500||stitches.length>120000)return;
    for(let j=0;j<n;j++)for(const t of [j+.12,j+.88]){
      const q=a.thread.clone().lerp(b.thread,t/n);
      stitches.push(q.x,q.y,q.z);
    }
  }
  const tape=new BufferGeometry().setAttribute('position',new Float32BufferAttribute(vertices,3));
  tape.setIndex(faces);
  tape.computeVertexNormals();
  const thread=new BufferGeometry().setAttribute('position',new Float32BufferAttribute(stitches,3));
  return {tape,thread};
}
