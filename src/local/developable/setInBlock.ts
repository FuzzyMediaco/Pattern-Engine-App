import { svgPathProperties } from 'svg-path-properties';
import { pt, type Edge, type Geometry, type Point } from './geometry';

export const straight = (id: string, to: Point): Edge => ({ kind: 'line', id, to });
const curve = (id: string, control1: Point, control2: Point, to: Point): Extract<Edge, {kind: 'cubic'}> =>
  ({ kind: 'cubic', id, control1, control2, to });
export const outline = (start: Point, edges: Edge[]): Geometry => ({ version: 1, start, edges });

type Cubic = Extract<Edge, {kind: 'cubic'}>;

function curveLength(start: Point, edge: Cubic) {
  const xy = ({x, y}: Point) => x + ' ' + y;
  return new svgPathProperties(`M ${xy(start)} C ${xy(edge.control1)} ${xy(edge.control2)} ${xy(edge.to)}`).getTotalLength();
}

export function edgeLength(geometry: Geometry, id: string) {
  const i = geometry.edges.findIndex(edge => edge.id === id);
  if (i < 0) throw Error('Missing stitch edge ' + id);
  const start = geometry.edges[i - 1]?.to ?? geometry.start;
  const edge = geometry.edges[i];
  if (edge.kind === 'cubic') return curveLength(start, edge);
  if (edge.kind === 'line') return Math.hypot(edge.to.x - start.x, edge.to.y - start.y);
  throw Error('The garment block requires a line or a cubic edge.');
}

function splitCurve(start: Point, edge: Cubic, at: number): [Cubic, Cubic] {
  const lerp = (a: Point, b: Point) => pt(a.x + (b.x - a.x) * at, a.y + (b.y - a.y) * at);
  const a = lerp(start, edge.control1), b = lerp(edge.control1, edge.control2), c = lerp(edge.control2, edge.to);
  const left = lerp(a,b), right = lerp(b,c), mid = lerp(left,right);
  return [curve('neckFacing',a,left,mid),curve('neckLining',right,c,edge.to)];
}

// Solve a cubic division by walked distance, then perform the exact
// de Casteljau split. The original curve and its tangent are preserved.
export function splitStart(g:Geometry,id:string,mm:number,lead:string){
  const index=g.edges.findIndex(e=>e.id===id),edge=g.edges[index],start=g.edges[index-1]?.to??g.start;
  if(edge.kind!=='cubic'||mm<=0||mm>=curveLength(start,edge))throw Error('The requested interval exceeds this seam curve.');
  let lo=0,hi=1;
  for(let i=0;i<36;i++){
    const t=(lo+hi)/2,[first]=splitCurve(start,edge,t);
    if(curveLength(start,first)<mm)lo=t;else hi=t;
  }
  const [a,b]=splitCurve(start,edge,(lo+hi)/2);
  g.edges.splice(index,1,{...a,id:lead},{...b,id});
}

export interface SetInBlock {
  halfShoulder: number;
  neckWidth: number;
  neckDrop: number;
  shoulderDrop: number;
  underarm: number;
  quarterChest: number;
  quarterHem: number;
  shellLength: number;
}

export function bodice(block: SetInBlock) {
  const {halfShoulder, neckWidth, neckDrop, shoulderDrop, underarm, quarterChest, quarterHem, shellLength} = block;
  const frontCenter = pt(0, neckDrop);
  const backCenter = pt(0, Math.round(neckDrop * .24));
  const neckShoulder = pt(neckWidth, 0), shoulder = pt(halfShoulder, shoulderDrop);
  const armpit = pt(quarterChest, underarm), sideHem = pt(quarterHem, shellLength);
  const centerHem = pt(0, shellLength);
  const frontNeck = curve('neck', pt(neckWidth*.67,neckDrop), pt(neckWidth,neckDrop*.65), neckShoulder);
  const backNeck = curve('neckRight',pt(neckWidth*.57,backCenter.y),pt(neckWidth*.83,5),neckShoulder);
  const frontArm = curve('armhole',pt(halfShoulder-12,shoulderDrop+(underarm-shoulderDrop)*.44),
    pt(quarterChest-82,underarm-1), armpit);
  const backArm = curve('armholeRight',pt(halfShoulder+7,shoulderDrop+(underarm-shoulderDrop)*.32),
    pt(quarterChest-63,underarm-1), armpit);
  const side = curve('side',pt(quarterChest,underarm+Math.min(110,(shellLength-underarm)*.43)),
    pt(quarterHem,shellLength-85),sideHem);
  const front = outline(frontCenter, [frontNeck, straight('shoulder',shoulder),frontArm,side,
    straight('hem',centerHem),straight('zipper',frontCenter)]);
  const rightBack = [backNeck,straight('shoulderRight',shoulder),backArm,{...side,id:'sideRight'},straight('hemRight',centerHem)];
  const reflected = ({x,y}:Point) => pt(-x,y);
  const back = outline(backCenter, [...rightBack, ...rightBack.map((e,i) => {
    const id = e.id.replace('Right','Left'), to = reflected(rightBack[i-1]?.to ?? backCenter);
    return e.kind === 'cubic' ? curve(id,reflected(e.control2),reflected(e.control1),to) : straight(id,to);
  }).reverse()]);

  const [facingNeck, liningNeck] = splitCurve(frontCenter,frontNeck,.43);
  const facingFoot = pt(facingNeck.to.x,shellLength);
  const facing = outline(frontCenter,[facingNeck,straight('liningEdge',facingFoot),
    straight('hemFacing',centerHem),straight('zipper',frontCenter)]);
  const lining = outline(facingNeck.to,[liningNeck,straight('shoulder',shoulder),frontArm,side,
    straight('hemLining',facingFoot),straight('facingEdge',facingNeck.to)]);
  return {front, back, facing, lining};
}

// Solve the cap depth and shoulder notch together so the two real cap curves
// walk their own armholes without moving either underarm or shortening the cuff.
export function setInSleeve(frontMm: number, backMm: number, bicep: number, wrist: number, length: number) {
  function halfCap(name:'front'|'back', span:number, depth:number) {
    const front = name === 'front';
    const start = pt(0,front ? depth : 0);
    return {start, edge: front
      ? curve('capFront',pt(span*.32,depth),pt(span*.52,0),pt(span,0))
      : curve('capBack',pt(span*.5,0),pt(span*.73,depth),pt(span,depth))};
  }
  function widthAt(name:'front'|'back', target:number, depth:number) {
    let lo=0, hi=target;
    for(let i=0;i<28;i++){
      const width=(lo+hi)/2, {start,edge}=halfCap(name,width,depth);
      if(curveLength(start,edge)<target)lo=width;else hi=width;
    }
    return (lo+hi)/2;
  }
  const minDepth = 56, maxDepth = Math.min(frontMm,backMm)*.94;
  const spanAt = (depth:number) => widthAt('front',frontMm,depth) + widthAt('back',backMm,depth);
  if (bicep >= spanAt(minDepth) || bicep <= spanAt(maxDepth))
    throw Error('The sleeve and shoulder proportions need a wider armhole or a different body block.');
  let lo=minDepth, hi=maxDepth;
  for(let i=0;i<28;i++){
    const depth=(lo+hi)/2;
    if(spanAt(depth)>bicep)lo=depth;else hi=depth;
  }
  const capDepth=(lo+hi)/2, notch=widthAt('front',frontMm,capDepth);
  if (length < capDepth + 130) throw Error('The measured arm is too short for this sleeve and cuff.');
  const {start,edge:front}=halfCap('front',notch,capDepth);
  const {edge:back}=halfCap('back',bicep-notch,capDepth);
  const shift=(p:Point)=>pt(p.x+notch,p.y);
  return outline(start,[front,curve('capBack',shift(back.control1),shift(back.control2),shift(back.to)),
    straight('underarmBack',pt((bicep+wrist)/2,length)),straight('wrist',pt((bicep-wrist)/2,length)),
    straight('underarmFront',start)]);
}
