import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DOMImplementation, DOMParser, XMLSerializer} from '@xmldom/xmldom';
import {buildCloudSpec,checkBrief,reconcileEyePair} from '../src/ai/compile';
import {sewingEvidence} from '../src/ai/sewingEvidence';
import {draftLocalPattern} from '../src/local/construction';
import {sewnDetails} from '../src/utils/sewnForms';
import type {Proposal,SavedDesign} from '../src/ai/protocol';
import {locateFrontPosition,measureFacePosition} from '../src/local/developable/facePlacement';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const specimen:Proposal={version:1,name:'Octopus mantle',material:'fleece',color:'#c18e60',dimensions:{height:304.8,width:300,depth:280},
  shape:{kind:'surface',sides:8,stations:[[0,.85,.85,0,0],[.15,.95,.95,0,0],[.4,1,1,0,0],[.65,.9,.9,0,0],[.85,.65,.65,0,0],[1,.3,.3,0,0]],
    limbs:[],gap:75,contrast:true,embroidery:[{name:'Left eye',sector:1,triangle:6,size:.5,widthMm:22},{name:'Right eye',sector:3,triangle:6,size:.5,widthMm:22}]}};
function draft(proposal:Proposal) {
  const study:SavedDesign={version:1,locks:{height:304.8},proposal,grounding:{observations:[],uncertainties:[]}};
  return draftLocalPattern(buildCloudSpec(study,'mm','prompt'));
}

test('real Claude mantle: equal printed eye widths do not imply symmetric visible positions; mirror their actual anchors',()=>{
  const p=structuredClone(specimen);
  const original=draft(p);
  const previous=sewingEvidence(original)!.transferMarks.filter(m=>/eye/i.test(m.mark));
  assert.deepEqual(previous.map(m=>m.lateralFromCenterMm).sort((a,b)=>a!-b!),[-102.89,59.48]);
  assert.throws(()=>checkBrief(p,{pairedEyes:true}),/equal lateral offsets/);
  assert.match(reconcileEyePair(p,{pairedEyes:true})??'',/59.5 mm either side/);
  checkBrief(p,{pairedEyes:true});
  const revised=draft(p);
  const design=revised.draftSpec!.componentDesign!,loft=design.lofts![0];
  const marks=sewingEvidence(revised)!.transferMarks.filter(m=>/eye/i.test(m.mark));
  assert.deepEqual(marks.map(m=>m.lateralFromCenterMm).sort((a,b)=>a!-b!),[-59.48,59.48]);
  assert.ok(marks.every(m=>m.widthMm===22 && m.heightMm===22 && m.heightAboveBaseMm===218.44));
  assert.deepEqual(revised.pieces.map(p=>p.seamAllowancePathD),original.pieces.map(p=>p.seamAllowancePathD));
  for (const mark of design.embroidery!) {
    const piece=revised.pieces.find(p=>p.pieceKey===mark.panel)!;
    const sector=Number(mark.panel.split('-').at(-1))-1;
    const pose=measureFacePosition(loft,{sector,triangle:mark.triangle,anchor:mark.anchor});
    const meshes=sewnDetails(revised,piece,1);
    const center=meshes[0].getAttribute('position');
    assert.ok(Math.abs(center.getX(0)-pose.lateralMm)<.7 && Math.abs(center.getY(0)-218.44)<.7);
    meshes.forEach(mesh=>mesh.dispose());
  }
});

test('front coordinates interpolate actual uneven station heights; a measured eye exactly on a panel seam blocks',()=>{
  const loft=draft(specimen).draftSpec!.componentDesign!.lofts![0];
  for(const pos of [{lateral:.27,height:.44},{lateral:-.62,height:.73},{lateral:.11,height:.85}]){
    const anchor=locateFrontPosition(loft,pos), measured=measureFacePosition(loft,anchor);
    assert.ok(Math.abs(measured.lateral-pos.lateral)<1e-8 && Math.abs(measured.height-pos.height)<1e-8);
  }
  const p=structuredClone(specimen);
  if(p.shape.kind!=='surface')throw Error();
  p.shape.embroidery![0].frontPosition={lateral:0,height:.58};
  assert.throws(()=>draft(p),/2 mm inside the stitch boundary/);
});
