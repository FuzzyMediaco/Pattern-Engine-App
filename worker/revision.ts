import { z } from 'zod';
import {suggestUndersideColor} from '../src/local/contrastFabric';
import {measureFacePosition} from '../src/local/developable/facePlacement';
import {embroideryOnLoft} from '../src/local/developable/embroidery';
import { checkBrief, reconcilePlushSilhouette, checkRevisionPlausibility, reconcileEyePair, buildCloudSpec, restoreUnrequestedBodyDimensions } from '../src/ai/compile';
import { verifyPlanDraft } from './planDraft';
import { explicitBriefChecks, preservePreviousChecks } from '../src/ai/briefConstraints';
import { planResponseSchema, proposalSchema, type BriefChecks, type Context, type Proposal } from '../src/ai/protocol';

type PlanResult = z.infer<typeof planResponseSchema>;

const fieldSchema = z.enum(['reach', 'curl', 'root', 'tip', 'center', 'section-width', 'section-depth',
  'section-forward', 'section-across', 'pocketWidthMm','pocketHeightMm','pocketTopInsetMm','pocketCenterFraction', 'height', 'width', 'depth', 'gap', 'corner', 'contrast', 'reinforce',
  'embroideryWidthMm','embroideryFrontLateral','embroideryFrontHeight','shoulderMm','curlAtTip','straightLeadFraction','uprightCurl','lengthMm','bustEaseMm','waistEaseMm','hipEaseMm','hemSweepMm','scalePercent',
  'chestEasePercent','waistEasePercent','hipsEasePercent','lengthBonusPercent','buttons','necklineDropMm','collarHeightMm','cuffDepthMm','waistbandDepthMm','strapLengthMm','strapWidthMm','bagLining','bagPocket']);
export const revisionPatchSchema = z.object({
  decision: z.enum(['edit', 'question', 'redesign']),
  operations: z.array(z.object({
    field: fieldSchema, index: z.number().int().min(-1).max(11),
    operation: z.enum(['set', 'multiply', 'add']), value: z.number().finite(),
  }).strict()).max(32),
  message: z.string().max(400), undersideColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
}).strict();
export type RevisionPatch = z.infer<typeof revisionPatchSchema>;
type Operation = RevisionPatch['operations'][number];
type ModelPrompt = {system: string; text: string};

const editInstructions = [
  'Edit the active sewing design using the smallest operations that express this request. Millimeters throughout.',
  'For a read-only question about the existing design, choose question with a direct answer in message and no operations. Say what is established by the proposal and what requires inspection or fitting. Keep the draft unchanged.',
  'A limb is identified by its attachment sector. Index -1 means all limbs. A section uses its zero-based station index.',
  'A body dimension, gap, rounded enclosure corner or boolean setting uses index -1. For contrast and reinforce use set with 0 or 1.',
  'For a requested change of underside fabric colour, return the hex value in undersideColor at the patch level. Leave operations empty when the user asks only for colour. Leave undersideColor absent on ordinary shape revisions.',
  'Use multiply for relative changes: a curl multiplier preserves each arm’s handedness. Numerical additions to curl use signed degrees.',
  'Reach is the sewn centerline length (24–850 mm). Root fullness runs from 0 to 1, tip fullness from 0.15 to 0.85. Each section-width/depth is 0.05 to 1 relative to the widest body section at the locked outer dimensions. Section offsets are from -0.5 to 0.5. To round out the middle of a body near its maximum girth, reshape neighboring sections without changing its envelope.',
  'Keep unmentioned body dimensions, topology, placements, fabrics, openings and existing features. Do not invent a different brief.',
  'For an existing external patch pocket, use pocketWidthMm, pocketHeightMm, pocketTopInsetMm or pocketCenterFraction at index -1. Request redesign when the user adds or removes a pocket.',
  'For a garment, edit shoulder-to-hem lengthMm, bustEaseMm, waistEaseMm, hipEaseMm, or hemSweepMm at index -1. Leave the wearer’s measurements alone.',
  'For the bridal slip use necklineDropMm for the front drop below the straps. For the bomber, collarHeightMm, cuffDepthMm and waistbandDepthMm change actual rib pieces. Their defaults are 32, 58 and 63 mm. The bridal neckline default drop is 35 mm.',
  'For a boxed bag, set bagLining or bagPocket to 0 or 1, or edit the width, height, depth or specified strap dimensions. Use redesign for a change of closure.',
  'For a catalog blazer, use its percentage ease and length controls, or set button count. For a catalog shark use scalePercent. Never treat percentages as millimeters.',
  'For limbs, set shoulderMm to the desired measured skin width. For open, outward-reaching curls set straightLeadFraction (0 to 0.6) so the arm travels outward before bending, retaining its total reach and curl unless asked to change them. Before a curved section, around 0.2 to 0.35 is a useful start for a broad curl. Setting curlAtTip to 1 or 0 selects a blended or uniform bend across the whole limb and clears the straight segment. Set uprightCurl to 1 for a four-panel upturned curl or 0 for sideways two-panel bends. If a shoulder width is absent, it has no numeric baseline for relative edits.',
  'Use redesign only for an explicit request to add/remove a component, change the construction or create a different design.',
  'The prior visual review identifies discrepancies in the last assembled draft. Use those observations when the user asks you to fix a previous problem. Preserve details they did not ask to change.',
  'For eyes or other embroidered details use embroideryWidthMm. Index -1 selects both named eyes, other indices select one embroidery item. A relative change uses the real printed width. Select a size that clears the sewing edge. For positional edits use embroideryFrontHeight (fraction from base to crown) or embroideryFrontLateral (signed fraction of local half-width). Index -1 moves the pair with equal, opposite lateral values or a common height; use unsigned lateral half-spacing when editing the pair.',
  'For unclear criticism, ask one concrete design question. Return no operations for a question or redesign.',
].join(' ');

function updateNumber(before: number, edit: Operation) {
  if (edit.operation === 'set') return edit.value;
  if (edit.operation === 'add') return before + edit.value;
  return before * edit.value;
}

function applyEdit(plan: Proposal, edit: Operation, context: Context, changes: Map<string, [number,number]>) {
  const field = edit.field;
  const put = (name:string, current:number, after=updateNumber(current, edit)) => {
    if (changes.has(name)) throw Error('Each part measurement can change only once in a revision.');
    if (after !== current) changes.set(name,[current,after]);
    return after;
  };
  const shape = plan.shape;
  if (shape.kind === 'garment') {
    if (field==='cuffDepthMm'||field==='waistbandDepthMm'){
      if(edit.index!==-1 || shape.style!=='bomber')throw Error('This adjustment needs a ribbed bomber.');
      shape[field]=put(field,shape[field]??(field==='cuffDepthMm'?58:63));
      return;
    }
    if(field==='necklineDropMm'||field==='collarHeightMm'){
      const bridal=field==='necklineDropMm';
      if(edit.index!==-1 || (shape.style==='bridal-slip')!==bridal)throw Error('Choose a feature belonging to this garment.');
      shape[field]=put(field,shape[field]??(bridal?35:32));
      return;
    }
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
  const pocketFields = {pocketWidthMm:'widthMm',pocketHeightMm:'heightMm',pocketTopInsetMm:'topInsetMm',pocketCenterFraction:'centerFraction'} as const;
  if (Object.hasOwn(pocketFields,field)) {
    if (shape.kind!=='enclosure' || !shape.pocket || edit.index!==-1) throw Error('Select an enclosure with an existing external pocket.');
    const key=pocketFields[field as keyof typeof pocketFields];
    shape.pocket[key]=put(field,shape.pocket[key]);
    return;
  }
  if (field === 'height' || field === 'width' || field === 'depth') {
    if (edit.index !== -1) throw Error('Choose the body for an overall dimension.');
    plan.dimensions[field] = put('body '+field+' (mm)', plan.dimensions[field]);
    return;
  }
  if(shape.kind==='bag'){
    if (edit.index===-1 && (field==='bagLining'||field==='bagPocket') && edit.operation==='set' && [0,1].includes(edit.value)){
      const key=field==='bagLining'?'lining':'pocket';
      shape[key]=Boolean(put(field,Number(shape[key])));
      return;
    }
    if(edit.index===-1 && (field==='strapLengthMm'||field==='strapWidthMm')){
      if(shape[field]===undefined && edit.operation!=='set')throw Error('Set an explicit dimension for the strap.');
      shape[field]=put(field,shape[field]??edit.value);
      return;
    }
    throw Error('Choose a supported bag adjustment or plan a new construction.');
  }
  if (field === 'gap' && edit.index === -1 && (shape.kind==='surface'||shape.kind==='enclosure')) {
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
  if (field === 'embroideryWidthMm' || field === 'embroideryFrontLateral' || field === 'embroideryFrontHeight') {
    const marks=shape.embroidery??[];
    const matching=marks.filter((mark,index)=>edit.index===-1 ? /eye/i.test(mark.name) : edit.index===index);
    if (!matching.length) throw Error('Choose an existing embroidery mark to resize.');
    const prior=context.prior!;
    const design=buildCloudSpec(prior,context.units,'prompt').componentDesign;
    const loft=design?.lofts?.[0];
    if (!loft) throw Error('This mark needs a developed cloth surface.');
    for (const mark of matching) {
      const index=marks.indexOf(mark);
      const sewn=design?.embroidery?.find(detail=>detail.id==='detail-'+(index+1));
      const panel=design?.panels.find(panel=>panel.id===sewn?.panel);
      if (!sewn || panel?.form.kind!=='loft-sheet') throw Error('The printed detail has no shell attachment.');
      const placement={sector:panel.form.sector,triangle:sewn.triangle,anchor:sewn.anchor};
      const actual=measureFacePosition(loft,placement);
      const printed=sewn.widthMm ?? embroideryOnLoft(loft,placement.sector,sewn.triangle,sewn.size,sewn.style,sewn.anchor).widthMm;
      const name='mark '+index+' ('+mark.name+') ';
      if (field==='embroideryWidthMm') mark.widthMm=put(name+'width in mm',printed);
      else {
        const current=mark.frontPosition??{lateral:actual.lateral,height:actual.height};
        const pair=field==='embroideryFrontLateral' && edit.index===-1;
        const key=field==='embroideryFrontHeight'?'height':'lateral';
        const value=put(name+field,pair?Math.abs(current.lateral):current[key]);
        mark.widthMm??=printed;
        mark.frontPosition={...current,[key]:pair?Math.sign(current.lateral)*Math.abs(value):value};
      }
    }
    return;
  }
  if (field === 'reach' || field === 'curl' || field === 'root' || field === 'tip' || field === 'center' || field === 'shoulderMm' || field === 'curlAtTip' || field === 'straightLeadFraction' || field === 'uprightCurl') {
    const limbs = shape.limbs.filter(limb => edit.index === -1 || limb.sector === edit.index);
    if (!limbs.length) throw Error('Choose an attached limb visible on the current design.');
    for (const limb of limbs) {
      const name = 'sector '+limb.sector+' '+field;
      if (field === 'uprightCurl') {
        if(edit.operation!=='set' || ![0,1].includes(edit.value))throw Error('Choose a sideways or upright curl.');
        limb.curlPlane=put(name,Number(limb.curlPlane==='upright'))?'upright':'flat';
      } else if (field === 'curlAtTip') {
        if (edit.operation !== 'set' || (edit.value !== 0 && edit.value !== 1)) throw Error('Select a curl profile for this limb.');
        limb.curlAtTip = Boolean(put(name,Number(limb.straightLeadFraction===undefined && !!limb.curlAtTip)));
        if(limb.straightLeadFraction!==undefined) {
          put('sector '+limb.sector+' straight lead',limb.straightLeadFraction,0);
          delete limb.straightLeadFraction;
        }
      } else if (field === 'straightLeadFraction') {
        if(limb.straightLeadFraction===undefined && limb.curlAtTip)put('sector '+limb.sector+' progressive curl',1,0);
        const lead=put('sector '+limb.sector+' straight lead',limb.straightLeadFraction??0);
        delete limb.curlAtTip;
        if(lead===0)delete limb.straightLeadFraction;
        else limb.straightLeadFraction=lead;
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

/** Station widths and offsets are relative: the drafting equation divides
 * by the final span for each axis. Changing the coordinate gauge for the
 * whole axis therefore retains the proposed physical result exactly. */
function normalizeSectionCoordinates(plan:Proposal, prior:Proposal) {
  if(plan.shape.kind!=='surface'||prior.shape.kind!=='surface')return false;
  const previous=prior.shape.stations;
  let normalized=false;
  const stations=plan.shape.stations;
  for(const [dimension,offset] of [[1,3],[2,4]] as const){
    const max=Math.max(...stations.map(station=>station[dimension]));
    if(max<=1 || max>1.5)continue;
    for(const [i,station] of stations.entries()){
      for(const axis of [dimension,offset]){
        const value=station[axis]/max;
        const old=previous[i]?.[axis];
        station[axis]=old!==undefined && Math.abs(value-old)<1e-12 ? old : value;
      }
    }
    normalized=true;
  }
  return normalized;
}

function adjustmentDiagnostic(issue:z.core.$ZodIssue) {
  const [,group,index,field]=issue.path;
  if(group==='stations' && typeof index==='number' && typeof field==='number') {
    const names=['height fraction','width fraction','depth fraction','sideways offset','forward offset'];
    const range=field===0?'0 to 1':field<3?'0.05 to 1':'−0.5 to 0.5';
    return 'Body section '+(index+1)+' needs a '+names[field]+' between '+range+'.';
  }
  const labels:Record<string,string>={shoulderMm:'flat shoulder width',reach:'centerline length',root:'root fullness',
    tip:'tip fullness',center:'attachment position',curl:'curl angle',lengthMm:'garment length',
    necklineDropMm:'front neckline drop',collarHeightMm:'stand collar height',hemSweepMm:'hem sweep'};
  const key=String(issue.path.at(-1));
  const name=labels[key] ?? key.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase();
  const subject=group==='limbs' && typeof index==='number'?'Arm '+(index+1)+' '+name:'The '+name;
  const suffix=key.endsWith('Mm') || key==='reach'?' mm':key==='curl'?' degrees':'';
  if(issue.code==='too_big') return subject+' must be at most '+String(issue.maximum)+suffix+'.';
  if(issue.code==='too_small')return subject+' must be at least '+String(issue.minimum)+suffix+'.';
  return subject+' is outside the supported construction range.';
}
export async function planRevision(context: Context, infer: (prompt:ModelPrompt)=>Promise<RevisionPatch>):
  Promise<{result:PlanResult;checks:BriefChecks}|undefined> {
  const prior = context.prior;
  if (!prior) return;
  const checks = preservePreviousChecks(context.request,prior,explicitBriefChecks(context.request,{}));
  const patch = revisionPatchSchema.parse(await infer({system:editInstructions,text:JSON.stringify({
    request:context.request,design:prior.proposal,locks:context.locks,observations:prior.grounding,lastVisualReview:prior.review,history:context.history,
    constraints:checks,roundEndsLimit:checks.roundEnds?'The base and crown widths must be at most 80% of the widest body station.':undefined,
  })}));
  const question = (message: string) => ({checks,result:{
    kind:'question' as const, message, choices:[], grounding:prior.grounding,
  }});
  if (patch.decision === 'redesign' && !patch.operations.length) return;
  if (patch.decision !== 'edit' || (!patch.operations.length && !patch.undersideColor)) return question(patch.message || 'Which part should change, and how?');
  const proposal = structuredClone(prior.proposal);
  const changes = new Map<string,[number,number]>();
  let swatchChange='';
  try {
    for (const edit of patch.operations) applyEdit(proposal,edit,context,changes);
    if(patch.undersideColor){
      const shape=proposal.shape;
      if(shape.kind!=='surface')throw Error('This adjustment requires a filled surface with a separate underside.');
      const before=shape.undersideColor ?? suggestUndersideColor(proposal.color);
      if(!shape.contrast || before.toLowerCase()!==patch.undersideColor.toLowerCase()){
        shape.contrast=true;
        shape.undersideColor=patch.undersideColor;
        swatchChange='Changed the underside fabric swatch to '+patch.undersideColor+'.';
      }
    } else if(proposal.shape.kind==='surface' && !proposal.shape.contrast){
      delete proposal.shape.undersideColor;
    }
    if (!changes.size && !swatchChange) return question('Those adjustments leave the pattern unchanged. Which part or measurement should differ?');
    if ((proposal.shape.kind==='surface' || proposal.shape.kind==='enclosure') &&
        restoreUnrequestedBodyDimensions(proposal,prior.proposal,context.request,context.units).length)
      throw Error('The edit also changed a body dimension outside your request.');
    const normalized=normalizeSectionCoordinates(proposal,prior.proposal);
    if(normalized && JSON.stringify(proposal)===JSON.stringify(prior.proposal))
      return question('Those proportions produce the existing cutting outlines. Which part should change?');
    const parsed = proposalSchema.safeParse(proposal);
    if (!parsed.success) throw Error(adjustmentDiagnostic(parsed.error.issues[0]));
    const registration:string[]=[];
    const reshaped=patch.operations.some(edit=>edit.field.startsWith('section-'));
    if(reshaped && checks.roundEnds && proposal.shape.kind==='surface' &&
        !/\b(?:keep|preserve|retain|unchanged)\s+(?:the\s+)?(?:base|bottom|crown|cap)\b/i.test(context.request)) {
      const stations=proposal.shape.stations;
      const maximum=.8*Math.max(...stations.map(section=>section[1]));
      for(const [i,label] of [[0,'base'],[stations.length-1,'crown']] as const){
        const station=stations[i];
        // Only true the end by a modest amount. A wholesale change to the
        // attachment ring must go back to the designer for another proposal.
        if(station[1]>maximum && station[1]<=maximum*1.15){
          const priorWidth=station[1];
          station[1]=maximum;
          registration.push('Rounded the '+label+' width from '+Math.round(priorWidth*100)+'% to '+
            Math.round(maximum*100)+'% of the body sketch width.');
        }
      }
    }
    const committed={...prior.locks,...context.locks};
    // Preserve every previous body dimension on a limb-only edit. A new
    // explicit request for both breadth and a round body may change the shape.
    registration.push(...reconcilePlushSilhouette(proposal,checks,committed,context.request));
    checkRevisionPlausibility(proposal,prior.proposal,context.request);
    let faceFinding:string|undefined;
    try { checkBrief(proposal,checks,committed); }
    catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith('Place one visible eye on each side')) throw error;
      if (/\b(?:align|symmetric|symmetrical|matched|matching|evenly|symmetry)\b/i.test(context.request)) {
        faceFinding=reconcileEyePair(proposal,checks);
        checkBrief(proposal,checks,committed);
      } else {
        // An unrelated edit to an older asymmetric face should retain that
        // choice. Announce the inherited discrepancy rather than moving it.
        if (patch.operations.some(edit=>edit.field==='embroideryFrontLateral' || edit.field==='embroideryFrontHeight')) throw error;
        try {checkBrief(prior.proposal,{pairedEyes:true});}
        catch {faceFinding='The existing eye placement is asymmetric. Ask to align the pair to change its placement.';}
        if (!faceFinding) throw error;
        checkBrief(proposal,{...checks,pairedEyes:false},committed);
      }
    }
    const locks = {...prior.locks,...context.locks};
    verifyPlanDraft({...prior,locks,proposal},context.units);
    const labels = [...changes.entries()].filter(([label])=>!(normalized && label.startsWith('section ')));
    const summary = labels.slice(0,5).map(([name,[before,after]])=>name+': '+Number(before.toFixed(2))+' → '+Number(after.toFixed(2))+'.');
    if(swatchChange)summary.unshift(swatchChange);
    if(normalized)summary.unshift('Reshaped the body sections within the confirmed outer dimensions.');
    if (faceFinding) summary.unshift(faceFinding);
    if (labels.length>5 && summary.length<6) summary.push((labels.length-5)+' additional component measurements changed.');
    return {checks,result:{kind:'plan',proposal,makerMessage:patch.message || undefined,changes:[...registration,...summary].slice(0,6),grounding:prior.grounding}};
  } catch(error) {
    return {checks,result:{kind:'question',message:'I couldn’t apply that edit as requested. Your earlier design is still available.',
      choices:[],grounding:prior.grounding,diagnostics:[(error instanceof Error ? error.message : 'That edit could not be drafted.').slice(0,600)]}};

  }
}
