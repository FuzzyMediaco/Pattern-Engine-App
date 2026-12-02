/** Evaluate inference receipts saved by an approved benchmarking session.
 * This command drafts locally and never contacts the provider. */
import fs from 'node:fs';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { buildCloudSpec } from '../src/ai/compile';
import { designRequestSchema, planResponseSchema } from '../src/ai/protocol';
import { draftLocalPattern } from '../src/local/construction';
import { exportBlockers } from '../src/utils/exportReadiness';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Supply a benchmark receipt and an output path for accepted campaign fixtures.');
const raw: {records: {key:string; request?:string; locks?:unknown; response?:unknown; rejection?:string}[]} =
  JSON.parse(fs.readFileSync(input,'utf8'));
const accepted = [];
for (const item of raw.records) {
  if (!item.request || item.response === undefined) continue;
  const plan = planResponseSchema.safeParse(typeof item.response === 'string' ? JSON.parse(item.response) : item.response);
  const context = designRequestSchema.safeParse({stage:'plan', context:{
    request:item.request,locks:item.locks ?? {},units:'in',history:[],
  },photoConsent:false,photos:[]});
  if (!plan.success || plan.data.kind !== 'plan' || !context.success) {
    console.log(item.key, JSON.stringify({status:'no-plan', kind:plan.data?.kind}));
    continue;
  }
  try {
    const spec = buildCloudSpec({version:1,proposal:plan.data.proposal,locks:context.data.context.locks,
      grounding:plan.data.grounding},'in','prompt');
    const draft = draftLocalPattern(spec);
    const blockers = exportBlockers(draft);
    if (blockers.length) throw Error(blockers.join(' '));
    const graph = draft.constructionGraph!.sizes[0];
    accepted.push({id:item.key.replace(/([a-z])([A-Z])/g,'$1-$2').toUpperCase(),spec});
    console.log(item.key, JSON.stringify({status:'drafted',height:spec.scaleMm.height,pieces:draft.pieces.length,
      attachments:graph.joins.filter(j=>j.registerEnds).length,
      turningGapMm:graph.openings[0]?.minimumMm,maximumSeamDeltaMm:draft.validation.maxDeltaMm}));
  } catch (error) {
    console.log(item.key, JSON.stringify({status:'rejected',reason:error instanceof Error ? error.message : String(error)}));
  }
}
fs.writeFileSync(output,JSON.stringify(accepted,null,2)+'\n');
