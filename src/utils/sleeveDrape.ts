import {Euler,Quaternion,Vector3} from 'three';
import type {UniversalPatternBundle} from '../types/pattern';
import type {Row} from '../local/developable/panelStrip';

type Panel={id:string;rows:Row[]};
type SleevePose={offset:(u:number,level:number)=>Vector3;turn:Quaternion};
const cache=new WeakMap<UniversalPatternBundle,Map<string,SleevePose>>();
const sides=4,perRow=8;

/** Barycentric point on the same diagonal used when the strip was unfolded. */
function onStrip(rows:Row[],u:number,level:number){
  const r=Math.min(Math.floor(level),rows.length-2),v=level-r;
  const [a,b]=rows[r],[c,d]=rows[r+1];
  const xyz=u+v<=1?a.map((n,i)=>n*(1-u-v)+b[i]*u+c[i]*v):b.map((n,i)=>n*(1-v)+c[i]*(1-u)+d[i]*(u+v-1));
  return new Vector3(xyz[0],xyz[1],xyz[2]);
}

/** Pose the sewn tube around a lowered, slightly bent arm. A shared grid
 * welds all five panel edges. The shoulder opening and rotated wrist remain
 * pinned. Distance projection relaxes the original flat-triangle lengths in
 * between. This bounded static solve is a stance preview for these sleeves. */
function solveSleeve(panels:Panel[],side:number,out:Map<string,SleevePose>) {
  if(panels.length!==5 || panels.some(p=>p.rows.length!==3))return;
  const chain=panels.map((p,i)=>{
    const next=panels[(i+1)%panels.length];
    const end=new Vector3(...p.rows[0][1]);
    return {panel:p,forward:next.rows[0].some(v=>end.distanceTo(new Vector3(...v))<.001)};
  });
  const width=panels.length*sides,height=2*perRow,vertices=(height+1)*width;
  const at=(row:number,col:number)=>row*width+(col+width)%width;
  const raw:Vector3[]=[],posed:Vector3[]=[],pins:number[]=[];
  for(let j=0;j<=height;j++)for(let i=0;i<width;i++){
    const {panel,forward}=chain[Math.floor(i/sides)];
    const u=(i%sides)/sides;
    raw.push(onStrip(panel.rows,forward?u:1-u,j/perRow));pins.push(j===0||j===height?0:1);
  }
  const center=(row:number)=>raw.slice(row*width,(row+1)*width).reduce((v,p)=>v.add(p),new Vector3()).divideScalar(width);
  const shoulder=center(0),elbow=center(perRow),cuff=center(height);
  const reach=shoulder.distanceTo(cuff),axis=cuff.clone().sub(elbow).normalize();
  const turn=new Quaternion().setFromEuler(new Euler(-.14,0,-side*.32,'XYZ'));
  const bend=axis.multiplyScalar(-reach*.038).applyQuaternion(turn);
  for(let i=0;i<vertices;i++){
    const t=Math.floor(i/width)/height;
    const desired=raw[i].clone().sub(shoulder).applyQuaternion(turn).add(shoulder).addScaledVector(bend,t);
    const p=raw[i].clone().lerp(desired,Math.min(1,t*2));
    p.z-=Math.sin(t*Math.PI)*reach*.035;
    posed.push(p);
  }
  const lengths:{a:number;b:number;len:number;strength:number;sewn:boolean}[]=[];
  const link=(a:number,b:number,strength=1,sewn=false)=>lengths.push({a,b,len:raw[a].distanceTo(raw[b]),strength,sewn});
  for(let row=0;row<=height;row++)for(let col=0;col<width;col++){
    const a=at(row,col),b=at(row,col+1);link(a,b,1,row===perRow);
    if(row===height)continue;
    const c=at(row+1,col),d=at(row+1,col+1);
    link(a,c,1,col%sides===0);
    const forward=chain[Math.floor(col/sides)].forward;
    link(b,c,forward?1:.045);link(a,d,forward?.045:1);
    if(row%4===0 && col<width/2)link(a,at(row,col+width/2),.003);
  }
  const sewingLines=lengths.filter(link=>link.sewn);
  for(let pass=0;pass<1150;pass++){
    // Finish on the printed section and seam lengths. Local bending inside
    // a panel can accommodate a small diagonal residual between landmarks.
    const constraints=pass<500||pass>=890?lengths:sewingLines;
    if(pass===890)for(let i=0;i<vertices;i++){
      if((i%width)%sides===0 || Math.floor(i/width)===perRow)pins[i]=0;
    }
    // Reverse the sweep order on alternate passes to avoid a left/right bias.
    for(let k=0;k<constraints.length;k++){
      const {a,b,len,strength}=constraints[pass%2?k:constraints.length-1-k];
      const w=pins[a]+pins[b];if(!w)continue;
      const p=posed[a],q=posed[b],dx=q.x-p.x,dy=q.y-p.y,dz=q.z-p.z;
      const now=Math.sqrt(dx*dx+dy*dy+dz*dz);if(now<1e-8)continue;
      const correction=(now-len)/now/w*strength;
      if(pins[a]){p.x+=dx*correction;p.y+=dy*correction;p.z+=dz*correction;}
      if(pins[b]){q.x-=dx*correction;q.y-=dy*correction;q.z-=dz*correction;}
    }
  }
  const delta=posed.map((p,i)=>p.sub(raw[i]));
  chain.forEach(({panel,forward},index)=>out.set(panel.id,{turn,offset:(u,level)=>{
    const x=(forward?u:1-u)*sides,y=Math.max(0,Math.min(height,level*perRow));
    const i=Math.min(sides-1,Math.floor(x)),j=Math.min(height-1,Math.floor(y));
    const col=index*sides+i,fu=x-i,fv=y-j;
    return delta[at(j,col)].clone().lerp(delta[at(j,col+1)],fu)
      .lerp(delta[at(j+1,col)].clone().lerp(delta[at(j+1,col+1)],fu),fv);
  }}));
}

export function relaxedSleeve(pattern:UniversalPatternBundle,pieceKey:string) {
  let values=cache.get(pattern);
  if(!values){
    values=new Map();const design=pattern.draftSpec?.componentDesign;
    const plan=pattern.draftSpec?.cloudDesign?.proposal.shape;
    if(plan?.kind==='garment' && plan.style==='bomber' && design)for(const n of [1,2]){
      const parts=design.panels.flatMap(p=>p.id.startsWith('arm'+n+'s') && p.form.kind==='developed-strip'?[{id:p.id,rows:p.form.rows}]:[]);
      solveSleeve(parts,n===1?1:-1,values);
    }
    cache.set(pattern,values);
  }
  return values.get(pieceKey);
}
