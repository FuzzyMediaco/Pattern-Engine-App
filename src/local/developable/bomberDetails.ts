import {facingPreparation} from './bomberAccess';
import {declareRegistration} from './bomberRegistration';
import {declareJacketDetails,neckAndPleatSteps,reinforcementSteps} from './jacketDetails';
import {backingCloth,declareTurnedPatch,turnedPatchSteps} from './turnedPatch';
import type { PatternPiece } from '../../types/pattern';
import { GraphBuilder, line, rim } from '../graphBuilder';
import { bomberIds as ids } from './bomber';
import type { Design } from './design';
import {windowIds} from '../../stitch/jacketWindow';
import {declareWindow, pocketHardware, pocketSteps} from './bomberWindow';
import { pt, sampleGeometry } from './geometry';

type Bomber = NonNullable<Design['bomber']>;

export const patchPrep = 'Prepare the pocket openings';
export const patchAttach = 'Apply the front pockets';
const zipperFit = 'Fit the separating zipper';
const foldRib = 'Prepare the stretch ribbing';

export function bomberNotions(bomber: Bomber) {
  return [
    ...(bomber.window ? [pocketHardware(bomber.window)] : []),
    {item:'Separating jacket zipper', quantity:'1',
      spec:`${bomber.zipperMm} mm usable length. Shorten longer stock from the top and replace the top stops.`},
    {item:'Lightweight fusible stay tape', quantity:`${2 * bomber.zipperMm + 40} mm`,
      spec:'25 mm wide. Stabilize both shell zipper edges before inserting the zipper.'},
  ];
}

function ribSpec(bomber:Bomber){
  const declared=bomber.declaredStretchPercent===undefined?'':' Declared stretch '+bomber.declaredStretchPercent+'%.';
  const recovery=bomber.ribRecoveryPercent===undefined?'':' Declared recovery '+bomber.ribRecoveryPercent+'%.';
  const bulk=bomber.cuffThicknessMm===undefined?'':' Allow '+bomber.cuffThicknessMm+' mm per layer at the cuff. Test a doubled loop over the hand.';
  return declared+recovery+bulk;
}

export const bomberPreparation = (bomber: Bomber,allowance:number) => [
  ...neckAndPleatSteps(bomber,allowance),
  ...(bomber.window ? pocketSteps(bomber.window) : []),
  {title:foldRib, pieces:[ids.band,...(bomber.collar && bomber.collar!=='rib' ? [] : [ids.collar]),ids.cuff],
    text:`Use rib knit with at least ${bomber.ribStretchPercent}% recoverable crosswise stretch. Test a 100 mm strip along the printed stretch direction to ${100+bomber.ribStretchPercent} mm and check it returns to 100 mm before cutting.${ribSpec(bomber)} Press each rib piece along its long fold mark, then unfold it for sewing.` +
      (bomber.handMm && bomber.sleeveOpeningMm ? ` The shell opening is ${bomber.sleeveOpeningMm.toFixed(0)} mm around. Check it over the hand before closing the cuffs. ${bomber.measuredHand?'The entered':'The estimated'} hand circumference is ${bomber.handMm.toFixed(0)} mm.`:'')},
  ...(bomber.pocket?.backing ? turnedPatchSteps(bomber.pocket) : bomber.pocket ? [
    {title:patchPrep,pieces:[ids.pocket],text:'Fold the 20 mm mouth allowance under twice by 10 mm. Stitch the opening hem. Press the two sides and bottom over the finished outline, then trim excess at the corners.'},
    {title:patchAttach,pieces:[ids.pocket,ids.front],text:'With the fronts flat and right sides up, align each folded pocket to the three placement lines on its mirrored front. Edgestitch the sides and bottom. Reinforce both opening corners. Keep the top open.'},
  ] : []),
  ...reinforcementSteps(bomber),
  {title:zipperFit,pieces:[ids.front,bomber.waistTabWidthMm?ids.bandTab:ids.band,ids.facing],text:`Fuse the stay tape along both front openings. Prepare a ${bomber.zipperMm} mm separating zipper. Set the box at the waistband fold and the top stops ${bomber.zipperStopInsetMm.toFixed(1)} mm below the neckline seam. If shortening, trim only the top and replace its stops.`},
];

export function applyBomberMaterials(pieces: PatternPiece[], bomber: Bomber, shellFabric='') {
  for (const piece of pieces) {
    if(piece.pieceKey===ids.bandTab){
      if(bomber.waistTabFabric==='canvas'&&!/\bcanvas\b/i.test(shellFabric)){
        piece.materialGroup='Canvas end tabs';
        piece.materialSpec='Stable woven canvas for waistband ends';
      }
      piece.sewingNotes='Cut a mirrored pair. Match the fold to the rib. Keep the zipper ends flat without stretching.';
    } else if(piece.pieceKey===ids.pocketBacking&&bomber.pocket?.backing){
      const fabric=bomber.pocket.backing.fabric;
      piece.materialGroup=fabric==='poplin'?'Pocketing':'Patch backing · '+fabric;
      piece.materialSpec=backingCloth[fabric];
      piece.sewingNotes='Pair with the corresponding outer patch. Leave the marked bottom gap for turning.';
    } else if(piece.pieceKey===windowIds.bag) {
      piece.materialGroup='Pocketing';
      piece.materialSpec='Lightweight cotton poplin pocketing';
      piece.sewingNotes='Cut one flat. Slash only after sewing the box to left front lining. Fold up only after inserting the zipper.';
    } else if(piece.pieceKey===windowIds.support) {
      piece.materialGroup='Organza';
      piece.materialSpec='Lightweight sew-in organza support';
      piece.sewingNotes='Center on the wrong side of left front lining. Trim excess margin outside the basting.';
    } else if(piece.pieceKey===ids.facingSupport){
      const prep=facingPreparation(bomber.facingInterfacing??'none');
      if(!prep)throw Error('Select the interfacing method for both facing supports.');
      piece.materialGroup='Facing interfacing';
      piece.materialSpec=prep.material;
      piece.sewingNotes=prep.note;
    } else if(piece.pieceKey===ids.collarSupport){
      piece.materialGroup='Collar interfacing';
      piece.materialSpec='Lightweight woven sew-in interfacing';
      piece.sewingNotes='Match the inner collar. Baste on the wrong side and trim bulk after stitching.';
    } else if((piece.pieceKey===ids.collar || piece.pieceKey===ids.undercollar) && bomber.collar && bomber.collar!=='rib'){
      piece.materialGroup=bomber.collar==='corduroy'?'Corduroy':'Woven collar';
      piece.materialSpec=bomber.collar==='corduroy'?'Fine-wale corduroy, nap one way':'Stable woven collar fabric';
      piece.sewingNotes='Cut flat, one layer. Point the nap toward the neckline on both collars. Never stretch the neck edge.';
    } else if (piece.fabricZone === 'Contrast') {
      piece.materialGroup = 'Rib knit';
      piece.materialSpec = `Recovery rib knit · ${bomber.ribStretchPercent}% crosswise stretch. Ribs run with the grain arrow.${ribSpec(bomber)}`;
      piece.sewingNotes = 'Cut flat. Fold the piece along its center line during assembly.';
    } else if (piece.fabricZone === 'Lining') {
      piece.materialSpec = bomber.lining==='silk'?'Silk twill lining':bomber.lining==='cotton'?'Cotton lawn lining':
        bomber.lining==='synthetic'?'Lightweight synthetic satin lining':'Lightweight woven jacket lining';
      if(piece.pieceKey===ids.liningBack && bomber.backPleat)
        piece.sewingNotes='Cut the full width, including '+bomber.backPleat.intakeMm+' mm ease. Fold after cutting and secure the ends only.';
      if(piece.pieceKey===ids.liningFront && bomber.window)
        piece.sewingNotes='Transfer window to wearer’s LEFT only (copy 1). Do not clip until the complete box is sewn.';
    }
  }
}

export function declareBomber(g: GraphBuilder, bomber: Bomber) {
  const front = g.p(ids.front), back = g.p(ids.back), sleeve = g.p(ids.sleeve);
  if(front.cutQty!==2 || !front.mirror || back.cutQty!==1 || sleeve.cutQty!==2 || !sleeve.mirror)
    g.block('The set-in jacket needs two mirrored fronts, one back and two mirrored sleeves.');
  const boundary = (piece:PatternPiece,name:string,copy = 0) => {
    const run = sampleGeometry(piece.geometry!).ranges.get(name);
    if (!run) throw Error('Missing named garment edge ' + name);
    return rim(piece.pieceKey,copy,run.start,run.end);
  };
  const waist = g.p(ids.band), cuff = g.p(ids.cuff), collar = g.p(ids.collar);
  declareRegistration(g,bomber);
  declareJacketDetails(g,bomber);
  if(bomber.window) declareWindow(g,bomber.window);
  for(const piece of [waist,cuff,...(bomber.collar && bomber.collar!=='rib'?[]:[collar])]){
    const depth = piece.heightMm/2;
    for(let copy=0;copy<piece.cutQty;copy++){
      const label=piece.name+' fold'+(piece.cutQty>1?' '+(copy+1):'');
      g.dimension(label,piece.widthMm,[{ref:line(piece.pieceKey,copy,[pt(0,depth),pt(piece.widthMm,depth)])}],
        'exact','Fold ribbing here');
    }
  }
  const armpit = front.geometry!.edges.find(edge=>edge.id==='armhole')!.to;
  const frontWidth = line(front.pieceKey,0,[pt(0,armpit.y),armpit]);
  const backUnderarm = back.geometry!.edges.find(edge=>edge.id==='armholeRight')!.to;
  const backUnderarmLeft = back.geometry!.edges.find(edge=>edge.id==='sideLeft')!.to;
  g.dimension('Finished chest including ease',bomber.chestMm,[{ref:frontWidth},{ref:{...frontWidth,copy:1}},
    {ref:line(back.pieceKey,0,[backUnderarmLeft,backUnderarm])}],'exact','Chest level');
  g.dimension('Back shoulder to finished waistband fold',bomber.shoulderToHemMm,[
    {ref:line(back.pieceKey,0,[pt(back.widthMm/2,0),pt(back.widthMm/2,back.heightMm)])},
    {ref:line(waist.pieceKey,0,[pt(waist.widthMm/2,0),pt(waist.widthMm/2,waist.heightMm/2)])},
  ]);
  if(bomber.sleeveLengthMm!==undefined){
    for(const panel of g.pieces.filter(p=>p.pieceKey===ids.sleeve||p.pieceKey===ids.liningSleeve)){
      const crown=panel.geometry!.edges.find(edge=>edge.id==='capFront')!.to;
      const wrist=panel.geometry!.edges.find(edge=>edge.id==='wrist')!.to;
      g.dimension(panel.name+' to finished cuff fold',bomber.sleeveLengthMm,[
        {ref:line(panel.pieceKey,0,[crown,pt(crown.x,wrist.y)])},
        {ref:line(cuff.pieceKey,0,[pt(cuff.widthMm/2,0),pt(cuff.widthMm/2,cuff.heightMm/2)])},
      ]);
    }
  }
  const close = boundary(front,'zipper');
  const zipperEdge=front.geometry!.edges.find(edge=>edge.id==='zipper')!;
  const centerHem=pt(zipperEdge.to.x,front.heightMm);
  const stop=pt(zipperEdge.to.x,zipperEdge.to.y+bomber.zipperStopInsetMm);
  const tapeOnFront=line(front.pieceKey,0,[centerHem,stop]);
  const end=bomber.waistTabWidthMm?g.p(ids.bandTab):waist;
  const tapeOnBand=(copy:number)=>{
    const x=end===waist&&copy?end.widthMm:0;
    return line(end.pieceKey,end===waist?0:copy,[pt(x,0),pt(x,end.heightMm/2)]);
  };
  g.dimension('Front opening to waistband fold',bomber.zipperMm+bomber.zipperStopInsetMm,[{ref:close},{ref:tapeOnBand(0)}]);
  g.dimension('Separating zipper usable tape length',bomber.zipperMm,[{ref:tapeOnFront},{ref:tapeOnBand(0)}]);
  for(const copy of [0,1]){
    const tick=line(front.pieceKey,copy,[stop,pt(stop.x+8,stop.y)]);
    g.dimension('Zipper top stop '+(copy+1),8,[{ref:tick}],'exact','Zipper top stop');
  }
  g.opening('Left zipper path, shell then waistband',[tapeOnFront,tapeOnBand(0)],bomber.zipperMm,zipperFit);
  g.opening('Right zipper path, shell then waistband',[line(front.pieceKey,1,[centerHem,stop]),
    tapeOnBand(1)],bomber.zipperMm,zipperFit);
  if(bomber.pocket){
    const {left,top,width,height}=bomber.pocket, patch=g.p(ids.pocket);
    if (left < 15 || top+height > front.heightMm-15 || width<94 || height<85)
      g.block('The patch pocket needs room for hand access and clearance above the waist seam.');
    if(bomber.pocket.backing){
      declareTurnedPatch(g,bomber.pocket,bomber.handMm);
      return;
    }
    const marks = [pt(left,top),pt(left,top+height),pt(left+width,top+height),pt(left+width,top)];
    for(const copy of [0,1]){
      const mouth = boundary(patch,'mouth',copy);
      g.finish(mouth,'hem','Double-turn pocket mouth',patchPrep,20);
      g.opening('Open pocket mouth '+(copy+1),[mouth],width,patchAttach);
      for(const [i,edge] of ['inside','bottom','outside'].entries()){
        const points=[marks[i],marks[i+1]];
        g.join('Pocket '+(copy+1)+' '+edge,boundary(patch,edge,copy),line(front.pieceKey,copy,points),patchAttach,{
          orientation:edge==='bottom'?'same':'opposite',overlay:'b',registerEnds:true,
          insertion:'Place the folded edge on the transfer line and topstitch through the shell.',
        });
      }
    }
  }
}
