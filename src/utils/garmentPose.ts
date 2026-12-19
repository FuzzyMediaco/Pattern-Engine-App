/** The construction pose exposes the registered drafted landmarks. The relaxed
 * pose adds joint rotations, fullness folds or elastic where those cuts permit. */
export type GarmentPose = 'construction' | 'relaxed';
export type GarmentPoseInput = GarmentPose | boolean;
export const isRelaxedPose = (pose:GarmentPoseInput='relaxed') => pose===true || pose==='relaxed';
import type {PatternPiece,UniversalPatternBundle} from '../types/pattern';
import {parentKey,tailoringItems} from '../local/tailoringParts';
import {vestBlock} from '../local/developable/waistcoat';
import {traceRef} from '../local/graphBuilder';

// Work in one waist-relative frame. The garment generators each use the
// hem of a different cut as zero, so register the issued waist landmarks.
export function tailoredCut(pattern:UniversalPatternBundle,piece:PatternPiece) {
  if(pattern.draftSpec?.constructionId!=='tailoring')return;
  const item=tailoringItems(pattern).find(g=>piece.pieceKey.startsWith(g.id+'.'));
  if(!item)return;
  const {bundle,id}=item;
  const cut=bundle.pieces.find(p=>parentKey(id,p.pieceKey)===piece.pieceKey);
  if(!cut)return;
  let waist:number;
  if(id==='jaeger'){
    const front=bundle.pieces.find(p=>p.name==='Front');
    const side=bundle.constructionGraph?.sizes[0].joins.find(j=>j.id==='left shell front side-panel chest curve');
    if(!front||!side)return;
    waist=Math.max(...front.verticesMm.map(p=>p.y))-traceRef(side.a,front)[0].y;
  }else if(id==='waistcoat'){
    const block=vestBlock(bundle.draftSpec!);
    waist=block.tip.y-block.waistY;
  }else {
    const front=bundle.pieces.find(p=>p.pieceKey==='trouserFront');
    const band=bundle.pieces.find(p=>p.pieceKey==='waistFront');
    if(!front||!band)return;
    waist=front.heightMm-front.verticesMm[0].y+band.heightMm/2;
  }
  return {bundle,cut,waist};
}


// A legacy catalog project can open without a complete sewn graph. Keep
// those cuts inspectable instead of inventing positions for missing joins.
export function hasKnitRails(pattern:UniversalPatternBundle) {
  const id=pattern.draftSpec?.constructionId;
  if(!pattern.validation.passed || (id!=='teagan' && id!=='sven'))return false;
  const graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  if(!graph)return false;
  const required=['Shoulder 1','Body side 1','Back sleeve cap 1','Front sleeve cap 1','Sleeve underarm 1'];
  if(pattern.pieces.some(p=>p.name==='Back opening binding'))required.push('Back slash binding 1');
  for(let i=1;i<=4;i++){
    required.push('Neckband stretch join '+i);
    if(id==='sven')required.push('Bottom ribbing '+i);
  }
  const keys=new Set(pattern.pieces.map(p=>p.pieceKey));
  return required.every(label=>graph.joins.some(j=>
    j.id===label && keys.has(j.a.piece) && keys.has(j.b.piece)));
}

export function supportsGarmentPose(pattern:UniversalPatternBundle) {
  if(!pattern.validation.passed)return false;
  const spec=pattern.draftSpec,shape=spec?.cloudDesign?.proposal.shape;
  if(spec?.constructionId==='jaeger')return Boolean(pattern.constructionGraph?.sizes[0]?.joins.some(j=>j.id==='Felt to shell, left front neck'));
  if(spec?.constructionId==='measured-skirt' || spec?.constructionId==='tailoring')return true;
  if(spec?.stitch?.trousers || spec?.componentDesign?.bomber || hasKnitRails(pattern))return true;
  if(shape?.kind!=='garment')return false;
  return Boolean(spec?.componentDesign?.panels.some(p=>p.form.kind==='developed-strip' && p.id===(shape.style==='bomber'?'arm1s1':'gore1')));
}

/** Some measured CAD foundations provide printable pieces without a sewn
 * placement map. Their 3D view is only for inspecting individual cuts. */
export function usesCatalogCutView(pattern:UniversalPatternBundle) {
  const shape=pattern.draftSpec?.cloudDesign?.proposal.shape;
  return !pattern.draftSpec?.stitch?.trousers && shape?.kind==='catalog' && !['hi','jaeger'].includes(shape.selection.foundation) && !hasKnitRails(pattern);
}
