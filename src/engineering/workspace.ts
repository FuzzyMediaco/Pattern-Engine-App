import type {Concept} from '../atelier/contract';
import type {ConfirmedDraftSpec,SourceType,UnitSystem} from '../types/pattern';
import {compileProgram} from './program';

// Model programs are sewing instructions in a bounded expression language.
// Machine code, JavaScript, files, packages, credentials and network access
// are never inputs to the interpreter. Only the declared variables exist.
export function programSpec(c:Concept,units:UnitSystem,source:SourceType,allowance=8):ConfirmedDraftSpec{
  if(c.tool.method!=='program')throw Error('Choose a panel construction.');
  const {width,height,depth}=c;
  const design=compileProgram(c.tool,{width,height,depth},allowance);
  return {
    constructionId:'components',componentDesign:design,objectName:c.title,category:design.fill?'Plush':'Custom',
    subSilhouette:'Custom sewn assembly',primaryColor:c.color,unitSystem:units,sourceType:source,baseSize:'Custom',
    scaleMm:{width,height,depth},seamAllowanceMm:allowance,fabricType:c.material,
    targetDimensionsSummary:'Design dimensions '+[width,height,depth].join(' × ')+' mm. Check the stitch lines for actual panel sizes.',
    closures:design.joins.some(j=>j.zipperMm)?['Zipper']:[],gradingStyle:'single-size',proficiencyLevel:4,
    options:{atelierKind:'program'},additionalNotes:'Check the scale and marked openings on a sample. Fabric thickness, ease and filling affect the final shape.',
  };
}
