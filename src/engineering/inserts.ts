import {GraphBuilder} from '../local/graphBuilder';
import type {Plan} from '../local/blocks';
import type {ConstructionRef} from '../types/pattern';
import {finishInserts,writeInserts} from '../stitch/carry';
import {insertLayout} from '../stitch/carryLayout';
import {emptyPlan} from '../stitch/plan';
import type {FeatureWork,Feature} from './featureWork';
import type {ProgramFeature} from './featureSchema';
import {permanentAccess,sweepPassage} from './access';

const blank=():Plan=>({steps:[],blocks:[],cutting:[],notions:[]});

export function opposingPair(w:FeatureWork,target?:string){
  const pair=w.hosts.find(s=>s.panel.quantity===2&&(!target||target===s.panel.id)&&
    w.hosts.some(b=>b.panel.form.kind==='band'&&b.panel.form.profile===s.panel.id&&b.panel.quantity===1));
  const band=w.hosts.find(s=>s.panel.form.kind==='band'&&s.panel.form.profile===pair?.panel.id&&s.panel.quantity===1);
  if(!pair||!band)return;
  const host=pair.panel.id;
  for(const [copy,rail] of [[0,'near-'],[1,'far-']] as const){
    const matched=w.base.joins.filter(j=>{
      const [a,b]=j.a.panel===host?[j.a,j.b]:[j.b,j.a];
      return a.panel===host&&a.copy===copy&&b.panel===band.panel.id&&b.edge===rail+a.edge&&j.mode==='match'&&
        j.orientation===(copy?'same':'opposite');
    });
    const anchored=new Set(matched.map(j=>j.a.panel===host?j.a.edge:j.b.edge));
    if(pair.geometry.edges.some(e=>!anchored.has(e.id)))throw Error('The insert needs opposing faces registered on the near and far band rails.');
  }
  return {pair,band};
}

/** The insert compiler uses a common flat frame, looking through the front.
 * Map that frame to two real, opposing copies and their corresponding layers.
 * Never infer a cavity from the dimensional brief alone. */
export function makeInserts(w:FeatureWork,features:ProgramFeature[]){
  const routes=features.filter((f):f is Feature<'route'>=>f.kind==='route');
  const organizers=features.filter((f):f is Feature<'organizer'>=>f.kind==='organizer');
  if(routes.length>1||organizers.length>1)throw Error('Keep the matched inserts on one pair of panels.');
  const route=routes[0],organizer=organizers[0];
  const target=route?.panel??organizer?.panel;
  if(route?.panel&&organizer?.panel&&route.panel!==organizer.panel)throw Error('Register both insert groups on the same opposing panels.');
  const {pair,band}=opposingPair(w,target)??{};
  if(!pair||!band)throw Error('Insert depth needs two matched faces and a measured perimeter band.');
  const host=pair.panel.id,lining=w.lining.get(host);
  if(!lining)throw Error('Back both opposing panels with lining before mounting the insert.');
  if(w.fullStack(host).length>1&&route)throw Error('Keep the plug exit clear of stacked support or padding. Use the separate port support.');
  const allowance=(w.thickness.get(host)??0)+1;
  const depth=band.height-2*allowance;
  const scaleMm={width:pair.width,height:pair.height,depth};
  w.insertFrame={host,lining,band:band.panel.id,...scaleMm};
  const plan=emptyPlan();
  if(route){const {kind,panel,...values}=route;plan.route=values;}
  if(organizer){const {kind,panel,...values}=organizer;plan.bays=values;}
  const spec={scaleMm,stitch:plan},layout=insertLayout(spec);
  const {route:r,bays:b}=layout;
  const mouth=permanentAccess(w,host,0);
  const entry=(label:string,needed:number)=>{
    if(mouth<needed)throw Error(label+' needs '+needed.toFixed(1)+' mm clear through the finished opening. The usable span is '+mouth.toFixed(1)+' mm. Enlarge one opening, excluding slider and hinge.');
  };
  const area=(copy:number,x:number,y:number,width:number,height:number)=>{
    if(!w.reserve(pair,copy,{left:x-depth/2,top:y,width,height},1))
      throw Error('The insert footprint on '+host+' copy '+(copy+1)+' crosses a seam, attachment or curved edge. Move the obstruction or enlarge the panel.');
  };
  if(r&&route){
    entry('Removable battery',route.batteryWidthMm+route.batteryDepthMm+8);
    const full=Math.max(r.bankW,r.patchW,r.channelW);
    area(0,r.x-full/2,r.y-r.patchH/2,full,r.bankY+r.bankH-r.y+r.patchH/2);
    // Open the sleeve and release the loops first. The rigid connector exits
    // straight through both faces. Only flexible wire follows the bend.
    const checks=sweepPassage({widthMm:route.plugWidthMm,heightMm:route.plugHeightMm,lengthMm:route.plugWidthMm},[
      {label:'Opened service channel',widthMm:r.channelW,heightMm:depth-r.bankD},
      {label:'Lining exit',widthMm:r.slotW,heightMm:r.slotH},
      {label:'Outer exit',widthMm:r.slotW,heightMm:r.slotH},
    ]);
    const battery=sweepPassage({widthMm:route.batteryWidthMm,heightMm:route.batteryDepthMm,lengthMm:route.batteryHeightMm},[
      {label:'Battery cradle mouth',widthMm:r.bankW,heightMm:r.bankD},
      {label:'Battery removal path',widthMm:mouth-route.batteryDepthMm,heightMm:depth},
    ]);
    const clear=Math.min(...[...checks,...battery].map(c=>c.clearanceMm),(depth-r.bankD)/2-route.bendMm);
    w.motion.push({kind:'port',panel:host,copy:0,axis:[r.x-depth/2,r.y],apertureMm:[r.slotW,r.slotH],
      hardwareMm:[route.plugWidthMm,route.plugHeightMm],bendRadiusMm:route.bendMm,
      minMm:0,maxMm:r.pathMm,clearanceMm:clear,positionsMm:[0,r.pathMm/2,r.pathMm]});
  }
  if(b&&organizer){
    if(b.bottle){
      const diameter=organizer.bottleDiameterMm;
      // The removable sleeve has to pass the same opening as the bottle.
      entry('Insulated sleeve',Math.PI*b.envelope/2);
      const checks=sweepPassage({widthMm:diameter,heightMm:diameter,lengthMm:organizer.bottleHeightMm},[
        {label:'Loaded mouth with slider parked',widthMm:2*mouth/Math.PI,heightMm:depth},
        {label:'Clear lane by divider',widthMm:b.lane,heightMm:depth},
        {label:'Bottle bore after insulation',widthMm:b.bore,heightMm:b.bore},
      ]);
      area(1,b.centerX-b.envelope/2,pair.height-b.sleeveH,b.envelope,b.sleeveH-2);
      w.motion.push({kind:'bottle',panel:lining,copy:1,axis:[b.centerX-depth/2,pair.height-b.sleeveH],minMm:0,maxMm:b.sleeveH,
        clearanceMm:Math.min(...checks.map(c=>c.clearanceMm)),positionsMm:[0,b.sleeveH/2,b.sleeveH]});
    }
    if(b.wipes){
      entry('Refill',b.legacy?b.wipeW:b.packW+b.packD+8);
      const checks=b.legacy?[]:sweepPassage({widthMm:b.packW,heightMm:b.packD,lengthMm:b.packH},[
        {label:'Refill clearance through opening',widthMm:mouth-b.packD,heightMm:depth},
        {label:'Refill pocket entry',widthMm:b.wipeW-(b.wipeGussetD?0:2*b.packD),heightMm:b.wipeGussetD||depth},
      ]);
      area(1,b.wipeX,b.wipeY,b.wipeW,b.wipeH);
      w.motion.push({kind:'refill',panel:lining,copy:1,axis:[b.wipeX-depth/2,b.wipeY],minMm:0,maxMm:b.wipeH,
        clearanceMm:Math.min((b.wipeW-b.packW)/2,...checks.map(c=>c.clearanceMm)),positionsMm:[0,b.wipeH/2,b.wipeH]});
    }
    if(organizer.divider){
      entry('Removable divider',Math.min(b.dividerD,b.dividerH)+8);
      for(const copy of [0,1])area(copy,b.dividerX,pair.height-b.dividerH-6,b.railW,b.dividerH);
      w.motion.push({kind:'divider',panel:lining,copy:1,axis:[b.dividerX-depth/2,pair.height-b.dividerH-6],minMm:0,maxMm:b.wingW*2,
        clearanceMm:depth-b.dividerD,positionsMm:[0,b.wingW,b.wingW*2]});
    }
  }

  const before=blank(),after=blank(),materials=new Map<string,[string,string]>();
  writeInserts(spec,before,layout,undefined,materials);
  finishInserts(after,spec,layout);
  const alias=(id:string)=>id==='bag-front'?host:id==='lining-front'||id==='lining-back'?lining:'at-'+id;
  for(const part of before.blocks){
    const width=Math.max(...part.verticesMm.map(p=>p.x)),height=Math.max(...part.verticesMm.map(p=>p.y));
    const form=part.verticesMm.length===4?{kind:'panel' as const,width,height,corner:0}:{kind:'circle' as const,diameter:width};
    if(form.kind==='circle'&&Math.abs(width-height)>.01)throw Error('The sleeve base must be circular.');
    w.add({id:alias(part.pieceKey),label:part.name,quantity:part.cutQty,material:part.fabricZone,form},
      materials.get(part.pieceKey)??(part.fabricZone==='Lining'?w.materials.get(lining):undefined));
  }
  w.hardware.push(...before.notions);
  w.prepare('Register inside attachments','View both faces through '+host+' copy 1. Match lining copy 1 at the front and copy 2 at the back. '+
    'Transfer each placement only to the marked copy. '+before.cutting.join(' '),[host,lining]);
  for(const s of before.steps)w.prepare(s.title,s.instruction,s.keys.map(alias));
  for(const s of after.steps)w.check(s.title,s.instruction,s.keys.map(alias));

  w.declarations.push(g=>{
    // The writer also walks placements on the two lining copies. Supply
    // those physical surfaces to its local graph before remapping IDs.
    const interfaces=['bag-front','lining-front','lining-back',...before.blocks.map(p=>p.pieceKey)];
    const local=new GraphBuilder(interfaces.map(pieceKey=>({...g.p(alias(pieceKey)),pieceKey})),g.steps,g.spec,g.data.size);
    writeInserts(spec,blank(),layout,local);
    const ref=(a:ConstructionRef):ConstructionRef=>{
      const piece=alias(a.piece);
      if(piece!==host&&piece!==lining)return {...a,piece};
      if(a.kind!=='line')throw Error('Insert anchors must use registered placement lines.');
      return {...a,piece,copy:a.piece==='lining-back'?1:0,points:a.points.map(p=>({x:p.x-depth/2,y:p.y}))};
    };
    for(const j of local.data.joins)g.data.joins.push({...j,a:ref(j.a),b:ref(j.b)});
    for(const f of local.data.finishes)g.data.finishes.push({...f,ref:ref(f.ref)});
    for(const m of local.data.measures)g.data.measures.push({...m,terms:m.terms.map(t=>({...t,ref:ref(t.ref)})),...(m.span&&{span:{...m.span,piece:alias(m.span.piece)}})});
    for(const o of local.data.openings)g.data.openings.push({...o,refs:o.refs.map(ref)});
    g.data.blockers.push(...local.data.blockers);
  });
}
