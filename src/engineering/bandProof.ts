import {GraphBuilder} from '../local/graphBuilder';
import {strip} from '../stitch/trouserBlock';
import {instructionAtLevel} from '../local/skillGuide';
import {canonicalJson} from '../stitch/issue';
import type {UniversalPatternBundle} from '../types/pattern';
import {pairedBand,readAdjustment} from './bandAttachment';

const same=(a:unknown,b:unknown)=>canonicalJson(a)===canonicalJson(b);

// Re-derive hardware, copy-specific rails, hole pitch and order independently
// of the saved marks. Never issue tab artwork without the two measured stops.
export function bandProof(pattern:UniversalPatternBundle):string[]{
  const spec=pattern.draftSpec;
  const rail=pattern.pieces.filter(p=>/^rail-\d+-(?:tab|anchors)$/.test(p.pieceKey));
  if(spec?.constructionId!=='measured-skirt')return !rail.length||spec?.componentDesign?[]:['Restore the original tab settings.'];
  const o=spec.options!,plan=readAdjustment(o);
  if(!plan)return rail.length?['Restore the original tab settings.']:[];
  const graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  const base=Number(spec.measurements?.waist)+Number(o.waistEaseMm);
  const length=base+plan.travel;
  const band=pattern.pieces.find(p=>p.pieceKey==='band');
  const h=Number(o.bandDepthMm)*2;
  if(!graph||!band||band.widthMm!==length||band.heightMm!==h||band.cutQty!==1||
      !graph.measures.some(m=>m.label==='Finished waist'&&Math.abs(m.targetMm-base)<.01))
    return ['Restore the measured band and its tightened circumference.'];
  const host=strip(pattern.baseSize,'band',band.name,length,h,1,'');
  const {parts,work}=pairedBand(host,pattern.baseSize,spec.seamAllowanceMm,plan);
  if(parts.length!==rail.length||parts.some(({piece:p})=>!rail.some(q=>q.pieceKey===p.pieceKey&&p.widthMm===q.widthMm&&p.heightMm===q.heightMm&&
    p.cutQty===q.cutQty&&p.fabricZone===q.fabricZone&&same(p.verticesMm,q.verticesMm))))
    return ['Restore both tabs and their anchor supports.'];
  const steps=pattern.techPack.assemblySteps;
  const checked=new GraphBuilder([host.piece,...parts.map(p=>p.piece)],steps,spec,pattern.baseSize);
  work.declare(checked);
  for(const field of ['measures','joins','finishes','openings'] as const){
    const retained=new Set(graph[field].map(v=>canonicalJson(v)));
    if(checked.data[field].some(v=>!retained.has(canonicalJson(v))))
      return ['Rebuild adjustment marks and anchors at the selected spacing.'];
  }
  if(!same(work.hardware,pattern.techPack.notions.filter(n=>n.item==='Button')))
    return ['Restore the matching hardware for both side tabs.'];
  let previous=-1;
  for(const s of [...work.before,...work.after]){
    const i=steps.findIndex(t=>t.title===s.title);
    if(i<=previous||steps[i].sourceInstruction!==s.text||steps[i].instruction!==instructionAtLevel(s.text,s.title,pattern.proficiencyLevel))
      return ['Restore the side tab instructions in sewing order.'];
    previous=i;
  }
  return [];
}
