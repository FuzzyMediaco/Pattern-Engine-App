import {adjustmentRequest,removeTabs} from '../engineering/bandAttachment';
import {featureClauses} from './featureClauses';
import {requestedPatch} from './patchRequest';
import {wearableKind,skirtLengthNames,skirtLengthText,skirtText} from './wearables';
import {attachedLining,unsupportedTechnique} from '../stitch/assurance';
import {mechanismGap,extraPocketText} from '../stitch/requirements';
import type {Concept,Locks} from './contract';
import type {ConfirmedDraftSpec,UnitSystem} from '../types/pattern';
import {namedLength} from '../local/intakeDimensions';

// Only bind a component measurement to an overall dimension where the
// construction actually equates the two distances.
export function constructionLocks({tool}:Concept,request:string,units:UnitSystem,old:Locks) {
  const locks={...old};
  const plain=request.replace(/\b(?:roughly|around|about|approximately|at least)\s+\d[^,.;]*/gi,'');
  if(tool.method==='block'&&tool.style==='measured-skirt'){
    const length=namedLength(skirtLengthText(skirtText(plain)),skirtLengthNames,units);
    if(length!==undefined)locks.height=length;
  }
  // "Wider by" is relative. Only an absolute change on a linked sheet
  // names an overall axis here. Other measurements belong to the part.
  if(tool.method==='program'&&tool.panels.length===2&&tool.panels.some(p=>p.form==='path'&&p.profile)){
    const set=/\b(wider|narrower|taller|shorter)\s+(?:at|to)\s+(?=\d)/i.exec(plain);
    if(set&&!/\b(?:gap|opening|band|edge|seam|pocket|slot|by|about|roughly)\b/i.test(plain.slice(Math.max(0,set.index-28),set.index))){
      const size=namedLength(plain.slice(set.index),'(?:wider|narrower|taller|shorter) (?:at|to)',units);
      if(size!==undefined&&size>=20&&size<=1800)
        locks[/^(wider|narrower)$/i.test(set[1])?'width':'height']=size;
    }
  }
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
  const requested=requestedPatch(description);
  if(!requested.remove&&(requested.slanted||requested.backing)&&/\b(?:patch(?:es)?|bomber)\b/i.test(description)){
    const patch=spec.componentDesign?.bomber?.pocket;
    const missing:string[]=[];
    if(requested.slanted&&!patch?.slant)missing.push('a diagonal patch pocket opening');
    if(requested.backing&&(!patch?.backing||requested.backing!=='woven'&&patch.backing.fabric!==requested.backing))
      missing.push('matching patch backings in '+requested.backing);
    if(missing.length)return {missing,available:'turned patch pockets on a fitted bomber'};
  }
  const wearable=wearableKind(description);
  const suit=spec.constructionId==='tailoring', skirt=spec.constructionId==='measured-skirt';
  // A jacket or trouser block by itself cannot fulfill a multiple-item brief.
  const trio=/\b(?:three|3)[ -]?(?:piece|pc)\b/i.test(description)&&/\bsuit\b/i.test(description);
  if(trio&&(!suit||!spec.options?.jacket||!spec.options?.waistcoat||!spec.options?.trousers))
    return {missing:['a tailored jacket, waistcoat and trousers on one measurement profile'],available:'the measured tailoring block'};
  const duo=/\b(?:two|2)[ -]?(?:piece|pc)\b/i.test(description)&&/\bsuit\b/i.test(description);
  if(duo&&(!suit||!spec.options?.jacket||!spec.options?.trousers))
    return {missing:['a suit jacket and trousers drafted together'],available:'the measured tailoring block'};
  if(suit){
    const promised=description.replace(/\b(?:no|not|without|omit|remove|avoid) (?:an? |the )?(?:double[- ]breasted|zip(?:per)? fly|zippered pockets?|trouser pockets?)\b/gi,'');
    const missing=[];
    if(/\b(?:double[- ]breasted|peak(?:ed)? lapels?|shawl (?:collar|lapel)|double vents?|side vents?)\b/i.test(promised))
      missing.push('the requested jacket cut');
    if(/\b(?:zip(?:per)? fly|fly front|trouser pockets?|pants pockets?|pockets? (?:in|on) (?:the )?(?:trousers|pants))\b/i.test(promised))
      missing.push('the trouser opening or pockets');
    if(/\b(?:zip(?:ped|per(?:ed)?)? pockets?|zip[- ]up)\b/i.test(promised))missing.push('zipper placement and tapes');
    if(missing.length)return {missing,available:'single-breasted tailoring with a centre vent, working jacket pockets and side-tab trousers'};
  }
  if(wearable==='tailoring'&&/\b(?:suit jacket|tailored jacket|blazer)\b/i.test(description)&&
     !(suit&&spec.options?.jacket||spec.constructionId==='jaeger'))
    return {missing:['a shaped suit jacket with lapel facings, sleeves and canvas'],available:'a measured tailored jacket'};
  if(wearable==='measured-skirt'&&!skirt&&/\b(?:mini|maxi|midi)\b/i.test(description)&&spec.constructionId!=='components')
    return {missing:['the requested skirt hem landmark'],available:'a skirt measured from the waist'};
  if(skirt&&!removeTabs.test(description)&&(
     adjustmentRequest.test(description)&&!spec.options?.bandTravelMm||
     /\b(?:snaps?|buckles?|drawcords?)\b/i.test(description.replace(/\b(?:without|no|remove|omit) (?:any |the )?\w+/gi,''))))
    return {missing:['the requested waistband fastener'],available:'reinforced button tabs with an adjustable waist'};
  if(skirt&&/\b(?:tiered|pleated|pockets?|elastic|drawstring|gathered|button placket)\b/i.test(description.replace(/\b(?:no|without|omit|remove) (?:any |the )?\w+\b/gi,'')))
    return {missing:['the additional skirt shaping or fastening details'],available:'a flared skirt with a fitted waistband and concealed zipper'};
  const intent=featureClauses(description);
  const custom=spec.options?.atelierKind==='program'&&spec.componentDesign;
  if(intent.excludeLining&&custom&&attachedLining(custom))
    return {missing:['an unlined construction'],available:'a design with an attached lining'};
  if(custom){
    const one=/\b(?:one|1|single) (?:fabric |main )?piece\b/i.test(description)&&
      /\b(?:no other (?:parts|pieces|cuts|layers)|one piece only|nothing else)\b/i.test(description);
    if(one&&custom.panels.reduce((sum,p)=>sum+p.quantity,0)!==1)
      return {missing:['one physical cut, without extra parts'],available:'additional cuts in this draft'};
    // Negative requirements must survive a repair. Only flag actual
    // supported construction evidence, never an inference from a title.
    const parts=new Set(custom.features?.map(f=>f.kind));
    const without=(what:string,positive:RegExp)=>intent.omitted.has(what)&&!positive.test(intent.text);
    const conflicts:string[]=[];
    const gap=namedLength(intent.text,
      '(?:turn(?:ed|ing)? (?:it )?through (?:a |the )?|turning )(?:gap|opening) (?:of )?at least',spec.unitSystem);
    if(gap!==undefined&&gap>0&&!custom.joins.some(j=>j.turningGapMm!==undefined&&j.turningGapMm>=gap))
      return {missing:['a turning opening of at least '+gap+' mm'],available:'a shorter or missing opening'};
    if(custom.finishes.some(f=>f.treatment==='bind')&&without('binding',/\b(?:binding|bind|bound)\b/i))conflicts.push('binding');
    if(parts.has('interfacing')&&without('interfacing',/\binterfacing\b/i))conflicts.push('interfacing');
    if(parts.has('padding')&&['batting','padding','wadding'].some(n=>without(n,/\b(?:padded|padding|wadding|batting)\b/i)))conflicts.push('padding');
    if((parts.has('pocket')||parts.has('window')||custom.patchPocket)&&without('pocket',/\bpockets?\b/i))conflicts.push('pockets');
    if((parts.has('zip')||parts.has('window')||custom.joins.some(j=>j.zipperMm))&&
      ['zip','zipper'].some(n=>without(n,/\bzip\w*\b/i)))conflicts.push('zippers');
    if(conflicts.length)return {missing:['a construction without '+conflicts.join(' or ')],available:'unrequested '+conflicts.join(', ')};
  }
  const missingMechanism=mechanismGap(spec,description)??unsupportedTechnique(spec,intent.text);
  if(missingMechanism)return missingMechanism;
  const s=spec.cloudDesign?.proposal.shape;
  if(!s||s.kind!=='bag'&&s.kind!=='garment')return;
  const text=intent.text.replace(/\b(?:no|without|omit|remove)(?: a| any| the)? (?:extra )?(?:padding|insulation|lining|pockets?|sling|zipper|straps?)\b/gi,'');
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

  const length=(value:number)=>Number((value/(units==='in'?25.4:units==='cm'?10:1)).toFixed(2))+' '+units;
  const delta=(name:string,x?:number,y?:number)=>x!==undefined&&y!==undefined&&Math.abs(x-y)>.1?
    name+' from '+length(x)+' to '+length(y):'';
  const differences:string[]=[];
  if(before&&after&&before.constructionId===after.constructionId&&
      (after.constructionId==='measured-skirt'||after.constructionId==='tailoring')){
    if(after.constructionId==='measured-skirt')differences.push(delta('waist to hem',before.scaleMm.height,after.scaleMm.height));
    if(after.constructionId==='measured-skirt'){
      const from=Number(before.options?.bandTravelMm??0),to=Number(after.options?.bandTravelMm??0);
      if(from!==to)differences.push(!from?'the waistband to use paired tabs with '+length(to)+' total travel':!to?'the adjustable waistband back to a fixed band':delta('band adjustment',from,to));
      differences.push(delta('tab spacing',Number(before.options?.bandPitchMm),Number(after.options?.bandPitchMm)));
    }
    const resizedSample=before.baseSize!==after.baseSize&&after.constructionId==='tailoring';
    const measured=new Set(String(after.options?.confirmedFields??'').split(','));
    for(const [key,name] of [['waist','body waist'],['hip','full hip'],['hips','full hip'],['chest','chest'],['seat','seat'],['inseam','inseam']])
      if(!resizedSample||measured.has(key))
        differences.push(delta(name,before.measurements?.[key],after.measurements?.[key]));
    for(const [key,name] of [['hemSweepMm','hem sweep'],['openingMm','zipper travel'],['leftLapelMm','left lapel extension'],
      ['rightLapelMm','right lapel extension'],['vestEaseMm','waistcoat chest ease'],['vestWaistEaseMm','waistcoat waist ease'],
      ['trouserHemMm','leg opening'],['trouserTravelMm','trouser adjustment'],['trouserPitchMm','tab hole spacing'],
      ['trouserEaseMm','trouser seat ease'],['bandDepthMm','band depth'],['hipEaseMm','hip ease'],['waistEaseMm','waist ease']])
      differences.push(delta(name,Number(before.options?.[key]),Number(after.options?.[key])));
    for(const [key,name] of [['waistEase','jacket waist ease'],['chestEase','jacket chest ease'],['hipsEase','jacket hip ease'],['lengthBonus','jacket length bonus']]){
      const x=before.options?.[key],y=after.options?.[key];
      if(x!==undefined&&y!==undefined&&x!==y)differences.push(name+' from '+x+'% to '+y+'%');
    }
    for(const item of ['jacket','waistcoat','trousers']){
      if(before.options?.[item]!==after.options?.[item])differences.push('the garment list to '+(after.options?.[item]?'include':'omit')+' the '+item);
      const cloth=(spec:ConfirmedDraftSpec)=>[spec.options?.[item+'Shade'],spec.options?.[item+'Fabric']??spec.fabricType].filter(Boolean).join(' ');
      const x=cloth(before),y=cloth(after);
      if(x!==y&&after.options?.[item])differences.push(item+' fabric from '+x+' to '+y);
    }
    if(before.options?.buttons!==after.options?.buttons)differences.push('the jacket button count from '+before.options?.buttons+' to '+after.options?.buttons);
    if(differences.some(Boolean)){
      const lapel=['leftLapelMm','rightLapelMm'].some(k=>before.options?.[k]!==after.options?.[k]);
      const keepLength=after.constructionId==='measured-skirt'&&before.scaleMm.height===after.scaleMm.height&&after.options?.lengthConfirmed;
      const changedWaist=before.options?.waistEase!==after.options?.waistEase&&after.options?.waistcoat;
      const sameVest=before.options?.waistcoat&&after.options?.waistcoat&&
        ['vestEaseMm','vestWaistEaseMm'].every(k=>before.options?.[k]===after.options?.[k])&&
        Object.keys(before.measurements??{}).every(k=>before.measurements?.[k]===after.measurements?.[k]);
      const vest=sameVest?' The waistcoat keeps its original cut.':'';
      const note=resizedSample?' I switched the other sample dimensions to '+after.baseSize+'.':
        lapel?' The front, facing and canvas now meet along the revised lapel edge.'+vest:
        changedWaist?' I shaped the jacket waist to fit over the waistcoat.'+vest:
        keepLength?' Waist to hem stays at '+length(after.scaleMm.height)+'.':'';
      return 'I changed '+new Intl.ListFormat('en').format(differences.filter(Boolean).slice(0,3))+'.'+note;
    }
  }else if(!a||!b)return;
  else if(a.shape.kind==='surface' && b.shape.kind==='surface'){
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

// Pocket hardware is longer than the opening it serves. The planner
// writes before fitting. Quote the issued dimensions in both the review
// evidence and the conversation, even if the fit changed on the first try.
export function windowReport(spec:ConfirmedDraftSpec|undefined,change?:string){
  const hardware=spec?.stitch?.window;
  if(!spec||!hardware)return;
  const features=spec.componentDesign?.features?.filter(f=>f.kind==='window')??[];
  if(features.length>1)return;
  const {widthMm,zipMm}=hardware;
  const length=(n:number)=>spec.unitSystem==='in'?Number((n/25.4).toFixed(3))+' in':
    spec.unitSystem==='cm'?Number((n/10).toFixed(3))+' cm':Number(n.toFixed(3))+' mm';
  const lead=change??('I drafted '+spec.objectName+'.');
  const tip=spec.cloudDesign?.proposal.shape.kind==='garment'?' Check the fit with a sample first.':'';
  return lead+' The pocket takes a '+length(zipMm)+' zipper. The opening is '+length(widthMm)+
    ' so the stops sit beyond the ends. Practice the opening on a scrap before cutting into the fabric.'+tip;
}
