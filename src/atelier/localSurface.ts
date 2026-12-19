import type {Proposal, SavedDesign} from '../ai/protocol';
import type {ConfirmedDraftSpec, UnitSystem} from '../types/pattern';
import {readLocks} from '../ai/client';
import {buildCloudSpec} from '../ai/compile';
import {dimensionsInText, lengthMm, namedLength, projectLength} from '../local/intakeDimensions';

type Shell = Extract<Proposal['shape'],{kind:'surface'}>;
type Limb = Shell['limbs'][number];
const clamp = (value:number,min:number,max:number)=>Math.max(min, Math.min(max,value));
const round = (n:number)=>Math.round(n*1000)/1000;
const limbLength='(?:arm|tentacle|leg|flipper)s? (?:centerline )?(?:length|reach)';
const dimensionForLimb=/\b(?:arms?|tentacles?|flippers?|legs?)\s+(?:length|reach)\s*[:=]?\s*[\d.]+\s*(?:mm|cm|inches|in|")?/ig;

/** Two different attachment layouts on the same measured cross-section and
 * curved-limb tools as cloud designs. All lengths are at the stitch line. */
export function localSurface(layout:'radial'|'paired', text:string, color:string, units:UnitSystem, prior:ConfirmedDraftSpec|undefined, variation:number) {
  const paired=layout==='paired';
  const previous=prior?.cloudDesign;
  const base=previous?.proposal;
  const shape=base?.shape.kind==='surface'?base.shape:undefined;
  const explicit=/\b(\d+(?:\.\d+)?)[ -]*(mm|cm|inches|inch|in|")\s+(?:long )?(?:arms?|tentacles?|flippers?|legs?)\b/i.exec(text);
  const filtered=text.replace(dimensionForLimb,'').replace(explicit?.[0]??'','');
  const measured=dimensionsInText(filtered.replace(/\b(?:head|body|shell) (?=width|height|depth)/gi,''),units);
  const scalar=Object.keys(measured).length||/\b(?:seam|allowance|arm|reach|tentacle|flipper|leg|head|body|crown)\b/i.test(filtered)
    ? null : projectLength(filtered);
  const height=readLocks(filtered).height ?? measured.height ?? (scalar?lengthMm(scalar[1],scalar[2],units):undefined);
  const locks={...previous?.locks,...measured,...(height!==undefined&&{height})};
  const h=height??base?.dimensions.height??(paired?100:304.8);
  if (!Number.isFinite(h) || h<(paired?78:190) || h>(paired?550:680))
    throw Error(paired?'For the flippers and turning seam use a shell height between 78 and 550 mm.':'Choose a body height from 190 to 680 mm. A smaller plush works best as a traced two-sided shape.');
  const angle=variation*2.39996323;
  const slim=/\b(?:realistic|actual octopus|naturalistic|slimmer|more natural|elongated|narrower|less round)\b/i.test(text);
  const rounder=!slim&&/\b(?:rounder|round|cartoon|broader|wider|chunky|chubby|plumper)\b/i.test(text);
  const widthFactor=slim?1.02:rounder?1.36:variation?1.23+.19*Math.cos(angle+.47):1.2;
  const revise=variation || slim || rounder || !!height;
  const width=locks.width??(!revise && base ? base.dimensions.width : round(h*(paired?widthFactor*1.76:widthFactor)));
  const depth=locks.depth??(!revise && base ? base.dimensions.depth : round(width*(paired?.94:.965)));
  const sides=paired?6:10;
  const armCount=/\b(\d+|four|five|six|seven|eight|nine|ten)\s+(?:arms?|tentacles?)/i.exec(text)?.[1].toLowerCase();
  if(armCount && armCount!=='8'&&armCount!=='eight')
    throw Error('This local arm layout uses eight openings. For a different attachment count, use the AI designer.');
  const raised=paired || (variation ? variation%2===0 : shape?.limbs[0].curlPlane!=='flat');
  const original=shape?.limbs.find(l=>!paired || l.name.includes('flipper'));
  const long=/\b(?:long|longer|lengthen|extend)\b/i.test(text);
  const short=/\b(?:shorter|short|shorten|stubby)\b/i.test(text);
  const thick=/\b(?:thick|thicker|chunky|chunkier|plump|fuller|fatter)\b/i.test(text);
  const thin=/\b(?:thinner|slim|thin|narrower)\s+(?:flippers?|arms?|legs?|tentacles?)\b/i.test(text);
  const curled=/\b(?:curl|curly|curls|curled|curlier|curling|curvier)\b/i.test(text);
  const straight=/\b(?:straight|straighter|uncurl)\b/i.test(text);
  const hasScale=!!height||!!measured.width||!!measured.depth;
  const defaults=!!variation||!shape||hasScale;
  const amount=explicit?lengthMm(explicit[1],explicit[2],units):namedLength(text,limbLength,units);
  const neutral=paired?.60:raised?.98:1.06;
  const reach=amount??Math.max(paired?50:48,round((!defaults && original?original.reach:h*neutral*(1+.13*Math.sin(angle)))*(long||/realistic|actual octopus/i.test(text)?1.25:short?.82:1)));
  if(reach<30||reach>800)throw Error('These limbs need a centreline length between 30 and 800 mm.');
  const root=clamp((!defaults&&original?original.root:.94+.06*Math.sin(angle))+(thick?.17:thin?-.25:0),.3,1);
  const bend=straight?5:curled?155:slim?79:!defaults&&original?Math.abs(original.curl):variation?round(109+42*Math.sin(angle)):145;
  const limbs:Limb[]=[];
  const add=(sector:number,name:string,distance:number,curve:number,mouth:number,taper:number,upright:boolean)=>{
    limbs.push({name,sector,center:.5,root:mouth,reach:round(distance),tip:taper,curl:round(curve),
      curlPlane:upright?'upright':'flat',curlAtTip:false});
  };
  if (paired) {
    add(1,'Rounded head',h*.78,24,.94,.85,true);
    for(const [sector,label,side] of [[0,'Front left',-1],[2,'Front right',1],[5,'Rear left',-1],[3,'Rear right',1]] as const)
      add(sector,label+' flipper',reach*(sector>2?.84:1),side*(curled?33:straight?3:12+7*Math.sin(angle)),root,.63,false);
    add(4,'Tail',h*.42,0,.3,.19,false);
  } else {
    // Reserve the central face and rear for the turning seam and a clear
    // embroidered smile. Mirror reach across the body rather than the whole pattern.
    for(const sector of [0,1,3,4,5,6,8,9]){
      const ratio=amount!==undefined ? 1 : [0,4,5,9].includes(sector)?1:.93;
      const curl=raised?Math.min(bend,155):Math.min(bend,105);
      const tip=thin?.32:thick?.83:!defaults&&original?original.tip:raised?.75:.56;
      add(sector,'Arm '+(limbs.length+1),reach*ratio,curl*(sector%2?.94:1),root,tip,raised);
      const limb=limbs.at(-1)!;
      if(raised) {
        limb.straightLeadFraction=.32;
        // A widened shoulder gives the stuffed arm volume. Keep its inner
        // edge outside the bend radius with room for the seam allowance.
        const radius=limb.reach*(1-limb.straightLeadFraction)/Math.max(.01,limb.curl*Math.PI/180);
        const fullness=thin?.24:thick?.42:slim?.30:!defaults&&original?.shoulderMm?original.shoulderMm/h:.355;
        const shoulder=Math.min(190,h*fullness,Math.min(width,depth)*.34,(radius-10)*2);
        if(shoulder>=16) limb.shoulderMm=round(shoulder);
      } else limb.curlAtTip=true;
    }
  }
  const taper=slim?.57:rounder?.38:.46+.11*Math.sin(angle);
  const crossSections=paired?[[0,1],[.27,.99],[.55,.9],[.8,.69],[1,.32]]:
    [[0,.91],[.14,.965],[.31,1],[.49,1],[.68,.944],[.84,.768],[.92,taper+.11],[1,.23]];
  const stations:Shell['stations']=!revise&&shape?shape.stations:crossSections.map(([level,w])=>[level,w,w,0,0]);
  const contrast=/\b(?:without|no|remove)\s+(?:a |the )?contrast/i.test(text)?false:/\bcontrast/i.test(text)?true:shape?.contrast??true;
  const keepFace=shape&&!shape.embroidery&&!/\b(?:face|eyes|embroidery)\b/i.test(text);
  const face:Shell['embroidery']=paired||keepFace||/\b(?:no|without)\s+(?:a |the )?(?:face|eyes|embroidery)/i.test(text)?undefined:[
    ...[-1,1].map((side)=>({name:(side<0?'Left':'Right')+' eye',style:'circle' as const,sector:2,triangle:6,
      frontPosition:{lateral:side*.47,height:.54},size:.55,widthMm:round(h*.055)})),
    {name:'Smile',style:'arc',sector:2,triangle:5,frontPosition:{lateral:0,height:.44},size:.6,widthMm:round(h*.125)},
  ];
  const preserveLimbs=!defaults&&shape&&!slim&&!long&&!short&&!curled&&!straight&&!thick&&!thin&&amount===undefined;
  const design:SavedDesign={version:1,
    proposal:{version:1,name:paired?'Baby turtle plush':'Octopus plush',material:/\bfleece\b/i.test(text)?'fleece':
      /\bminky\b/i.test(text)?'minky':base?.material??'minky',
      color,dimensions:{height:h,width,depth},shape:{kind:'surface',sides,stations,limbs:preserveLimbs?shape.limbs:limbs,contrast,
        ...(contrast&&{undersideColor:paired?'#F5DCA5':'#FFE2C4'}),gap:clamp(round(h*.32),55,152),embroidery:face}},
    grounding:{observations:[],uncertainties:['Shell measurements exclude the projection of limbs. Stuffing alters the final dimensions.']},locks,
  };
  return buildCloudSpec(design,units,'prompt',prior);
}
