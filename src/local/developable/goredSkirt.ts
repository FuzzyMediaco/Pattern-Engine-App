import {readAdjustment,pairedBand} from '../../engineering/bandAttachment';
import type {ConfirmedDraftSpec} from '../../types/pattern';
import {skirtFit} from '../../stitch/sizing';
import {strip,surface} from '../../stitch/trouserBlock';
import {line,rim} from '../graphBuilder';
import {part} from '../catalogSurface';
import {pt,type Edge,type Geometry} from './geometry';
import {edge,garmentKit,mm} from './garmentKit';

// Each copy owns an equal arc of sweep. The A-line block fixes its hip
// station independently of the lower flare. The full circle develops from
// one centre, so both the centre grain and each side seam walk the same drop.
export function draftGoredSkirt(spec:ConfirmedDraftSpec) {
  const {length,band,waist,hip,drop,hipDrop,opening,zipRun,sweep,count,circle,radius,angle}=skirtFit(spec);
  const half=angle/2, sine=Math.sin(half), cosine=Math.cos(half);
  const center=pt(0,drop-radius), rWaist=waist/(2*Math.PI);
  const wx=circle?rWaist*sine:waist/(2*count), wy=circle?center.y+rWaist*cosine:0;
  const hx=hip/(2*count), ex=radius*sine, ey=drop-radius*(1-cosine);
  if(ey<=hipDrop+30)throw Error('The flare leaves too little skirt below the hip. Increase the length or reduce the hem sweep.');
  const left=pt(-wx,wy),right=pt(wx,wy), leftFoot=pt(-ex,ey),rightFoot=pt(ex,ey);
  const hem:Edge={kind:'arc',id:'hem',to:leftFoot,center,radians:angle};
  // The waist runs from left to right. The hem runs right to left.
  const shape:Geometry=circle?{version:1,start:left,edges:[
    {kind:'arc',id:'waist',to:right,center,radians:-angle},
    {kind:'line',id:'right',to:rightFoot},hem,{kind:'line',id:'left',to:left},
  ]}:{version:1,start:left,edges:[
    {kind:'line',id:'waist',to:right},
    {kind:'cubic',id:'hipRight',control1:pt(wx,hipDrop*.28),control2:pt(hx,hipDrop*.7),to:pt(hx,hipDrop)},
    {kind:'line',id:'right',to:rightFoot},hem,{kind:'line',id:'left',to:pt(-hx,hipDrop)},
    {kind:'cubic',id:'hipLeft',control1:pt(-hx,hipDrop*.7),control2:pt(-wx,hipDrop*.28),to:left},
  ]};
  const size=spec.baseSize;
  const A=surface(size,'gore',circle?'Circle skirt gore':'Flared skirt gore',shape,count,
    'Number in sewing order from the back opening. The centre grain runs from the waist to the finished hem. Allow 12 mm for two narrow turns.',
    [pt(0,drop*.12),pt(0,drop*.8)]);
  const B=strip(size,'band','Folded waistband',waist,band*2,1,'Fold lengthwise. Both short ends meet at the zipper.');
  const C=strip(size,'bandCanvas','Waistband support',waist,band,1,'Cut without seam allowance. Fuse or baste to the outer half of the band.',true);
  const plan=readAdjustment(spec.options!);
  const tabs=plan?pairedBand(B,size,spec.seamAllowanceMm,plan):undefined;
  const kit=garmentKit(spec,[A.piece,B.piece,C.piece,...(tabs?.parts.map(p=>p.piece)??[])],[
    ...(tabs?.work.hardware??[]),
    {item:'Concealed zipper',spec:'Closed end, '+mm(opening)+' between stops. Shorten at the foot if necessary.',quantity:'1'},
    {item:'Thread',spec:'Matching all-purpose thread for the shell, band and zipper',quantity:'1 spool'},
  ],['Prewash the cloth. Allow for shrinkage. Check the waist, hip and length on a test garment.']);
  kit.step('Mark and staystitch the waist','Match the grain arrow to the selvedge. Transfer the hip level and zipper stops only to the indicated copies. Staystitch each waist just inside the allowance before handling the curved edges.',A);
  const support=kit.step('Support the band','Test the support on a scrap. Match it to the outer half of the band between the seam lines. Fuse following the manufacturer’s directions or baste. Press the lengthwise fold, then reopen.',B,C);
  if(tabs){
    kit.step('Lay out both adjusters','Unfold the waistband and work only on its supported outer half. Keep the inner half free. The folded edge will be the top when worn. Use a light, pliable support and test the layers on scrap first.',B,C);
    tabs.add('before',kit.step);
  }
  const sides=kit.step('Join the gores','With right sides together, sew each numbered right edge to the next left edge. Match the hip marks, finish the raw edges and press the seams open. Leave the first and last edges free at the back.',A);
  const attach=kit.step('Fit the waistband','Pin the supported long edge to the skirt waist with right sides together. Match each numbered interval to its gore. Sew at '+mm(spec.seamAllowanceMm)+' and press allowances into the band.',A,B);
  const zip=kit.step('Insert the back zipper','Open the zipper. With the coil facing the cloth, line up both top stops just below the pressed band fold. Use an invisible zipper foot to sew each tape to its marked edge for '+mm(opening)+'. Match the two band seams across the closed zipper. Keep the loose ends clear of the next seam.',A,B);
  const close=kit.step('Close the centre back','With the zipper closed, stitch from the lower stop to the hem, overlapping the last stitches slightly. Finish both seam allowances and press them open below the zipper. Check the open skirt passes over the full hip.',A);
  const inside=kit.step('Turn the inner band','Turn the inner half over the zipper ends, right sides together. Sew the short ends beside the coils. Grade the corners, turn and press. Fold the long edge in by the seam allowance, then slipstitch it over the waist seam. Check the zipper runs freely.',B);
  if(tabs&&plan){
    tabs.add('after',kit.step);
    kit.step('Check the release folds','Close the zipper and use the same buttonhole number on each side. Fold the extra fabric at each centre mark. Let the fold soften out towards the hip, without sewing it shut. With the first pair fastened, measure '+mm(waist-plan.travel)+' around the band. The last pair should measure '+mm(waist)+'. Check seated comfort and release both tabs before dressing.',A,B,...tabs.parts);
  }
  const finish=kit.step('Level and sew the hem','Hang the skirt overnight so bias edges can relax. Measure '+mm(length)+' from the band fold along the centre grain. Level the hem on the wearer. Ease the curve with a long stitch, press two 6 mm turns to the inside and stitch the inner fold.',A);
  return kit.build(g=>{
    const copies=Array.from({length:count},(_,i)=>i);
    const ring=copies.map(i=>edge(A,i,'waist'));
    const rightSide=(i:number)=>edge(A,i,circle?'right':'hipRight','right');
    const leftSide=(i:number)=>edge(A,i,'left',circle?'left':'hipLeft');
    const register={registerEnds:true};
    const same={...register,orientation:'same' as const};
    const a=rightSide(count-1),b=leftSide(0), ratio=zipRun/g.length(a);
    if(ratio>=1)throw Error('Shorten the zipper to leave room above the hem.');
    const openA=part(g,a,0,ratio),openB=part(g,b,1-ratio,1);
    g.join('Support along waist seam',edge(C,0,'outer'),edge(B,0,'outer'),support,{...same,overlay:'both'});
    g.finish(rim('bandCanvas',0,0,4),'finish','Support cut to stitch line',support,0);
    for(const i of copies){
      if(i<count-1)g.join('Gore seam '+(i+1),rightSide(i),leftSide(i+1),sides,register);
      g.join('Band interval '+(i+1),ring[i],rim('band',0,i/count,(i+1)/count),attach,same);
      g.finish(edge(A,i,'hem'),'hem','Two 6 mm turns',finish,12);
    }
    const topA=rim('band',0,1,1.5),topB=rim('band',0,3.5,4);
    g.join('Back zipper on band',topA,topB,zip,{...register,insertion:'Top of concealed zipper across both ends of the waistband.'});
    g.join('Back zipper below band',openA,openB,zip,{...register,insertion:'Concealed zipper to the lower stop.'});
    g.join('Back seam below zipper',part(g,a,ratio,1),part(g,b,0,1-ratio),close,register);
    g.finish(rim('band',0,1.5,3.5),'finish','Turn inner band edges',inside);
    g.opening('Zipper travel',[topA,openA],opening,zip);
    g.opening('Dressing clearance',[edge(B,0,'outer'),openA,openB],spec.measurements!.hip+40,close);
    g.dimension('Fold the band',waist,[{ref:line('band',0,[pt(0,band),pt(waist,band)])}],'exact','Band fold');
    g.dimension(plan?'Released waist':'Finished waist',waist,ring.map(ref=>({ref})));
    if(tabs&&plan){
      tabs.work.declare(g);
      // Each setting subtracts the distance still folded away on both
      // sides. Read the actual registered adjustment lines from the cuts.
      const takeUp=g.data.measures.filter(m=>/^Adjustment [12] travel$/.test(m.label));
      if(takeUp.length!==2)throw Error('The band needs two matching adjustment intervals.');
      g.dimension('Finished waist',waist-plan.travel,[...ring.map(ref=>({ref})),
        ...takeUp.map(m=>({ref:m.terms[0].ref,factor:-1}))]);
    }
    g.dimension('Waist to finished hem',length,[{ref:topA},{ref:line('gore',0,[A.place(pt(0,0)),A.place(pt(0,drop))])}]);
    const hipLine=circle?Array.from({length:65},(_,i)=>{
      const a=half*(i/32-1), r=rWaist+hipDrop;
      return A.place(pt(r*Math.sin(a),center.y+r*Math.cos(a)));
    }):[A.place(pt(-hx,hipDrop)),A.place(pt(hx,hipDrop))];
    g.dimension('Full hip',hip,copies.map(i=>({ref:line('gore',i,hipLine)})),'exact','Hip line');
    g.dimension('Hem sweep',sweep,copies.map(i=>({ref:edge(A,i,'hem')})));
  });
}
