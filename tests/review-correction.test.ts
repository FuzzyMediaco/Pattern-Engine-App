import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {correctedProposal} from '../worker/reviewCorrection';
import {reviewPrompt} from '../worker/models';
import {planRevision} from '../worker/revision';
import {proposalSchema, type Context} from '../src/ai/protocol';

const load=()=>proposalSchema.parse(JSON.parse(readFileSync('tests/fixtures/claude-octopus-crossing.json','utf8')));
test('a reviewer can independently check the requested 30 mm pocket change against its actual prior design',()=>{
  const previous=proposalSchema.parse({version:1,name:'Mixer cover',material:'canvas',color:'#606080',
    dimensions:{width:380,depth:270,height:240},shape:{kind:'enclosure',silhouette:'rounded',corner:24,
      contour:[],base:'open',reinforce:false,gap:80,pocket:{widthMm:160,heightMm:110,topInsetMm:30,centerFraction:.5,contrast:true}}});
  const context:Context={request:'Widen the pocket by 30 mm',units:'mm',locks:previous.dimensions,history:[],
    prior:{version:1,proposal:previous,locks:previous.dimensions,grounding:{observations:[],uncertainties:[]}}};
  const revised=structuredClone(previous);
  if(revised.shape.kind!=='enclosure') throw Error();
  revised.shape.pocket!.widthMm+=30;
  const payload=JSON.parse(reviewPrompt(context,revised,2).text);
  assert.equal(payload.proposal.shape.pocket.widthMm - payload.previousDesign.shape.pocket.widthMm,30);
  assert.deepEqual(payload.previousDesign.dimensions,payload.proposal.dimensions);
});
test('automated visual correction updates just reviewer-named dimensions on the rendered piece and protects the existing body',()=>{
  const rendered=load(),next=structuredClone(rendered);
  if(next.shape.kind!=='surface'||rendered.shape.kind!=='surface')throw Error();
  next.name='Unrequested redesign';next.color='#000000'; next.dimensions={height:400,width:480,depth:300};
  next.shape.limbs[0].reach+=20; next.shape.limbs[1].reach+=55;
  next.shape.limbs[0].name='A different arm name';next.shape.limbs[1].root=0;
  next.shape.stations[0][2]=.25;
  const corrected=correctedProposal(rendered,next,[{findingIndex:0,field:'reach',sector:0},
    {findingIndex:1,field:'width'},{findingIndex:2,field:'height'},{findingIndex:3,field:'depth'}],
    ['The first arm should extend 20 mm farther.','The body should be wider.','The height appears low.'],{height:304.8});
  const expected=structuredClone(rendered);
  if(expected.shape.kind!=='surface')throw Error();
  expected.shape.limbs[0].reach+=20;expected.dimensions.width=480;
  assert.deepEqual(corrected,expected);
  assert.equal(correctedProposal(rendered,next,[{findingIndex:0,field:'height'}],['Height appears low.'],{height:304.8}),undefined);
  assert.equal(correctedProposal(rendered,next,[],['Improve rendering.'],{}),undefined);
});
test('a live model widening a middle cross-section beyond 1 retains its exact relative curvature inside a locked envelope',async()=>{
  const p=load();if(p.shape.kind!=='surface')throw Error();
  // A common winding avoids intersecting two adjacent arms in this separate test.
  p.shape.limbs.forEach(limb=>limb.curl=Math.abs(limb.curl));
  const index=p.shape.stations.findIndex(station=>station[1]===1);
  const old=p.shape.stations.map(station=>station[1]);
  const ctx:Context={request:'Rounder head through the middle',locks:{height:304.8},history:[],units:'mm',
    prior:{version:1,proposal:p,locks:{height:304.8},grounding:{observations:[],uncertainties:[]}}};
  const draft=await planRevision(ctx,async()=>({decision:'edit',operations:[{field:'section-width',index,operation:'set',value:1.1}],message:''}));
  if(draft?.result.kind!=='plan'||draft.result.proposal.shape.kind!=='surface')throw Error(JSON.stringify(draft));
  const revised=draft.result.proposal;
  assert.deepEqual(revised.dimensions,p.dimensions);
  if(revised.shape.kind!=='surface')throw Error();
  revised.shape.stations.forEach((station,i)=>assert.ok(Math.abs(station[1]-(i===index?1:old[i]/1.1))<1e-12));
  assert.deepEqual(revised.shape.limbs,p.shape.limbs);
});
