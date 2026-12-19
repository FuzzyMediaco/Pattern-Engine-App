import type {ConfirmedDraftSpec} from '../types/pattern';
import type {Motion} from '../engineering/featureSchema';

/** Coordinates in an inside view. The wall is at z=0. Draw the entire
 * rigid body straight through, then turn it about the checked radius.
 * The wire is intentionally omitted during the independent gauge sweeps. */
export function leadService(spec:ConfirmedDraftSpec){
  const model=spec.componentDesign;
  const ports=model?.motion?.filter(m=>m.kind==='leadPort')??[];
  const sleeve=model?.motion?.find(m=>m.kind==='cable');
  const f=model?.features?.find(f=>f.kind==='cableRun');
  if(!f||!sleeve?.apertureMm||ports.length<2||!ports.slice(0,2).every(p=>p.hardwareMm&&p.hardwareDepthMm&&p.checks?.length&&p.apertureMm))return;
  const [a,b]=ports,spacing=a.axis[1]===b.axis[1]?0:b.axis[1]-a.axis[1];
  if(Math.abs(spacing-f.portSpacingMm)>.01||a.panel!==b.panel||a.copy!==b.copy)return;
  const R=f.bendMm;
  const end=(port:Motion,sign:number)=>{
    const [width,height]=port.hardwareMm!,[slotW,slotH]=port.apertureMm!,length=port.hardwareDepthMm!;
    const y=sign*spacing/2,wall=port.positionsMm[1],withdraw=wall+length+4;
    const pose=(progress:number)=>{
      const t=Math.min(1,Math.max(0,progress*4-(sign>0?2:3)));
      const s=t*port.maxMm,turn=Math.max(0,s-withdraw)/R;
      return {angle:sign*turn,y:y-sign*R*(1-Math.cos(turn)),z:-wall-length/2+Math.min(s,withdraw)+R*Math.sin(turn)};
    };
    return {width,height,length,slotW,slotH,y,pose,clear:port.clearanceMm,wall};
  };
  const top=end(a,1),bottom=end(b,-1);
  return {top,bottom,spacing,R,diameter:f.cableDiameterMm,slack:f.leadMm-sleeve.maxMm,
    sleeveRadius:sleeve.apertureMm[0]/2,sleeveLength:sleeve.apertureMm[1],
    sleeveTop:spacing/2-Math.max(top.slotH/2+14,R+top.length/2)-6};
}
