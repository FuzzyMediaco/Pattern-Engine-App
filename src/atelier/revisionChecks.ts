import {verifyReach} from '../engineering/landmarks';
import {numericRevision} from './localVariation';
import {verifiedOrderChange,onlyWorkOrder} from '../stitch/workOrder';
import {checkRetention} from '../engineering/retention';
import {assertBomberRevision} from './bomberFit';
import {assertSkirtRevision} from './wearables';
import {intentOf} from '../engineering/project';
import {constructionDifference} from '../engineering/difference';
import {measurement} from '../stitch/changes';
import {readLocks,startsNewDesign} from '../ai/client';
import {sameDraftGeometry} from '../ai/draftComparison';
import {physical} from '../stitch/progress';
import {isTailored} from '../stitch/actions';
import {carriedSize,carrier} from '../stitch/requirements';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';
import type {DesignState,Locks} from './contract';
import {conceptOf} from './construct';
import type {Order} from './session';

export const another=/\b(different|alternative|another|new take|redo|rethink|try again|start fresh|redraw|doesn.t look|does not look|that.s not|isn.t a|is not a|don't like|don’t like|more creative)\b/i;
const wantsChange=/\b(longer|shorter|wider|larger|rounder|smaller|thicker|curled|add|remove|lengthen|reshape|asymmetrical|more mountains)\b/i;

export function fitChanged(a:Pattern,b:Pattern){
  const prior=a.draftSpec,next=b.draftSpec;
  if(prior&&next&&prior.constructionId===next.constructionId&&['measured-skirt','tailoring'].includes(next.constructionId??'')){
    return prior.options?.confirmedFields!==next.options?.confirmedFields||prior.options?.lengthConfirmed!==next.options?.lengthConfirmed;
  }
  if(prior?.cloudDesign?.proposal.shape.kind==='garment'&&next?.cloudDesign?.proposal.shape.kind==='garment'&&
     [...(prior.cloudDesign.garmentMeasuredFields??[])].sort().join()!==[...(next.cloudDesign.garmentMeasuredFields??[])].sort().join())return true;
  const left=prior?.componentDesign?.bomber,right=next?.componentDesign?.bomber;
  if(left&&right)return left.facingInterfacing!==right.facingInterfacing||left.waistTabFabric!==right.waistTabFabric||left.ribRecoveryPercent!==right.ribRecoveryPercent||
    left.declaredStretchPercent!==right.declaredStretchPercent||left.cuffThicknessMm!==right.cuffThicknessMm;
  const x=a.draftSpec?.stitch?.trousers,y=b.draftSpec?.stitch?.trousers;
  if(!x||!y)return false;
  const values=(t:typeof x)=>[t.position,t.testedStretchPct,t.recoveryPct,[...t.confirmed].sort(),[...t.recheck??[]].sort()];
  return JSON.stringify(values(x))!==JSON.stringify(values(y));
}

// An edit must change the cut or the way physical pieces connect. A small
// style edit (e.g. a dye change) is allowed and explicitly identified.
export function assertRevision(prior:Pattern|undefined,next:Pattern,request:string,force=false){
  if(!prior)return;
  request=numericRevision(request);
  verifyReach(prior,next,request);
  assertSkirtRevision(prior,next,request);
  checkRetention(prior,next,request);
  assertBomberRevision(prior,next,request);
  const before=prior.draftSpec?.cloudDesign?.proposal.shape;
  const after=next.draftSpec?.cloudDesign?.proposal.shape;
  if(before?.kind==='surface' && before.limbs.length && !/\b(?:remove|add|drop|fewer|instead|without|flat|silhouette|number of)\b/i.test(request)){
    if(after?.kind!=='surface'||before.limbs.length!==after.limbs.length)
      throw Error('Keep all '+before.limbs.length+' independently sewn appendages.');
    const limbs=/\b(?:arms?|legs?|limbs?|tentacles?|flippers?)\b/i;
    const mean=(shape:typeof before)=>shape.limbs.reduce((total,l)=>total+l.reach,0)/shape.limbs.length;
    if(limbs.test(request) && ((/\b(?:longer|extend|lengthen)\b/i.test(request)&&mean(after)<=mean(before)) ||
       (/\b(?:shorter|shorten)\b/i.test(request)&&mean(after)>=mean(before))))
      throw Error('Change the actual appendage lengths in the requested direction.');
  }
  if(before?.kind==='garment'&&before.overskirt&&after?.kind==='garment'&&!after.overskirt&&
     !/\b(remove|drop|without|no|single layer)\b/i.test(request))
    throw Error('Keep the separately cut overskirt attached at the waist.');
  const same=sameDraftGeometry(prior,next);
  if(same&&!force&&!another.test(request)&&onlyWorkOrder(request)&&verifiedOrderChange(prior,next,request))return;
  if(same&&!force&&!another.test(request)&&!wantsChange.test(request)&&fitChanged(prior,next))return;
  const sameMaterials=['jacketFabric','waistcoatFabric','trousersFabric','jacketColor','waistcoatColor','trousersColor'].every(k=>prior.draftSpec?.options?.[k]===next.draftSpec?.options?.[k]) && prior.draftSpec?.componentDesign?.undersideColor===next.draftSpec?.componentDesign?.undersideColor && prior.draftSpec?.stitch?.lining===next.draftSpec?.stitch?.lining && prior.draftSpec?.stitch?.collar===next.draftSpec?.stitch?.collar && prior.primaryColor===next.primaryColor && prior.draftSpec?.fabricType===next.draftSpec?.fabricType;
  if(same && (force||another.test(request)||wantsChange.test(request)||sameMaterials))
    throw Error('The proposed design repeats the same cuts. Change the silhouette and its seam relationships while keeping the locked measurements.');
  if(!force&&!another.test(request))return;
  if(!constructionDifference(prior,next,true).changed)
    throw Error('This variation differs too little. Change the contours, closures or seam partners while keeping the locked dimensions.');
}

export function orderState(order:Order) {
  const {entry,units,turns}=order;
  const {text}=entry;
  // Sharing a contour on a follow-up provides geometry for the selected
  // project. A private, local trace still starts its own outline-only project.
  const localTrace=entry.sketch&&(!entry.shareTrace||!order.provider);
  const reset=Boolean(localTrace)||startsNewDesign(text,order.prior?.title??'');
  const prior=reset?undefined:order.prior;
  const memory=prior?.atelier;
  const carry=reset?undefined:order.carry;
  const garment=isTailored(text)||prior?.draftSpec?.stitch?.trousers;
  const bag=carrier(text)||prior?.draftSpec?.stitch?.bays||prior?.draftSpec?.stitch?.route;
  const latest=garment?{}:readLocks(bag?carriedSize(text):text,prior?.draftSpec?.componentDesign?.bomber?prior.draftSpec:undefined);
  const current=memory?.current??conceptOf(prior?.draftSpec);
  const bandDepth=current?.tool.method==='program'&&current.tool.panels.some(p=>
    p.form==='band'&&p.size?.[0]==='depth');
  if(bandDepth && !/\b(?:maybe|about|roughly|approximately|if|between)\b/i.test(text)){
    const band='(?:gusset|side[ -]?wall|side band)';
    const name='(?:depth|thickness) of (?:the |my )?'+band+'|'+band+'(?: depth| thickness)?';
    const depth=measurement(text,name,current!.depth,units);
    if(depth!==undefined){
      if(depth<20||depth>1800||!Number.isFinite(depth))throw Error('Set the gusset depth between 20 and 1,800 mm.');
      latest.depth=depth;
    }
  }
  const locks:Locks={...(memory?.locks??prior?.draftSpec?.cloudDesign?.locks),...carry?.locks,...latest};
  // Reset the visible transcript together with the request, including when
  // a previous home-screen clarification never created a project.
  const thread=reset?[]:turns;
  const history=thread.slice(-8).map(t=>(t.by+' '+t.text).slice(0,600));
  const fit=prior?.draftSpec?.cloudDesign?.garmentMeasurements;
  const state:DesignState={version:1,intent:intentOf(text,!!prior),program:prior?.draftSpec?.stitch,brief:text||'Design an original sewable version of the foreground subject.',units,history,current,
    observations:carry?.observations??memory?.observations??[],locks,
    fit:JSON.stringify({made:prior?physical(prior,order.workspace).slice(-6).map(r=>[r.piece,r.copy,r.stage]):[],existing:fit,confirmed:prior?.draftSpec?.cloudDesign?.garmentMeasuredFields,
      summary:prior?.draftSpec?.targetDimensionsSummary,selected:prior?.title}).slice(0,600)};
  return {prior,state,latest,thread};
}
