import {tabKinematics} from './tabStudy';
import {leadService} from './leadService';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { waistPlan } from './trouserWaist';
import { carryLayout } from './carryLayout';
import { windowPractice } from './jacketWindow';
import { swatchSize, textileSwatch } from '../utils/textileSwatch';
import { ink, type Study } from './spatial';
import type { ConfirmedDraftSpec } from '../types/pattern';

// Orthographic, seam-line millimetres. This is a section through each
// mechanism. Gaps between layers and fabric thickness are exaggerated.
export function spatialModel(spec:ConfirmedDraftSpec, study:Study) {
  const stitch=spec.stitch!;
  const root=new T.Group(), groups=study.parts.map((part,index)=>{
    const g=new T.Group();
    g.name=part.name;
    g.userData.index=index;
    root.add(g);
    return g;
  });
  const clothMap=new T.DataTexture(textileSwatch('woven-cotton'),swatchSize,swatchSize,T.RedFormat);
  clothMap.wrapS=clothMap.wrapT=T.RepeatWrapping;
  clothMap.repeat.set(.015,.015);
  clothMap.magFilter=T.LinearFilter;
  clothMap.minFilter=T.LinearMipmapLinearFilter;
  clothMap.generateMipmaps=true;
  clothMap.needsUpdate=true;
  const materials=new Map<string,T.MeshStandardMaterial>();
  function mat(color:string,fabric=false){
    const key=color+(fabric?'#cloth':'');
    if(!materials.has(key)){
      const metal=color===ink.brass || color==='#b4a9a3';
      materials.set(key,new T.MeshStandardMaterial({color,side:T.DoubleSide,
        roughness:metal?.34:fabric?.94:.63,metalness:metal?.31:0,
        ...(fabric&&{bumpMap:clothMap,bumpScale:.23})}));
    }
    return materials.get(key)!;
  }
  function put(g:T.Group,geo:T.BufferGeometry,color:string,x=0,y=0,z=0,fabric=false) {
    const obj=new T.Mesh(geo,mat(color,fabric));
    obj.position.set(x,y,z);
    obj.castShadow=true;
    obj.receiveShadow=true;
    g.add(obj);
    return obj;
  }
  function box(g:T.Group,color:string,x:number,y:number,z:number,w:number,h:number,d:number,r=0) {
    return put(g,r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),color,x,y,z);
  }
  function panel(g:T.Group,color:string,x:number,y:number,z:number,w:number,h:number,slots:number[][]=[]) {
    const rect=(path:T.Path,mx:number,my:number,rw:number,rh:number)=>{
      path.moveTo(mx-rw/2,my-rh/2);
      path.lineTo(mx+rw/2,my-rh/2);path.lineTo(mx+rw/2,my+rh/2);
      path.lineTo(mx-rw/2,my+rh/2);path.closePath();
    };
    const shape=new T.Shape();rect(shape,0,0,w,h);
    for (const [cx,cy,sw,sh] of slots) {
      const slot=new T.Path();rect(slot,cx,cy,sw,sh);shape.holes.push(slot);
    }
    return put(g,new T.ExtrudeGeometry(shape,{depth:.84,bevelSegments:2,bevelSize:.25,bevelThickness:.25}),color,x,y,z,true);
  }
  function running(g:T.Group,x:number,y:number,z:number,run:number,vertical=false,color=ink.cream) {
    const n=Math.max(1,Math.floor(run/3.75));
    const mesh=new T.InstancedMesh(new T.BoxGeometry(vertical?.5:2.5,vertical?2.5:.5,.28),mat(color),n);
    for(let i=0;i<n;i++) {
      const t=(i+.5)*run/n;
      mesh.setMatrixAt(i,new T.Matrix4().makeTranslation(x+(vertical?0:t),y+(vertical?t:0),z));
    }
    g.add(mesh);
  }
  function disk(g:T.Group,color:string,x:number,y:number,z:number,r:number,d:number) {
    const disc=put(g,new T.CylinderGeometry(r,r,d,48),color,x,y,z);
    disc.rotation.x=Math.PI/2;
    return disc;
  }
  let pose:(p:number,station?:number,selected?:number)=>void=()=>{};
  let eye=new T.Vector3(.22,.32,1);
  let top=new T.Vector3(0,0,1);
  if(study.kind==='indexed'&&study.tab){
    const t=study.tab;
    const [tab,fold,button]=groups;
    const w=t.width,h=t.height,d=t.diameter,last=t.slots.at(-1)!;
    const first=t.slots[0],left=(first+t.anchor)/2,right=last-(first-t.anchor)/2;
    const snap=t.fastener==='snap';
    panel(tab,ink.forest,w/2,0,2,w,h,snap?[]:t.slots.map(x=>[x-w/2,0,1.6,d+2]));
    if(snap)for(const x of t.slots)disk(tab,ink.brass,x,0,3.5,d/2,.9);
    for(const y of [-1,1])running(tab,2,y*(h/2-2),3.3,w-4);
    for(const x of [2,t.anchor-2])running(tab,x,-h/2+2,3.3,h-4,true);
    const side=10;
    panel(fold,ink.flax,(left-side)/2,0,-1.5,left+side,t.band);
    const leaf=(last-first)/2;
    const a=panel(fold,ink.flax,0,0,-1.5,leaf,t.band);
    const b=panel(fold,ink.flax,0,0,-1.5,leaf,t.band);
    const moving=panel(fold,ink.flax,0,0,-1.5,w-right+side,t.band);
    disk(button,ink.brass,0,0,4.8,d/2,1.9);
    disk(button,ink.charcoal,0,0,1.3,.7,4.8);
    if(!snap)for(const x of [-1,1])disk(button,ink.charcoal,x*d/7,0,5.8,.68,.24);
    pose=p=>{
      const {x,angle,z,dx,take,active}=tabKinematics(t,p*study.max);
      a.position.set(left+dx/2,0,-1.5-z/2);
      b.position.set(right-take-dx/2,0,-1.5-z/2);
      a.rotation.y=angle;b.rotation.y=-angle;
      moving.position.x=(right+w+side)/2-take;
      button.position.x=x;
      tab.rotation.y=active?0:-Math.asin(Math.min(.45,7/first));
    };
    eye.set(.14,.71,1);
  }
  if(study.kind==='extension'){
    const {top:a,bottom:b,R,diameter,spacing,sleeveTop,sleeveLength:h,sleeveRadius:r}=leadService(spec)!;
    const [first,last,channel,lead]=groups;
    const ends=[a,b];
    const width=Math.max(a.slotW,b.slotW,2*r+32)+52;
    panel(root,'#ddc9af',0,0,-2,width,spacing+Math.max(a.slotH,b.slotH)+46,
      ends.map(({y,slotW,slotH})=>[0,y,slotW,slotH]));
    for(const [i,{y,width:w,height,length,slotW,slotH}] of ends.entries()){
      panel(root,ink.flax,0,y,-1,slotW+28,slotH+28,[[0,0,slotW,slotH]]);
      for(const sign of [-1,1]){
        running(root,-slotW/2-2,y+sign*(slotH/2+2),.45,slotW+4);
        running(root,sign*(slotW/2+2),y-slotH/2-2,.45,slotH+4,true);
      }
      const g=groups[i];
      box(g,i?ink.wine:ink.charcoal,0,0,length*.1,w,height,length*.8,1);
      box(g,'#b4a9a3',0,0,-length*.4,w*.8,height*.82,length*.2,.6);
    }
    const path:T.Vector3[]=[];
    for(const [i,p] of ends.entries()){
      const sign=i?-1:1;
      if(!i)path.push(new T.Vector3(0,p.y,-p.wall));
      for(let j=0;j<=32;j++){
        const t=Math.PI/64*(i?32-j:j);
        path.push(new T.Vector3(0,p.y-sign*R*(1-Math.cos(t)),R*Math.sin(t)));
      }
      if(i)path.push(new T.Vector3(0,p.y,-p.wall));
    }
    put(lead,new T.TubeGeometry(new T.CatmullRomCurve3(path),128,diameter/2,12),ink.brass);
    // Expose one wall in section. Hinge the lifted cover over the fixed
    // side and show the full run of tape underneath the release side.
    const mid=sleeveTop-h/2,cover=new T.Group();
    channel.add(cover);cover.position.set(-r,mid,R+r);
    panel(cover,ink.forest,r+2,0,0,2*r+4,h);
    running(cover,2*r+1,-h/2+3,1.18,h-6,true);
    box(channel,ink.forest,-r,mid,(R+r)/2,.9,h,R+r);
    panel(channel,ink.cream,r+8,mid,0,12,h-6);
    running(channel,r+8,sleeveTop-h+4,1.18,h-8,true,ink.forest);
    pose=p=>{
      cover.rotation.y=-Math.min(1,p*2)*2.8;
      lead.visible=p<.5;
      for(const [obj,end] of [[first,a],[last,b]] as const){
        const pos=end.pose(p);
        obj.position.set(0,pos.y,pos.z);
        obj.rotation.x=pos.angle;
      }
    };
    eye.set(.94,.18,1);
  }
  if(study.kind==='waist'){
    const t=stitch.trousers!, w=waistPlan(t);
    const tabs=t.adjuster==='tabs', [strip,button,band]=groups;
    const right=w.shieldLength+10;
    const left=tabs?w.anchor+12:Math.max(40,w.travel/2+10);
    const bandWidth=right+left;
    panel(band,ink.flax,(right-left)/2,0,-2,bandWidth,w.depth);
    for(const y of [-17,17])running(band,-left,y,-.82,bandWidth);
    const slot=w.slotEnd-w.slotStart;
    box(band,'#8f5e49',0,0,-1,.9,tabs?w.depth:slot,.8);
    if(!tabs){
      // Lift the shield from its upper fold so the adjustment stays visible.
      const shield=new T.Group(), height=w.depth-4;
      band.add(shield);shield.position.set(w.shieldLength/2,height/2,0);
      panel(shield,'#bd795d',0,-height/2,0,w.shieldLength,height);
      running(shield,-w.shieldLength/2,-height+3,-.38,w.shieldLength);
      shield.rotation.x=-2.27;
      for(const edge of [-slot/2,slot/2])box(band,ink.charcoal,0,edge,0,6,1.6,1);
    }
    const first=tabs?w.anchor+w.button-w.take:w.button;
    const length=tabs?w.tabLength:first+w.travel/2+w.tail;
    const holes=w.settings.map((_,i)=>[first+i*w.pitch-length/2,0,tabs?2.3:Math.min(4,w.pitch*.28),tabs?15:10]);
    panel(strip,ink.forest,length/2,0,.7,length,tabs?w.tabWidth:w.elasticWidth,holes);
    // Clip the excess elastic where the band swallows it. Anchored tabs
    // remain on the outside. The button itself stays fixed on the front.
    if(!tabs) {
      panel(band,ink.flax,-left/2,0,2.5,left,w.depth);
      for(const y of [-17,17])running(band,-left,y,3.73,left);
      for(const edge of [-slot/2,slot/2])box(band,ink.charcoal,-2,edge,3.75,5,1.5,.82);
      for(const y of [-w.elasticWidth/2+2,w.elasticWidth/2-2])
        running(strip,0,y,1.9,length,false,'#93bab2');
      pose=p=>{strip.position.x=-p*w.travel/2};
    }else{
      // The anchor moves farther from the fixed button as the pleat opens.
      for(const dx of [3,7])running(strip,dx,-10,1.95,20,true);
      const crease=box(band,'#b27755',-24,0,-.94,2,w.depth,.7);
      pose=p=>{
        strip.position.x=w.button-first-p*w.travel/2;
        crease.position.x=-24-(w.take-p*w.travel/2)*.5;
        crease.visible=w.take>p*w.travel/2;
        crease.scale.x=Math.max(.1,(w.take-p*w.travel/2)/2);
      };
    }
    disk(button,ink.brass,w.button,0,3,6.2,2.2);
    disk(button,'#a26035',w.button,0,4.12,4.7,.2);
    for (const x of [-1.4,1.4])for (const y of [-1.4,1.4])disk(button,ink.charcoal,w.button+x,y,4.25,.79,.35);
    for(const y of [-1.4,1.4])box(button,ink.cream,w.button,y,4.6,3,.55,.58,.2);
    eye.set(-.17,.32,1);
  }
  if(study.kind==='window'){
    const m=windowPractice(stitch.window!);
    const [lining,support,zip,bag]=groups;
    const {widthMm:w,heightMm:h,zipMm:z}=m;
    const slot=[[0,0,w,h]];
    panel(lining,ink.forest,0,0,0,m.sheetWidthMm,m.sheetHeightMm,slot);
    for(const sign of [-1,1]){
      running(lining,-w/2,sign*(h/2+3),1.24,w);
      running(lining,sign*(w/2+3),-h/2-3,1.24,h+6,true);
    }
    panel(support,ink.flax,0,0,0,m.supportWidthMm,m.supportHeightMm,slot);
    panel(zip,ink.charcoal,0,0,0,z+12,h+10);
    const count=Math.round(z/1.7);
    const teeth=new T.InstancedMesh(new T.BoxGeometry(z/count*.71,h*.38,.7),mat(ink.brass),count);
    for(let i=0;i<count;i++)teeth.setMatrixAt(i,new T.Matrix4().makeTranslation(z*((i+.5)/count-.5),i%2?.28:-.28,1.5));
    zip.add(teeth);
    for(const stop of [z/2,-z/2])box(zip,ink.brass,stop,0,1.45,2.5,h*.67,1.4,.25);
    box(zip,ink.brass,-w*.36,0,3,8,h*.61,3,1);
    box(zip,ink.brass,-w*.36+6,0,5.2,13,h*.39,1.5,.72);
    box(zip,'#624436',-w*.36+10,0,6,3,h*.2,.32,.16);
    panel(bag,ink.wine,0,0,0,m.sheetWidthMm-4,m.sheetHeightMm-7,slot);
    // View from lining face. The turned margin sits against the support,
    // with tapes behind all three and the bag returning behind the tape.
    panel(bag,ink.wine,0,-10,-4,m.sheetWidthMm-4,m.sheetHeightMm+10);
    for(const sign of [-1,1]){
      running(bag,-m.sheetWidthMm/2+4,sign*(m.sheetHeightMm/2-6),1.24,m.sheetWidthMm-8);
      running(support,-w/2-9,sign*(h/2+9),1.25,w+18);
    }
    pose=p=>{
      lining.position.z=3.75+50*p;
      support.position.z=2.28+18*p;
      // Separate the two sides of the pocket bag around the coil.
      bag.position.z=.82-14*p;
      zip.position.z=-1.15-57*p;
      bag.children[1].position.z=-4-66*p;
    };
    eye.set(.12,.64,1);
  }
  if(study.kind==='bays') {
    const b=carryLayout(spec).bays!, u=stitch.bays!;
    const group=(name:string)=>groups[study.parts.findIndex(t=>t.name===name)];
    const bottle=group('Bottle'), sleeve=group('Sleeve'), foam=group('Insulation');
    const {depth:d=0,width:w,height:h}=spec.componentDesign?.insertFrame??spec.scaleMm;
    const left=d/2, rear=-b.centerDepth, ox=b.centerX;
    if (b.bottle) {
      const height=u.bottleHeightMm, radius=u.bottleDiameterMm/2;
      const cap=Math.min(26,height*.18,radius*.78);
      const floorY=b.foam;
      const wall=(g:T.Group,r1:number,r2:number,color:string)=>{
        const ring=new T.Shape();
        // The cutaway exposes the true inner and outer radii.
        const near=Math.PI*.24, far=Math.PI*.76;
        ring.absarc(0,0,r2,far,near+2*Math.PI,false);
        ring.absarc(0,0,r1,near,far-2*Math.PI,true);
        ring.closePath();
        const mesh=put(g,new T.ExtrudeGeometry(ring,{depth:b.sleeveH-b.foam,curveSegments:54,bevelEnabled:false}),color,0,b.sleeveH,0,true);
        mesh.rotation.x=Math.PI/2;
      };
      const bore=b.bore/2, outer=b.outer/2;
      wall(sleeve,outer,outer+1.1,ink.forest);
      wall(sleeve,bore-.65,bore,'#9bbcac');
      if(b.foam)wall(foam,bore,outer,ink.brass);
      put(sleeve,new T.CylinderGeometry(outer+1,outer+1,1,64),ink.forest,0,0,0);
      if(b.foam)put(foam,new T.CylinderGeometry(outer,outer,b.foam,64),ink.brass,0,b.foam/2,0);
      // Both dimensions are the widest envelope. The sculpted shoulder and
      // cap here denote contents only; no hidden bottle details are inferred.
      const heightToNeck=height-cap*1.5;
      const outline=[[0,0],[.88,0],[.95,heightToNeck*.01],[1,heightToNeck*.035],
        [1,heightToNeck*.925],[.99,heightToNeck*.97],[.95,heightToNeck],[.84,heightToNeck+cap*.24],
        [.66,heightToNeck+cap*.37],[.62,heightToNeck+cap*.48],[.62,height-cap*.6],[0,height-cap*.6]];
      put(bottle,new T.LatheGeometry(outline.map(([r,y])=>new T.Vector2(r*radius,y)),60),ink.flax,0,floorY,0);
      put(bottle,new T.CylinderGeometry(radius*.72,radius*.72,cap,64),ink.charcoal,0,floorY+height-cap/2,0);
      const ribs=new T.InstancedMesh(new T.BoxGeometry(1.24,cap*.8,1.24),mat('#615567'),44);
      for(let i=0;i<44;i++){
        const a=i*Math.PI*2/44;
        ribs.setMatrixAt(i,new T.Matrix4().makeTranslation(Math.cos(a)*radius*.72,floorY+height-cap/2,Math.sin(a)*radius*.72));
      }
      bottle.add(ribs);
      put(bottle,new T.CylinderGeometry(radius*1.004,radius*1.004,heightToNeck*.23,64),ink.cream,0,floorY+.6*heightToNeck,0);
      for (const t of [0,.5,1]){
        const trim=new T.TorusGeometry(outer+1.25,t?.6:1.2,8,60,1.48*Math.PI);
        const ring=put(sleeve,trim,t?'#9db5ab':'#376157',0,b.sleeveH-Math.min(9*t,b.sleeveH/3),0);
        ring.rotation.set(Math.PI/2,0,.76*Math.PI);
      }
      for(const f of [.18,.6]){
        const drop=Math.min(.2*b.sleeveH,27),ty=(1-f)*b.sleeveH;
        panel(sleeve,ink.wine,0,ty-drop/2-2,rear+4,30,drop+14);
        disk(sleeve,ink.brass,0,ty-drop,rear+5.2,3,1.5);
      }
    }
    const partition=new T.Group();
    partition.name='bay-divider';
    if(u.divider){
      const div=group('Divider');
      div.add(partition);
      box(partition,ink.wine,b.dividerX-ox,b.dividerH/2+6,rear+d/2,2.6,b.dividerH,b.dividerD,1);
      for(const z of [rear+5,rear+d-5]){
        box(partition,ink.wine,b.dividerX-ox+b.wingW/2,b.dividerH/2+6,z,b.wingW,b.dividerH,1.7);
        box(div,'#c38892',b.dividerX-ox+b.railW/2,b.dividerH/2+6,z+(z<0?-2:2),b.railW,b.dividerH,1.8);
        for(let i=0;i<3;i++)box(div,'#b77e84',b.dividerX-ox+(i+.5)*b.wingW,b.dividerH/2+6,z+(z<0?-1.1:1.1),20,b.dividerH,.55);
      }
    }
    // All anchors use the same rear-wall datum, even when a module is absent.
    const baseW=Math.min(w,Math.max(b.wipes?b.wipeX+b.wipeW-left+8:0,
      u.divider?b.lane+b.railW+16:0,b.bottle?b.envelope+28:0));
    const baseX=baseW/2+left-ox;
    const cropH=Math.max(b.sleeveH,b.wipes?h-b.wipeY:0,u.divider?b.dividerH+6:0)+8;
    box(root,'#bfb0a1',baseX,-2.6,rear+d/2,baseW,3,d,1);
    box(root,'#d4c2b0',baseX,cropH/2,rear,baseW,cropH,2,1);
    const refill=new T.Group();
    if(b.wipes) {
      const pocket=group('Refill'), wipeCenter=b.wipeX-ox+b.wipeW/2,cy=h-b.wipeY-b.wipeH/2;
      const thickness=b.packD||4, depth=b.wipeGussetD||thickness+1;
      pocket.add(refill);
      if (b.wipeGussetD){
        const strip=group('Gusset'), z=rear+2+depth/2;
        for(const side of [-1,1])box(strip,'#7a5863',wipeCenter+side*b.wipeW/2,cy,z,1,b.wipeH,depth);
        box(strip,'#7a5863',wipeCenter,cy-b.wipeH/2,z,b.wipeW,1,depth);
      }
      panel(pocket,'#a5887d',wipeCenter,cy,rear+depth+2,b.wipeW,b.wipeH,[[0,0,b.wipeSlotW,b.wipeSlotH]]);
      box(refill,ink.cream,wipeCenter,cy,rear+depth/2+2,b.packW||b.wipeW-4,b.packH||b.wipeH-4,thickness,2);
    }
    pose=(p,station=0,selected=-1)=>{
      const move=study.lift!(selected).name;
      if (b.bottle) bottle.position.y=move==='Bottle'?p*b.sleeveH:0;
      refill.position.y=move==='Refill'?p*b.wipeH:0;
      partition.position.y=move==='Divider'?p*b.dividerH:0;
      partition.position.x=station*b.wingW;
    };
    eye.set(-.44,.69,1);top.set(.001,1,.01);
  }
  if(study.kind==='route'){
    const l=carryLayout(spec).route!, p=stitch.route!;
    const [lead,channel,holder]=groups;
    const x=0;
    const cradle=-(l.bankY-l.y);
    const axis=l.bankD/2;
    const carrierWidth=Math.max(l.bankW,l.channelW,l.patchW)+24;
    const bottom=cradle-l.bankH-12;
    const patchTop=l.patchH/2+12;
    const cy=(bottom+patchTop)/2;
    const hole=[[0,-cy,l.slotW,l.slotH]];
    panel(root,'#d7bda0',x,cy,-2,carrierWidth,patchTop-bottom,hole);
    panel(channel,ink.forest,x,0,-.85,l.patchW,l.patchH,[[0,0,l.slotW,l.slotH]]);
    const hood=new T.Group();
    hood.position.set(0,l.patchH/2,-2.2);
    channel.add(hood);
    panel(hood,ink.forest,0,-l.patchH/2,-1.25,l.patchW,l.patchH);
    running(hood,-l.patchW/2+3,-l.patchH+3,-1.6,l.patchW-6);
    for(const sy of [-1,1]){
      running(channel,-l.slotW/2,sy*(l.slotH/2+3),.43,l.slotW);
      running(channel,sy*(l.slotW/2+3),-l.slotH/2-3,.43,l.slotH+6,true);
    }
    const channelY=l.y-l.channelTop;
    const sleeve=new T.Group();
    sleeve.position.set(-l.channelW/2,channelY,0);channel.add(sleeve);
    panel(sleeve,ink.forest,l.channelW/2,-l.channelH/2,0,l.channelW,l.channelH);
    for (const side of [4,l.channelW-4]) running(sleeve,side,-l.channelH+3,1.23,l.channelH-6,true);
    box(holder,ink.charcoal,x,cradle-l.bankH+p.batteryHeightMm/2,axis,p.batteryWidthMm,p.batteryHeightMm,p.batteryDepthMm,3);
    panel(holder,ink.wine,x,cradle-l.bankH/2,l.bankD,l.bankW,l.bankH);
    for (const side of [-1,1]){
      box(holder,ink.wine,side*l.bankW/2,cradle-l.bankH/2,axis,1.3,l.bankH,l.bankD);
      running(holder,side*(l.bankW/2-3),cradle-l.bankH+3,l.bankD+1.18,l.bankH-6,true);
    }
    running(holder,-l.bankW/2+2,cradle-4,l.bankD+1.24,l.bankW-4);
    box(holder,ink.wine,x,cradle-l.bankH,axis,l.bankW,1.2,l.bankD);
    // The sewn hinge and snap positions are from the cradle's placement map.
    const keeper=new T.Group();
    keeper.position.set(-l.bankW*.24,cradle+18,0);holder.add(keeper);
    const face=new T.Group();face.position.z=l.bankD+2;keeper.add(face);
    box(keeper,'#77374c',0,0,l.bankD/2,20,1.5,l.bankD+3);
    panel(face,'#77374c',0,-23,0,20,52);
    disk(face,ink.brass,0,-43,1.5,4,1.5);
    disk(holder,ink.brass,-l.bankW*.24,cradle-25,l.bankD+1.2,3.6,.9);
    const radius=l.bendMm, points:T.Vector3[]=[];
    // Form the quarter turn on the specified radius. Reserve service slack
    // separately. This local section intentionally omits the free loop.
    const leadZ=radius+axis;
    const start=cradle+8;
    points.push(new T.Vector3(0,start,leadZ));
    for(let i=0;i<=36;i++){
      const angle=i*Math.PI/72;
      points.push(new T.Vector3(0,-radius+Math.sin(angle)*radius,axis+radius*Math.cos(angle)));
    }
    points.push(new T.Vector3(0,0,0),new T.Vector3(0,0,-12));
    const wire=new T.CatmullRomCurve3(points);
    put(lead,new T.TubeGeometry(wire,112,2.15,12,false),ink.brass);
    box(lead,ink.charcoal,0,0,-17,p.plugWidthMm,p.plugHeightMm,12,1);
    box(lead,'#b4a9a3',0,0,-25,p.plugWidthMm*.8,p.plugHeightMm*.8,7,1);
    box(lead,ink.brass,0,start+4,leadZ,9,10,7,1);
    // Explode the lead in depth to keep the bend visible alongside its
    // flat sewing plan. The vertical binding and snapped loops share the
    // actual station heights and move in the same inspection plane.
    sleeve.position.z=leadZ+7;
    const loops=[.18,.82].map(t=>{
      const g=new T.Group();
      channel.add(g);g.position.set(-7,channelY-l.channelH*t,leadZ+3);
      panel(g,ink.wine,7,0,0,23,8);disk(g,ink.brass,14,0,1.4,2.35,1);
      return g;
    });
    // Track the flap pivot and fitting state independently from the layer.
    pose=f=>{
      const flap=Math.min(1,f*1.5);
      const stow=Math.min(1,Math.max(0,(f-.5)*2));
      sleeve.rotation.y=-flap*2.45;
      hood.rotation.x=.94+flap*.95;
      face.rotation.x=-stow*1.86;
      loops.forEach(g=>{g.rotation.y=-stow*1.94;});
    };
    eye.set(.69,.32,1);
  }
  return {root,groups,eye,top,pose,dispose(){
    root.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();if(o instanceof T.InstancedMesh)o.dispose();}});
    materials.forEach(m=>m.dispose());
    clothMap.dispose();
  }};
}
