import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {lowerCadProgram} from '../src/local/developable/cadKernel.ts';
import type {CadProgram} from '../src/local/developable/cadProgramSchema.ts';
const p=(x:number,y:number)=>({x,y});
const edge=(piece:string,edge:string,copy=0)=>({piece,copy,edge});
const instance=(piece:string)=>({kind:'piece' as const,piece,copy:0});
const fixture=(id:string, concavity:number)=>{
 const program:CadProgram={kind:'cad-kernel',version:2,units:'mm',revision:{id,...(id==='benchB'&&{parent:'benchA'})},
  parameters:[{id:'lockedWidth',value:240,unit:'mm',provenance:'supplied',locked:true}],
  materials:[{id:'primary',label:'Mauve cotton',group:'Main',widthMm:900,color:'#935c7f'},{id:'pocket',label:'Dusty rose cotton',group:'Contrast',color:'#d7aab9'}],
  pieces:[
   {id:'panel',label:'Curved main panel',material:'primary',quantity:1,grain:[p(120,30),p(120,125)],
    outline:{start:p(0,0),edges:[
     {id:'top',kind:'line',to:{x:{ref:'lockedWidth'},y:0}},
     {id:'right',kind:'cubic',control1:p(238,62),control2:p(206,100),to:p(205,141)},
     {id:'bottom',kind:'quadratic',control:p(117,concavity),to:p(27,144)},
     {id:'left',kind:'cubic',control1:p(26,108),control2:p(0,65),to:p(0,0)},
    ]}},
   {id:'insert',label:'Open patch pocket',material:'pocket',quantity:1,
    outline:{start:p(0,0),edges:[
     {id:'top',kind:'line',to:p(104,0)},{id:'side',kind:'line',to:p(104,38)},
     {id:'base',kind:'quadratic',control:p(49,74),to:p(0,38)},{id:'return',kind:'line',to:p(0,0)}
    ]}}
  ],
  features:[
   {id:'seat',op:'patch-pocket',source:'insert',host:'panel',openingEdge:'top',location:p(68,47),hostCopy:0,pocketCopy:0,lipMm:12},
   {id:'finishMain',op:'finish-edges',piece:'panel',edges:['top','right','bottom','left'],treatment:'finish'},
  ],
  joints:[],finishes:[],
  assemblies:[{id:'complete',label:'Curved organizer panel',purpose:'finished',construction:'flat',members:[instance('panel'),{...instance('insert'),layer:1}]}],
  measures:[{id:'width',label:'Finished top run',scope:'finished',axis:'width',provenance:'supplied',targetMm:{ref:'lockedWidth'},toleranceMm:.1,terms:[{edge:edge('panel','top')}]}],
  evidence:[{id:'working-pocket',label:'Working patch pocket',handles:['seat','seat-rail1','seat-rail2','seat-rail3']}],
 };
 return {id:'KERNEL-'+(id==='benchA'?'A':'B'),spec:{
  constructionId:'components',componentDesign:lowerCadProgram(program).design,
  objectName:id==='benchA'?'Curved organizer panel':'Curved organizer panel revision',category:'Custom construction',
  subSilhouette:'Curved panel with sewn pocket',fabricType:'Cotton',features:[],closures:[], options:{fabricWidthMm:1300},
  primaryColor:'#935c7f',unitSystem:'mm',baseSize:'Custom',scaleMm:{width:240,height:150},
  seamAllowanceMm:8,targetDimensionsSummary:'240 mm across top',additionalNotes:'Check the fit with a small sample.',
  gradingStyle:'single-size',sourceType:'prompt',proficiencyLevel:4,
 }};
};
const output=process.argv[2];
if (!output) throw Error('Pass the requested fixture JSON output path.');
writeFileSync(resolve(output), JSON.stringify([fixture('benchA',175),fixture('benchB',220)],null,2)+'\n');
