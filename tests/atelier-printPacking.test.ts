import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { localDesign } from '../src/atelier/localDesign';
import { localSurface } from '../src/atelier/localSurface';
import { draftLocalPattern } from '../src/local/construction';
import { buildIntakeSpec } from '../src/local/intake';
import { fittedSkirt } from '../src/local/developable/fit';
import type { PatternPiece } from '../src/types/pattern';
import { buildStandaloneSvg, packPatternPieces, paperManifest, planReprint } from '../src/utils/patternExporter';
import { paperPair, reusablePaperTemplates } from '../src/utils/printTemplates';

Object.assign(globalThis, { DOMParser, XMLSerializer, document: { implementation: new DOMImplementation() } });
const formats=['letter','a4','a0'] as const;
const options={multiSize:false,showSeamAllowance:true};
const jacket='A tan canvas bomber jacket with corduroy collar, silk lining and inside zip pocket';
const draft=(brief:string)=>draftLocalPattern(localDesign(brief));

function checkClearance(pieces:PatternPiece[], width?:number) {
  const board=packPatternPieces(pieces,width);
  assert.equal(board.slots.length,pieces.length);
  for(const [i,{piece,x,y,bounds:b}] of board.slots.entries()) {
    assert.equal(piece,pieces[i]);
    assert.ok(b.top>=127 || b.left>=416, 'Clear the title, calibration and plotter map');
    assert.ok(b.left>0 && b.top>0 && b.right<board.totalWidthMm && b.bottom<board.totalHeightMm);
    for(const other of board.slots.slice(0,i)) {
      const a=other.bounds;
      assert.ok(a.right<b.left || a.left>b.right || a.bottom<b.top || a.top>b.bottom,
        piece.pieceKey+' touches '+other.piece.pieceKey);
    }
    const points=[
      ...piece.verticesMm,...piece.seamAllowanceVerticesMm??[],piece.grainlineStart,piece.grainlineEnd,
      ...piece.constructionMarks?.flatMap(m=>m.points)??[],...piece.notches,
      ...piece.gradedContours.flatMap(g=>[...g.points,...g.cutPoints??[],...g.constructionMarks?.flatMap(m=>m.points)??[],
        ...g.darts?.flatMap(d=>[d.tip,d.leg1,d.leg2])??[]]),
    ];
    for(const p of points)assert.ok(x+p.x>b.left && x+p.x<b.right && y+p.y>b.top && y+p.y<b.bottom,piece.pieceKey);
    if(paperPair(piece))assert.ok(b.bottom-y-piece.heightMm>=18);
  }
  return board;
}

test('each medium uses at most the previous number of tiles and preserves the upright master',()=>{
  const radial=draftLocalPattern(localSurface('radial','An orange octopus','#dd7241','in',undefined,0));
  // Actual tile counts in the previous PDF set, excluding covers and indexes.
  for(const [p,reuseTemplates,baseline] of [
    [draft('a three-piece suit'),false,[163,159,9]],
    [draft(jacket),false,[53,50,4]],
    [draft('A pair of woven trousers'),false,[30,34,3]],
    [draft('A zip pouch'),false,[6,8,1]],
    [radial,false,[60,62,4]],
    [radial,true,[44,40,3]],
  ] as const){
    const before=JSON.stringify(p.pieces);
    const pieces=reuseTemplates?reusablePaperTemplates(p.pieces):p.pieces;
    const board=checkClearance(pieces);
    const counts=formats.map((format,i)=>{
      const map=paperManifest(p,format,{...options,reuseTemplates});
      assert.ok(map.tiles.length<=baseline[i],p.title+' '+format);
      assert.deepEqual(map.templates.map(t=>[t.id,t.x,t.y]),board.slots.map(s=>[s.piece.pieceKey,s.x,s.y]));
      assert.deepEqual(map.templates.flatMap(t=>t.parts.map(c=>c.id)).sort(),p.pieces.map(c=>c.pieceKey).sort());
      for(const tile of map.tiles)for(const neighbor of tile.neighbors)
        assert.ok(map.tiles.some(q=>q.code===neighbor && q.neighbors.includes(tile.code)));
      return map.tiles.length;
    });
    assert.ok(counts.some((n,i)=>n<baseline[i]),p.title+' should use fewer sheets');
    assert.equal(JSON.stringify(p.pieces),before);
  }
});

test('nested sizes keep their negative coordinates, marks and cut lines at identical SVG and board origins',()=>{
  const fit={bodyWaist:760,bodyHip:980,waistEase:20,hipEase:50,length:620,hipDrop:190,zipper:200,confirmed:true};
  const p=draftLocalPattern({...buildIntakeSpec('components','component design','mm'),
    gradingStyle:'multi-size',componentDesign:fittedSkirt(fit),
    componentSizes:[{label:'Large',design:fittedSkirt({...fit,bodyWaist:850,bodyHip:1080})}]});
  const nested={...options,multiSize:true};
  const layout=checkClearance(p.pieces);
  const svg=buildStandaloneSvg(p,nested);
  const groups=new DOMParser().parseFromString(svg,'image/svg+xml').getElementsByTagName('g');
  for(const {x,y,piece} of layout.slots) {
    const g=Array.from(groups).find(g=>g.getAttribute('data-piece-key')===piece.pieceKey);
    assert.equal(g?.getAttribute('transform'),'translate('+x+' '+y+')');
    for(const grade of piece.gradedContours){
      assert.ok(grade.cutPathD && svg.includes(grade.cutPathD));
      assert.ok(grade.marksPathD && svg.includes(grade.marksPathD));
    }
  }
});

test('cached layouts rebind artwork and invalidate on geometry and width changes',()=>{
  const p=draft('A zip pouch');
  const a=checkClearance(p.pieces);
  const code=()=>paperManifest(p,'letter',options).registration;
  const initial=code();
  assert.notEqual(initial,paperManifest(p,'a4',options).registration);
  const first=a.slots[0].bounds.left;
  a.slots[0].bounds.left=-999;
  p.pieces[1]={...p.pieces[1],name:'Revised label'};
  assert.equal(checkClearance(p.pieces).slots[0].bounds.left,first);
  assert.equal(code(),initial);
  p.pieces[1].widthMm+=130;
  assert.notEqual(code(),initial);
  assert.ok(checkClearance(p.pieces,540).totalWidthMm<=540);
});

test('more than 48 mixed rectangles still respect stock bounds, clearance and stable order',()=>{
  const source=draft('A zip pouch').pieces[0];
  const pieces=Array.from({length:59},(_,i)=>({...source,pieceKey:'item-'+i,
    widthMm:source.widthMm+(i*31)%206,heightMm:source.heightMm+(i*71)%134}));
  const packed=checkClearance(pieces,690);
  assert.ok(packed.totalWidthMm<=690);
  assert.deepEqual(packPatternPieces(structuredClone(pieces),690),packed);
});

test('replacement pages identify the matching board even when the pattern issue changes',()=>{
  const before=draft(jacket);
  const after=draftLocalPattern(localDesign('Make the inside pocket opening half an inch shorter',before.draftSpec));
  const oldBoard=paperManifest(before,'letter',options).registration;
  const plan=planReprint(before,after,'letter',options);
  assert.equal(plan.mode,'some');
  assert.notEqual(plan.previousIssue,plan.issue);
  assert.equal(oldBoard,paperManifest(after,'letter',options).registration);
  assert.ok(plan.layout.includes('Board '+oldBoard));
  assert.match(plan.reason,/board code/);
});
