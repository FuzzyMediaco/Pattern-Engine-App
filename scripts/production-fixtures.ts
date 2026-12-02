import { writeFileSync } from 'node:fs';
import { buildIntakeSpec } from '../src/local/intake';
import { exampleLoft } from '../src/local/developable/loft';
import { branchDesign, loftDesign } from '../src/local/developable/loftDesign';
import { fittedSkirt } from '../src/local/developable/fit';
import type { ConfirmedDraftSpec } from '../src/types/pattern';
import type { Design } from '../src/local/developable/design';

const body = {bodyWaist:760,bodyHip:980,waistEase:20,hipEase:50,length:620,hipDrop:190,zipper:200,confirmed:true};
const make = (id:string,objectName:string,componentDesign:Design,fabricType:string,level:number): {id:string;spec:ConfirmedDraftSpec} => ({
  id, spec: {...buildIntakeSpec('components','component design','mm',level),objectName,componentDesign,fabricType},
});
const cover = {id:'stand',sides:12,stations:[
  {height:0,width:550,depth:400,across:0,forward:0},
  {height:310,width:520,depth:390,across:0,forward:0},
  {height:415,width:465,depth:355,across:8,forward:12},
  {height:450,width:430,depth:310,across:12,forward:14},
]};
const plush = exampleLoft('drop');
plush.stations.push({height:364,width:160,depth:125,across:24,forward:36});
const creature = branchDesign();
creature.lofts![0].stations[2].across = 25;
const skirt = make('FINAL-FIT','Fitted woven skirt with invisible zipper',fittedSkirt(body),'Cotton twill',2);
const graded = make('FINAL-GRADE','Fitted skirt in two measured sizes',fittedSkirt(body),'Cotton twill',7);
graded.spec.gradingStyle='multi-size';
graded.spec.componentSizes=[{label:'Roomier',design:fittedSkirt({...body,bodyWaist:890,bodyHip:1110,hipDrop:204,length:660,zipper:220})}];
const fixtures = [
  skirt, graded,
  make('FINAL-COVER','Fitted elliptical equipment stand cover',loftDesign(cover),'Cotton canvas',8),
  make('FINAL-PLUSH','Offset four-section drop cushion',loftDesign(plush,true),'Cotton fleece',4),
  make('FINAL-CREATURE','Two-limbed stuffed creature',creature,'Cotton fleece',5),
  make('FINAL-OPEN','Tapered oval slipcover',loftDesign(exampleLoft('oval')),'Linen blend',3),
];
writeFileSync(process.argv[2] ?? 'artifacts/production-fixtures.json',JSON.stringify(fixtures,null,2)+'\n');
