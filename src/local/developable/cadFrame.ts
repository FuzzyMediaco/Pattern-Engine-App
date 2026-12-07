import {pt,type Point} from './geometry';
import type {CadFrame} from './cadSchema';

export function rotateCadPoint(p:Point,degrees:number) {
  const turn=degrees*Math.PI/180;
  return pt(Math.cos(turn)*p.x-Math.sin(turn)*p.y,Math.sin(turn)*p.x+Math.cos(turn)*p.y);
}

export function cadPoint(frame:CadFrame,p:Point,level:number):[number,number,number] {
  const {x:u,y:v}=rotateCadPoint(p,frame.angle);
  const [x,y,z]=frame.at;
  const w=frame.flipDepth?-level:level;
  switch(frame.plane) {
    case 'front':return [x+u,y-v,z+w];
    case 'floor':return [x+u,y+w,z+v];
    case 'side':return [x+w,y-v,z-u];
  }
}
