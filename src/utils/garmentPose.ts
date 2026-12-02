/** The construction pose exposes the registered drafted landmarks. The relaxed
 * pose adds joint rotations, fullness folds or elastic where those cuts permit. */
export type GarmentPose = 'construction' | 'relaxed';
export type GarmentPoseInput = GarmentPose | boolean;
export const isRelaxedPose = (pose:GarmentPoseInput='relaxed') => pose===true || pose==='relaxed';
import type {UniversalPatternBundle} from '../types/pattern';


export function supportsGarmentPose(pattern:UniversalPatternBundle) {
  if(!pattern.validation.passed)return false;
  const spec=pattern.draftSpec,shape=spec?.cloudDesign?.proposal.shape;
  if(spec?.constructionId==='jaeger')return Boolean(pattern.constructionGraph?.sizes[0]?.joins.some(j=>j.id==='Felt to shell, left front neck'));
  if(shape?.kind!=='garment')return false;
  return Boolean(spec?.componentDesign?.panels.some(p=>p.form.kind==='developed-strip' && p.id===(shape.style==='bomber'?'arm1s1':'gore1')));
}
