import {cadPoint,rotateCadPoint} from './cadFrame';
import type {CadFrame,CadRegistration,CadShape} from './cadSchema';
import type {Design,Endpoint} from './design';
import {distance,pt,sampleGeometry,type Geometry,type Point} from './geometry';

export type PaddedContour={geometry:Geometry;front:CadRegistration['faces'][number];back:CadRegistration['faces'][number]};
type Join=Design['joins'][number];
type Branch=NonNullable<CadShape['branches']>[number];

function edge(outline:Geometry,id:string) {
  const i=outline.edges.findIndex(item=>item.id===id);
  if(i<0 || outline.edges[i].kind!=='line')
    throw Error('A branch bank and root must use straight stitch edges. Select a straight section or split a curve before attaching.');
  return [outline.edges[i-1]?.to??outline.start,outline.edges[i].to] as const;
}

function mount(
  host: PaddedContour, child: PaddedContour, hostBank: readonly [Point,Point], root: readonly [Point,Point],
  center: number, span: number,
) {
  const [a,b]=hostBank, [start,end]=root;
  const fraction=center+span/(2*distance(a,b));
  const anchor=pt(a.x+(b.x-a.x)*fraction,a.y+(b.y-a.y)*fraction);
  const bearing=(p:Point,q:Point)=>Math.atan2(q.y-p.y,q.x-p.x)*180/Math.PI;
  const relative=(bearing(b,a)-bearing(start,end)+540)%360-180;
  const angle=(host.front.frame.angle+relative+540)%360-180;
  const target=cadPoint(host.front.frame,anchor,0);
  const frame:CadFrame={...host.front.frame,at:[0,0,0],angle};
  const from=cadPoint(frame,start,0);
  frame.at=[target[0]-from[0],target[1]-from[1],target[2]-from[2]];
  const offset=rotateCadPoint(start,relative);
  const tolerance=.02;
  const outside=sampleGeometry(child.geometry).points.every(point=>{
    const turned=rotateCadPoint(point,relative);
    const x=anchor.x+turned.x-offset.x,y=anchor.y+turned.y-offset.y;
    return ((b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x))/distance(a,b)<=tolerance;
  });
  if(!outside)throw Error(child.front.piece+' wraps across its attachment. Put the root on a straight outer edge of that part.');
  child.front.frame=frame;
  child.back.frame=frame;
}

/** A branch is open into its host for turning and stuffing. Split the existing
 * host seam into two intact ends and two individually matched attachment banks. */
export function connectCadBranches(design:Design, contours:Map<string,PaddedContour>, branches:Branch[]) {
  const children=new Set(branches.map(branch=>branch.child));
  if(children.size!==branches.length)throw Error('Give every padded branch one host.');
  const mounted=new Set([...contours.keys()].filter(id=>!children.has(id)));
  const pending=[...branches];
  while(pending.length){
    const index=pending.findIndex(branch=>mounted.has(branch.host));
    if(index<0)throw Error('Connect padded branches to a padded host without circular attachments.');
    const [branch]=pending.splice(index,1);
    const a=contours.get(branch.host),b=contours.get(branch.child);
    if(!a||!b)throw Error('Both sides of a branch attachment need a padded two-skin construction.');
    const hostEdge='e'+branch.hostEdge,rootEdge='e'+branch.rootEdge;
    const host=design.joins.find(join=>join.a.panel===a.front.piece&&join.a.edge===hostEdge&&!join.a.window);
    const root=design.joins.find(join=>join.a.panel===b.front.piece&&join.a.edge===rootEdge&&!join.a.window);
    if(!host||!root||host.turningGapMm)throw Error('Place the branch on an unused host bank without a turning opening.');
    const hostBank=edge(a.geometry,hostEdge),rootBank=edge(b.geometry,rootEdge);
    const length=distance(...hostBank),span=distance(...rootBank);
    if(span<18 || Math.min(branch.center,1-branch.center)*length-span/2<12)
      throw Error('Give '+branch.child+' an open root at least 18 mm wide with 12 mm of host seam beyond both ends.');
    const turn=root.turningGapMm ? design.joins.find(join=>join.a.panel===a.front.piece&&join.turningGapMm) : undefined;
    if(root.turningGapMm&&!turn&&!children.has(branch.host))
      throw Error(branch.host+' needs an accessible turning opening outside its branch banks.');
    mount(a,b,hostBank,rootBank,branch.center,span);
    const window=(end:Endpoint,center:number,part:'before'|'opening'|'after'):Endpoint=>({...end,window:{center,spanMm:span,part}});
    const front=(part:'before'|'opening'|'after')=>window(host.a,branch.center,part);
    const back=(part:'before'|'opening'|'after')=>window(host.b,1-branch.center,part);
    const link=(a:Endpoint,b:Endpoint):Join=>({a,b,orientation:'opposite',mode:'match',registerEnds:true});
    design.joins=design.joins.filter(join=>join!==host&&join!==root);
    // Prepare the child first, then the banks, and lastly close the remainder
    // of the host shell. Retain every physical edge; only partition its seam.
    design.joins.push(link(front('opening'),root.a),link(back('opening'),root.b),
      link(front('before'),back('after')),link(front('after'),back('before')));
    mounted.add(branch.child);
  }
}
