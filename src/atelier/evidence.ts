import {unsupportedTechnique} from '../stitch/assurance';
import {mechanismGap,extraPocketText} from '../stitch/requirements';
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
const zipPocket=/\b(?:(?:zip(?:per(?:ed)?)?|zip[- ]closed|zipped|welt|hidden)(?: (?:outside|inner|internal|exterior|external|front|back|side|outer|inside))? pockets?|pocket (?:with|closed by) (?:a )?(?:zipper|zip))\b/i;

// An opening zipper cannot also close a patch pocket. Compare the maker's
// brief and the designer's promises with the actual construction.
export function missingConstruction(spec:ConfirmedDraftSpec,description:string){
  const missingMechanism=mechanismGap(spec,description)??unsupportedTechnique(spec,description);
  if(missingMechanism)return missingMechanism;
  const s=spec.cloudDesign?.proposal.shape;
  if(!s||s.kind!=='bag'&&s.kind!=='garment')return;
  const text=description.replace(/\b(?:no|without|omit|remove)(?: a| any| the)? (?:extra )?(?:padding|insulation|lining|pockets?|sling|zipper|straps?)\b/gi,'');
  const missing=[];
  if(zipPocket.test(text)&&!spec.stitch?.window)missing.push('a pocket with its own opening finish');
  if(s.kind==='bag'){
    if(padded.test(text)&&!(spec.stitch?.bays?.insulationMm&&/insulat/i.test(text)&&!/padded|padding|quilted/i.test(text)))missing.push('a fitted padding layer');
    if(sling.test(text))missing.push('a single sling attachment');
    if(/\b(?:contoured|fitted shell|moulded|molded|shaped shoulders?)\b/i.test(text))missing.push('a fitted contour');
  }
  if(/\b(?:lined|lining)\b/i.test(text)&&!(/\bunlined\b/i.test(text))&&(s.kind==='bag'?!s.lining:s.lining!=='full'))missing.push('lining pieces');
  const pocketText=s.kind==='bag'&&(spec.stitch?.bays||spec.stitch?.route)?extraPocketText(text):text;
  if(/\bpockets?\b/i.test(pocketText)&&!zipPocket.test(text)&&(s.kind==='bag'?!s.pocket:s.pockets!=='patch'))missing.push('pocket pieces');
  if(!missing.length)return;
  return {missing,available:s.kind==='bag'?'a boxed '+s.style+' with optional lining and open patch pockets':
    s.style==='bomber'?'a lined or unlined bomber with optional patch pockets':'a fitted, unlined gown with an optional overskirt'};
}

// A critique can trigger an internal redraw. Its response compares two
// internal candidates, whereas the maker last saw the committed revision.
export function correctedChange(before:ConfirmedDraftSpec|undefined,after:ConfirmedDraftSpec|undefined,units:UnitSystem) {
  const a=before?.cloudDesign?.proposal,b=after?.cloudDesign?.proposal;
  if(!a || !b)return;
  const length=(value:number)=>Number((value/(units==='in'?25.4:units==='cm'?10:1)).toFixed(2))+' '+units;
  const delta=(name:string,x?:number,y?:number)=>x!==undefined&&y!==undefined&&Math.abs(x-y)>.1?
    name+' from '+length(x)+' to '+length(y):'';
  const differences:string[]=[];
  if(a.shape.kind==='surface' && b.shape.kind==='surface'){
    const uniform=(values:(number|undefined)[])=>values.every(n=>n===values[0])?values[0]:undefined;
    const old=a.shape.limbs,now=b.shape.limbs;
    if(old.length===now.length && old.length){
      differences.push(delta('limb length',uniform(old.map(l=>l.reach)),uniform(now.map(l=>l.reach))),
        delta('limb shoulder width',uniform(old.map(l=>l.shoulderMm)),uniform(now.map(l=>l.shoulderMm))));
    }else if(old.length!==now.length)differences.push('the limb count from '+old.length+' to '+now.length);
    differences.push(delta('body width',a.dimensions.width,b.dimensions.width),delta('height',a.dimensions.height,b.dimensions.height));
  }else if(a.shape.kind==='garment' && b.shape.kind==='garment'){
    const x=a.shape.overskirt,y=b.shape.overskirt;
    if(x&&y){
      if(x.peaks!==y.peaks)differences.push('the hem from '+x.peaks+' to '+y.peaks+' peaks');
      differences.push(delta('ridge depth',x.ridgeMm,y.ridgeMm));
    }
  }
  const edits=differences.filter(Boolean);
  if(edits.length)return 'I changed '+new Intl.ListFormat('en').format(edits.slice(0,3))+'.';
}
