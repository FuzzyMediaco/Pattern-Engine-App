import type {Design} from '../local/developable/design';
import {distance,sampleGeometry,pt,type Geometry,translateGeometry} from '../local/developable/geometry';
import {buildForm} from '../local/developable/forms';
import {line,rim} from '../local/graphBuilder';
import {hasCrossingBoundary} from '../local/offsetBoundaries';
import {curves,offsetCurves,reversePath} from './curves';
import {canonicalJson} from '../stitch/issue';
import {patchPocketPlacement} from '../local/developable/patchPocket';
import {makeWrapClosure} from './wrapClosure';
import {makeLoops} from './loopTrack';
import {layerDepth,minimumHem} from './turnDepth';
import {type ProgramFeature,programFeaturesSchema} from './featureSchema';
import {type Feature,FeatureWork,type Measurements} from './featureWork';
import {makePlacket,makeTab,makeZip} from './mechanisms';
import {makePocket,makeWindow} from './access';
import {makeInserts} from './inserts';
import {makeCableRun} from './cableRun';

type Layer=Extract<ProgramFeature,{kind:'lining'|'interfacing'|'padding'}>;
const role={lining:'Lining',interfacing:'Interfacing',padding:'Padding'} as const;
const fabrics={lining:['cotton','silk','synthetic'],interfacing:['fusible','canvas'],padding:['batting']};
const generated=(key:string)=>key.startsWith('at-');

function layer(w:FeatureWork,f:Layer){
  const choices=fabrics[f.kind],fabric=f.fabric??choices[0];
  if(!choices.includes(fabric))throw Error('Choose '+choices.join(' or ')+' for the '+f.kind+'.');
  const lining=f.kind==='lining',padding=f.kind==='padding';
  const thickness=layerDepth(f.kind,f.thicknessMm);
  const targets=w.hosts.filter(s=>!f.panel||s.panel.id===f.panel);
  if(!targets.length)throw Error('The '+f.kind+' needs a compatible shell panel. Check '+(f.panel??'the material')+'.');
  for(const {panel:p,ranges,width,height,points} of targets){
    const id='at-'+f.kind+'-'+p.id;
    if(lining&&w.lining.has(p.id))throw Error('Two linings claim '+p.id+'. Keep one matching layer.');
    const stack=(w.thickness.get(p.id)??0)+thickness;
    if(Math.min(width,height)<=2*stack+4)throw Error(p.label+' has too little space to turn a '+stack+' mm layer stack.');
    const noun=role[f.kind],group=(fabric[0].toUpperCase()+fabric.slice(1))+' '+f.kind;
    w.add({...p,id,label:(noun+' · '+p.label).slice(0,68),material:lining?'Lining':'Interfacing'},
      [group,thickness+' mm '+fabric+(lining?' flat lining':padding?' sew-in padding':' support')]);
    w.thickness.set(p.id,stack);
    w.addLayer(p.id,id);
    if(lining)w.lining.set(p.id,id);
    // Reuse the original seam, including named curve groups. The backing
    // consumes only its own rim. A turning gap or unsewn mouth stays open.
    const flush=w.base.finishes.some(f=>f.edge.panel===p.id&&f.treatment==='bind'&&f.allowanceMm===0);
    const baste=flush?' Baste 3 mm in along bound edges, inside the allowance elsewhere.':
      ' Baste inside the allowance.';
    const edges=[...ranges.entries()];
    const first=edges.find(([,r])=>r.start===0)![0];
    const last=edges.reduce((a,b)=>a[1].end>b[1].end?a:b)[0];
    for(let copy=0;copy<p.quantity;copy++){
      const common={copy,edge:first,...(last!==first&&{through:last})};
      const prep=lining?'Place wrong sides together. Smooth the lining without tension.':
        fabric==='fusible'?'Test the bond on a scrap. Fuse to the wrong side without stretching.':
        'Center the '+fabric+' against the wrong side. Hand tack from the middle out.';
      const trim=padding?' Grade the batting off the allowances after basting.':
        ' Keep the backing out of hem turn-ups and grade the raw edges after sewing.';
      const hems=w.base.finishes.filter(j=>j.treatment==='hem'&&j.edge.panel===p.id&&j.edge.copy===copy);
      const roll=stack*Math.PI/2;
      for(const {edge,allowanceMm} of hems){
        if((allowanceMm??w.allowance)<roll+3)
          throw Error('The hem on '+p.id+' needs '+minimumHem(stack)+' mm to clear the '+stack+' mm stack. Grade the layers or deepen the hem.');
        const start=ranges.get(edge.edge)!.start,end=ranges.get(edge.through??edge.edge)!.end;
        const n=Math.floor((start+end-1)/2);
        const a=points[n],b=points[(n+1)%points.length],length=distance(a,b);
        const center=pt((a.x+b.x)/2,(a.y+b.y)/2);
        const inner=pt(center.x-(b.y-a.y)*roll/length,center.y+(b.x-a.x)*roll/length);
        w.declarations.push(g=>g.dimension('Hem roll · '+id+' '+edge.edge,roll,
          [{ref:line(id,copy,[center,inner])}],'exact','Leave free at hem'));
      }
      w.overlays.push({a:{...common,panel:id},b:{...common,panel:p.id},
        orientation:'same',mode:'match',overlay:true,registerEnds:true,
        instruction:noun+' on '+p.id+', copy '+(copy+1)+'. '+prep+
          ' Match the marked stitch lines.'+baste+' Keep openings free.'+trim+
          (hems.length?' Leave the last '+roll.toFixed(2)+' mm free at the hem so it can roll.':'')});
    }
  }
}

function facing(w:FeatureWork,f:Feature<'facing'>,index:number){
  const s=w.hosts.find(s=>s.panel.id===f.panel),first=s?.ranges.get(f.edge),last=s?.ranges.get(f.through??f.edge);
  if(!s||!first||!last||last.start<first.start)
    throw Error('Choose a contiguous measured edge for the facing on '+f.panel+'.');
  const start=first.start,end=last.end;
  const {ranges}=sampleGeometry(s.geometry);
  const source=curves(s.geometry).filter(({edge})=>{
    const r=ranges.get(edge.id)!;
    return r.start>=start&&r.end<=end;
  });
  if(!source.length||end-start===s.points.length)throw Error('Split a closed facing into sections with distinct ends.');
  const roll=((f.thicknessMm??.5)+(w.thickness.get(f.panel)??0))*Math.PI/2;
  const height=f.depthMm+roll;
  const inner=reversePath(offsetCurves(source,-height,false).path);
  // Retain the complete original attachment curve. Only its inside return
  // and end cuts are new. The roll line follows the same local normals.
  const contour:Geometry={version:1,start:source[0].start,edges:[
    ...source.map(({edge},i)=>({...edge,id:'outer'+i})),
    {kind:'line',id:'end',to:inner[0].start},
    ...inner.map(({edge},i)=>({...edge,id:'inner'+i})),
    {kind:'line',id:'start',to:source[0].start},
  ]};
  if(contour.edges.length>120)throw Error('Split the facing into shorter runs.');
  const placed=sampleGeometry(contour);
  if(hasCrossingBoundary(placed.points))throw Error('Facing crosses itself. Reduce the depth or split the seam.');
  const xs=placed.points.map(p=>p.x),ys=placed.points.map(p=>p.y);
  const left=Math.min(...xs),top=Math.min(...ys);
  const area={left,top,width:Math.max(...xs)-left,height:Math.max(...ys)-top};
  for(let copy=0;copy<s.panel.quantity;copy++){
    const free=w.base.finishes.some(({edge,treatment})=>edge.panel===f.panel&&edge.copy===copy&&
      (treatment==='finish'||treatment==='open')&&!edge.window&&
      s.ranges.get(edge.edge)!.start<=start&&s.ranges.get(edge.through??edge.edge)!.end>=end);
    if(!free)throw Error('A turned facing needs a free edge on '+f.panel+' copy '+(copy+1)+'. Remove the competing hem or seam.');
    if(!w.reserve(s,copy,area,0,[...placed.points,placed.points[0]]))
      throw Error('The facing crosses the shell or another attachment. Reduce depth or move the attachment.');
  }
  const id=w.add({id:'at-'+index+'-facing',label:'Turned facing · '+f.panel,material:s.panel.material,
    quantity:s.panel.quantity,mirror:s.panel.mirror,form:{kind:'outline',geometry:translateGeometry(contour,-left,-top)}});
  const step=w.onStack('Turn facing '+index,'Match the marked facing edge to '+f.panel+'.'+f.edge+(f.through?' through '+f.through:'')+
    ' right sides together. Sew, grade and clip the allowance where needed. Understitch and roll inward by '+roll.toFixed(2)+
    ' mm for the turn of cloth. Finish the free edge and catch the ends. Check the '+f.depthMm+' mm finished depth.',[id,f.panel]);
  const path=offsetCurves(source,-roll,false).path;
  const shifted=path.map(p=>pt(p.start.x-left,p.start.y-top));
  const tip=path.at(-1)!.edge.to;
  shifted.push(pt(tip.x-left,tip.y-top));
  // Use sampled offset curves for every printed point, including curved rolls.
  const rollLine=path.flatMap(({start,edge},i)=>{
    if(edge.kind==='line')return [shifted[i]];
    const points=sampleGeometry({version:1,start,edges:[edge,{id:'chord',kind:'line',to:start}]}).points;
    return points.slice(0,-1).map(p=>pt(p.x-left,p.y-top));
  });
  rollLine.push(shifted.at(-1)!);
  w.declarations.push(g=>{
    for(let copy=0;copy<s.panel.quantity;copy++){
      const cut=placed.ranges.get('end')!.start;
      g.join('Facing '+index+'.'+(copy+1),rim(id,copy,0,cut),rim(f.panel,copy,start,end),step,{orientation:'same',overlay:'b',registerEnds:true});
      g.finish(rim(id,copy,cut,placed.points.length),'finish','Facing free edges',step);
      g.dimension('Roll allowance '+index,roll,[{ref:line(id,copy,[pt(contour.start.x-left,contour.start.y-top),shifted[0]])}]);
      const trace=line(id,copy,rollLine);
      g.dimension('Facing roll '+index,g.length(trace),[{ref:trace}],'exact','Roll inward');
    }
  });
}

function build(base:Design,features:ProgramFeature[],allowance:number,dimensions:Measurements){
  const w=new FeatureWork(base,allowance,dimensions);
  const patch=patchPocketPlacement(base,allowance);
  if(patch){
    const s=w.hosts.find(s=>s.panel.id===patch.wall)!;
    const [a,,b]=patch.host;
    if(!w.reserve(s,0,{left:a.x,top:a.y,width:b.x-a.x,height:b.y-a.y},2))throw Error('Check the patch pocket clearance.');
  }
  for(const kind of ['interfacing','padding','lining'] as const)
    for(const f of features)if(f.kind===kind)layer(w,f);
  for(const [i,f] of features.entries()){
    if(f.kind==='zip')makeZip(w,f,i+1);
    if(f.kind==='placket')makePlacket(w,f,i+1);
  }
  for(const [i,f] of features.entries()){
    switch(f.kind){
      case 'facing':facing(w,f,i+1);break;
      case 'wrapClosure':makeWrapClosure(w,f,i+1);break;
      case 'loops':makeLoops(w,f,i+1);break;
      case 'tab':makeTab(w,f,i+1);break;
      case 'window':makeWindow(w,f,i+1);break;
      case 'pocket':makePocket(w,f,i+1);break;
    }
  }
  if(features.some(f=>f.kind==='organizer'||f.kind==='route'))makeInserts(w,features);
  for(const [i,f] of features.entries())if(f.kind==='cableRun')makeCableRun(w,f,i+1,features);
  const all=[...base.panels,...w.panels];
  if(all.length>64||all.reduce((n,p)=>n+p.quantity,0)>96||base.joins.length+w.overlays.length>180)
    throw Error('This operation exceeds the complete assembly limit of 64 templates, 96 copies or 180 component seams.');
  let vertices=0;
  for(const p of all){
    vertices+=p.quantity*sampleGeometry(buildForm(p.form,all,base.lofts).geometry).points.length;
    if(vertices>36000)throw Error('The layered assembly exceeds the curve budget. Simplify its contours.');
  }
  return w;
}

export function applyProgramFeatures(design:Design,features:ProgramFeature[],allowance:number,dimensions:Measurements){
  const parsed=programFeaturesSchema.parse(features);
  const w=build(design,parsed,allowance,dimensions);
  design.panels.push(...w.panels);
  design.joins.unshift(...w.overlays);
  design.features=parsed;
  if(w.motion.length)design.motion=w.motion;
  if(w.insertFrame)design.insertFrame=w.insertFrame;
}

/** Always rebuild the physical accessories and placement paths, including
 * after JSON import. A cached motion record is never evidence by itself. */
export function replayFeatures(design:Design,allowance:number,dimensions:Measurements){
  if(!design.features)return;
  const base={...design,panels:design.panels.filter(p=>!generated(p.id)),
    joins:design.joins.filter(j=>!generated(j.a.panel)&&!generated(j.b.panel))};
  const w=build(base,design.features,allowance,dimensions);
  if(canonicalJson([...base.panels,...w.panels])!==canonicalJson(design.panels)||
    canonicalJson([...w.overlays,...base.joins])!==canonicalJson(design.joins)||
    canonicalJson(w.motion)!==canonicalJson(design.motion??[])||
    canonicalJson(w.insertFrame)!==canonicalJson(design.insertFrame))
    throw Error('The attachment cuts, seam partners or working positions have changed. Recompile from the panel program.');
  return w;
}
