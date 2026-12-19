import { construct } from '../../src/atelier/construct';
import type { Concept } from '../../src/atelier/contract';
import type { ProgramFeature } from '../../src/engineering/featureSchema';
import type { ProgramTool } from '../../src/engineering/program';
import { draftLocalPattern } from '../../src/local/construction';

export const blankPanel:ProgramTool={
  method:'program',
  panels:[{id:'outer',form:'rect',size:['width','height',12]}],
  finishes:[{edge:'outer.all',how:'open'}],
};

export const closedShell:ProgramTool={
  method:'program',
  panels:[
    {id:'outer',form:'rect',size:['width','height'],copies:2,mirror:true},
    {id:'rim',form:'band',profile:'outer',size:['depth']},
  ],
  joins:[
    {a:'rim.seamStart',b:'rim.seamEnd'},
    {a:'outer.1.all',b:'rim.near'},
    {a:'outer.2.all',b:'rim.far'},
  ],
};

export const lining={kind:'lining',fabric:'silk'} satisfies ProgramFeature;
export const zipper={kind:'zip',panel:'rim',lengthMm:360} satisfies ProgramFeature;
export const patch={kind:'pocket',panel:'outer',copy:1,widthMm:115,heightMm:88} satisfies ProgramFeature;
export const windowPocket={kind:'window',panel:'outer',copy:2,widthMm:146.05,heightMm:9.525,zipMm:170} satisfies ProgramFeature;

export function machineryConcept(tool:ProgramTool,features:ProgramFeature[]):Concept{
  return {title:'Material study',material:'canvas',color:'#864535',width:480,height:435,depth:180,
    tool:{...tool,features}};
}

export function machineryDraft(features:ProgramFeature[],tool=closedShell){
  return draftLocalPattern(construct(machineryConcept(tool,features),
    {units:'mm',source:'prompt',request:'',allowance:8,locks:{}}).spec);
}

export function pocketDraft(){
  return machineryDraft([lining,zipper,patch,windowPocket]);
}
