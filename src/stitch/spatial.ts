import {indexedTabs, type IndexedTab} from './tabStudy';
import type {UniversalPatternBundle} from '../types/pattern';
import {stitchSchema, type TrouserPlan} from './plan';
import {formatLength} from '../local/intakeDimensions';
import {carryLayout} from './carryLayout';
import {leadService} from './leadService';
import {waistPlan} from './trouserWaist';

// A cutaway is a teaching view of a verified subassembly. Dimensions are
// supplied by the pattern's own layout functions, never inferred from pixels.
export type StudyKind = 'indexed'|'waist'|'window'|'route'|'bays'|'extension';
export type StudyPart = {name:string; note:string; color:string};
export const ink = {forest:'#346c63', flax:'#e5bb8c', wine:'#953e5a', brass:'#dc9944', charcoal:'#453d4a', cream:'#f7eddd'};
export type Lift = {
  name:'Bottle'|'Refill'|'Divider'; slider:string; checks:string[];
  describe:(setting:number)=>string;
};
export type Study = {
  tab?:IndexedTab;
  lift?:(part?:number)=>Lift;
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
  if (!spec || !pattern.validation.passed || (plan&&!stitchSchema.safeParse(plan).success)) return [];
  const frame=spec.componentDesign?.insertFrame;
  const has=(key:string)=>pattern.pieces.some(p=>p.pieceKey===(frame?'at-'+key:key));
  const dim=(mm:number)=>formatLength(mm,pattern.unitSystem);
  const list:Study[]=[];
  for(const [i,tab] of indexedTabs(pattern).entries()){
    const paired=tab.tight!==undefined,max=tab.slots.length-1,fastener=tab.fastener==='button'?'Button':'Snap';
    list.push({kind:'indexed',tab,title:paired?'Adjust waistband':'Tab '+(i+1),slider:paired?'Matching stops':'Adjuster',max,
      initial:0,start:'Snug',end:'Released',parts:[
        tag('Tab','Secure the box end. Keep the free end clear of the fold.',ink.forest),
        tag('Release fold','Bring the two marks together to shorten this side. Open the fold to extend it.',ink.flax),
        tag(fastener,'Support the anchor on the wrong side. Check the hardware on scrap before fitting.',ink.brass)],
      describe:setting=>{
        const i=Math.round(setting),released=tab.slots[i]-tab.slots[0];
        return 'Stop '+(i+1)+' / '+(max+1)+' · '+(paired?dim(tab.tight!+2*released)+' waist':'+'+dim(released));
      },checks:[dim(tab.diameter)+' '+fastener.toLowerCase(),dim(tab.slots[max]-tab.slots[0])+' travel per tab',
      paired?'Unbutton before sliding. Fasten both sides at the same stop. Check seated comfort.':
        'Release the fastener before moving it. Keep the fold free between the two anchors.']});
  }
  const run=leadService(spec);
  if(run){
    const {top,bottom}=run;
    const port=(id:string,end:typeof top,color:string)=>tag('Plug '+id,
      dim(end.width)+' × '+dim(end.height)+' × '+dim(end.length)+' gauge. Draw straight through the '+dim(end.slotW)+' × '+dim(end.slotH)+' port before turning.',color);
    list.push({kind:'extension',title:'Both cable ports',slider:'Removal check',max:100,initial:0,start:'Fitted',end:'Released',
      parts:[port('A',top,ink.charcoal),port('B',bottom,ink.wine),
        tag('Sleeve','Peel open the whole fastener before moving either plug. Lift the loose cable clear of the channel.',ink.forest),
        tag('Lead',dim(run.diameter)+' diameter. Keep '+dim(run.slack)+' of slack outside. Disconnect both ends before removing.',ink.brass)],
      describe:v=>v<50?'Open sleeve · '+dim(run.spacing)+' apart':v<75?'A · '+dim(top.clear)+' minimum clearance':'B · '+dim(bottom.clear)+' minimum clearance',
      checks:[dim(run.R)+' bend radius',dim(run.sleeveLength)+' release length','Unplug first. The wire is hidden during each gauge sweep. Check the real lead before use.']});
  }
  if(!plan)return list;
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
  const customWindow=spec.componentDesign?.features?.findIndex(f=>f.kind==='window')??-1;
  if(window && (has('bomber-window-bag')||customWindow>=0&&pattern.pieces.some(p=>p.pieceKey==='at-'+(customWindow+1)+'-bag'))) list.push({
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
    if (b && plan.bays && (!b.bottle||has('bay-shell'))&&(!b.wipes||has('bay-wipes')&&has('bay-wipe-facing'))&&(!b.wipeGussetD||has('bay-wipe-gusset'))&&(!plan.bays.divider||has('bay-divider'))){
      const u=plan.bays;
      const parts=[
          ...(b.bottle?[
            tag('Bottle','Size to the widest part including the cap. Check the space your hand will need at the rim.',ink.flax),
            tag('Sleeve','A section of the front wall is hidden so you can inspect the lining and the outside layer.',ink.forest)]:[]),
          ...(b.foam?[tag('Insulation','The thickness applies on both sides of the bottle. Allow for seam bulk and test a sample.',ink.brass)]:[]),
          ...(u.divider?[tag('Divider','Align both wings in the same position. Peel the fasteners free before moving the divider.',ink.wine)]:[]),
          ...(b.wipeGussetD?[tag('Gusset',dim(b.wipeGussetD)+' finished depth. Match the two corner bars to the pocket base. Hem the short ends and leave the top open.',ink.wine)]:[]),
          ...(b.wipes?[tag('Refill',b.legacy?'Check the slim refill fits the top edge and the opening.':'Check the sealed '+dim(b.packW)+' × '+dim(b.packH)+' × '+dim(b.packD)+' pack against the dispensing window.',ink.cream)]:[])
      ];
      // Use the selected layer to control just its own loaded item. The
      // insulation and lining remain attached when the bottle comes out.
      const lift=(part=-1):Lift=>{
        const selected=parts[part]?.name;
        const name=selected==='Gusset'?'Refill':selected==='Refill'||selected==='Divider'?selected:
          b.bottle?'Bottle':b.wipes?'Refill':'Divider';
        const height=name==='Bottle'?b.sleeveH:name==='Refill'?b.wipeH:b.dividerH;
        const opening=name==='Bottle'?dim(u.bottleDiameterMm)+' bottle':name==='Refill'?dim(b.wipeW)+' mouth':dim(b.dividerD)+' partition';
        const fit=name==='Bottle'?dim(b.bore)+' inside':name==='Refill'?dim(b.wipeSlotW)+' slot':'Installed';
        return {name,slider:name+' lift',describe:v=>opening+' · '+(v?dim(v*height/100)+' lifted':fit),
          checks:name==='Bottle'?[dim((b.bore-u.bottleDiameterMm)/2)+' room per side',dim(b.outer)+' outer diameter','Test by hand with the bag open. The view omits the closure and cannot predict heat retention.']:
            name==='Refill'?[dim(b.wipeW)+(b.wipeGussetD?' × '+dim(b.wipeGussetD):'')+' opening',dim(b.wipeSlotW)+' × '+dim(b.wipeSlotH)+' slot','Refill from the top. Check the dispensing tab lines up before cutting the front.']:
            [dim(b.dividerH)+' height',dim(b.wingW)+' between settings','Check each station with the bag loaded. Remove the partition before cleaning.']};
      };
      list.push({kind:'bays',title:b.bottle?'Bottle fit':b.wipes?'Refill access':'Divider fit',
        start:'Seated',end:'Lifted',max:100,initial:0,parts,lift,...lift()});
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
