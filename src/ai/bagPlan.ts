import {z} from 'zod';
import type {SavedDesign} from './protocol';
import type {ConfirmedDraftSpec, SourceType, UnitSystem} from '../types/pattern';
import {formatLength} from '../local/intakeDimensions';

export const bagPlanSchema=z.object({
  kind:z.literal('bag'),
  style:z.enum(['tote','backpack','pouch']),
  closure:z.enum(['zipper','drawstring','open']),
  lining:z.boolean(),
  pocket:z.boolean(),
  wristLoop:z.boolean().optional(),
  strapLengthMm:z.number().min(65).max(1450).optional(),
  strapWidthMm:z.number().min(8).max(75).optional(),
}).strict();

export function bagCloudSpec(design:SavedDesign,unitSystem:UnitSystem,sourceType:SourceType,prior?:ConfirmedDraftSpec):ConfirmedDraftSpec {
  const plan=design.proposal,shape=bagPlanSchema.parse(plan.shape);
  const {width,height,depth}=plan.dimensions;
  if(width<90 || height<65 || depth>.8*Math.min(width,height))
    throw Error('The boxed bag needs room for its lower corners and opening. Choose greater width or height, or a shallower bag.');
  if(shape.style==='pouch' && shape.closure==='open' || shape.style==='backpack' && shape.closure==='open')
    throw Error('Choose a zipper or drawstring so this pouch or backpack can close.');
  if(shape.style!=='pouch' && shape.wristLoop)throw Error('A wrist loop belongs on the pouch. This design uses carry handles or shoulder straps.');
  if(shape.lining && width<100)throw Error('A lined pouch needs a wide enough base opening to turn.');
  if(!['canvas','denim','twill','cotton','linen'].includes(plan.material))
    throw Error('Choose a stable woven canvas, twill, denim or cotton for this bag.');
  const old=prior?.constructionId===shape.style ? prior : undefined;
  return {constructionId:shape.style,cloudDesign:design,objectName:plan.name,category:'Bags',
    subSilhouette:shape.style==='tote'?'Boxed carry tote':shape.style==='backpack'?'Soft boxed daypack':'Boxed accessory pouch',
    sourceType,unitSystem,scaleMm:plan.dimensions,baseSize:'Custom',seamAllowanceMm:old?.seamAllowanceMm??10,
    primaryColor:plan.color,fabricType:plan.material,gradingStyle:'single-size',proficiencyLevel:old?.proficiencyLevel??4,
    closures:shape.closure==='open'?[]:[shape.closure],
    features:[...(shape.lining?['lining']:[]),...(shape.pocket?['pocket']:[]),...(shape.wristLoop?['straps']:[])],
    options:{fabricWidthMm:old?.options?.fabricWidthMm??1400,
      ...(shape.strapLengthMm!==undefined && {strapLengthMm:shape.strapLengthMm}),
      ...(shape.strapWidthMm!==undefined && {strapWidthMm:shape.strapWidthMm})},
    targetDimensionsSummary:formatLength(width,unitSystem)+' wide × '+formatLength(height,unitSystem)+' high × '+formatLength(depth,unitSystem)+' deep',
    additionalNotes:'Check access and capacity with a sample. The box dimensions refer to the sewing lines before fabric thickness.',
  };
}
