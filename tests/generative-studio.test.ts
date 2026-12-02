import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { processLocalIntake } from '../src/local/intake';
import { draftLocalPattern } from '../src/local/construction';
import { checkConstruction } from '../src/local/constructionGraph';
import { readProjectJson } from '../src/local/libraryFormat';
import { exportBlockers } from '../src/utils/exportReadiness';
import { buildStandaloneSvg } from '../src/utils/patternExporter';
import { pieceColor } from '../src/utils/assemblyPreview';
import { composedAssembly } from '../src/utils/composedAssembly';
import type { ConfirmedDraftSpec } from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const intake=(userText:string,previousSpec?:ConfirmedDraftSpec) =>
  processLocalIntake({userText,previousSpec,history:[],rejectionCount:0,unitSystem:'in'});
const outline=(p:ReturnType<typeof draftLocalPattern>)=>p.pieces.map(piece=>piece.pathD);

test('the requested octopus revisions draft different sewing geometry at the same finished height',async()=>{
  const first=(await intake('Make me a pattern of a stuffed octopus 12 inches tall')).confirmedSpec!;
  const clarification = await intake('Make it look more like an actual octopus',first);
  assert.equal(clarification.confirmedSpec,undefined);
  assert.match(clarification.assistantReply,/Which feature/);
  const natural=(await intake('longer curled arms',first)).confirmedSpec!;
  const different = await intake('Make a different octopus',natural);
  assert.equal(different.confirmedSpec,undefined);
  const newDesign=(await intake('thicker arms',natural)).confirmedSpec!;
  const revise=(await intake('Make the head less round and give it longer curled arms',newDesign)).confirmedSpec!;
  const all=[first,natural,newDesign,revise].map(draftLocalPattern);
  assert.equal(new Set(all.map(p=>JSON.stringify(outline(p)))).size,4);
  for(const project of all){
    const spec=project.draftSpec!;
    assert.equal(spec.scaleMm.height,304.8);
    assert.equal(spec.componentDesign!.lofts![0].stations.at(-1)!.height,304.8);
    assert.deepEqual(exportBlockers(project),[]);
    const roots=spec.componentDesign!.joins.filter(j=>j.a.window?.part==='opening');
    assert.equal(roots.length,16);
    assert.equal(new Set(roots.map(j=>j.b.panel.replace(/-top$|-under$/,''))).size,8);
    assert.equal(project.constructionGraph!.sizes[0].joins.filter(j=>j.registerEnds).length,16);
    assert.ok(project.constructionGraph!.sizes[0].openings[0].minimumMm>=90);
    assert.ok(project.validation.maxDeltaMm<.1);
    assert.ok(checkConstruction(project).checks.every(c=>c.passed));
  }
  assert.ok(revise.intent?.kind==='plush-shell'&&revise.intent.head==='elongated');
  assert.ok(newDesign.intent?.kind==='plush-shell'&&revise.intent.armReach>newDesign.intent.armReach);
  assert.notEqual(pieceColor(all[3].pieces.find(p=>p.fabricZone==='Contrast')!,all[3]),pieceColor(all[3].pieces[0],all[3]));
  assert.notDeepEqual(all[0].validation.seamParityChecks,all[3].validation.seamParityChecks);
  assert.deepEqual(outline(readProjectJson(JSON.stringify(all[3]))),outline(all[3]));
  const models=all[3].pieces.map(piece=>composedAssembly(all[3],piece,1));
  assert.ok(models.every(Boolean));
  const heights=models.flatMap(m=>{
    const pos=m!.geometry.getAttribute('position');
    return Array.from({length:pos.count},(_,i)=>pos.getY(i));
  });
  assert.ok(Math.abs(Math.max(...heights)-Math.min(...heights)-304.8)<.001);
});

test('component composition drafts an axolotl with a tail and adds padding without changing a fitted cover',async()=>{
  const axolotl=draftLocalPattern((await intake('Stuffed axolotl 22 cm tall with curled legs')).confirmedSpec!);
  assert.equal(axolotl.pieces.filter(p=>p.pieceKey.endsWith('-top')&&p.pieceKey.startsWith('limb')).length,5);
  assert.equal(axolotl.pieces.filter(p=>p.name.startsWith('Tail')).length,2);
  assert.deepEqual(exportBlockers(axolotl),[]);
  const base=(await intake('Fitted rounded cover width 38 cm, length 42 cm, depth 15 cm')).confirmedSpec!;
  assert.deepEqual(base.scaleMm,{width:380,height:420,depth:150});
  const padded=draftLocalPattern((await intake('Add a padded top',base)).confirmedSpec!);
  const plain=draftLocalPattern(base);
  assert.deepEqual(outline(padded).slice(0,2),outline(plain));
  assert.equal(padded.pieces.at(-1)?.name,'Top padding');
  assert.ok(padded.techPack.assemblySteps.findIndex(s=>s.instruction.includes('Baste')) <
    padded.techPack.assemblySteps.findIndex(s=>s.instruction.includes('right sides together')));
  assert.deepEqual(exportBlockers(padded),[]);
  assert.ok(padded.pieces.every(piece=>composedAssembly(padded,piece,1)));
  const unsupported=await intake('Make an animatronic octopus with moving joints',axolotl.draftSpec);
  assert.equal(unsupported.confirmedSpec,undefined);
  assert.match(unsupported.assistantReply,/soft sewn shell|engineered structure/i);
});

test('thicker and thinner arms change their cut pieces and retain measured attachment seams', async () => {
  const original = (await intake('Make a stuffed octopus 12 inches tall')).confirmedSpec!;
  const thicker = (await intake('Make the arms thicker',original)).confirmedSpec!;
  const thinner = (await intake('Make the arms thinner',original)).confirmedSpec!;
  const patterns = [original,thicker,thinner].map(draftLocalPattern);
  const arm = (index:number) => patterns[index].pieces.find(p => p.pieceKey === 'limb-1-top')!;
  assert.notEqual(arm(0).pathD,arm(1).pathD);
  assert.notEqual(arm(0).pathD,arm(2).pathD);
  for (const pattern of patterns) {
    assert.deepEqual(exportBlockers(pattern),[]);
    assert.equal(pattern.draftSpec?.scaleMm.height,304.8);
    assert.equal(pattern.constructionGraph!.sizes[0].joins.filter(j=>j.registerEnds).length,16);
  }
});

test('embroidered eyes are marked on the real panels and included in the construction guide', async () => {
  const spec = (await intake('Make a stuffed octopus 12 inches tall')).confirmedSpec!;
  const pattern = draftLocalPattern(spec);
  const details = pattern.draftSpec!.componentDesign!.embroidery!;
  assert.equal(details.length,3);
  for (const detail of details) {
    const panel = pattern.pieces.find(piece=>piece.pieceKey===detail.panel)!;
    assert.ok(panel.constructionMarks?.some(mark=>mark.label.includes('Embroidery '+detail.id)));
    assert.ok(pattern.techPack.assemblySteps.some(step=>step.title==='Embroider '+(detail.label ?? detail.id)));
    assert.ok(pattern.constructionGraph!.sizes[0].joins.some(join=>join.id==='Embroidery '+detail.id));
  }
  assert.deepEqual(exportBlockers(pattern),[]);
  const svg = buildStandaloneSvg(pattern,{multiSize:false,showSeamAllowance:true});
  assert.match(svg,/Embroidery left-eye/);
  assert.match(svg,/Embroidery right-eye/);
  assert.equal(readProjectJson(JSON.stringify(pattern)).draftSpec!.componentDesign!.embroidery!.length,3);
  assert.match(svg,/Embroidery mouth/);
});
