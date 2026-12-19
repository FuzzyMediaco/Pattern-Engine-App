import type {ExpandedProgram,Panel,ProgramTool} from './programSchema';
type Join=NonNullable<ProgramTool['joins']>[number];
export function axis(panel:Panel,handle:string){
  const [id,candidate,end]=handle.split('.');
  if(id!==panel.id||panel.form!=='rect'||panel.shape||panel.transforms||
    (panel.size?.length!==2&&panel.size?.[2]!==0))return;
  const edge=end??candidate;
  if(edge==='top'||edge==='bottom')return 0;
  if(edge==='left'||edge==='right')return 1;
}
export const matched=(j:Join)=>!j.ratio&&(!j.kind||j.kind==='match');
export const asksForFit=(p:Panel)=>p.size?.some(x=>x==='fit()');

/** Resolve on the expanded graph. Keep the authored instruction intact so
 * edits, geometry replays and resized patterns measure the new seam again.
 * Depend only on an anchored partner. Other matches are still checked by
 * the normal compiler, including all of the registrations on a chain. */
export function fitSeamDimensions(graph:ExpandedProgram):ExpandedProgram{
  if(!graph.panels.some(asksForFit))return graph;
  const panels=graph.panels.map(p=>asksForFit(p)?{...p,size:[...p.size!]}:p);
  const byId=new Map(panels.map(p=>[p.id,p]));
  const pending=new Set(panels.filter(asksForFit));
  for(const p of pending)
    if(axis(p,p.id+'.top')===undefined||p.size!.filter(x=>x==='fit()').length!==1)
      throw Error('Use fit() for one dimension of a plain rectangle on '+p.id+'.');
  while(pending.size){
    const count=pending.size;
    for(const p of pending){
      const k=p.size!.indexOf('fit()');
      for(const j of graph.joins??[]){
        if(!matched(j))continue;
        const forward=axis(p,j.a)===k;
        if(!forward&&axis(p,j.b)!==k)continue;
        const other=(forward?j.b:j.a).split('.');
        const mate=byId.get(other[0]);
        if(!mate||pending.has(mate))continue;
        let divisor=1;
        if(j.chain){
          if(!forward||!j.a.includes('.*.')||!['reverse','copies'].includes(j.chain))continue;
          divisor=p.copies??1;
        }
        // All physical copies share a cutting line. The join itself resolves
        // and validates copy IDs, orientation, openings and correspondence.
        p.size![k]='folded('+mate.id+'.'+other.at(-1)+')'+(divisor>1?'/'+divisor:'');
        pending.delete(p);
        break;
      }
    }
    if(count===pending.size)
      throw Error('Give '+[...pending][0].id+' a measured matching seam for fit(). Keep at least one side fixed.');
  }
  return {...graph,panels};
}
