import {z} from 'zod';

// Pure data only. Values in millimetres. A saved design can combine host and
// insert constructions without changing the base design's protocol version.
const range=(min:number,max:number)=>z.number().min(min).max(max);
export const trouserSchema=z.object({
  seat:range(700,1700),band:range(550,1750),inseam:range(350,1100),
  frontRise:range(210,520),backRise:range(255,600),thigh:range(360,1100),
  hem:range(320,1050),ease:range(50,260),travel:range(0,240),pitch:range(8,35),
  position:z.enum(['under','over','natural']),adjuster:z.enum(['buttons','tabs','none']),
  recheck:z.array(z.string().max(24)).max(3).optional(),confirmed:z.array(z.string().max(24)).max(18), testedStretchPct:range(0,400).optional(),recoveryPct:range(0,100).optional()
}).strict();
export const windowSchema=z.object({widthMm:range(80,220),heightMm:range(7,16),zipMm:range(80,340)}).strict();
export const routeSchema=z.object({plugWidthMm:range(5,55),plugHeightMm:range(3,45),bendMm:range(8,120),
  batteryWidthMm:range(30,240),batteryHeightMm:range(40,360),batteryDepthMm:range(4,100),side:z.enum(['left','right'])}).strict();
export const flatRefillLimitMm = 28;
export const baysSchema=z.object({
  bottle:z.boolean().optional(),wipes:z.boolean().optional(),
  wipeWidthMm:range(80,320).optional(),wipeHeightMm:range(48,240).optional(),wipeDepthMm:z.number().min(1).max(80,'This refill pocket fits sealed packs up to 80 mm thick. Try a thinner pack or a separate box insert.').optional(),
  dividerOffsetMm:range(0,150).optional(),bottleDiameterMm:range(30,185),bottleHeightMm:range(60,420),insulationMm:range(0,20),divider:z.boolean(),gripMm:range(4,60)}).strict();
export const stitchSchema=z.object({
  version:z.literal(1),trousers:trouserSchema.nullable(),window:windowSchema.nullable(),route:routeSchema.nullable(),
  bays:baysSchema.nullable(),collar:z.enum(['rib','woven','corduroy']).nullable(),lining:z.enum(['silk','cotton','synthetic']).nullable()
}).strict();
export type StitchPlan=z.infer<typeof stitchSchema>;
export type TrouserPlan=z.infer<typeof trouserSchema>;
export const emptyPlan=():StitchPlan=>({version:1,trousers:null,window:null,route:null,bays:null,collar:null,lining:null});
export const sampleTrousers=():TrouserPlan=>({seat:1080,band:940,inseam:790,frontRise:300,backRise:405,thigh:630,hem:590,ease:100,travel:120,pitch:10,position:'under',adjuster:'buttons',confirmed:[]});
