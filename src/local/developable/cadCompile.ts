import {suggestUndersideColor} from '../contrastFabric';
import {hasCrossingBoundary} from '../offsetBoundaries';
import {connectCadBranches,type PaddedContour} from './cadBranches';
import {checkCadJoin} from './cadSpatial';
import type {CadShape,CadFrame} from './cadSchema';
import {cadPoint} from './cadFrame';
import {componentDesignSchema,type Design,type Endpoint} from './design';
import {distance,pt,sampleGeometry,type Geometry,type Point,type Edge} from './geometry';

const ref=(panel:string,edge:string):Endpoint=>({panel,edge,copy:0});
const finish=(edge:Endpoint,treatment:Design['finishes'][number]['treatment']):Design['finishes'][number]=>({edge,treatment});
const match=(a:Endpoint,b:Endpoint):Design['joins'][number]=>({a,b,mode:'match',orientation:'opposite',registerEnds:true});
const sewZipper='With both pieces still flat, align the zipper stops with the marked banks. Sew each tape right sides together with a zipper foot. Keep the tape extensions clear of the teeth, then open the zipper before closing the remaining seams.';

function mapGeometry(geometry:Geometry,transform:(p:Point)=>Point):Geometry {
  return {version:1,start:transform(geometry.start),edges:geometry.edges.map(e=>{
    const to=transform(e.to);
    if(e.kind==='quadratic')return {...e,to,control:transform(e.control)};
    if(e.kind==='cubic')return {...e,to,control1:transform(e.control1),control2:transform(e.control2)};
    if(e.kind==='arc')throw Error('Use explicit quadratic or cubic segments in an authored CAD outline.');
    return {...e,to};
  })};
}

/** Reverse travel and retain seam IDs so a right and left piece share the same
 * measured ports. Swap cubic controls when reversing a cubic. */
function reflected(geometry:Geometry,width:number):Geometry {
  const mirror=mapGeometry(geometry,p=>pt(width-p.x,p.y));
  const edges=mirror.edges.map((e,i):Edge=>{
    const to=mirror.edges[i-1]?.to??mirror.start;
    return e.kind==='cubic'?{...e,to,control1:e.control2,control2:e.control1}:{...e,to};
  }).reverse();
  return {...mirror,edges};
}

function bounds(points:Point[]) {
  return points.reduce((a,p)=>({
    minX:Math.min(a.minX,p.x),maxX:Math.max(a.maxX,p.x),
    minY:Math.min(a.minY,p.y),maxY:Math.max(a.maxY,p.y),
  }),{minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity});
}

function outline(path:number[][],width:number,height:number) {
  const [first,...commands]=path;
  if(first.length!==2)throw Error('Start the outline with exactly two coordinates.');
  const start=pt(first[0],first[1]);
  const edges=commands.map((c,i):Edge=>{
    const id='e'+(i+1);
    if(c.length===2)return {kind:'line',id,to:pt(c[0],c[1])};
    if(c.length===4)return {kind:'quadratic',id,control:pt(c[0],c[1]),to:pt(c[2],c[3])};
    if(c.length===6)return {kind:'cubic',id,control1:pt(c[0],c[1]),control2:pt(c[2],c[3]),to:pt(c[4],c[5])};
    throw Error(id+' needs two, four, or six coordinates.');
  });
  if(distance(edges.at(-1)!.to,start)>.00001)edges.push({kind:'line',id:'e'+(edges.length+1),to:start});
  // Measure sampled extrema after scaling as well. The sampler refines at a
  // physical tolerance, while the sketch coordinates have no physical units.
  const raw:Geometry={version:1,start,edges};
  const approx=mapGeometry(raw,p=>pt(p.x*width,p.y*height));
  const {points}=sampleGeometry(approx);
  const box=bounds(points);
  const w=box.maxX-box.minX,h=box.maxY-box.minY;
  if(w<1 || h<1 || points.length>650 || hasCrossingBoundary(points))throw Error('Draw one non-crossing outline with measurable width and height.');
  const area=points.reduce((sum,p,i)=>sum+p.x*points[(i+1)%points.length].y-p.y*points[(i+1)%points.length].x,0);
  if (Math.abs(area)<20)throw Error('The outline encloses too little fabric.');
  // The canonical offsets use clockwise travel in the flat cutting view.
  const normalized=mapGeometry(approx,p=>pt((p.x-box.minX)*width/w,(p.y-box.minY)*height/h));
  if(area>0)return normalized;
  return reflected(mapGeometry(normalized,p=>pt(width-p.x,p.y)),width);
}

export function compileCad(program:CadShape,mainColor:string) {
  const registration:NonNullable<Design['cad']>={faces:[],walls:[],onlays:[]};
  const design:Design={version:1,panels:[],joins:[],finishes:[],cad:registration,
    ...(program.stretchPercent!==undefined&&{measuredStretchPercent:program.stretchPercent})};
  const authored=new Map<string,number[][]>();
  const owners=new Map<string,string>();
  const ports=new Map<string,Set<string>>();
  const flat=new Map<string,Geometry>();
  const padded=new Map<string,PaddedContour>();
  const childBranches=new Set((program.branches??[]).map(branch=>branch.child));
  const authoredEdges=new Set([...program.seams.flatMap(seam=>[seam.a,seam.b]),...program.finishes.map(finish=>finish.edge)]);
  const contrast=program.contrastColor??suggestUndersideColor(mainColor);
  const shade=(material:Design['panels'][number]['material'])=>material==='Contrast'?contrast:
    material==='Lining'?'#d9cbbc':material==='Interfacing'?'#f0e9dd':undefined;
  function registerPanel(owner:string,panel:Design['panels'][number],edges:string[]) {
    if(owners.has(panel.id))throw Error('The cut piece '+panel.id+' is declared twice.');
    owners.set(panel.id,owner);
    ports.set(panel.id,new Set(edges));
    if(panel.form.kind==='outline')flat.set(panel.id,panel.form.geometry);
    design.panels.push(panel);
  }
  for (const part of program.parts) {
    if (authored.has(part.id))throw Error('Give each authored part its own identifier.');
    const path=part.copyOf?authored.get(part.copyOf):part.path;
    if (!path || (part.copyOf&&part.path))throw Error(part.id+' needs one outline or an earlier copyOf source.');
    authored.set(part.id,path);
    const [width,height]=part.size;
    const geometry=outline(path,width,height);
    const pieces=sampleGeometry(geometry);
    const edges=[...pieces.ranges.keys()];
    const frame:CadFrame={plane:part.plane,at:part.at,angle:part.angle??0,flipDepth:part.flipDepth};
    const thickness=part.depth??0;
    const single=part.method==='sheet';
    const pillow=part.method==='padded';
    const open=part.method==='wrap';
    if((!single&&!pillow&&thickness<12) || ((single||pillow)&&thickness))
      throw Error(part.id+' has an incompatible depth for its construction.');
    if(single && (part.opening || part.openingEdge || part.reverseMaterial) || open && (part.opening||part.openingEdge))
      throw Error(part.id+' has an opening or second face incompatible with its construction.');
    if(part.zipperMm!==undefined&&part.opening!=='zip')throw Error(part.id+' specifies a zipper length but has no zipper opening.');
    if(part.turnGapMm!==undefined&&part.opening!=='turn')throw Error(part.id+' specifies a turning gap without an opening of turn.');
    const face=single?part.id:part.id+'-face';
    const back=part.id+'-back';
    const wall=part.id+'-wall';
    registerPanel(part.id,{id:face,label:part.label,quantity:1,material:part.material,form:{kind:'outline',geometry}},edges);
    const padding=pillow?Math.min(300,.16*Math.min(width,height)):undefined;
    const front={piece:face,frame,level:thickness,padding,reflected:false,color:shade(part.material)};
    registration.faces.push(front);
    if(single)continue;
    if(!open){
      const rear=part.reverseMaterial??part.material;
      registerPanel(part.id,{id:back,label:part.label+' reverse',quantity:1,material:rear,
        form:{kind:'outline',geometry:reflected(geometry,width)}},edges);
      const reverse={piece:back,frame,level:0,padding:padding===undefined?undefined:-padding,reflected:true,color:shade(rear)};
      registration.faces.push(reverse);
      if(pillow)padded.set(part.id,{geometry,front,back:reverse});
    }
    const closedEdges=edges.map(id=>{
      const {start,end}=pieces.ranges.get(id)!;
      const length=pieces.points.slice(start,end).reduce((sum,p,i)=>sum+distance(p,pieces.points[(start+i+1)%pieces.points.length]),0);
      return {id,length};
    });
    const branch=childBranches.has(part.id);
    const opening=part.opening??(pillow&&!branch?'turn':undefined);
    if(!open&&!branch&&!opening)throw Error(part.id+' is closed. Give it a turning opening or a zipper.');
    if(pillow && opening==='zip')throw Error(part.id+' is a permanently stuffed piece. Provide a turning gap.');
    const bank=part.openingEdge===undefined?[...closedEdges].sort((a,b)=>b.length-a.length)[0]:closedEdges.find(edge=>edge.id==='e'+part.openingEdge);
    if(!bank)throw Error(part.id+' opening needs a real numbered stitch edge.');
    if(pillow)design.fill='loose-fiber';
    if(!pillow){
      registerPanel(part.id,{id:wall,label:part.label+' sidewall',quantity:1,material:part.material,
        form:{kind:'band',profile:face,depth:thickness}},
        ['seamStart','seamEnd',...edges.flatMap(edge=>['near-'+edge,'far-'+edge])]);
      registration.walls.push({piece:wall,profile:face,frame,depth:thickness,color:shade(part.material)});
      design.joins.push(match(ref(wall,'seamEnd'),ref(wall,'seamStart')));
    }
    for(const id of edges){
      if(!pillow){
        design.joins.push(match(ref(face,id),ref(wall,'near-'+id)));
        if(open){
          const rim='far-'+id;
          if(!authoredEdges.has(wall+'.'+rim))design.finishes.push(finish(ref(wall,rim),'open'));
          continue;
        }
      }
      const joined=pillow?match(ref(face,id),ref(back,id)):match(ref(back,id),ref(wall,'far-'+id));
      if(id===bank.id && opening==='turn'){
        if(bank.length<62)throw Error(part.id+' needs a seam at least 62 mm long for a usable turning opening.');
        const gap=part.turnGapMm??Math.max(50,Math.min(150,bank.length-12,bank.length*.62));
        if(gap>bank.length-12)throw Error(part.id+' needs room to secure both ends of its '+gap+' mm turning opening.');
        joined.turningGapMm=gap;
      }
      if(id===bank.id && opening==='zip'){
        if(geometry.edges.find(e=>e.id===id)?.kind!=='line')
          throw Error(part.id+' needs a straight zipper edge between 100 and 900 mm.');
        addZipper(joined,part.zipperMm??bank.length,bank.length);
        continue;
      }
      design.joins.push(joined);
    }
  }
  if(program.branches?.length)connectCadBranches(design,padded,program.branches);
  function endpoint(path:string) {
    const [panel,edge]=path.split('.');
    if(!ports.get(panel)?.has(edge))throw Error('No cut edge '+path+'. Use an existing cut piece identifier and its edge.');
    return ref(panel,edge);
  }
  function straightLength(end:Endpoint){
    const wall=registration.walls.find(item=>item.piece===end.panel);
    if(wall&&(end.edge==='seamStart'||end.edge==='seamEnd'))return wall.depth;
    const id=wall?end.edge.replace(/^(?:near|far)-/,''):end.edge;
    const shape=flat.get(wall?.profile??end.panel),i=shape?.edges.findIndex(edge=>edge.id===id)??-1;
    if(!shape||i<0||shape.edges[i].kind!=='line')throw Error('Use a straight cut-piece edge for a zipper bank.');
    return distance(shape.edges[i-1]?.to??shape.start,shape.edges[i].to);
  }
  function addZipper(join:Design['joins'][number],zipperMm:number,length:number) {
    if(zipperMm<100||zipperMm>900||zipperMm>length+.02)
      throw Error('Use 100–900 mm of zipper teeth, within the length of the two straight stitch banks.');
    const zip={...join,zipperMm,instruction:sewZipper,registerEnds:true};
    if(Math.abs(zipperMm-length)<=.02){design.joins.unshift(zip);return;}
    if(length-zipperMm<24-1e-7)throw Error('Allow 12 mm of sewn seam beyond each end of a shorter zipper.');
    const window=(end:Endpoint,part:'before'|'opening'|'after'):Endpoint=>({...end,window:{center:.5,spanMm:zipperMm,part}});
    const a=(part:'before'|'opening'|'after')=>window(join.a,part);
    const b=(part:'before'|'opening'|'after')=>window(join.b,part);
    design.joins.unshift({...zip,a:a('opening'),b:b('opening')},
      {...join,a:a('before'),b:b(join.orientation==='same'?'before':'after')},
      {...join,a:a('after'),b:b(join.orientation==='same'?'after':'before')});
  }
  for(const seam of program.seams){
    const a=endpoint(seam.a),b=endpoint(seam.b);
    const join={...match(a,b),mode:seam.mode,orientation:seam.orientation};
    checkCadJoin(registration,flat,join);
    if(seam.ratio!==undefined)join.ratio=seam.ratio;
    if(seam.turningGapMm!==undefined)join.turningGapMm=seam.turningGapMm;
    if(seam.zipperMm!==undefined){
      const length=straightLength(a), other=straightLength(b);
      if(seam.turningGapMm||seam.mode!=='match'||Math.abs(length-other)>.02)
        throw Error('A zipper needs equal banks without gathering or a second gap on the same edge.');
      addZipper(join,seam.zipperMm,length);
      continue;
    }
    design.joins.push(join);
  }
  for(const ending of program.finishes){
    const edge=endpoint(ending.edge);
    if(ending.turns!==undefined && (ending.treatment!=='hem'||!ending.allowanceMm||ending.allowanceMm/ending.turns<3))
      throw Error('Specify enough measured allowance for each turn of the hem.');
    design.finishes.push({...finish(edge,ending.treatment),allowanceMm:ending.allowanceMm,turns:ending.turns});
  }
  if(program.measures?.length){
    for(const measurement of program.measures) {
      if(new Set(measurement.edges).size!==measurement.edges.length)throw Error('Measure different stitch edges for '+measurement.label+'.');
      measurement.edges.forEach(endpoint);
    }
    registration.measures=program.measures;
  }
  if(program.separate?.length){
    if(new Set(program.separate).size!==program.separate.length||program.separate.some(piece=>!owners.has(piece)))
      throw Error('Name one actual cut piece for each intentionally separate item.');
    registration.separate=program.separate;
  }
  const setOn=new Set(program.onlays.map(item=>item.piece));
  if(setOn.size!==program.onlays.length)throw Error('Each topstitched piece needs one host.');
  for(const onlay of program.onlays){
    const source=registration.faces.find(p=>p.piece===onlay.piece);
    const host=registration.faces.find(p=>p.piece===onlay.host);
    if(!source||!host||setOn.has(onlay.host)||source.piece===host.piece)
      throw Error('Place each topstitched sheet on one existing face with a different host.');
    if(program.parts.find(part=>part.id===onlay.piece)?.method!=='sheet')
      throw Error('Only a single sheet can be topstitched onto a host face.');
    // Place the actual cut piece in its host plane, keeping the print geometry.
    const hostPart=design.panels.find(panel=>panel.id===host.piece)!;
    const sourcePart=design.panels.find(panel=>panel.id===source.piece)!;
    if(hostPart.form.kind!=='outline'||sourcePart.form.kind!=='outline')throw Error('Topstitching needs two flat registered surfaces.');
    const width=(geometry:Geometry)=>bounds(sampleGeometry(geometry).points).maxX;
    const [x,y]=onlay.offset;
    const location=cadPoint(host.frame,pt(host.reflected?width(hostPart.form.geometry)-width(sourcePart.form.geometry)-x:x,y),
      host.level+(host.reflected?-.2:.2));
    source.frame={...host.frame,at:location};
    source.level=0;
    source.reflected=host.reflected;
    registration.onlays.push(onlay);
  }
  if(design.panels.length>48)throw Error('This design exceeds 48 cut templates. Group it into separately drafted sections.');
  const checked=componentDesignSchema.safeParse(design);
  if(!checked.success)throw Error('The developed construction exceeds an operation limit at '+checked.error.issues[0].path.join('.')+'.');
  const spatial=registration.faces.filter(face=>!setOn.has(face.piece)).flatMap(face=>{
    const panel=design.panels.find(p=>p.id===face.piece)!;
    if(panel.form.kind!=='outline')throw Error('Unregistered CAD piece.');
    const points=sampleGeometry(panel.form.geometry).points;
    const width=bounds(points).maxX;
    return points.map(p=>cadPoint(face.frame,face.reflected?pt(width-p.x,p.y):p,face.level));
  });
  // With an uncapped wrap only the cap plane has a face. The opposite rail
  // still contributes to the measured envelope.
  for(const band of registration.walls){
    const panel=design.panels.find(p=>p.id===band.profile)!;
    if(panel.form.kind==='outline')for(const p of sampleGeometry(panel.form.geometry).points)spatial.push(cadPoint(band.frame,p,0));
  }
  const span=(axis:0|1|2)=>Math.max(...spatial.map(point=>point[axis]))-Math.min(...spatial.map(point=>point[axis]));
  return {design:checked.data,envelope:{width:span(0),height:span(1),depth:span(2)}};
}
