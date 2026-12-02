/** Rebuild the three public entry-point controls used in the dual-provider gallery.
 * These controls are deterministic and never call a hosted model. */
import fs from 'node:fs';
import { buildIntakeSpec } from '../src/local/intake';
import { planGenerativeTurn } from '../src/local/generativeIntake';
import { buildCloudSpec } from '../src/ai/compile';
import type { SavedDesign, Proposal } from '../src/ai/protocol';

const prompt = 'A 12-inch tall stuffed octopus with eight tapered arms, a rounded head, and a contrasting underside.';
const seed = buildIntakeSpec('components', prompt, 'in', 4);
const octopus = planGenerativeTurn('octopus', prompt, seed, undefined, 'prompt', {
  count: 0, readable: false, compatible: false,
});
if (!octopus.spec || octopus.spec.scaleMm.height !== 304.8) throw Error('The octopus draft lost its finished height.');
// Exercise exactly the construction interface available to a remote planner.
function foundation(name:string, material:Proposal['material'], color:string, selection:
  Extract<Proposal['shape'],{kind:'catalog'}>['selection']) {
  const saved:SavedDesign = {
    version:1,locks:{},grounding:{observations:[],uncertainties:['Locally authored evaluation brief.']},
    proposal:{version:1,name,material,color,shape:{kind:'catalog',selection},dimensions:{height:550,width:400,depth:100}},
  };
  return buildCloudSpec(saved, 'mm', 'prompt');
}
fs.writeFileSync(process.argv[2], JSON.stringify([
  {id: 'OCTOPUS', spec: {...octopus.spec, primaryColor:'#bd8b69'}},
  {id: 'FOUR-COLOUR-SHARK', spec:foundation('Four-colour shark plush','fleece','#547890',{foundation:'hi',scalePercent:88})},
  {id: 'TAILORED-BLAZER', spec:foundation('Two-button tailored blazer','wool','#645572',{
    foundation:'jaeger',referenceBlock:'A',buttons:'2',chestEasePercent:10,waistEasePercent:14,hipsEasePercent:12,lengthBonusPercent:18})},
], null, 2));
