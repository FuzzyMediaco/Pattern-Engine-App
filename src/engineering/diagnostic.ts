import {z} from 'zod';

// This is a reading of an unsuccessful candidate, never evidence of an
// accepted cut. Do not serialize an exception stack or a raw Worker reply.
const rail=z.object({
  handle:z.string().min(1).max(180),
  rawMm:z.number().finite().nonnegative(),
  finishedMm:z.number().finite().nonnegative(),
}).strict();
const mm=z.number().finite().nonnegative();
const mount=z.object({
  copy:z.number().int().positive().max(16),occupied:z.number().int().nonnegative(),
  frameMm:z.tuple([mm,mm]),requiredMm:z.tuple([mm,mm]),padMm:mm,minLeftMm:mm,
  centerMm:mm.optional(),topMm:mm.optional(),
  alternative:z.object({centerMm:mm,topMm:mm}).strict().optional(),
}).strict();
const diagnosticSchema=z.object({
  mount:mount.optional(),
  operation:z.enum(['join','finish','claim','register','access','mount']),
  index:z.number().int().nonnegative().optional(),
  constraint:z.enum(['length','free-edge','duplicate','handle','paired-copies','zip-length','turning-gap','detached','slot-length','clearance']),
  piece:z.string().max(60),
  rails:z.array(rail).max(14),
  actual:z.number().finite().optional(),
  expected:z.number().finite().optional(),
  tolerance:z.number().finite().nonnegative().optional(),
  unit:z.enum(['mm','count']),
  choices:z.array(z.string().max(168)).min(1).max(3)
}).strict();
export type Reading=z.infer<typeof rail>;
export type Evidence=z.infer<typeof diagnosticSchema>;
export class DraftConstraint extends Error {
  constructor(message:string,readonly report:Evidence){
    super(message);
    this.name='DraftConstraint';
  }
}
export function readDiagnostic(message:string,data:unknown):Error{
  const parsed=diagnosticSchema.safeParse(data);
  return parsed.success?new DraftConstraint(message,parsed.data):new Error(message);
}
export function repairReading(error:unknown){
  if(!(error instanceof DraftConstraint))return;
  const parsed=diagnosticSchema.safeParse(error.report);
  if(!parsed.success)return;
  const data=parsed.data, rails=data.rails.slice();
  const serialize=()=>JSON.stringify({candidate:'rejected',...data,rails,more:data.rails.length-rails.length});
  while(rails.length&&serialize().length>2900)rails.pop();
  const json=serialize();
  if(json.length<=3400)return json;
}
