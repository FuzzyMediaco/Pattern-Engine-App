import type {Loft} from './loft';
import {stuffedLoftPoint} from './stuffedLoft';

export type FrontPosition={lateral:number;height:number};
export type StitchAnchor={sector:number;triangle:number;anchor?:[number,number]};

function frame(loft:Loft,level:number) {
  const layer=Math.min(loft.stations.length-2,Math.floor(level));
  const a=loft.stations[layer], b=loft.stations[layer+1], t=level-layer;
  const lerp=(x:number,y:number)=>x+(y-x)*t;
  return {across:lerp(a.across,b.across),forward:lerp(a.forward,b.forward),width:lerp(a.width,b.width)};
}

/** Read position from the same barycentric coordinates as the print and filled pose. */
export function measureFacePosition(loft:Loft, mark:StitchAnchor) {
  const layer=Math.floor(mark.triangle/2);
  if (mark.sector<0 || mark.sector>=loft.sides || layer<0 || layer>=loft.stations.length-1)
    throw Error('Choose an embroidery anchor on the measured shell.');
  const [b,c]=mark.anchor??[1/3,1/3];
  const upper=mark.triangle%2===1;
  const level=layer+(upper?b+c:c);
  const across=upper?1-c:b;
  const [x,heightMm,z]=stuffedLoftPoint(loft,mark.sector,across,level);
  const section=frame(loft,level);
  const base=loft.stations[0].height;
  return {lateralMm:x-section.across,heightMm,frontDepthMm:z-section.forward,
    lateral:2*(x-section.across)/section.width,height:(heightMm-base)/(loft.stations.at(-1)!.height-base)};
}

/** Intersect the requested screen-front position with the filled surface, then
 * express it in the exact triangle of the cut strip. The outward-most hit wins. */
export function locateFrontPosition(loft:Loft, position:FrontPosition):StitchAnchor {
  const base=loft.stations[0].height;
  const y=base+position.height*(loft.stations.at(-1)!.height-base);
  const layer=loft.stations.findIndex((a,i)=>i+1<loft.stations.length && y>=a.height && y<=loft.stations[i+1].height);
  if (layer<0) throw Error('Place the stitch between the base and crown.');
  const t=(y-loft.stations[layer].height)/(loft.stations[layer+1].height-loft.stations[layer].height);
  const level=layer+t,section=frame(loft,level);
  const target=section.across+position.lateral*section.width/2;
  let best:{sector:number;u:number;z:number}|undefined;
  for (let sector=0;sector<loft.sides;sector++) {
    const surface=(u:number)=>stuffedLoftPoint(loft,sector,u,level);
    // The middle intervals also address a local X extremum within a panel.
    for (let step=0;step<4;step++) {
      let lo=step/4,hi=(step+1)/4;
      const x0=surface(lo)[0], x1=surface(hi)[0];
      if (target<Math.min(x0,x1)-1e-9 || target>Math.max(x0,x1)+1e-9) continue;
      for (let i=0;i<42;i++) {
        const mid=(lo+hi)/2;
        if ((surface(mid)[0]<target)===(x0<x1)) lo=mid;
        else hi=mid;
      }
      const u=(lo+hi)/2, z=surface(u)[2];
      if (z>section.forward && (!best || z>best.z)) best={sector,u,z};
    }
  }
  if (!best) throw Error('That location does not intersect the front of the stuffed shell.');
  const {sector,u}=best;
  return u+t<=1 ? {sector,triangle:2*layer,anchor:[u,t]}
    : {sector,triangle:2*layer+1,anchor:[u+t-1,1-u]};
}
