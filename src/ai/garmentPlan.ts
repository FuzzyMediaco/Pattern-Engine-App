import { z } from 'zod';
export const garmentPlanSchema = z.object({
  kind:z.literal('garment'), style:z.enum(['bomber','bridal-slip']),
  // Deliberately fit a documented reference block. The caller must not
  // misrepresent these sample measurements as measurements of a real wearer.
  block:z.enum(['A','B']),
  lengthMm:z.number().min(450).max(1650),
  bustEaseMm:z.number().min(25).max(260),
  waistEaseMm:z.number().min(18).max(300),
  hipEaseMm:z.number().min(30).max(260),
  hemSweepMm:z.number().min(700).max(3500),
  necklineDropMm:z.number().min(6).max(78).optional(),
  collarHeightMm:z.number().min(12).max(50).optional(),
  lining: z.enum(['full', 'unlined']).optional(),
  pockets: z.enum(['patch', 'none']).optional(),
  waistbandDepthMm: z.number().min(35).max(90).optional(),
  cuffDepthMm: z.number().min(35).max(90).optional(),
  ribStretchPercent: z.number().min(15).max(100).optional(),
}).strict();
export type GarmentPlan=z.infer<typeof garmentPlanSchema>;
const size=(low:number,high:number)=>z.number().min(low).max(high);
export const garmentMeasurementsSchema=z.object({
  bust:size(650,1600),waist:size(500,1550),hip:size(650,1800),shoulder:size(290,570),arm:size(360,760),
  wrist:size(115,270),waistToHip:size(125,310),bustToWaist:size(115,290),shoulderToWaist:size(330,560),
  upperArm:size(180,530),handCircumference:size(130,360).optional(),
  frontBustArc:size(250,1000).optional(),
}).strict();
export type GarmentMeasurements=z.infer<typeof garmentMeasurementsSchema>;
export const blocks:Record<'A'|'B',GarmentMeasurements>={
  A:{bust:900,waist:745,hip:930,shoulder:390,arm:540,wrist:155,waistToHip:190,bustToWaist:180,shoulderToWaist:410,upperArm:280},
  B:{bust:1100,waist:920,hip:1050,shoulder:455,arm:600,wrist:185,waistToHip:205,bustToWaist:195,shoulderToWaist:425,upperArm:340},
};
