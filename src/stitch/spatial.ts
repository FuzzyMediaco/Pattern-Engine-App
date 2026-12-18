import type {UniversalPatternBundle} from '../types/pattern';
import {stitchSchema, type TrouserPlan} from './plan';
import {formatLength} from '../local/intakeDimensions';
import {carryLayout} from './carryLayout';
import {waistPlan} from './trouserWaist';

// A cutaway is a teaching view of a verified subassembly. Dimensions are
// supplied by the pattern's own layout functions, never inferred from pixels.
export type StudyKind = 'waist'|'window'|'route'|'bays';
export type StudyPart = {name:string; note:string; color:string};
export const ink = {forest:'#346c63', flax:'#e5bb8c', wine:'#953e5a', brass:'#dc9944', charcoal:'#453d4a', cream:'#f7eddd'};
export type Study = {
  kind:StudyKind; title:string; slider:string; start:string; end:string;
  parts:StudyPart[]; max:number; initial:number;
  describe:(setting:number)=>string; checks:string[];
};
const tag=(name:string,note:string,color:string):StudyPart=>({name,note,color});

export function pairedSetting(t:TrouserPlan, setting:number) {
  const w=waistPlan(t);
  const index=Math.max(0,Math.min(Math.round(setting),w.settings.length-1));
  const each=index*w.pitch;
  return {index,each,paired:each*2,nominal:w.settings[index],remaining:w.take-each};
}

export function studies(pattern:UniversalPatternBundle):Study[] {
  // Old imported files may omit fields now required by the solver.
  try { return available(pattern); } catch { return []; }
}

function available(pattern:UniversalPatternBundle):Study[] {
  const spec=pattern.draftSpec, plan=spec?.stitch;
  if (!spec || !plan || !pattern.validation.passed || !stitchSchema.safeParse(plan).success) return [];
  const has=(key:string)=>pattern.pieces.some(p=>p.pieceKey===key);
  const dim=(mm:number)=>formatLength(mm,pattern.unitSystem);
  const list:Study[]=[];
  if (plan.trousers && plan.trousers.adjuster!=='none' && has('waistBack')) {
    const t=plan.trousers, w=waistPlan(t), tabs=t.adjuster==='tabs', max=w.settings.length-1;
    if(max>0) list.push({
      kind:'waist', title:'Adjust waist', slider:'Paired setting', max, initial:0, start:'Snug',end:'Let out',
      parts:[
        tag(tabs?'Fabric tab':'Slotted elastic',tabs?'Button the same hole on the opposite tab. Let the rear pleats open equally.':'Use the same slot on each side. Keep the elastic flat all the way to the center back.',ink.forest),
        tag('Button','Shown on one side only. Lift the strip off the button before changing holes.',ink.brass),
        tag(tabs?'Back pleat':'Side opening',tabs?'The fabric stored in the fold provides extra room as you let out the tabs.':'Bring the elastic through the inside opening. Keep the free end under the soft shield.',ink.flax)
      ],
      describe:i=>{
        const s=pairedSetting(t,i);
        return (s.index+1)+' of '+(max+1)+' · +'+dim(s.paired)+' across both sides';
      },
      checks:[dim(w.pitch)+' between positions',dim(w.released)+' fully released',
        tabs?'One side shown. Check dressing clearance with both tabs open.':'Nominal travel only. Test the purchased elastic for stretch and recovery.']
    });
  }
  const window=plan.window;
  if(window && has('bomber-window-bag')) list.push({
    kind:'window',title:'Inside pocket',slider:'Layer separation',max:100,initial:0,start:'Together',end:'Separate',
    parts:[
      tag('Lining','The opening sits on the left as worn. Align the lining and pocket marks before stitching the entire box.',ink.forest),
      tag('Support','Reinforce the wrong side. The illustration shows the window already turned.',ink.flax),
      tag('Zipper','Center the coil. Keep the slider clear and the metal stops outside the needle path.',ink.brass),
      tag('Pocket bag','Peel back the lining when closing the pocket. Catch only the pocket bag.',ink.wine)
    ],
    describe:()=>dim(window.widthMm)+' × '+dim(window.heightMm)+' window',
    checks:[dim(window.zipMm)+' zipper',dim((window.zipMm-window.widthMm)/2)+' beyond each end','Stitch and check both sides before making any slit. Practice on scrap first.']
  });
  if(plan.route || plan.bays){
    const layout=carryLayout(spec);
    const b=layout.bays, r=layout.route;
    if (b && plan.bays && has('bay-shell')){
      const u=plan.bays;
      list.push({kind:'bays',title:'Bottle fit',slider:'Bottle lift',start:'Seated',end:'Lifted',max:100,initial:0,
        parts:[
          tag('Bottle','Size to the widest part including the cap. Check the space your hand will need at the rim.',ink.flax),
          tag('Sleeve','A section of the front wall is hidden so you can inspect the lining and the outside layer.',ink.forest),
          ...(u.insulationMm?[tag('Insulation','The thickness applies on both sides of the bottle. Allow for seam bulk and test a sample.',ink.brass)]:[]),
          ...(u.divider?[tag('Divider','Check the neighboring pocket with both bays loaded before fastening the divider.',ink.wine)]:[])
        ],
        describe:v=>dim(u.bottleDiameterMm)+' bottle · '+(v?dim(v*b.sleeveH/100)+' lifted':dim(b.bore)+' inside'),
        checks:[dim((b.bore-u.bottleDiameterMm)/2)+' room per side',dim(b.outer)+' outer diameter','Test by hand with the bag open. The view omits the closure and cannot predict heat retention.']});
    }
    if(r && plan.route && has('lead-backing')){
      const u=plan.route;
      list.push({kind:'route',title:'Cable path',slider:'Service access',start:'Secured',end:'Open',max:100,initial:50,
        parts:[
          tag('Lead','Disconnect the battery first. Free the lead from the channel, then pass the plug through the exit.',ink.brass),
          tag('Channel','Open the channel and check that the connector clears the finished slot without force.',ink.forest),
          tag('Battery','Check the carrier against your actual battery. Remove the cable and battery before washing.',ink.wine)
        ],
        describe:()=>dim(r.slotW)+' × '+dim(r.slotH)+' exit',
        checks:[dim(u.plugWidthMm)+' × '+dim(u.plugHeightMm)+' plug',dim(u.bendMm)+' bend radius','Lead shown lifted away from the lining. Leave the service loop outside the channel. Check the actual kit before charging.']});
    }
  }
  return list;
}
