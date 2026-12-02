/** Deterministic reference-block calibration fixtures. Never provider receipts. */
import { writeFileSync } from 'node:fs';
import { buildCloudSpec } from '../src/ai/compile';
import type { SavedDesign } from '../src/ai/protocol';

const samples = [
  {id:'BOMBER-JACKET',name:'Panelled bomber jacket',style:'bomber',color:'#445a56',material:'cotton',lengthMm:600,bustEaseMm:160,waistEaseMm:180,hipEaseMm:80,hemSweepMm:1020},
  {id:'FITTED-WEDDING-DRESS',name:'Fitted flared wedding slip',style:'bridal-slip',color:'#eadfca',material:'cotton',lengthMm:1390,bustEaseMm:50,waistEaseMm:30,hipEaseMm:55,hemSweepMm:1850},
] as const;
const output=samples.map(({id,name,style,color,material,lengthMm,bustEaseMm,waistEaseMm,hipEaseMm,hemSweepMm})=>{
  const saved:SavedDesign={version:1,locks:{},grounding:{observations:[],uncertainties:['Reference block A. Make a fitting toile before cutting final fabric.']},
    proposal:{version:1,name,color,material,dimensions:{height:lengthMm,width:410,depth:240},
      shape:{kind:'garment',style,block:'A',lengthMm,bustEaseMm,waistEaseMm,hipEaseMm,hemSweepMm}}};
  return {id,spec:buildCloudSpec(saved,'mm','prompt')};
});
writeFileSync(process.argv[2]??'/tmp/pe-garment-samples.json',JSON.stringify(output));
