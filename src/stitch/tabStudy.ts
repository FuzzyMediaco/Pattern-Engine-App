import type {UniversalPatternBundle as Pattern} from '../types/pattern';

export type IndexedTab={
  width:number;height:number;band:number;slots:number[];fastener:'snap'|'button';diameter:number;
  fold:number;anchor:number;tight?:number;
};

// Read the same marks the maker transfers, including copy and position.
// Both programmable tabs and paired wearable controls use this section.
export function indexedTabs(pattern:Pattern){
  const found:IndexedTab[]=[];
  const graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  if(!graph||graph.blockers.length)return [];
  for(const tab of pattern.pieces){
    const match=/^(at|rail)-(\d+)-tab$/.exec(tab.pieceKey);
    if(!match)continue;
    const join=graph.joins.find(j=>j.id==='Tab '+match[2]+' box'&&j.a.piece===tab.pieceKey);
    if(!join||join.a.kind!=='line'||join.b.kind!=='line')continue;
    const holes=tab.constructionMarks?.filter(m=>/^(snap|button) · /.test(m.label)&&m.points.length===2);
    if(!holes||holes.length<2)continue;
    const host=pattern.pieces.find(p=>p.pieceKey===join.b.piece);
    const origin=join.b.points[0].x-join.a.points[0].x;
    const top=join.b.points[0].y-join.a.points[0].y;
    const slots=holes.map(m=>m.points[0].x).sort((a,b)=>a-b);
    const span=slots.at(-1)!-slots[0], fold=(Math.max(...join.a.points.map(p=>p.x))+2+slots.at(-1)!)/2;
    if(!host||span<=0||!host.constructionMarks?.some(m=>m.copy===join.b.copy&&m.label==='Fold at smallest setting'&&
       Math.abs(m.points[0].x-origin-fold)<.01&&Math.abs(m.points[0].y-top)<.01))continue;
    const paired=match[1]==='rail';
    const diameter=Math.abs(holes[0].points[1].y-holes[0].points[0].y)-2;
    const anchor=Math.max(...join.a.points.map(p=>p.x))+2;
    const band=paired?host.heightMm/2:Math.min(host.heightMm,tab.heightMm+28);
    const tight=paired?graph.measures.find(m=>m.label==='Finished waist')?.targetMm:undefined;
    if(diameter<=0||slots[0]<=anchor||slots.at(-1)!>=tab.widthMm||paired&&!tight)continue;
    found.push({width:tab.widthMm,height:tab.heightMm,band,slots,fold,anchor,diameter,tight,
      fastener:holes[0].label.startsWith('snap')?'snap':'button'});
  }
  if(!found[0]?.tight)return found;
  // Paired anchors move together. Never infer two take-ups from just one.
  return found.length===2&&JSON.stringify(found[0])===JSON.stringify(found[1])?[found[0]]:[];
}

// The two folded leaves keep their actual lengths at every stop. A
// non-integer slider position is shown with the fastener disengaged.
export function tabKinematics(t:IndexedTab,setting:number){
  const slots=t.slots,last=slots.at(-1)!;
  const value=Math.max(0,Math.min(slots.length-1,setting));
  const index=Math.floor(value),f=value-index;
  const x=slots[index]+((slots[index+1]??slots[index])-slots[index])*f;
  const take=last-x,leaf=(last-slots[0])/2,dx=(x-slots[0])/2;
  const z=Math.sqrt(Math.max(0,leaf*leaf-dx*dx));
  return {x,take,leaf,dx,z,active:Math.abs(value-Math.round(value))<1e-6,
    center:t.fold-take/2,angle:Math.atan2(z,dx)};
}
