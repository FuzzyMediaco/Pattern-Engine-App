import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {sameDraftGeometry} from '../src/ai/draftComparison.ts';
import {savedDesignSchema} from '../src/ai/protocol.ts';
import {localDesign} from '../src/atelier/localDesign.ts';
import {draftLocalPattern} from '../src/local/construction.ts';
import {exportBlockers} from '../src/utils/exportReadiness.ts';
import type {ConfirmedDraftSpec} from '../src/types/pattern.ts';

function draft(spec:ConfirmedDraftSpec) {
  if(spec.cloudDesign) {
    const saved=savedDesignSchema.parse(JSON.parse(JSON.stringify(spec.cloudDesign)));
    assert.equal(saved.provider,undefined);
    assert.equal(saved.model,undefined);
  }
  const result=draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(result),[],spec.objectName);
  assert.ok(result.pieces.every(p=>p.pathD&&p.seamAllowancePathD&&p.cutQty>0),spec.objectName);
  return result;
}

const octopus='An orange octopus plush, 12 inches tall';
test('local revisions change the printable octopus while respecting the body height and all eight attachments',()=>{
  const first=localDesign(octopus);
  const second=localDesign('Make it look more like an actual octopus',first);
  const third=localDesign('Nah, I don’t like it. Make a different one.',second);
  const fourth=localDesign('Longer curled arms and a less round head',third);
  const [a,b,c,d]=[first,second,third,fourth].map(draft);
  assert.equal(first.primaryColor,'#ED8148');
  for(const p of [a,b,c,d]) {
    assert.equal(p.draftSpec?.cloudDesign?.locks.height,304.8);
    assert.equal(p.draftSpec?.scaleMm.height,304.8);
    const attached=new Set<string>();
    for(const {a,b} of p.constructionGraph!.sizes[0].joins) {
      if(a.piece!=='body-bottom') continue;
      const root=/^limb-(\d+)-/.exec(b.piece)?.[1];
      if(root)attached.add(root);
    }
    assert.equal(attached.size,8);
    assert.ok(p.pieces.some(piece=>piece.fabricZone==='Contrast'));
    assert.ok(p.draftSpec?.componentDesign?.joins.some(join=>(join.turningGapMm??0)>55));
  }
  for(const [prior,next] of [[a,b],[b,c],[c,d],[a,c]]) {
    assert.equal(sameDraftGeometry(prior,next),false);
    assert.notDeepEqual(prior.pieces.map(p=>p.seamAllowancePathD),next.pieces.map(p=>p.seamAllowancePathD));
  }
  const color=draft(localDesign('Change the color to sage',fourth));
  assert.notEqual(color.primaryColor,d.primaryColor);
  assert.equal(sameDraftGeometry(d,color),true);
});

test('alternate silhouettes and measurements round-trip as editable patterns',()=>{
  for(const prompt of ['A baby turtle plush','A cinnamon bomber jacket','A cotton jersey T-shirt',
    'A pale ivory wedding dress','A lined sage tote with a pocket','A pillow']) {
    const first=localDesign(prompt);
    const other=localDesign('Another version',first);
    const third=localDesign('Try again',other);
    assert.ok(first.cloudDesign,prompt);
    assert.equal(other.options?.atelierVariant,1);
    assert.equal(third.options?.atelierVariant,2);
    const [a,b,c]=[first,other,third].map(draft);
    assert.equal(sameDraftGeometry(a,b),false,prompt);
    assert.equal(sameDraftGeometry(a,c),false,prompt);
    assert.equal(sameDraftGeometry(b,c),false,prompt);
  }
});

test('a lined tote has a sewn pocket and both lining pieces. Switching projects clears previous locks',()=>{
  const s=localDesign('A lined sage tote with a pocket, 16 in wide',localDesign(octopus));
  assert.deepEqual(s.cloudDesign?.locks,{width:406.4});
  const a=draft(s);
  assert.equal(a.pieces.filter(piece=>piece.fabricZone==='Lining').length,2);
  assert.ok(a.pieces.some(piece=>/patch pocket/i.test(piece.name)));
  const edit=localDesign('Longer handles and remove the pocket',s);
  const b=draft(edit);
  assert.ok(!b.pieces.some(piece=>/pocket/i.test(piece.name)));
  assert.equal(b.pieces.filter(piece=>piece.fabricZone==='Lining').length,2);
  assert.ok(Number(edit.options?.strapLengthMm)>Number(s.options?.strapLengthMm));
  const pillow=localDesign('Now a 16 x 18 inch pillow',edit);
  const shell=pillow.cloudDesign!.proposal.shape;
  assert.ok(shell.kind==='enclosure'&&shell.base==='filled');
  assert.equal(pillow.scaleMm.width,406.4);
  assert.equal(pillow.scaleMm.depth,457.2);
  assert.equal(draft(pillow).pieces.length,3);
});

test('sample body dimensions never become user-supplied values. Real wearer inputs persist across revisions',()=>{
  const base=localDesign('Brown bomber jacket');
  assert.equal(base.cloudDesign?.garmentMeasuredFields,undefined);
  assert.equal(base.cloudDesign?.garmentMeasurements,undefined);
  const mine=localDesign('Chest 38in, waist 33in, hips 41in, shoulder to waist 42cm',base);
  const next=localDesign('Try a roomier version without pockets',mine);
  assert.deepEqual(next.cloudDesign?.garmentMeasuredFields,['bust','waist','hip','shoulderToWaist']);
  assert.equal(next.cloudDesign?.garmentMeasurements?.hip,1041.4);
  assert.equal(next.cloudDesign?.garmentMeasurements?.bust,965.2);
  assert.deepEqual(mine.cloudDesign?.garmentMeasurements,next.cloudDesign?.garmentMeasurements);
  const a=draft(mine), b=draft(next);
  assert.ok(a.pieces.some(p=>/pocket/i.test(p.name)));
  assert.ok(!b.pieces.some(p=>/pocket/i.test(p.name)));
  assert.ok(b.pieces.some(p=>/lining/i.test(p.name)));
  const tee=localDesign('Cotton T-shirt, chest 42 inches',mine);
  assert.equal(tee.measurements?.chest,1066.8);
  assert.equal(localDesign('Make it more fitted',tee).measurements?.chest,1066.8);
});

test('alpine changes alter the overskirt cut and preserve the base dress',()=>{
  const first=localDesign('A wedding dress combining the Eiffel Tower and the Rocky Mountains');
  const second=localDesign('More Rocky Mountain and a little less Eiffel Tower',first);
  const s=first.cloudDesign!.proposal.shape,t=second.cloudDesign!.proposal.shape;
  assert.ok(s.kind==='garment'&&t.kind==='garment'&&s.overskirt&&t.overskirt);
  assert.equal(s.paneling,'princess');
  assert.ok(t.overskirt.ridgeMm>s.overskirt.ridgeMm);
  assert.equal(t.lengthMm,s.lengthMm);
  assert.equal(sameDraftGeometry(draft(first),draft(second)),false);
});

test('a tapered, turned flipper still has a closed cutting path after shortening it',()=>{
  const first=localDesign('Baby turtle plush',undefined,'in',2);
  const next=localDesign('Shorter flippers',first);
  const a=draft(first),b=draft(next);
  assert.ok(b.pieces.filter(p=>/flipper/i.test(p.name)).length>=8);
  assert.equal(sameDraftGeometry(a,b),false);
});

test('unknown projects, out-of-range measurements and incompatible anatomy remain explicit',()=>{
  const prior=localDesign(octopus);
  assert.throws(()=>localDesign('A stuffed version of the Empire State Building'),/sketch/i);
  assert.throws(()=>localDesign('Make me a plush volcano',prior),/sketch/i);
  assert.throws(()=>localDesign('A backpack with a climbing harness'),/sketch/i);
  assert.throws(()=>localDesign('Give it six arms',prior),/eight openings/i);
  assert.throws(()=>localDesign('A wedding dress with a 4-inch bust'),/bust measurement/i);
  assert.equal(prior.scaleMm.height,304.8);
});

test('an already oval pillow gets a different cut, and a later color change keeps that new cut',()=>{
  const oval=localDesign('An oval pillow');
  const alternate=localDesign('Make a different one. Keep my confirmed measurements and change the silhouette and construction.',oval);
  const color=localDesign('Make it coral',alternate);
  const a=draft(oval),b=draft(alternate);
  assert.equal(sameDraftGeometry(a,b),false);
  assert.equal(sameDraftGeometry(b,draft(color)),true);
  assert.notEqual(color.primaryColor,alternate.primaryColor);
});

test('a series of bomber variations remains distinct after the first few turns',()=>{
  let spec=localDesign('A cinnamon brown bomber jacket');
  let prior=draft(spec);
  for(let i=1;i<=9;i++) {
    spec=localDesign('Make a different one',spec);
    const next=draft(spec);
    assert.ok(next.pieces.some((piece,j)=>{
      const old=prior.pieces[j];
      return Math.abs(piece.widthMm-old.widthMm)>.025*old.widthMm ||
        Math.abs(piece.heightMm-old.heightMm)>.025*old.heightMm;
    }),'adjacent variations '+(i-1)+' and '+i);
    prior=next;
  }
});

test('previous local editable forms still revise without substituting a different object',()=>{
  for(const prompt of ['An axolotl plush','A fitted rounded cover']) {
    const base=localDesign(prompt);
    const other=localDesign('Try another',base);
    assert.equal(base.objectName,other.objectName);
    assert.equal(base.scaleMm.height,other.scaleMm.height);
    assert.equal(sameDraftGeometry(draft(base),draft(other)),false);
  }
});
