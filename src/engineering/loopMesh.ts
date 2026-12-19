import * as T from 'three';
import type {Point2D} from '../types/pattern';
import type {Motion} from './featureSchema';

type Mapping=(p:Point2D)=>{point:T.Vector3;normal:T.Vector3};
export type LoopFilm={relaxed:number[],loaded:number[],pitch:number,rest:number,working:number};
// The printed bar tacks remain fixed. Under load the centerline leaves
// the anchors tangentially, follows the cylinder, then returns by tangent.
export function loopRibbon(m:Motion,map:Mapping,unit:number):LoopFilm {
  const [x,y]=m.axis;
  const [pitch,width]=m.apertureMm!;
  const build=(diameter:number)=>{
    const r=diameter/2,a=pitch/2,alpha=2*Math.atan(r/a);
    const rows:number[]=[];
    function vertex(u:number,h:number){
      for(const sign of [-1,1]){
        const {point,normal}=map({x:x+u,y:y+sign*width/2});
        rows.push(...point.addScaledVector(normal,(h+1.5)*unit).toArray());
      }
    }
    vertex(0,0);
    if(r>1e-6)for(let j=0;j<=48;j++){
      const t=(j/24-1)*alpha;
      vertex(a+r*Math.sin(t),r*(1+Math.cos(t)));
    }
    vertex(pitch,0);
    return rows;
  };
  let lo=0,hi=m.hardwareMm![0];
  for(let k=0;k<36;k++){
    const d=(lo+hi)/2;
    if(pitch+2*d*Math.atan(d/pitch)<m.minMm)lo=d;else hi=d;
  }
  return {relaxed:build(lo),loaded:build(m.hardwareMm![0]),pitch,rest:m.minMm,working:m.maxMm};
}

export function elasticGeometry(values:number[]){
  const buffer=new T.BufferGeometry(),indices:number[]=[];
  buffer.setAttribute('position',new T.Float32BufferAttribute(values,3));
  for(let i=2;i<values.length/3;i+=2)indices.push(i-2,i-1,i,i,i-1,i+1);
  buffer.setIndex(indices);buffer.computeVertexNormals();return buffer;
}
