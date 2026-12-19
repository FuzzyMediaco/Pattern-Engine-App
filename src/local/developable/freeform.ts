import { z } from 'zod';
import type { ConfirmedDraftSpec, SourceType, UnitSystem } from '../../types/pattern';
import { hasCrossingBoundary, offsetBoundaries } from '../offsetBoundaries';
import { containsPlacement } from '../surfaceContainment';
import type { Design, Endpoint } from './design';
import { distance, pt, sampleGeometry, type Edge, type Geometry, type Point } from './geometry';

const coordinate=z.number().min(0).max(1);
const coordinatePair=z.tuple([coordinate,coordinate]);
export const freeformSchema=z.object({
  kind:z.literal('freeform'),
  contour:z.array(coordinatePair).min(5).max(44),
  smooth:z.boolean(),
  construction:z.enum(['padded','gusset','flat']),
  seamMm:z.number().min(3).max(20),
  openingMm:z.number().min(0).max(500),
  details:z.array(z.object({name:z.string().trim().min(1).max(48),path:z.array(coordinatePair).min(2).max(16)}).strict()).max(8).optional(),
}).strict();
export type Freeform=z.infer<typeof freeformSchema>;
type Options={ name:string; width:number; height:number; depth:number; material:string; color:string; units:UnitSystem; sourceType:SourceType };

const midpoint=(a:Point,b:Point)=>pt((a.x+b.x)/2,(a.y+b.y)/2);
const swapX=(p:Point,width:number)=>pt(width-p.x,p.y);
const id=(n:number)=>'run'+(n+1);

// Use the traced path itself. Keep sharp corners on architectural traces and use
// C1 quadratic segments through consecutive midpoints for soft silhouettes.
export function traceGeometry(shape:Freeform,width:number,height:number):Geometry {
  const path=shape.contour.map(([x,y])=>pt(x*width,y*height));
  for(let i=path.length-1;i>=0;i--) {
    if(distance(path[i],path[(i+1)%path.length])<.001) path.splice(i,1);
  }
  // A polygon editor can add points along a straight line to meet the input
  // size bound. Those are not turns and must not add false gusset folds.
  if(!shape.smooth) for(let i=path.length-1;i>=0&&path.length>3;i--) {
    const a=path[(i+path.length-1)%path.length],b=path[i],c=path[(i+1)%path.length];
    if(Math.abs(distance(a,b)+distance(b,c)-distance(a,c))<1e-10) path.splice(i,1);
  }
  const area2=path.reduce((a,p,i)=>{
    const q=path[(i+1)%path.length];
    return a+p.x*q.y-p.y*q.x;
  },0);
  if(path.length<3||Math.abs(area2)<.001||hasCrossingBoundary(path))
    throw Error('Draw a single continuous outline without crossing or retracing it.');
  if(area2<0) path.reverse();
  const n=path.length;
  const make=(points:Point[]):Geometry=>{
    const starts=points.map((p,i)=>shape.smooth?midpoint(p,points[(i+n-1)%n]):p);
    return {version:1,start:starts[0],edges:points.map((p,i):Edge=>{
      const next={id:id(i),to:starts[(i+1)%n]};
      return shape.smooth?{...next,kind:'quadratic',control:p}:{...next,kind:'line'};
    })};
  };
  // The requested dimensions apply to the stitch silhouette, not the bounds
  // of the user's stroke or the control polygon of a rounded corner.
  const samples=sampleGeometry(make(path)).points;
  const x=samples.map(p=>p.x),y=samples.map(p=>p.y);
  const left=Math.min(...x),top=Math.min(...y),dx=Math.max(...x)-left,dy=Math.max(...y)-top;
  if(Math.min(dx,dy)<1) throw Error('The outline needs measurable width and height.');
  return make(path.map(p=>pt((p.x-left)*width/dx,(p.y-top)*height/dy)));
}

function backing(g:Geometry,width:number):Geometry {
  const edges=g.edges.map((e,i):Edge=>{
    const to=swapX(g.edges[i-1]?.to??g.start,width);
    if(e.kind==='quadratic')return {...e,to,control:swapX(e.control,width)};
    return {kind:'line',id:e.id,to};
  });
  return {version:1,start:swapX(g.start,width),edges:edges.reverse()};
}

// A trace vertex is not a sewing operation. Walk contiguous stitch intervals,
// including across vertices, and favour the straightest place for turning.
function seamRuns(lengths:number[],geometry:Geometry,gap:number) {
  const n=lengths.length;
  const points=[geometry.start,...geometry.edges.map(e=>e.to)];
  const perimeter=lengths.reduce((s,t)=>s+t,0);
  let choice:{first:number;last:number;score:number}|undefined;
  for(let first=0;first<n;first++){
    let length=0;
    for(let last=first;last<n;last++){
      length+=lengths[last];
      if(length<gap+18) continue;
      if(length>perimeter*.6) break;
      const straightness=distance(points[first],points[last+1])/length;
      const score=straightness-.05*(last-first)+.02*length/perimeter;
      if(straightness>.7&&(!choice||score>choice.score)) choice={first,last,score};
      break;
    }
  }
  if(!choice) throw Error('Leave a smoother side for the turning opening, reduce the requested opening or enlarge the silhouette.');
  const runs:{first:number;last:number;turn?:number}[]=[];
  for(let i=0;i<n;) {
    if(i===choice.first){
      runs.push({first:i,last:choice.last,turn:gap});
      i=choice.last+1;
      continue;
    }
    const first=i;
    let walked=lengths[i++];
    // Rounded sketches need distributed match marks, angular gussets need
    // registration at every corner to fold the wall cleanly.
    while(i<n&&i!==choice.first&&geometry.edges[i].kind==='quadratic'&&walked<perimeter/8)
      walked+=lengths[i++];
    runs.push({first,last:i-1});
  }
  return runs;
}

function span(panel:string,first:string,last:string):Endpoint {
  return {panel,copy:0,edge:first,...(first!==last&&{through:last})};
}

export function freeformSpec(input:Freeform,options:Options):ConfirmedDraftSpec {
  const shape=freeformSchema.parse(input);
  const {width,height,depth,material}=options;
  const flat=shape.construction==='flat', gusset=shape.construction==='gusset';
  if(![width,height].every(n=>Number.isFinite(n)&&n>=40&&n<=1800))
    throw Error('Enter a seam-line width and height between 40 and 1,800 mm.');
  if(gusset&&(!Number.isFinite(depth)||depth<15||depth>1000))
    throw Error('Choose a gusset depth between 15 and 1,000 mm.');
  const front=traceGeometry(shape,width,height);
  const {points,ranges}=sampleGeometry(front);
  const seam=flat?0:shape.seamMm;
  try{offsetBoundaries(points,points.map(()=>seam));}
  catch{throw Error('The outline is too tight for this seam allowance. Widen the narrow corners or choose a smaller allowance.');}
  const lengths=[...ranges.values()].map(({start,end})=>{
    let length=0;
    for(let i=start;i<end;i++)length+=distance(points[i],points[(i+1)%points.length]);
    return length;
  });
  const ornaments=shape.details?.map(detail=>{
    const path=detail.path.map(([x,y])=>pt(x*width,y*height));
    if(!containsPlacement(points,path,.02)||path.some((p,i)=>i>0&&distance(path[i-1],p)<.1))
      throw Error('Keep the embroidery for '+detail.name+' entirely inside the front outline with distinct points.');
    return {name:detail.name,path};
  });
  const design:Design={
    version:1,freeform:shape.construction,panels:[{id:'face',label:flat?'Bound panel':'Front silhouette',material:'Main',quantity:1,form:{kind:'outline',geometry:front}}],
    joins:[],finishes:[],...(ornaments?.length&&{ornaments}),
  };
  if(flat){
    design.finishes.push({edge:span('face',id(0),id(lengths.length-1)),treatment:'bind',allowanceMm:0});
  }else{
    const thick=/fleece|minky|denim|canvas|wool/i.test(material);
    const automatic=Math.min(160,Math.max(thick?70:55,Math.ceil((width+height+(gusset?depth:0))*.14)));
    const gap=shape.openingMm||automatic;
    if(gap<50)throw Error('Use at least 50 mm for turning and filling.');
    const runs=seamRuns(lengths,front,gap);
    design.fill='loose-fiber';
    design.panels.push({id:'base',label:'Back silhouette',material:'Main',quantity:1,form:{kind:'outline',geometry:backing(front,width)}});
    const join=(a:Endpoint,b:Endpoint,operation:string,turningGapMm?:number)=>{
      design.joins.push({a,b,operation,mode:'match',orientation:'opposite',...(turningGapMm&&{turningGapMm})});
    };
    if(gusset) {
      design.panels.push({id:'wall',label:'Perimeter gusset',material:'Main',quantity:1,form:{kind:'band',profile:'face',depth}});
      join(span('wall','seamEnd','seamEnd'),span('wall','seamStart','seamStart'),'Close the gusset ring');
      for(const {first,last} of runs)
        join(span('face',id(first),id(last)),span('wall','near-'+id(last),'near-'+id(first)),'Join the front to the gusset');
    }
    for(const {first,last,turn} of runs){
      const back=span('base',id(last),id(first));
      if(gusset)join(back,span('wall','far-'+id(first),'far-'+id(last)),'Attach the back',turn);
      else join(span('face',id(first),id(last)),back,'Join the silhouettes',turn);
    }
  }
  const dimensions=width+' × '+height+' mm'+(gusset?' with a '+depth+' mm gusset':'');
  return {
    constructionId:'components',componentDesign:design,objectName:options.name,category:flat?'Home & Accessories':'Plush',
    subSilhouette:'Freeform '+(flat?'bound panel':gusset?'gusseted silhouette':'padded silhouette'),
    primaryColor:options.color,unitSystem:options.units,sourceType:options.sourceType,baseSize:'Custom',
    scaleMm:{width,height,...(gusset&&{depth})},targetDimensionsSummary:'Stitch outline '+dimensions,
    seamAllowanceMm:seam,fabricType:material,closures:[],gradingStyle:'single-size',
    additionalNotes:flat?'The bound perimeter has no added seam allowance.':
      'The dimensions describe the seam lines before stuffing. Filling draws the outline inward. Test in a fabric of similar weight.',
  };
}

export function freeformInstructions(design:Design,allowance:number,step:(title:string,instruction:string,keys:string[])=>void) {
  const lines=design.ornaments??[];
  lines.forEach((detail,i)=>step('Embroider detail '+(i+1),
    'Transfer the '+detail.name+' line to the right side of the front. Backstitch along the printed line with short stitches. Secure both ends on the wrong side before assembling.',['face']));
  if(design.finishes[0]?.treatment==='bind'){
    step('Finish edge 1','Cut directly on the outline without adding an allowance. Open one fold of the bias binding, pin it right sides together to the edge and sew in the crease. Ease around curves and miter the corners. Turn the binding to the back, fold the end under and stitch down to cover the first seam.',['face']);
    return;
  }
  const angular=design.panels.some(panel=>panel.id==='face'&&panel.form.kind==='outline'&&panel.form.geometry.edges.every(e=>e.kind==='line'));
  const operations=new Map<string,string[]>();
  for(const join of design.joins) {
    const name=join.operation;
    if(!name)throw Error('Each silhouette seam needs an assembly operation.');
    const keys=operations.get(name)??[];
    keys.push(join.a.panel,join.b.panel);
    operations.set(name,keys);
  }
  const gap=design.joins.findIndex(j=>j.turningGapMm);
  const close=design.joins[gap];
  if(!close) throw Error('Keep a turning opening in the silhouette seam.');
  for(const [title,keys] of operations){
    const action=title==='Close the gusset ring'
      ?'Place the short ends right sides together without twisting the strip. Sew end to end and press the allowances open.'
      :'Pin the marked edges right sides together. Match each numbered notch. Sew around the contour, pivoting at sharp corners with the needle down.'+
        (keys.includes('wall')&&angular?' Line up the gusset turn marks with corresponding corners.':'')+
        (keys.includes('wall')?' Snip the gusset allowance where it needs to spread. Stop just short of the stitching.':'');
    step(title,action+' Use a '+allowance+' mm seam allowance.'+(title===close.operation?
      ' Leave the marked '+close.turningGapMm+' mm turning gap on S'+(gap+1)+' unsewn. Backstitch both ends.':''),keys);
  }
  step('Turn and close S'+(gap+1),
    'Clip inward corners and trim bulk from outer points without cutting stitches. Turn right side out through the marked gap. Use a blunt tool to ease out narrow tips. Stuff them first, then fill the body in small tufts. Fold the gap allowances inward and ladder stitch the opening closed.',
    [close.a.panel,close.b.panel]);
}
