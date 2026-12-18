import type {AssemblyStep,ConfirmedDraftSpec,PatternPiece,Point2D} from '../types/pattern';
import {GraphBuilder,line,rim} from '../local/graphBuilder';
import {distance,pt} from '../local/developable/geometry';
import {strip,trouserBlock,type Surface} from './trouserBlock';
import {waistPlan} from './trouserWaist';
import type {TrouserPlan} from './plan';

const mm=(value:number)=>+value.toFixed(2)+' mm';
const names={
  sides:'Join the outside seams',inside:'Sew each inside leg',crotch:'Nest the legs and sew the rise',
  join:'Close the band side seams',attach:'Join the band to the trousers',inner:'Close the inner band edge',
  hems:'Press and sew the plain hems',support:'Support the buttons',shield:'Cover the inside buttons',
  tab:'Make the two button tabs',anchor:'Anchor the tabs over the pleats',thread:'Thread the two back channels',
  adjust:'Check every setting and the release'
};
function path(s:Surface,copy:number,edge:string,end=edge){
  const a=s.ranges.get(edge)!,b=s.ranges.get(end)!;
  return rim(s.piece.pieceKey,copy,a.start,b.end);
}

export function trouserParts(m:TrouserPlan,spec:ConfirmedDraftSpec) {
  const w=waistPlan(m),size=spec.baseSize;
  const {front:A,back:B,hip,thigh}=trouserBlock(size,m,w);
  const buttons=m.adjuster==='buttons',tabs=m.adjuster==='tabs',hardware=buttons||tabs;
  const C=strip(size,'waistFront','C · Smooth front band',w.front,2*w.depth,1,
    'Fold lengthwise. Transfer the centre and side marks. The edge nearest the inner lettering folds to the inside.');
  const D=strip(size,'waistBack',buttons?'D · Channel back band':tabs?'D · Pleated back band':'D · Back band',w.rear,2*w.depth,1,
    'Fold lengthwise. Align the centre with the back rise.'+(buttons?' Mark the two side exits on the inner half.':''));
  const E=buttons?strip(size,'buttonShield','E · Soft button cover',w.shieldLength,36,2,
      'Turn and stitch the raw edges. Attach at the long top edge only. Lift the cover to adjust.')
    :tabs?strip(size,'waistTab','E · Release tab',w.tabLength,w.tabWidth,2,
      'Turn and stitch the raw edges. Buttonholes run across the tab. The anchor end is the one without holes.'):undefined;
  const F=hardware?strip(size,'buttonBacking','F · Button backing',30,30,2,
    'Cut to size. No seam allowance. Centre this on the wrong side behind each button.',true):undefined;
  const G=tabs?strip(size,'tabBacking','G · Buttonhole support',w.tabLength,w.tabWidth,2,
    'Cut to the finished tab outline. Centre on each tab inside the allowances.',true):undefined;
  const pieces:PatternPiece[]=[A.piece,B.piece,C.piece,D.piece,...(E&&F?[E.piece,F.piece]:[]),...(G?[G.piece]:[])];
  const steps:AssemblyStep[]=[];
  function step(title:string,instruction:string,...surfaces:Surface[]){
    const entries=surfaces.length?surfaces.map(s=>s.piece):pieces;
    steps.push({stepNumber:steps.length+1,title,instruction,piecesUsed:entries.map(p=>p.name),
      pieceKeysUsed:entries.map(p=>p.pieceKey),diagramSvg:''});
  }
  const allowance=mm(spec.seamAllowanceMm),placement=m.position==='under'?'below the bump':m.position==='over'?'above the bump':'at the natural waist';
  step('Measure for a seated fit','Tie a soft tape '+placement+' at the intended top edge. Check it both seated and standing. Measure the fullest seat and one thigh. On comfortable trousers measure each rise along its centre seam from band top to crotch crossing and the inside leg from crossing to finished hem.',A,B,C,D);
  step('Baste a first pair','Make a fitting shell in inexpensive cloth with similar drape. Temporarily stitch the side, inside and curved seams, then pin the band, keeping its release free. Sit, walk and bend. Check the seat, rise and hem. Correct the paper before buying final fabric. Never use tight elastic to force the fit.',A,B,C,D);
  step('Transfer the marks','Wash and press a test scrap as you plan to care for the finished trousers. Print at actual size and check calibration. Cut mirrored legs on grain. Mark the side, waist, leg midpoint and crotch points on both faces. The fabric face you want seen is the right side. Try a 2.5 mm straight stitch with a universal 80/12 needle.');
  step(names.sides,'Pair a front with its matching back, right sides together. Match waist, hip and lower leg marks. Sew each outer leg from waist to hem with a '+allowance+' seam. Finish raw edges with zigzag and press the seam open.',A,B);
  step(names.inside,'Fold each leg right sides together. Match crotch tips and mid-leg notches and sew the inside seam at '+allowance+' from the fork to the hem. Finish and press.',A,B);
  step(names.crotch,'Turn one leg right side out. Slip it inside the other, right sides touching. Align the inseams. Sew the continuous U from front waist through the crossing to back waist at '+allowance+'. Reinforce the curve with a second row 2 mm inside the allowance. Finish together and turn out.',A,B);
  if(E&&F){
    step(names.support,'Test the support on a scrap. Place each backing behind its front button on the wrong side of the '+(buttons?'inner':'outer')+' layer, 26 mm from each side seam and halfway down the 40 mm band. Fuse as directed or hand baste. Mark the centre through both layers.',C,F);
    if(tabs&&G)step(names.tab,'Fuse or baste G to the wrong side of E inside the seam lines. Zigzag the raw edges, turn all allowances to the wrong side and stitch them down. Before opening a hole, test one with the actual button. Sew '+w.settings.length+' buttonholes across each tab at '+mm(m.pitch)+' spacing. Stop the seam ripper with pins at the bar tacks and open between the stitches.',E,G);
  }
  step(names.join,'With right sides together, join C to D at both short ends at '+allowance+'. '+(buttons?'On the inside half, skip the marked 26 mm gap at each side. Backstitch at both ends. Press open and stitch around each gap to secure the edges without closing it. ':'Press open. ')+'Press the long fold wrong sides together. Open the fold again.',C,D);
  if(E&&buttons)step(names.shield,'Sew low-profile buttons to the inner front through their supports only. Finish all cover edges with zigzag, turn allowances under and stitch down. Attach only the cover’s upper edge on the inner front. Check both exits and leave room to lift each cover.',E,C);
  step(names.attach,'Pin the outer long edge to the trouser waist right sides together. Match centre front, side seams and centre back. Sew at '+allowance+' without stretching. Press the allowances up into the band.',A,B,C,D);
  if(E&&tabs)step(names.anchor,'Sew one 12 mm button over each front backing. On the outside back band set the tab ends at the anchor marks, tails pointing toward the sides. Sew the short ends with two reinforced rows. Keep all tab ends free. Leave the folds open until the lower band edge is sewn.',E,C,D,B);
  step(names.inner,'Fold along the centre crease. Press the remaining raw edge under by '+allowance+' and pin over the waist seam. Baste and stitch close to that folded edge. '+(buttons?'Leave the marked 80 mm gap at centre back for threading. Keep both side exits open.':'Keep any release tabs and all loose folds out of the stitching.'),C,D);
  if(buttons)step(names.thread,'Cut two '+mm(w.elasticCut)+' lengths of 20 mm buttonhole elastic, aligning '+w.settings.length+' slots on each. Leave '+mm(w.tail)+' beyond the last slot. Mark the anchor '+mm(w.pathMin)+' from the first slot toward the cut end. Fasten a safety pin to each anchor end. Feed from each side exit to the 80 mm back gap. Pull out the ends just enough to remove both pins. Check the tapes lie flat. Match anchor marks at centre back, leaving 15 mm beyond each. Stitch two reinforced rows through the band and both tapes. Bring slots forward onto the buttons and tuck tails under covers.',C,D);
  step(names.adjust,(tabs?'Match the 24 mm reference on each side to the same numbered pleat line. Fold the excess back under the tab and let it taper out over the hip. Use the matching buttonholes on the tabs. Keep the pleats free to open. ':'')+(hardware?'Try paired settings '+w.settings.map(v=>+v.toFixed(2)).join(', ')+' mm in order. Use the same hole both sides. Unbutton both sides to dress. ':'')+'Check the opening passes the seat with room to spare. The released cloth measures '+mm(w.released)+'. Test sitting, movement and access. '+(buttons?'Slot distances are nominal. Check stretch, recovery and comfort on a sample. Keep both tails reachable.':'Ensure the side seams hang straight.'),C,D,...(E?[E]:[]));
  if(buttons)step('Finish the threading gap','Once the settings work and both safety pins are out, slipstitch the 80 mm gap closed by hand. Avoid catching elastic. Keep both side exits free and test the release again.',D);
  step(names.hems,'Level the hems with shoes on. On each leg press 10 mm to the wrong side and then 20 mm. Sew close to the inner fold. Press the front crease up the marked grain below the hip. Try sitting once more.',A,B);

  function declare(g:GraphBuilder){
    const mark=(key:string,i:number,label:string,points:Point2D[])=>{
      const ref=line(key,i,points);
      g.dimension(key+' '+label+' '+(i+1),points.slice(1).reduce((n,p,j)=>n+distance(p,points[j]),0),[{ref}],'exact',label);
    };
    for(const leg of [A,B]){
      const k=leg.piece.pieceKey;
      g.join(k===A.piece.pieceKey?'Front rise':'Back rise',path(leg,0,'fork','rise'),path(leg,1,'fork','rise'),names.crotch,
        {orientation:'same',registerEnds:true});
      mark(k,0,'Press crease',leg.crease);
      mark(k,1,'Press crease',leg.crease);
      mark(k,1,'Seat level',leg.hipLine);
      mark(k,1,'Fork level',leg.thighLine);
    }
    g.dimension('Finished seat',hip,[A,B].map(l=>({ref:line(l.piece.pieceKey,0,l.hipLine),factor:2})),'exact','Seat level');
    g.dimension('Finished leg at fork',thigh,[A,B].map(l=>({ref:line(l.piece.pieceKey,0,l.thighLine)})),'exact','Fork level');
    g.dimension('Finished hem',m.hem,[A,B].map(l=>({ref:path(l,0,'hem')})));
    for(const [i,side] of ['Right','Left'].entries()){
      const mask={orientation:'same' as const,registerEnds:true};
      g.join(side+' upper side',path(A,i,'hip','seat'),path(B,i,'hip','seat'),names.sides,mask);
      g.join(side+' lower side',path(A,i,'outer','outerLand'),path(B,i,'outer','outerLand'),names.sides,mask);
      g.join(side+' inseam',path(A,i,'innerLand','inner'),path(B,i,'innerLand','inner'),names.inside,mask);
      for(const [leg,band,rear] of [[A,C,false],[B,D,true]] as const){
        g.finish(path(leg,i,'hem'),'hem','Double turn 10 plus 20 mm',names.hems,30);
        g.dimension(side+' '+leg.piece.name+' inside length',m.inseam,[{ref:path(leg,i,'innerLand','inner')}]);
        const half=(i===0)!==rear;
        g.join(side+(rear?' back':' front')+' waist',path(leg,i,'waist'),
          rim(band.piece.pieceKey,0,half?.5:0,half?1:.5),names.attach,
          {orientation:half?'same':'opposite',registerEnds:true});
      }
      // Both unfolded bands go left to right as viewed from their own right sides.
      // A side join therefore connects the right edge of one to the left of the other.
      const right=i===0?C:D,left=i===0?D:C;
      const segment=(n:number,start:number,end:number)=>{
        const l=start/(2*w.depth),h=end/(2*w.depth);
        const r=rim(right.piece.pieceKey,0,1+l,1+h),s=rim(left.piece.pieceKey,0,4-h,4-l);
        if(n!==1)g.join(side+' band seam '+n,r,s,names.join);
        else{
          for(const ref of [r,s])g.finish(ref,'opening','Finish exit edge',names.join);
          g.opening(side+' elastic exit',[s],w.elasticWidth+4,names.join);
        }
      };
      if(buttons){
        const a=w.slotStart+w.depth,b=w.slotEnd+w.depth;
        segment(0,0,a);segment(1,a,b);segment(2,b,2*w.depth);
      }else segment(0,0,2*w.depth);
      if(E&&F){
        const c=C.piece.pieceKey,d=D.piece.pieceKey,e=E.piece.pieceKey,f=F.piece.pieceKey;
        const x=(n:number)=>i===0?w.front-n:n;
        const z=(n:number)=>i===0?n:w.rear-n;
        const bx=x(w.button),by=buttons?60:20;
        mark(c,0,side+' button',[pt(bx-3,by),pt(bx+3,by)]);
        g.join(side+' button backing',line(f,i,[pt(0,15),pt(30,15)]),line(c,0,[pt(bx-15,by),pt(bx+15,by)]),names.support,{orientation:'same'});
        g.finish(rim(f,i,0,4),'finish','Cut support without allowances',names.support,0);
        if(buttons){
          g.join(side+' shield',path(E,i,'outer'),line(c,0,[pt(x(0),42),pt(x(w.shieldLength),42)]),names.shield,
            {orientation:i===0?'opposite':'same'});
          g.finish(rim(e,i,1,4),'finish','Turn and secure cover edges',names.shield);
        }else{
          if(!G)throw Error('Missing support for tab holes.');
          const support=G.piece.pieceKey;
          const along=[pt(0,13),pt(w.tabLength,13)];
          g.join(side+' tab support',line(support,i,along),line(e,i,along),names.tab,{orientation:'same'});
          g.finish(rim(support,i,0,4),'finish','Support to tab size',names.tab,0);
          g.join(side+' anchor',path(E,i,'left'),line(d,0,[pt(z(w.anchor),7),pt(z(w.anchor),33)]),names.anchor);
          g.finish(rim(e,i,0,3),'finish','Turn and stitch tab',names.tab);
          mark(d,0,side+' pleat base',[pt(z(24),0),pt(z(24),40)]);
          for(const [n,setting] of w.settings.entries()){
            const center=w.anchor+w.button-w.take+n*w.pitch;
            mark(e,i,'Hole '+(n+1),[pt(center,5.5),pt(center,20.5)]);
            const lineX=z(24+w.take-(setting-w.closed)/2);
            mark(d,0,side+' pleat '+(n+1),[pt(lineX,0),pt(lineX,40)]);
          }
        }
      }
    }
    for(const [leg,band,rise] of [[A,C,m.frontRise],[B,D,m.backRise]] as const) {
      const key=band.piece.pieceKey,x=band.piece.widthMm/2;
      g.finish(path(band,0,'inner'),'finish','Turn edge over waist seam',names.inner);
      g.dimension(leg.piece.name+' rise including band',rise,[{ref:path(leg,0,'fork','rise')},{ref:line(key,0,[pt(x,0),pt(x,w.depth)])}]);
      mark(key,0,'Fold inside',[pt(0,w.depth),pt(2*x,w.depth)]);
      mark(key,0,band===D&&buttons?'Anchor tapes':'Centre',[pt(x,0),pt(x,w.depth*2)]);
    }
    if(buttons)g.opening('Threading access',[rim(D.piece.pieceKey,0,2.5-40/w.rear,2.5+40/w.rear)],80,'Finish the threading gap');
    const ring=[C,D].map(b=>path(b,0,'outer'));
    g.dimension('Released woven band',w.released,ring.map(ref=>({ref})));
    g.opening('Dressing clearance',ring,m.seat+50,names.adjust);
  }
  return {w,pieces,steps,declare,hip,thigh};
}
