import {programSpec} from '../src/engineering/workspace';
// Browser fixture. Use the production renderers and reopen the actual serialized
// project for checks. All requests stay inside the local Playwright harness.
import { draftLocalPattern } from '../src/local/construction';
import { buildIntakeSpec } from '../src/local/intake';
import { readProjectJson } from '../src/local/libraryFormat';
import { buildRecord } from '../src/engineering/project';
import { fittedSkirt } from '../src/local/developable/fit';
import { localDesign } from '../src/atelier/localDesign';
import { unnamedDraft } from '../tests/fixtures/unnamedStudy';
import { buildIssueKit,verifyIssueKit } from '../src/stitch/kit';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { buildPatternPdf, downloadTextFile, paperManifest, guideStepPages } from '../src/utils/patternExporter';
import type { PaperFormat,UniversalPatternBundle } from '../src/types/pattern';

const options={multiSize:false,showSeamAllowance:true,reuseTemplates:false};
let pattern:UniversalPatternBundle;
function graded(){
  const tape={bodyWaist:760,bodyHip:980,waistEase:20,hipEase:50,length:620,hipDrop:190,zipper:200,confirmed:true};
  return draftLocalPattern({...buildIntakeSpec('components','component design','mm'),objectName:'Skirt',
    componentDesign:fittedSkirt(tape),gradingStyle:'multi-size',
    componentSizes:[{label:'Larger',design:fittedSkirt({...tape,bodyHip:1080,bodyWaist:850})}]});
}
Object.assign(window,{
  make(label:string){
    options.multiSize=label==='graded';
    if(options.multiSize)pattern=graded();
    else if(label==='walk'){
      pattern=draftLocalPattern(programSpec({
        width:228,height:150,depth:125,title:'Walked rims',material:'canvas',color:'#446688',
        tool:{method:'program',panels:[
          {id:'rim',form:'disc',size:['width']},
          {id:'wall',form:'rect',copies:5,size:['walk(rim.all)/5','height']}
        ],joins:[
          {a:'wall.*.right',b:'wall.next.left'},
          {a:'wall.*.bottom',b:'rim.all',chain:'reverse'}
        ],finishes:[{edge:'wall.*.top',how:'bind'}]}
      },'mm','prompt'));
    }
    else if(label==='window'||label==='short'){
      const jacket=draftLocalPattern(localDesign('A tan canvas bomber jacket with corduroy collar, silk lining and inside zip pocket'));
      pattern=label==='short'?draftLocalPattern(localDesign('Make the inside zipper window half an inch shorter',jacket.draftSpec)):jacket;
    }else pattern=unnamedDraft(label==='straight'?0:32,label==='hinge'?24:undefined);
    if(!pattern.validation.passed)throw Error(pattern.validation.blockers?.join(' '));
    // Deliberately include private data in the test project. The shared kit
    // must remain independent of the conversation and reference material.
    const sentinel='PRIVATE-FIXTURE-2219';
    pattern.atelier={version:1,project:crypto.randomUUID(),source:'device',
      turns:[{by:'maker',text:sentinel}],locks:{},observations:[],assumptions:[],repairs:[]};
    pattern.atelier.record=buildRecord(pattern,pattern.atelier,crypto.randomUUID(),sentinel,'issued','sewn',[]);
    pattern.driveReferencesUsed=[sentinel];
    pattern.finishedPreviewCaption=sentinel;
    pattern.finishedPreviewImageUrl='data:image/svg+xml,'+encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 20"><text>'+sentinel+'</text></svg>');
    downloadTextFile('project.json',JSON.stringify(pattern),'application/json');
  },
  async kit(format:PaperFormat){
    const {bytes,filename}=await buildIssueKit(pattern,format,options);
    const restored=readProjectJson(JSON.stringify(pattern));
    await verifyIssueKit(restored,bytes,options);
    // Test a stale exercise even if a repackager supplied the new hash.
    if(pattern.draftSpec?.stitch?.window?.widthMm===133.35){
      const files=unzipSync(bytes);
      const manifest=JSON.parse(strFromU8(files['manifest.json']));
      const exercise=manifest.files[1], data=files[exercise.path];
      data[data.length>>1]^=1;
      exercise.sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data as Uint8Array<ArrayBuffer>)),
        b=>b.toString(16).padStart(2,'0')).join('');
      files['manifest.json']=strToU8(JSON.stringify(manifest));
      let rejected=false;
      try{await verifyIssueKit(restored,zipSync(files),options);}
      catch{rejected=true;}
      if(!rejected)throw Error('Modified practice PDF passed the reload check.');
    }
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    a.download=filename;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  },
  async paper(format:PaperFormat){(await buildPatternPdf(pattern,format,options)).save('board.pdf');},
  board(format:PaperFormat){return paperManifest(pattern,format,options);},
  pages(){return guideStepPages(pattern,undefined,options.multiSize);},
});
