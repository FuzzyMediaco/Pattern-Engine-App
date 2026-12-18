import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {draftLocalPattern} from '../src/local/construction';
import {localDesign} from '../src/atelier/localDesign';
import {closedSpan} from '../src/stitch/sizing';
import {purchaseCheck} from '../src/stitch/shopping';
import {exportBlockers} from '../src/utils/exportReadiness';
Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const inMm=(n:number)=>n*25.4;
function near(actual:number,expected:number,tolerance=.04){
 assert.ok(Math.abs(actual-expected)<=tolerance,actual+' is not within '+tolerance+' mm of '+expected);
}
const span=(xs:number[])=>Math.max(...xs)-Math.min(...xs);

test('Alder • crossing a front placket counts its overlap only once at the closed chest',()=>{
 const result=closedSpan([24,12.5,12.5].map(inMm),[inMm(1)],inMm(42));
 near(result.finishedMm,inMm(48));near(result.easeMm,inMm(6));
 assert.throws(()=>closedSpan([80,80],[161],100),/entire/);
});
test('Alder • recover dimensions from boxed pouch cuts and the top seam, independently of the zipper label',()=>{
 const spec=localDesign('A zip pouch');
 spec.scaleMm={width:inMm(8),height:inMm(5),depth:inMm(2)};
 spec.seamAllowanceMm=inMm(.5);
 if(spec.cloudDesign)spec.cloudDesign.proposal.dimensions={width:203.2,height:127,depth:50.8};
 const p=draftLocalPattern(spec);
 assert.deepEqual(exportBlockers(p),[]);
 assert.equal(p.pieces.length,2);
 for (const side of p.pieces){
   const cuts=side.seamAllowanceVerticesMm!,stitches=side.verticesMm;
   near(span(cuts.map(p=>p.x)),inMm(11));
   near(span(cuts.map(p=>p.y)),inMm(7));
   const [a,b,,c,d]=stitches;
   const half=Math.abs(d.y-c.y);
   near(Math.hypot(b.x-a.x,b.y-a.y),inMm(10));
   near(half*2,inMm(2));
   near(span(stitches.map(p=>p.x))-2*half,inMm(8));
   near(span(stitches.map(p=>p.y))-half,inMm(5));
 }
});
test('Alder • walk the 6-inch end of a bolster on the stitch line, not the cutting diameter',()=>{
 const spec=localDesign('A bolster');
 spec.scaleMm={width:inMm(18),height:inMm(6)};spec.seamAllowanceMm=12.7;
 const p=draftLocalPattern(spec);assert.deepEqual(exportBlockers(p),[]);
 const wall=p.pieces.find(piece=>piece.pieceKey==='wall')!;
 const end=p.pieces.find(piece=>piece.pieceKey==='cap')!;
 const expected=Math.PI*inMm(6);
 near(wall.widthMm,expected,.11);
 near(span(end.seamAllowanceVerticesMm!.map(p=>p.x)),inMm(7),.2);
 for(let k=1;k<=4;k++){
   const a=wall.verticesMm[k-1],b=wall.verticesMm[k];
   near(Math.hypot(b.x-a.x,b.y-a.y),expected/4);
 }
});
test('Alder • folded 11.825 inch half-collar does not fit a 20 inch roll',()=>{
 const p=draftLocalPattern(localDesign('A bomber jacket with a woven collar'));
 const w=inMm(11.825);
 const part={...p.pieces[0],name:'Test half-collar',cutQty:1,materialGroup:'Fusible',cutOnFold:true,mirror:false,
  foldEdgeStart:{x:0,y:0},foldEdgeEnd:{x:0,y:60},grainlineStart:{x:10,y:0},grainlineEnd:{x:10,y:50},
  seamAllowanceVerticesMm:[{x:0,y:0},{x:w,y:0},{x:w,y:60},{x:0,y:60}]};
 const sample={...p,pieces:[part]};
 assert.equal(purchaseCheck(sample,{Fusible:inMm(20)},0)[0].ok,false);
 assert.equal(purchaseCheck(sample,{Fusible:inMm(25)},3)[0].ok,true);
});
