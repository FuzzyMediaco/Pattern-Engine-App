import type {UniversalPatternBundle as Pattern} from '../types/pattern';

// Count functional interfaces on the resolved physical assembly. A local
// edit may reposition a feature or re-cut its host, but cannot drop it. A
// removal is scoped to the named feature. "Remove the pocket" is never
// permission to discard the lining or an unrelated opening.
const names:Record<string,string>={
  lining:'lining|liner',interfacing:'interfacing|fusible',padding:'padding|batting',
  facing:'facings?',pocket:'pockets?',zip:'zip(?:per)?s?',window:'welt|window|pocket',
  route:'cable|route|lead',cableRun:'cable|route|lead|ports?',organizer:'organizer|divider|insert',
  wrapClosure:'lap|wrap closure|closure',loops:'loops?|keepers?|holders?',placket:'placket',tab:'tabs?|adjuster',fill:'stuffing|fill|padding',
  hinge:'hinge',button:'buttons?',snap:'snaps?',elastic:'elastic',drawcord:'draw[ -]?(?:string|cord)|cinch cord',cord:'cord',buckle:'buckles?',
};
function removing(text:string,kind:string){
  const ref=names[kind];
  if(!ref)return false;
  const match=new RegExp('(?:^|\\b)(?:omit|remove|drop|delete|replace|swap|without|no|instead of|fewer|lose)\\s+(?:(?:the|both|that|a|one|my|all|two|inside|outside|front|rear|left|right|elastic|inner|outer|its|side|zippered)\\s+){0,4}(?:'+ref+')\\b','i');
  return match.test(text)||kind==='lining'&&/\bunlined\b/i.test(text)||kind==='fill'&&/\bunstuffed\b/i.test(text);
}
function inventory(p:Pattern){
  const design=p.draftSpec?.componentDesign;
  const counts=new Map<string,number>();
  const add=(name:string)=>counts.set(name,(counts.get(name)??0)+1);
  for(const f of design?.features??[]){
    add(f.kind);
    if(f.kind==='zip'&&f.hingeMm)add('hinge');
    if('fastener' in f)add(f.fastener);
  }
  if(design?.drafting?.drawcord)add('drawcord');
  if(design?.fill)add('fill');
  for(const join of design?.joins??[])if(join.zipperMm)add('zip');
  return counts;
}
export function checkRetention(prior:Pattern,next:Pattern,request:string){
  if(!prior.draftSpec?.componentDesign?.drafting)return;
  const before=inventory(prior),after=inventory(next);
  for(const [name,count] of before){
    if((after.get(name)??0)<count&&!removing(request,name)){
      throw Error('Preserve '+name+' on the original assembly. Expected '+count+', found '+(after.get(name)??0)+'. Edit the affected dimensions and keep the remaining attachments.');
    }
  }
  const old=prior.constructionGraph?.sizes[0]?.separateItems?.length??0;
  const current=next.constructionGraph?.sizes[0]?.separateItems?.length??0;
  if(old>current&&!/\b(?:merge|combine|attach|remove|omit|leave out|without|fewer)\b/i.test(request))
    throw Error('Preserve all '+(old+1)+' separately assembled items in the project.');
}
