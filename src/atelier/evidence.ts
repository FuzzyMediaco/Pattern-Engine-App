import type {Concept,Locks} from './contract';
import type {ConfirmedDraftSpec,UnitSystem} from '../types/pattern';
import {namedLength} from '../local/intakeDimensions';

// Only bind a component measurement to an overall dimension where the
// construction actually equates the two distances.
export function constructionLocks({tool}:Concept,request:string,units:UnitSystem,old:Locks) {
  const locks={...old};
  const plain=request.replace(/\b(?:roughly|around|about|approximately|at least)\s+\d[^,.;]*/gi,'');
  if(tool.method==='outline'){
    const depth=namedLength(plain,'(?:gusset|sidewall)(?: depth| width)?',units);
    if(depth!==undefined)locks.depth=depth;
  }
  if(tool.method==='wrap'){
    const height=namedLength(plain,'(?:side|sidewall) drop',units);
    if(height!==undefined)locks.height=height;
  }
  return locks;
}

const padded=/\b(?:padded|padding|quilted|insulated|foam|batting|wadding)\b/i;
const sling=/\b(?:sling|cross[- ]?body|single (?:shoulder )?strap)\b/i;
const zipPocket=/\b(?:(?:zip(?:per(?:ed)?)?|zip[- ]closed|zipped|welt|hidden)(?: (?:outside|inner|internal|exterior))? pockets?|pocket (?:with|closed by) (?:a )?(?:zipper|zip))\b/i;

// An opening zipper cannot also close a patch pocket. Compare the maker's
// brief and the designer's promises with the actual construction.
export function missingConstruction(spec:ConfirmedDraftSpec,description:string){
  const s=spec.cloudDesign?.proposal.shape;
  if(!s||s.kind!=='bag'&&s.kind!=='garment')return;
  const text=description.replace(/\b(?:no|without|omit|remove)(?: a| any| the)? (?:extra )?(?:padding|insulation|lining|pockets?|sling|zipper|straps?)\b/gi,'');
  const missing=[];
  if(zipPocket.test(text))missing.push('a pocket with its own opening finish');
  if(s.kind==='bag'){
    if(padded.test(text))missing.push('a fitted padding layer');
    if(sling.test(text))missing.push('a single sling attachment');
    if(/\b(?:contoured|fitted shell|moulded|molded|shaped shoulders?)\b/i.test(text))missing.push('a fitted contour');
  }
  if(/\b(?:lined|lining)\b/i.test(text)&&!(/\bunlined\b/i.test(text))&&(s.kind==='bag'?!s.lining:s.lining!=='full'))missing.push('lining pieces');
  if(/\bpockets?\b/i.test(text)&&!zipPocket.test(text)&&(s.kind==='bag'?!s.pocket:s.pockets!=='patch'))missing.push('pocket pieces');
  if(!missing.length)return;
  return {missing,available:s.kind==='bag'?'a boxed '+s.style+' with optional lining and open patch pockets':
    s.style==='bomber'?'a lined or unlined bomber with optional patch pockets':'a fitted, unlined gown with an optional overskirt'};
}
