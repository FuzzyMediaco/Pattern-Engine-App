import { z } from 'zod';
import { checkBrief, checkRevisionPlausibility, buildCloudSpec, restoreUnrequestedBodyDimensions } from '../src/ai/compile';
import { explicitBriefChecks, preservePreviousChecks } from '../src/ai/briefConstraints';
import { planResponseSchema, proposalSchema, type BriefChecks, type Context, type Proposal } from '../src/ai/protocol';

type PlanResult = z.infer<typeof planResponseSchema>;

const fieldSchema = z.enum(['reach', 'curl', 'root', 'tip', 'center', 'section-width', 'section-depth',
  'section-forward', 'section-across', 'height', 'width', 'depth', 'gap', 'corner', 'contrast', 'reinforce',
  'shoulderMm','curlAtTip','lengthMm','bustEaseMm','waistEaseMm','hipEaseMm','hemSweepMm','scalePercent',
  'chestEasePercent','waistEasePercent','hipsEasePercent','lengthBonusPercent','buttons']);
export const revisionPatchSchema = z.object({
  decision: z.enum(['edit', 'question', 'redesign']),
  operations: z.array(z.object({
    field: fieldSchema, index: z.number().int().min(-1).max(11),
    operation: z.enum(['set', 'multiply', 'add']), value: z.number().finite(),
  }).strict()).max(32),
  message: z.string().max(400),
}).strict();
export type RevisionPatch = z.infer<typeof revisionPatchSchema>;
type Operation = RevisionPatch['operations'][number];
type ModelPrompt = {system: string; text: string};

const editInstructions = [
  'Edit the active sewing design using the smallest operations that express this request. Millimeters throughout.',
  'A limb is identified by its attachment sector. Index -1 means all limbs. A section uses its zero-based station index.',
  'A body dimension, gap, rounded enclosure corner or boolean setting uses index -1. For contrast and reinforce use set with 0 or 1.',
  'Use multiply for relative changes: a curl multiplier preserves each arm’s handedness. Numerical additions to curl use signed degrees.',
  'Reach is centerline length in mm. Root and tip fullness are fractions. Section-width/depth and offsets are normalized station values.',
  'Keep unmentioned body dimensions, topology, placements, fabrics, openings and existing features. Do not invent a different brief.',
  'For a garment, edit shoulder-to-hem lengthMm, bustEaseMm, waistEaseMm, hipEaseMm, or hemSweepMm at index -1. Leave the wearer’s measurements alone.',
  'For a catalog blazer, use its percentage ease and length controls, or set button count. For a catalog shark use scalePercent. Never treat percentages as millimeters.',
  'For limbs, set shoulderMm to the desired measured skin width or set curlAtTip to 1 or 0. If a shoulder width is absent, it has no numeric baseline for relative edits.',
  'Use redesign only for an explicit request to add/remove a component, change the construction or create a different design.',
  'For unclear criticism, ask one concrete design question. Return no operations for a question or redesign.',
].join(' ');

function updateNumber(before: number, edit: Operation) {
  if (edit.operation === 'set') return edit.value;
  if (edit.operation === 'add') return before + edit.value;
  return before * edit.value;
}

function applyEdit(plan: Proposal, edit: Operation, changes: Map<string, [number,number]>) {
  const field = edit.field;
  const put = (name:string, current:number) => {
    if (changes.has(name)) throw Error('Each part measurement can change only once in a revision.');
    const after = updateNumber(current, edit);
    if (after !== current) changes.set(name,[current,after]);
    return after;
  };
  const shape = plan.shape;
  if (shape.kind === 'garment') {
    if (edit.index !== -1 || !['lengthMm','bustEaseMm','waistEaseMm','hipEaseMm','hemSweepMm'].includes(field))
      throw Error('Choose the garment length, hem sweep, or garment ease to edit.');
    const key = field as 'lengthMm'|'bustEaseMm'|'waistEaseMm'|'hipEaseMm'|'hemSweepMm';
    shape[key] = put(key,shape[key]);
    if (key === 'lengthMm') plan.dimensions.height = shape.lengthMm;
    return;
  }
  if (shape.kind === 'catalog') {
    const selection = shape.selection;
    if (edit.index !== -1) throw Error('Choose the whole foundation for this adjustment.');
    if (selection.foundation === 'hi' && field === 'scalePercent') {
      selection.scalePercent = put(field,selection.scalePercent); return;
    }
    if (selection.foundation === 'jaeger') {
      if (field === 'buttons') {
        const buttons = put(field,Number(selection.buttons));
        if (buttons !== 1 && buttons !== 2 && buttons !== 3) throw Error('Choose one, two, or three front buttons.');
        selection.buttons = String(buttons) as '1'|'2'|'3'; return;
      }
      if (field === 'chestEasePercent' || field === 'waistEasePercent' || field === 'hipsEasePercent' || field === 'lengthBonusPercent') {
        selection[field] = put(field,selection[field]); return;
      }
    }
    throw Error('Choose a measurement supported by this foundation.');
  }
  if (field === 'height' || field === 'width' || field === 'depth') {
    if (edit.index !== -1) throw Error('Choose the body for an overall dimension.');
    plan.dimensions[field] = put('body '+field+' (mm)', plan.dimensions[field]);
    return;
  }
  if (field === 'gap' && edit.index === -1) {
    shape.gap = put('turning opening (mm)',shape.gap);
    return;
  }
  if (field === 'contrast' || field === 'reinforce') {
    if (edit.index !== -1 || edit.operation !== 'set' || (edit.value !== 0 && edit.value !== 1))
      throw Error('Select on or off for this construction detail.');
    if (field === 'contrast' && shape.kind === 'surface') { shape.contrast = Boolean(put('contrast underside',Number(shape.contrast))); return; }
    if (field === 'reinforce' && shape.kind === 'enclosure') { shape.reinforce = Boolean(put('reinforcement',Number(shape.reinforce))); return; }
    throw Error('This construction does not have the selected feature.');
  }
  if (field === 'corner' && shape.kind === 'enclosure' && shape.silhouette === 'rounded' && edit.index === -1) {
    shape.corner = put('corner radius (mm)',shape.corner);
    return;
  }
  if (shape.kind !== 'surface') throw Error('Choose an existing enclosure measurement or request a new component.');
  if (field === 'reach' || field === 'curl' || field === 'root' || field === 'tip' || field === 'center' || field === 'shoulderMm' || field === 'curlAtTip') {
    const limbs = shape.limbs.filter(limb => edit.index === -1 || limb.sector === edit.index);
    if (!limbs.length) throw Error('Choose an attached limb visible on the current design.');
    for (const limb of limbs) {
      const name = 'sector '+limb.sector+' '+field;
      if (field === 'curlAtTip') {
        if (edit.operation !== 'set' || (edit.value !== 0 && edit.value !== 1)) throw Error('Select a curl profile for this limb.');
        limb.curlAtTip = Boolean(put(name,Number(limb.curlAtTip ?? false)));
      } else if (field === 'shoulderMm' && limb.shoulderMm === undefined) {
        if (edit.operation !== 'set') throw Error('Choose a width in millimeters for the limb shoulder.');
        limb.shoulderMm = put(name,0);
      } else {
        limb[field] = put(name,limb[field]!);
      }
    }
    return;
  }
  const coordinates = {'section-width':1,'section-depth':2,'section-across':3,'section-forward':4} as const;
  const section = shape.stations[edit.index];
  if (!(field in coordinates) || !section) throw Error('Choose an existing body section.');
  const column = coordinates[field as keyof typeof coordinates];
  section[column] = put('section '+edit.index+' '+field,section[column]);
}

export async function planRevision(context: Context, infer: (prompt:ModelPrompt)=>Promise<RevisionPatch>):
  Promise<{result:PlanResult;checks:BriefChecks}|undefined> {
  const prior = context.prior;
  if (!prior) return;
  const patch = revisionPatchSchema.parse(await infer({system:editInstructions,text:JSON.stringify({
    request:context.request,design:prior.proposal,locks:context.locks,observations:prior.grounding,history:context.history,
  })}));
  const checks = preservePreviousChecks(context.request,prior,explicitBriefChecks(context.request,{}));
  const question = (message: string) => ({checks,result:{
    kind:'question' as const, message, choices:[], grounding:prior.grounding,
  }});
  if (patch.decision === 'redesign' && !patch.operations.length) return;
  if (patch.decision !== 'edit' || !patch.operations.length) return question(patch.message || 'Which part should change, and how?');
  const proposal = structuredClone(prior.proposal);
  const changes = new Map<string,[number,number]>();
  try {
    for (const edit of patch.operations) applyEdit(proposal,edit,changes);
    if (!changes.size) return question('Those adjustments leave the pattern unchanged. Which part or measurement should differ?');
    if ((proposal.shape.kind==='surface' || proposal.shape.kind==='enclosure') &&
        restoreUnrequestedBodyDimensions(proposal,prior.proposal,context.request,context.units).length)
      throw Error('The edit also changed a body dimension outside your request.');
    const parsed = proposalSchema.safeParse(proposal);
    if (!parsed.success) throw Error('The requested edit exceeds the drafting range at '+parsed.error.issues[0].path.join('.')+'.');
    checkRevisionPlausibility(proposal,prior.proposal,context.request);
    checkBrief(proposal,checks);
    const locks = {...prior.locks,...context.locks};
    buildCloudSpec({...prior,locks,proposal},context.units,'prompt');
    const labels = [...changes.entries()];
    const summary = labels.slice(0,5).map(([name,[before,after]])=>name+': '+Number(before.toFixed(2))+' → '+Number(after.toFixed(2))+'.');
    if (labels.length>5) summary.push((labels.length-5)+' additional component measurements changed.');
    return {checks,result:{kind:'plan',proposal,changes:summary,grounding:prior.grounding}};
  } catch(error) {
    return question((error instanceof Error ? error.message : 'That edit could not be drafted.')+' What would you like to adjust?');
  }
}
