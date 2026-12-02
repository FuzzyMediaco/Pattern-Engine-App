import { blocks, type GarmentMeasurements, type GarmentPlan } from '../../ai/garmentPlan';
import type { Design, Endpoint } from './design';
import { developStrip, distance3, type Row, type Strip, type V3 } from './panelStrip';

type Boundary={panel:string;edge:string; a:V3;b:V3};
const pointKey=(p:V3)=>p.map(n=>Math.round(n*1e5)).join('/');
const edgeKey=(a:V3,b:V3)=>[pointKey(a),pointKey(b)].sort().join('|');
const port=(e:Boundary):Endpoint=>({panel:e.panel,copy:0,edge:e.edge});
type Finish=Design['finishes'][number]['treatment'];

/** Match real 3D boundary segments before unfolding. An unmatched edge must be
 * explicitly designated as an open/finished edge or the construction fails. */
class Shell {
  design:Design={version:1,panels:[],joins:[],finishes:[]};
  edges=new Map<string,Boundary[]>();
  free=new Map<string,{treatment:Finish;allowanceMm:number}>();
  closureKeys=new Set<string>();
  closures:{points:V3[];style:'invisible'|'separating'}[]=[];
  panel(id:string,label:string,rows:Row[],material:'Main'|'Contrast'='Main') {
    const form:Strip={kind:'developed-strip',rows};
    this.design.panels.push({id,label,quantity:1,material,form,dimensionSource:'example'});
    const vertices=rows.flat();
    for(const {id:edge,a,b} of developStrip(rows).boundary) {
      const item={panel:id,edge,a:vertices[a],b:vertices[b]};
      const key=edgeKey(item.a,item.b);
      this.edges.set(key,[...(this.edges.get(key)??[]),item]);
    }
  }
  finish(a:V3,b:V3,treatment:Finish,allowanceMm:number) {
    this.free.set(edgeKey(a,b),{treatment,allowanceMm});
  }
  zipper(points:V3[],style:'invisible'|'separating') {
    this.closures.push({points,style});
    const pairs=points.slice(1).map((p,i)=>{
      const key=edgeKey(points[i],p),hits=this.edges.get(key);
      if(hits?.length!==2) throw Error('The zipper needs two continuous physical fronts or backs.');
      this.closureKeys.add(key);
      return hits;
    });
    const ends=pairs[0].map(hit=>{
      const panel=this.design.panels.find(p=>p.id===hit.panel)!;
      if(panel.form.kind!=='developed-strip')throw Error('Unsupported zipper panel.');
      const form=panel.form;
      const edges=developStrip(form.rows).boundary;
      const indices=pairs.map(pair=>edges.findIndex(e=>e.id===pair.find(p=>p.panel===panel.id)?.edge)).sort((a,b)=>a-b);
      if(indices.some((v,i)=>v<0 || (i>0 && v!==indices[i-1]+1)))throw Error('Zipper tape cannot bridge disconnected edges.');
      (form.groups??=[]).push({id:'zipOpening',start:indices[0],end:indices.at(-1)!+1});
      return {...port(hit),edge:'zipOpening'};
    });
    const length=points.slice(1).reduce((s,p,i)=>s+distance3(points[i],p),0);
    this.design.joins.push({a:ends[0],b:ends[1],mode:'match',orientation:'opposite',zipperMm:Math.round(length),zipperStyle:style});
  }
  complete(oriented=false):Design{
    // Every cut piece is printed for the same face of the fashion fabric.
    // Choose compatible winding before assigning seam IDs or zipper intervals.
    if(!oriented){
      const neighbors=new Map<string,{id:string;reverse:boolean}[]>();
      for(const [a,b] of this.edges.values()){
        if(!b)continue;
        const reverse=pointKey(a.a)===pointKey(b.a);
        for(const [source,target] of [[a,b],[b,a]]){
          const items=neighbors.get(source.panel)??[];
          items.push({id:target.panel,reverse});
          neighbors.set(source.panel,items);
        }
      }
      const start=this.design.panels[0].id;
      const flipped=new Map<string,boolean>([[start,false]]);
      const pending=[start];
      while(pending.length){
        const id=pending.pop()!;
        for(const neighbor of neighbors.get(id)??[]){
          const value=Boolean(flipped.get(id)) !== neighbor.reverse;
          if(!flipped.has(neighbor.id)){flipped.set(neighbor.id,value);pending.push(neighbor.id);}
          else if(flipped.get(neighbor.id)!==value)throw Error('Cannot orient the sewing surfaces consistently.');
        }
      }
      if(flipped.size!==this.design.panels.length)throw Error('A garment panel is disconnected.');
      // XOR with reverse=true flips the adjacent panel relative to its host.
      const revised=new Shell();
      for(const p of this.design.panels){
        if(p.form.kind!=='developed-strip')throw Error('Unexpected garment panel type.');
        revised.panel(p.id,p.label,flipped.get(p.id)?p.form.rows.map(([a,b])=>[b,a]):p.form.rows,p.material==='Contrast'?'Contrast':'Main');
      }
      revised.free=this.free;
      for(const c of this.closures)revised.zipper(c.points,c.style);
      return revised.complete(true);
    }
    // Collapse adjacent sections that belong to the same physical seam.
    // Each fitting station stays a vertex of the actual developed edge.
    const pairs=new Map<string,{left:Boundary;right:Boundary}[]>();
    for(const [key,edges] of this.edges) {
      if(this.closureKeys.has(key))continue;
      const [a,b]=edges;
      if(edges.length===1) {
        const finish=this.free.get(key);
        if(!finish)throw Error('Open boundary needs a named finish: '+a.panel+'/'+a.edge+'.');
        this.design.finishes.push({edge:port(a),...finish});
      } else if(edges.length===2 && !this.free.has(key)) {
        const [left,right]=a.panel<b.panel?[a,b]:[b,a];
        const id=left.panel+'|'+right.panel;
        const run=pairs.get(id)??[];
        run.push({left,right});
        pairs.set(id,run);
      } else throw Error('Conflicting cloth layers on '+a.panel+'/'+a.edge+'.');
    }
    const closure=this.design.joins.splice(0);
    function group(form:Strip,indices:number[],name:string,endpoint:Boundary){
      if(indices.length===1)return port(endpoint);
      (form.groups??=[]).push({id:name,start:Math.min(...indices),end:Math.max(...indices)+1});
      return {...port(endpoint),edge:name};
    }
    for (const run of pairs.values()) {
      const forms=[run[0].left,run[0].right].map(({panel})=>{
        const form=this.design.panels.find(p=>p.id===panel)!.form;
        if(form.kind!=='developed-strip')throw Error('No developed seam on this panel.');
        return form;
      });
      const lists=forms.map(f=>developStrip(f.rows).boundary.map(e=>e.id));
      const edges=run.map(({left,right})=>({left,right,li:lists[0].indexOf(left.edge),ri:lists[1].indexOf(right.edge)})).sort((a,b)=>a.li-b.li);
      for(let i=0;i<edges.length;){
        let j=i+1;
        while(j<edges.length && edges[j].li===edges[j-1].li+1 && Math.abs(edges[j].ri-edges[j-1].ri)===1)j++;
        const part=edges.slice(i,j),first=part[0],name='interface'+(this.design.joins.length+1);
        this.design.joins.push({a:group(forms[0],part.map(p=>p.li),name,first.left),b:group(forms[1],part.map(p=>p.ri),name,first.right),mode:'match',
          orientation:pointKey(first.left.a)===pointKey(first.right.a)?'same':'opposite'});
        i=j;
      }
    }
    this.design.joins.push(...closure);
    // One continuous bound edge stays one sewing operation even when the
    // shoulder strap needs several stations to go over a rounded shoulder.
    const finishes=this.design.finishes.splice(0);
    for(const panel of this.design.panels){
      if(panel.form.kind!=='developed-strip')continue;
      const form=panel.form,boundary=developStrip(form.rows).boundary;
      const items=finishes.filter(f=>f.edge.panel===panel.id).map(f=>({f,i:boundary.findIndex(e=>e.id===f.edge.edge)}))
        .sort((a,b)=>a.i-b.i);
      for(let i=0;i<items.length;){
        const {f}=items[i];let end=i+1;
        while(f.treatment==='bind' && end<items.length && items[end].i===items[end-1].i+1 &&
          items[end].f.treatment==='bind' && items[end].f.allowanceMm===f.allowanceMm)end++;
        if(end===i+1)this.design.finishes.push(f);
        else{
          const id='binding'+i;
          (form.groups??=[]).push({id,start:items[i].i,end:items[end-1].i+1});
          this.design.finishes.push({...f,edge:{...f.edge,edge:id}});
        }
        i=end;
      }
    }
    return this.design;
  }
}
const radians=(n:number)=>n*Math.PI/180;
const degCircle=(angles:number[],circumference:number,ratio:number,y:number):V3[]=>{
  const ring=angles.map(d=>[Math.sin(radians(d)),0,ratio*Math.cos(radians(d))] as V3);
  const factor=circumference/ring.reduce((acc,p,i)=>acc+distance3(p,ring[(i+1)%ring.length]),0);
  return ring.map(([x,,z])=>[x*factor,y,z*factor]);
};
function ringPanels(shell:Shell,rings:V3[][],prefix:string,label:string) {
  const count=rings[0].length;
  for(let i=0;i<count;i++)
    shell.panel(prefix+(i+1),label+' '+(i+1),rings.map(row=>[row[i],row[(i+1)%count]]));
}

/** Bracket and solve measured seam lengths; an impossible interval is a fit diagnostic. */
function solveLength(measure:(parameter:number)=>number,target:number,low:number,high:number,diagnostic:string) {
  if(target<measure(low)||target>measure(high))throw Error(diagnostic);
  for(let i=0;i<45;i++){
    const mid=(low+high)/2;
    if(measure(mid)<target)low=mid;else high=mid;
  }
  return (low+high)/2;
}

function distributeBust(ring:V3[],frontFinished:number,total:number) {
  // The sides hold their positions. Fit the front and back arcs independently
  // to the measured cloth lengths between the two side seams.
  const adjust=(front:boolean,target:number)=>{
    const edges=ring.map((p,i)=>[p,ring[(i+1)%ring.length]])
      .filter(([a,b])=>front?a[2]+b[2]>0:a[2]+b[2]<0);
    const length=(factor:number)=>edges.reduce((sum,[a,b])=>sum+Math.hypot(
      a[0]-b[0],a[1]-b[1],factor*(a[2]-b[2])),0);
    return solveLength(length,target,.05,3,
      'The front bust arc and remaining back arc must each span the width of the torso. Check both measurements at the same bust level.');
  };
  const front=adjust(true,frontFinished),back=adjust(false,total-frontFinished);
  return ring.map(([x,y,z]):V3=>[x,y,z*(z>=0?front:back)]);
}

function bridal(plan:GarmentPlan,b:GarmentMeasurements){
  const shell=new Shell(), length=plan.lengthMm;
  if(plan.collarHeightMm!==undefined)throw Error('The bridal slip has shoulder straps. Use front neckline drop to shape its neckline.');
  if(length<950 || length>1650)throw Error('Choose a shoulder-to-hem sample length between 950 and 1650 mm.');
  if(plan.hemSweepMm < b.hip+plan.hipEaseMm+120)throw Error('The flared bridal skirt needs at least 120 mm more hem sweep than its finished hip.');
  const angles=[0,25,37,90,143,155,180,205,217,270,323,335];
  const waistY=length-b.shoulderToWaist, hipY=waistY-b.waistToHip, bustY=waistY+b.bustToWaist;
  const bust=b.bust+plan.bustEaseMm,waist=b.waist+plan.waistEaseMm,hip=b.hip+plan.hipEaseMm;
  if(b.bustToWaist+100>=b.shoulderToWaist)throw Error('Bust and shoulder levels leave insufficient length for the straps. Check bust-to-waist and shoulder-to-waist lengths.');
  const rings=[
    degCircle(angles,plan.hemSweepMm,.77,0),
    degCircle(angles,hip*1.05,.76,hipY*.72),
    degCircle(angles,hip,.77,hipY),
    degCircle(angles,waist,.72,waistY),
    degCircle(angles,Math.max(waist+30,bust-75),.72,bustY-75),
    degCircle(angles,bust,.78,bustY),
  ];
  const top=degCircle(angles,bust*.91,.66,bustY+80).map(([x,y,z],i):V3=>{
    const theta=angles[i];
    const isStrapEnd=[1,2,4,5,7,8,10,11].includes(i);
    return [x,isStrapEnd?y+15:theta===0?y+15-(plan.necklineDropMm??35):theta===180?y-10:y-20,z];
  });
  if(b.frontBustArc!==undefined){
    const frontFraction=b.frontBustArc/b.bust;
    // Apportion design ease by the actual front/back body arcs. Blend the
    // fullness out at the underbust and neck without changing their girths.
    rings[4]=distributeBust(rings[4],Math.max(waist+30,bust-75)*(.5+.65*(frontFraction-.5)),Math.max(waist+30,bust-75));
    rings[5]=distributeBust(rings[5],bust*frontFraction,bust);
  }
  rings.push(top);
  ringPanels(shell,rings,'gore','Shaped gown panel');
  [[1,2,5,4],[11,10,7,8]].forEach(([a,b,c,d],i)=>{
    const start:Row=[top[a],top[b]],end:Row=[top[c],top[d]];
    // Carry the strap up, over and down the shoulder. A single sharp apex
    // introduced an artificial fold in both the sewn target and flat strap.
    const rows:Row[]=Array.from({length:9},(_,k)=>{
      if(k===0)return start;
      if(k===8)return end;
      const angle=Math.PI*k/8,blend=(1-Math.cos(angle))/2;
      return start.map((front,j):V3=>{
        const back=end[j],height=front[1]+blend*(back[1]-front[1]);
        return [front[0]+blend*(back[0]-front[0]),height+(length-height)*Math.sin(angle),
          front[2]+blend*(back[2]-front[2])];
      }) as Row;
    });
    shell.panel('strap'+(i+1),'Bridal shoulder strap '+(i+1),rows);
    for (let k=0;k<rows.length-1;k++)for(let side=0;side<2;side++) shell.finish(rows[k][side],rows[k+1][side],'bind',6);
  });
  angles.forEach((_,i)=>{
    const j=(i+1)%angles.length;
    shell.finish(rings[0][i],rings[0][j],'hem',18);
    if(![1,4,7,10].includes(i))shell.finish(top[i],top[j],'bind',6);
  });
  shell.zipper(rings.slice(2).map(r=>r[6]),'invisible');
  return shell.complete();
}
function bomber(plan:GarmentPlan,b:GarmentMeasurements){
  const shell=new Shell(), h=plan.lengthMm;
  if(plan.necklineDropMm!==undefined)throw Error('Use collar height for the bomber. The bridal front neckline setting belongs to the slip.');
  if(h<450||h>780)throw Error('The bomber block needs a shoulder-to-hem length from 450 to 780 mm.');
  if(plan.bustEaseMm<100 || plan.waistEaseMm<60)throw Error('Allow at least 100 mm chest ease and 60 mm waist ease for the blouson shell.');
  const finishedChest=b.bust+plan.bustEaseMm, finishedHip=b.hip+plan.hipEaseMm;
  if(plan.hemSweepMm < finishedHip || plan.hemSweepMm>finishedChest*1.35)
    throw Error('The uncontracted bomber hem must clear hips plus ease and fit within 135% of the finished chest.');
  const angles=[0,25,55,70,90,110,125,155,180,205,235,250,270,290,305,335];
  const rings=[
    degCircle(angles,plan.hemSweepMm,.78,0),
    degCircle(angles,Math.max(b.waist+plan.waistEaseMm,plan.hemSweepMm)*1.02,.78,h*.21),
    degCircle(angles,finishedChest,.76,h*.45),
  ];
  const upperWidth=b.shoulder/2+15,neckWidth=b.shoulder*.19;
  const half:V3[]=[
    [0,h-53,89],[neckWidth,h-8,48],[upperWidth,h-22,41],
    [upperWidth+8,h-100,86],[upperWidth+12,h-198,0],
    [upperWidth+8,h-100,-81],[upperWidth,h-22,-38],[neckWidth,h-8,-52],[0,h-15,-66],
  ];
  const top:V3[]=[...half,...half.slice(1,-1).reverse().map(([x,y,z]):V3=>[-x,y,z])];
  rings.push(top);
  ringPanels(shell,rings,'shell','Blouson body panel');
  // The collar walks the entire neck to the top of the zipper on both
  // fronts. Taper its two upper tips away from the closed zipper so they can
  // be finished separately without joining or crossing.
  const neckline=[0,1,7,8,9,15,0].map(i=>top[i]);
  const collarHeight=plan.collarHeightMm??28;
  const collar:Row[]=neckline.map(([x,y,z],i)=>{
    const tip=i===0?1:i===neckline.length-1?-1:0;
    return [[x,y,z],[x*.92+tip*Math.min(12,collarHeight*.35),y+collarHeight,z*.92]];
  });
  shell.panel('stand','Shaped stand collar',collar,'Contrast');
  for(let i=0;i<collar.length-1;i++) shell.finish(collar[i][1],collar[i+1][1],'bind',6);
  shell.finish(...collar[0],'bind',6); shell.finish(...collar.at(-1)!,'bind',6);
  for(let side=0;side<2;side++){
    const sideSign=side===0?1:-1;
    const idx=(n:number)=>side===0?n:(16-n)%16;
    shell.panel('shoulder'+(side+1),'Shoulder yoke '+(side+1),[
      [top[idx(1)],top[idx(2)]],[top[idx(7)],top[idx(6)]],
    ]);
    const opening=[2,3,4,5,6].map(i=>top[idx(i)]);
    const center=opening.reduce((s,p)=>s.map((v,k)=>v+p[k]/opening.length) as V3,[0,0,0] as V3);
    const profile=opening.map(p=>Math.atan2(p[2]-center[2],p[1]-center[1]));
    function section(distance:number,circumference:number):V3[]{
      const vectors=profile.map(angle=>[sideSign*.80*Math.cos(angle),.60*Math.cos(angle),Math.sin(angle)] as V3);
      const perimeter=vectors.reduce((s,v,i)=>s+distance3(v,vectors[(i+1)%vectors.length]),0);
      return vectors.map(([x,y,z])=>[center[0]+sideSign*.60*distance+x*circumference/perimeter,
        center[1]-.80*distance+y*circumference/perimeter,center[2]+z*circumference/perimeter]);
    }
    const elbowGirth=Math.max(b.upperArm+50,finishedChest*.35);
    // Measure from the anatomical shoulder tip across the extended shoulder
    // onto the finished sleeve. The lengthwise midline of an unfolded pair of
    // triangles equals the mean length of its two longitudinal boundaries.
    const yokeInner=top[idx(1)].map((v,k)=>(v+top[idx(7)][k])/2) as V3;
    const yokeOuter=top[idx(2)].map((v,k)=>(v+top[idx(6)][k])/2) as V3;
    const yokeExtension=distance3(yokeInner,yokeOuter)*(upperWidth-b.shoulder/2)/(upperWidth-neckWidth);
    function shoulderToWrist(axial:number) {
      const elbow=section(axial*.52,elbowGirth),cuff=section(axial,b.wrist+120);
      return yokeExtension+[0,opening.length-1].reduce((sum,i)=>sum+
        (distance3(opening[i],elbow[i])+distance3(elbow[i],cuff[i]))/2,0);
    }
    const armLength=solveLength(shoulderToWrist,b.arm,b.arm*.25,b.arm*1.25,
      'The shoulder, arm and cuff measurements cannot form this sleeve. Check shoulder tip to wrist with the elbow slightly bent.');
    const elbow=section(armLength*.52,elbowGirth);
    const cuff=section(armLength,b.wrist+120);
    ringPanels(shell,[opening,elbow,cuff],'arm'+(side+1)+'s','Sleeve '+(side+1)+' panel');
    for(let i=0;i<cuff.length;i++)shell.finish(cuff[i],cuff[(i+1)%cuff.length],'hem',32);
  }
  for(let i=0;i<16;i++)shell.finish(rings[0][i],rings[0][(i+1)%16],'hem',35);
  shell.zipper(rings.map(r=>r[0]),'separating');
  return shell.complete();
}
export function garmentDesign(plan:GarmentPlan,measurements=blocks[plan.block]){
  return plan.style==='bomber'?bomber(plan,measurements):bridal(plan,measurements);
}
