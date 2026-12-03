import {z} from 'zod';
import type {Proposal, SavedDesign} from '../src/ai/protocol';

const axes=['height','width','depth'] as const;
const limbFields=['reach','root','tip','curl','curlAtTip','curlPlane','shoulderMm','center','straightLeadFraction'] as const;
const shellFields=['stations','embroidery','contrast','undersideColor','gap'] as const;
const coverFields=['contour','silhouette','corner','reinforce','pocket','base','gap'] as const;
const garmentFields=['lengthMm','bustEaseMm','waistEaseMm','hipEaseMm','hemSweepMm','collarHeightMm','necklineDropMm'] as const;
const foundationFields=['scalePercent','buttons','chestEasePercent','waistEasePercent','hipsEasePercent','lengthBonusPercent'] as const;
const cadFields=['cadOutline','cadSize','cadPlacement'] as const;
export const correctionTargetSchema=z.object({
  findingIndex:z.number().int().min(0).max(5),
  field:z.enum([...axes,...limbFields,...shellFields,...coverFields,...garmentFields,...foundationFields,...cadFields,'limbCount','color']),
  sector:z.number().int().min(-1).max(11).optional(),
  partId:z.string().regex(/^[a-zA-Z][a-zA-Z0-9-]{0,23}$/).optional(),
}).strict();
type Target=z.infer<typeof correctionTargetSchema>;
function includes<K extends string>(choices:readonly K[],field:string):field is K {return choices.some(v=>v===field);}

function copy<T extends object,K extends keyof T>(destination:T,source:T,key:K) {
  if (Object.hasOwn(source,key) && source[key]!==undefined) destination[key]=structuredClone(source[key]);
}

/** Apply only the measurements authorized by the reviewer to the exact design
 * seen in its images. Each target names a real finding. All user locks, fabric,
 * foundation/size block, unchanged limbs and attachment IDs remain intact. */
export function correctedProposal(rendered:Proposal, candidate:Proposal, targets:Target[], findings:string[], locks:SavedDesign['locks']) {
  const plan=structuredClone(rendered);
  const dst=plan.shape,src=candidate.shape;
  if(dst.kind!==src.kind) return;
  for(const {field,sector,findingIndex,partId} of targets) {
    if(!findings[findingIndex]) continue;
    if(includes(axes,field)) {
      if(locks[field]===undefined) copy(plan.dimensions,candidate.dimensions,field);
    } else if(field==='color') {
      plan.color=candidate.color;
    } else if(dst.kind==='surface' && src.kind==='surface') {
      if(includes(limbFields,field)) {
        for(const arm of dst.limbs) {
          if(sector!==undefined && sector!==-1 && arm.sector!==sector) continue;
          const matching=src.limbs.find(item=>item.sector===arm.sector);
          if(!matching)continue;
          if(field==='straightLeadFraction' && matching[field]===undefined)delete arm[field];
          else copy(arm,matching,field);
        }
      } else if(field==='limbCount' && dst.limbs.length!==src.limbs.length) {
        dst.limbs=src.limbs.map(arm=>dst.limbs.find(old=>old.sector===arm.sector) ?? structuredClone(arm));
      } else if(includes(shellFields,field)) {
        copy(dst,src,field);
        if(field==='contrast' && !dst.contrast) delete dst.undersideColor;
      }
    } else if(dst.kind==='enclosure' && src.kind==='enclosure' && includes(coverFields,field)) {
      copy(dst,src,field);
    } else if(dst.kind==='garment' && src.kind==='garment' && dst.block===src.block && dst.style===src.style && includes(garmentFields,field)) {
      if(field==='lengthMm' && locks.height!==undefined)continue;
      copy(dst,src,field);
      if(field==='lengthMm')plan.dimensions.height=dst.lengthMm;
    } else if(dst.kind==='cad'&&src.kind==='cad'&&includes(cadFields,field)){
      const part=dst.parts.find(item=>item.id===partId),update=src.parts.find(item=>item.id===partId);
      if(!part||!update||part.method!==update.method||part.copyOf!==update.copyOf)continue;
      if(field==='cadOutline')copy(part,update,'path');
      if(field==='cadSize'){
        copy(part,update,'size');
        copy(part,update,'depth');
      }
      if(field==='cadPlacement'){
        copy(part,update,'at');
        copy(part,update,'angle');
        const placed=dst.onlays.find(item=>item.piece===partId);
        const amended=src.onlays.find(item=>item.piece===partId);
        if(placed&&amended?.host===placed.host)copy(placed,amended,'offset');
      }
    } else if(dst.kind==='catalog' && src.kind==='catalog' && includes(foundationFields,field)) {
      const a=dst.selection,b=src.selection;
      if(a.foundation==='hi' && b.foundation==='hi' && field==='scalePercent') copy(a,b,field);
      if(a.foundation==='jaeger' && b.foundation==='jaeger' && a.referenceBlock===b.referenceBlock && field!=='scalePercent')copy(a,b,field);
    }
  }
  if(JSON.stringify(rendered)!==JSON.stringify(plan))return plan;
}

/** Review findings are independent. Keep all applicable corrections when
 * possible, then try up to three individual findings if that combination has
 * a construction conflict. Never weaken the brief to make a draft pass. */
export function chooseReviewCorrection(rendered:Proposal,candidate:Proposal,targets:Target[],findings:string[],
  locks:SavedDesign['locks'],verify:(plan:Proposal,changes:Target[])=>void) {
  const groups=new Map<number,Target[]>();
  for(const target of targets) {
    if(!findings[target.findingIndex]) continue;
    const group=groups.get(target.findingIndex)??[];
    group.push(target);
    groups.set(target.findingIndex,group);
  }
  const subsets=groups.size>1 ? [targets,...[...groups.values()].slice(0,3)] : [targets];
  for(const subset of subsets) {
    const plan=correctedProposal(rendered,candidate,subset,findings,locks);
    if(!plan) continue;
    try {
      verify(plan,subset);
      return plan;
    } catch {
      // A proposal rejected by construction checks never reaches the editor.
    }
  }
}
