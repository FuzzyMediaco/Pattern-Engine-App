import {z} from 'zod';
import type {UniversalPatternBundle} from '../types/pattern';

const label=z.string().trim().min(1).max(150);
const endpoint=z.object({piece:label,copy:z.number().int().min(1).max(256)}).strict();
export const stepContextSchema=z.object({
  title:label, stepNumber:z.number().int().min(1).max(1000), step:label,
  instruction:z.string().min(1).max(4000), skill:z.number().int().min(1).max(10),
  seamAllowanceMm:z.number().min(0).max(80),
  pieces:z.array(z.object({id:label,name:label,cuts:z.number().int().positive().max(256)}).strict()).max(32),
  seams:z.array(z.object({id:label,a:endpoint,b:endpoint,orientation:z.enum(['same','opposite']),
    mechanics:z.enum(['match','ease','stretch','gather']), insertion:z.string().max(600).optional()}).strict()).max(32),
}).strict();
export type StepContext=z.infer<typeof stepContextSchema>;
export const stepAnswerSchema=z.object({
  answer:z.string().trim().min(1).max(1500), seamIds:z.array(label).max(8), pieceIds:z.array(label).max(8),
}).strict();
export function stepContext(pattern:UniversalPatternBundle,index:number,selectedSeamId?:string):StepContext {
  const step=pattern.techPack.assemblySteps[index];
  if (!step) throw Error('Select a sewing step from this project.');
  const graph=pattern.constructionGraph?.sizes.find(s=>s.size===pattern.baseSize);
  const available=(graph?.joins??[]).filter(j=>j.step===step.title || step.joinIds?.includes(j.id));
  if (selectedSeamId && !available.some(j=>j.id===selectedSeamId)) throw Error('The selected seam does not belong to this sewing step.');
  const seams=(selectedSeamId ? available.filter(j=>j.id===selectedSeamId):available).slice(0,32).map(j=>({
    id:j.id, a:{piece:j.a.piece,copy:j.a.copy+1}, b:{piece:j.b.piece,copy:j.b.copy+1},
    orientation:j.orientation,mechanics:j.mechanics??'match',insertion:j.insertion,
  }));
  const keys=new Set([...(selectedSeamId?[]:step.pieceKeysUsed??[]),...seams.flatMap(j=>[j.a.piece,j.b.piece])]);
  const pieces=pattern.pieces.filter(p=>keys.has(p.pieceKey) || (!selectedSeamId && step.piecesUsed.includes(p.name))).slice(0,32)
    .map(p=>({id:p.pieceKey,name:p.name,cuts:p.cutQty}));
  return stepContextSchema.parse({title:pattern.title.slice(0,150),stepNumber:step.stepNumber,step:step.title,
    instruction:step.instruction,skill:pattern.proficiencyLevel,seamAllowanceMm:pattern.seamAllowanceMm,seams,pieces});
}
export function checkStepAnswer(answer:z.infer<typeof stepAnswerSchema>,context:StepContext) {
  const seams=new Set(context.seams.map(j=>j.id)),pieces=new Set(context.pieces.map(p=>p.id));
  if (answer.seamIds.some(id=>!seams.has(id)) || answer.pieceIds.some(id=>!pieces.has(id)))
    throw Error('The sewing explanation cited a piece or seam outside the selected step.');
  if (context.seams.length && !answer.seamIds.length && !answer.pieceIds.length)
    throw Error('The sewing explanation did not identify any applicable seam or piece.');
  return answer;
}
