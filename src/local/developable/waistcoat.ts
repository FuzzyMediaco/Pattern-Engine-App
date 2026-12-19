import type {ConfirmedDraftSpec} from '../../types/pattern';
import {line,rim} from '../graphBuilder';
import {part} from '../catalogSurface';
import {strip,surface,type Surface} from '../../stitch/trouserBlock';
import {distance,pt,type Edge,type Point} from './geometry';
import {straight,outline} from './setInBlock';
import {edge,garmentKit,mm} from './garmentKit';

const cubic=(id:string,control1:Point,control2:Point,to:Point):Edge=>({kind:'cubic',id,control1,control2,to});
const mix=(a:Point,b:Point,f:number)=>pt(a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*f);

/** Shape a sleeveless bodice from shoulder, neck, underarm and waist.
 * Front and back use the same side rail. The facing and body lining partition
 * the front at the actual shoulder split and hem point. */
export function vestBlock(spec:ConfirmedDraftSpec){
  const m=spec.measurements!,o=spec.options!;
  const chest=(m.chest+Number(o.vestEaseMm))/4,waist=(m.waist+Number(o.vestWaistEaseMm))/4;
  const waistY=m.hpsToWaistBack,underarm=waistY-m.waistToArmpit+10;
  const dart=Math.max(6,Math.min(18,(chest-waist)*.35));
  const neck=pt(m.neck*.205,0),reach=m.shoulderToShoulder/2-23;
  const shoulder=pt(reach,(reach-neck.x)*Math.tan(m.shoulderSlope*Math.PI/180));
  const split=mix(neck,shoulder,.32),pit=pt(chest,underarm);
  const low=pt(waist+dart,waistY),hem=pt(waist+dart+Math.max(12,(m.hips-m.waist)*.08),waistY+70);
  const overlap=18,center=pt(-overlap,underarm-8),tip=pt(waist*.23,waistY+106);
  const frontFoot=pt(-overlap,waistY+48),inner=pt(37,underarm+15);
  if(![chest,waist,underarm,dart,neck.x,reach,shoulder.y,hem.x].every(Number.isFinite)||
     Number(o.vestEaseMm)<30||Number(o.vestWaistEaseMm)<20||waist<148||chest<165||reach-neck.x<60||
     shoulder.y<0||underarm<shoulder.y+85||waistY-underarm<120||chest-waist>100||waist-chest>55)
    throw Error('Check the shoulder slope, armhole depth, chest and waist. Leave at least 30 mm chest and 20 mm waist ease for the vest.');
  const side=[
    cubic('sideWaist',pt(pit.x,underarm+65),pt(low.x,waistY-48),low),
    cubic('sideHem',pt(low.x,waistY+25),pt(hem.x-5,hem.y-12),hem),
  ];
  const arm=(front:boolean)=>cubic('armhole',pt(reach-(front?20:5),shoulder.y+70),
    pt(chest-(front?96:76),underarm-9),pit);
  const point=straight('point',tip),corner=straight('corner',frontFoot),opening=straight('front',center);
  const neckline=straight('neck',neck);
  const front=outline(center,[neckline,straight('shoulder',shoulder),arm(true),...side,point,corner,opening]);
  const facing=outline(center,[neckline,straight('shoulder',split),straight('innerV',inner),straight('innerFront',tip),corner,opening]);
  const lining=outline(split,[straight('shoulder',shoulder),arm(true),...side,point,straight('facingFront',inner),straight('facingV',split)]);
  const back=(extra:number)=>{
    const start=pt(0,m.neck*.062);
    return outline(start,[cubic('neck',pt(neck.x*.5,start.y),pt(neck.x*.9,9),neck),straight('shoulder',shoulder),
      arm(false),...side,straight('hem',pt(0,hem.y)),...(extra?[
        straight('pleatHem',pt(-extra,hem.y)),straight('center',pt(-extra,start.y)),straight('pleatNeck',start)
      ]:[straight('center',start)])]);
  };
  const dartX=waist*.42, pocketX=dartX+dart/2+12,pocketY=waistY-71;
  const mouth=Math.floor(Math.min(105,waist+dart-pocketX-15)),welt=9,depth=102;
  if(mouth<60)throw Error('The waistcoat pocket conflicts with the dart. Check the waist measurement and ease.');
  return {front,facing,lining,back:back(0),backLining:back(12),dart,dartX,waist,waistY,chest,underarm,overlap,
    shoulder,neck,split,hem,tip,center,pocketX,pocketY,mouth,welt,depth};
}

export function draftWaistcoat(spec:ConfirmedDraftSpec){
  const b=vestBlock(spec),size=spec.baseSize;
  const {waistY,waist,dart,dartX,underarm,hem,pocketX,pocketY,mouth,welt,depth}=b;
  const grain:[Point,Point]=[pt(waist*.67,underarm+13),pt(waist*.67,hem.y-32)];
  const facingGrain:[Point,Point]=[pt(16,underarm+20),pt(16,waistY+10)];
  const main=surface(size,'vestFront','Pointed front',b.front,2,'Mark the V point, dart, pocket lines and overlap.',grain,true);
  const back=surface(size,'vestBack','Shaped back',b.back,2,'Join at centre back.',grain,true);
  const facing=surface(size,'vestFacing','Front facing',b.facing,2,'Match the V and the pointed hem.',facingGrain,true);
  const support=surface(size,'vestSupport','Facing support',b.facing,2,'Cut without seam allowance. Centre inside the facing seam lines.',facingGrain,true,true);
  const lining=surface(size,'vestLining','Front lining',b.lining,2,'Join to the shaped inner edge of the facing.',grain,true);
  const inner=surface(size,'vestBackLining','Back lining',b.backLining,2,'Keep 12 mm on each half for a movement pleat.',grain,true);
  const lip=strip(size,'vestWelt','Pocket welt',mouth,2*welt,2,'Fold lengthwise to form the lower pocket lip.');
  const bag=strip(size,'vestBag','Pocket bag',mouth,2*depth+welt,2,'Fold at the bottom mark. The longer face meets the upper lip.');
  for(const s of [lining,inner,bag]){
    s.piece.fabricZone='Lining';
    s.piece.materialSpec='Lightweight woven lining or pocketing';
  }
  for(const s of [main,back,lining,inner]){
    const leg1=s.place(pt(dartX-dart/2,waistY)),leg2=s.place(pt(dartX+dart/2,waistY));
    s.piece.darts=[waistY-Math.min(138,(waistY-underarm)*.79),waistY+55].map(y=>({leg1,leg2,tip:s.place(pt(dartX,y))}));
  }
  const all=[main,back,facing,support,lining,inner,lip,bag];
  const pieces=all.map(s=>s.piece);
  const kit=garmentKit({...spec,targetDimensionsSummary:'Waistcoat chest '+mm(b.chest*4)+', waist '+mm(waist*4)+' after dart take-up. Allow '+mm(2*b.overlap)+' front overlap.'},pieces,
    [{item:'Buttons',spec:'14 mm flat buttons for 17 mm buttonholes',quantity:'5 plus a spare'},
     {item:'Thread',spec:'Matching thread for the shell and lining',quantity:'1 spool'}],
    ['Cut one mirrored pair per template on straight grain. Check the V depth and trouser band coverage on a toile.']);
  const fuse=kit.step('Support the opening','Test on a scrap, then apply support to the wrong side of each facing. Keep it inside the seam allowances. Mark the centre line 18 mm in from the front edge.',facing,support);
  const darts=kit.step('Shape the waist','Fold each marked dart right sides together. Sew from the centre to each tip and tie off. Press toward centre front or back over a rounded pad. Repeat on the lining.',main,back,lining,inner);
  const pocket=kit.step('Set the horizontal welts','Make a sample before slashing. Fold the welt right sides together and sew the ends. Turn, press and match both long edges to the lower line. Sew the short face of the bag through the same seam. Sew the long face to the upper line. Stop exactly at the marks. Slash between the lines and clip diagonally into each corner without cutting thread. Push the bag through and press the welt up.',main,lip,bag);
  const bags=kit.step('Close the pocket bags','Turn back each corner triangle. Stitch it to its welt end and the top of the bag. Fold the bag to match its bottom mark, then sew the sides, keeping the front clear. Test that the opening is free.',main,lip,bag);
  const shell=kit.step('Join the shoulders and back','Sew the centre back seam, then sew each front shoulder to its matching back. Press open. Leave side seams free.',main,back);
  const inside=kit.step('Assemble the lining','Join the facing to its lining at the inner edge. Sew the centre back of the lining above and below the marked 120 mm turning gap. Press the extra 12 mm on each half into a movement pleat. Tack it at neck and hem. Match the shoulder division and join shoulders.',inner,facing,lining);
  const turn=kit.step('Turn through the shoulders','Place shell and lining right sides together. Sew along the front, V, neck and both armholes. Clip concave curves. Grade the V and pull the fronts through the open shoulder tunnels. Press with the seam rolled slightly inside.',main,back,inner,lining,facing);
  const sides=kit.step('Match the sides','Right sides together, join each side from shell hem through the underarm and down to lining hem. Match armhole seams exactly and press open.',main,back,lining,inner);
  const close=kit.step('Turn the pointed hem','Through the back lining gap, pull each hem section out in turn. Sew right sides together, matching waist darts and points. Trim the tips and turn through the gap. Press before slipstitching the opening closed.',main,back,facing,lining,inner);
  const buttons=kit.step('Work the front closure','Baste the 36 mm overlap and check the fit over the trouser band. Test a horizontal 17 mm buttonhole on a scrap. Work the five holes on the wearer’s left and attach buttons to the right at the matching centre marks.',main,facing);
  return kit.build(g=>{
    const same={orientation:'same' as const,registerEnds:true};
    const key=(s:Surface)=>s.piece.pieceKey;
    const at=(s:Surface,i:number,...points:Point[])=>line(key(s),i,points.map(s.place));
    g.join('Centre back',edge(back,0,'center'),edge(back,1,'center'),shell,same);
    const center=edge(inner,0,'center'),gap=60/g.length(center);
    for(const [i,[a,z]] of [[0,.5-gap],[.5-gap,.5+gap],[.5+gap,1]].entries()){
      const A=part(g,center,a,z),B=part(g,edge(inner,1,'center'),a,z);
      g.join('Back lining '+(i+1),A,B,i===1?close:inside,same);
      if(i===1)g.opening('Turn through back lining',[A],120,inside);
    }
    const atShoulder=distance(b.split,b.neck)/distance(b.shoulder,b.neck);
    for(const copy of [0,1]){
      const side=copy?'Right ':'Left ';
      const join=(name:string,s:Surface,id:string,t:Surface,to:string,step:string)=>
        g.join(side+name,edge(s,copy,id),edge(t,copy,to),step,same);
      for(const s of [main,back,lining,inner])for(const [i,d] of s.piece.darts.entries()){
        g.join(side+s.piece.name+' dart '+(i+1),line(key(s),copy,[d.leg1,d.tip]),line(key(s),copy,[d.leg2,d.tip]),darts,same);
      }
      g.finish(rim(key(support),copy,0,support.piece.verticesMm.length),'finish','Support inside seam',fuse,0);
      g.join(side+'opening support',edge(support,copy,'front'),edge(facing,copy,'front'),fuse,{...same,overlay:'both'});
      join('shoulder',main,'shoulder',back,'shoulder',shell);
      const shoulder=edge(inner,copy,'shoulder');
      g.join(side+'faced shoulder',edge(facing,copy,'shoulder'),part(g,shoulder,0,atShoulder),inside,same);
      g.join(side+'lining shoulder',edge(lining,copy,'shoulder'),part(g,shoulder,atShoulder,1),inside,same);
      g.join(side+'facing to lining',edge(facing,copy,'innerV','innerFront'),edge(lining,copy,'facingFront','facingV'),inside,{registerEnds:true});
      g.join(side+'side seam',edge(main,copy,'sideWaist','sideHem'),edge(back,copy,'sideWaist','sideHem'),sides,same);
      g.join(side+'lining side seam',edge(lining,copy,'sideWaist','sideHem'),edge(inner,copy,'sideWaist','sideHem'),sides,same);
      for(const [a,z] of [[main,lining],[back,inner]] as const)join(a.piece.name+' armhole',a,'armhole',z,'armhole',turn);
      for(const [a,z] of [[main,facing],[back,inner]] as const)join(a.piece.name+' neckline',a,'neck',z,'neck',turn);
      join('front edge',main,'front',facing,'front',turn);
      join('hem point',main,'point',lining,'point',close);
      join('faced corner',main,'corner',facing,'corner',close);
      join('back hem',back,'hem',inner,'hem',close);
      for(const id of ['pleatHem','pleatNeck']){
        const r=edge(inner,copy,id);
        g.join(side+id,part(g,r,0,.5),part(g,r,.5,1),inside);
      }
      const opening=(y:number)=>at(main,copy,pt(pocketX,y),pt(pocketX+mouth,y));
      const lower=opening(pocketY+welt),upper=opening(pocketY);
      g.join(side+'welt face',edge(lip,copy,'outer'),lower,pocket,same);
      g.join(side+'welt return',edge(lip,copy,'inner'),lower,pocket);
      g.join(side+'bag upper',edge(bag,copy,'outer'),upper,pocket,same);
      g.join(side+'bag lower',edge(bag,copy,'inner'),lower,pocket);
      g.opening(side+'welt pocket',[upper],mouth,pocket);
      for(const id of ['left','right']){
        const x=pocketX+(id==='left'?0:mouth);
        const e=edge(lip,copy,id);
        g.join(side+id+' welt end',part(g,e,0,.5),part(g,e,.5,1),pocket);
        const end=edge(bag,copy,id),adjust=welt/g.length(end),rev=id==='left';
        const triangle=part(g,end,rev?1-adjust:0,rev?1:adjust);
        g.join(side+id+' end triangle',triangle,at(main,copy,pt(x,pocketY),pt(x,pocketY+welt)),bags,{orientation:rev?'opposite':'same'});
        const half=part(g,end,rev?0:adjust,rev?1-adjust:1);
        g.join(side+id+' pocket seam',part(g,half,0,.5),part(g,half,.5,1),bags);
      }
      g.dimension(side+'pocket base',mouth,[{ref:at(bag,copy,pt(0,depth+welt),pt(mouth,depth+welt))}],'exact','Fold pocket bag');
      for(let i=0;i<5;i++){
        const y=underarm+15+i*(waistY-underarm+3)/4;
        const loc=(s:Surface)=>at(s,copy,pt(-8.5,y),pt(8.5,y));
        g.join(side+(copy?'button ':'buttonhole ')+(i+1),loc(main),loc(facing),buttons,same);
        if(!copy)g.opening('Buttonhole '+(i+1),[loc(main)],17,buttons);
      }
    }
    for(const [label,x,y,take] of [['Chest',b.chest,b.underarm,0],['Waist',waist+dart,waistY,dart]] as const){
      const span=[main,back].map(s=>({ref:at(s,0,pt(0,y),pt(x,y)),factor:2}));
      g.dimension(label+' after shaping',4*(x-take),[...span,...(take?[{ref:at(main,0,pt(dartX-dart/2,y),pt(dartX+dart/2,y)),factor:-4}]:[])]);
    }
  });
}
