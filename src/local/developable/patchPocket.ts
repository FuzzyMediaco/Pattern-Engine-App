import {buildForm} from './forms';
import type {Design} from './design';
import {distance, pt, type Point} from './geometry';
import {line, rim, type GraphBuilder} from '../graphBuilder';

type Dimensions={widthMm:number;heightMm:number;centerFraction:number;topInsetMm:number;contrast:boolean};
const turnbackMm=20;
const edgestitchMm=2;

function straightFront(design:Design, profile:string) {
  const panel=design.panels.find(p=>p.id===profile);
  if (!panel || !['panel','outline'].includes(panel.form.kind))
    throw Error('An external patch pocket needs a straight front wall. Choose a rounded rectangle or a straight-sided outline.');
  const geometry=buildForm(panel.form).geometry;
  const candidates=geometry.edges.flatMap((edge,i)=>{
    const a=geometry.edges[i-1]?.to ?? geometry.start, b=edge.to;
    // Face outlines use clockwise traversal in the cutting view. The front of
    // the assembled object is positive Z (positive Y on the cutting table).
    if (edge.kind!=='line' || (a.x-b.x)/distance(a,b)<.5) return [];
    return [{id:edge.id,a,b,front:(a.y+b.y)/2}];
  });
  const best=candidates.sort((a,b)=>b.front-a.front || distance(b.a,b.b)-distance(a.a,a.b))[0];
  if (!best) throw Error('Choose a face with a straight front segment for the external pocket.');
  return best;
}

export function attachPatchPocket(design:Design, wall:string, dims:Dimensions, seamAllowance:number) {
  const band=design.panels.find(p=>p.id===wall);
  if (band?.form.kind!=='band') throw Error('Attach the external pocket to a perimeter sidewall.');
  const front=straightFront(design,band.form.profile);
  design.panels.push({id:'patch-pocket',label:'External patch pocket',quantity:1,material:dims.contrast?'Contrast':'Main',
    form:{kind:'panel',width:dims.widthMm,height:dims.heightMm,corner:0}});
  design.patchPocket={panel:'patch-pocket',wall,profileEdge:front.id,centerFraction:dims.centerFraction,topInsetMm:dims.topInsetMm};
  patchPocketPlacement(design,seamAllowance);
}

/** Return the same measured placement in flat-wall and assembled-face frames.
 * A band's near edges visit the profile edges in reverse order and direction. */
export function patchPocketPlacement(design:Design, seamAllowance:number) {
  const placement=design.patchPocket;
  if (!placement) return;
  const patch=design.panels.find(p=>p.id===placement.panel);
  const wall=design.panels.find(p=>p.id===placement.wall);
  if (!patch || patch.form.kind!=='panel' || patch.form.corner!==0 || patch.quantity!==1 ||
      wall?.form.kind!=='band' || wall.quantity!==1)
    throw Error('A patch pocket needs one rectangular patch and one flat-cut host band.');
  const depth=wall.form.depth;
  const front=straightFront(design,wall.form.profile);
  if (front.id!==placement.profileEdge)
    throw Error('The registered pocket edge no longer matches the front wall. Place the pocket again.');
  const band=buildForm(wall.form,design.panels).geometry;
  const near=band.edges.findIndex(edge=>edge.id==='near-'+front.id);
  if (near<0) throw Error('The sidewall has no matching pocket attachment edge.');
  const sectionStart=(band.edges[near-1]?.to ?? band.start).x;
  const span=distance(front.a,front.b), width=patch.form.width, height=patch.form.height, top=placement.topInsetMm;
  const left=span*placement.centerFraction-width/2;
  const clearance=Math.max(12,seamAllowance+4);
  if (width<55 || height<45)
    throw Error('The external pocket needs at least a 55 mm finished opening and 45 mm depth.');
  if (left<clearance || span-left-width<clearance)
    throw Error('The '+width+' mm pocket needs '+clearance+' mm clear on each side of its opening on the '+span.toFixed(1)+' mm straight wall. Reduce its width or move it toward the center.');
  if (top<clearance || depth-top-height<clearance)
    throw Error('The pocket needs '+clearance+' mm of clearance below the top seam and above the finished wall hem. Reduce its depth or change its placement.');
  const local=[pt(0,0),pt(width,0),pt(width,height),pt(0,height)];
  const host=local.map(p=>pt(sectionStart+left+p.x,top+p.y));
  const assembled=local.map(p=>{
    const t=(left+p.x)/span;
    return {x:front.b.x+(front.a.x-front.b.x)*t,y:depth-top-p.y,z:front.b.y+(front.a.y-front.b.y)*t};
  });
  const stitchLines=[
    {label:'Pocket mouth stitching',points:[pt(0,turnbackMm/2-edgestitchMm),pt(width,turnbackMm/2-edgestitchMm)],length:width},
    {label:'Pocket attachment stitching',points:[pt(edgestitchMm,0),pt(edgestitchMm,height-edgestitchMm),
      pt(width-edgestitchMm,height-edgestitchMm),pt(width-edgestitchMm,0)],length:width+2*height-4*edgestitchMm},
  ];
  return {patch:patch.id,wall:wall.id,host,assembled,openingWidth:width,turnbackMm,stitchLines};
}

export const pocketPrep='Prepare the patch pocket';
export const pocketAttach='Attach the external patch pocket';

export function declarePatchPocket(g:GraphBuilder, placement:NonNullable<ReturnType<typeof patchPocketPlacement>>) {
  const {patch,wall,host,openingWidth}=placement;
  const opening=rim(patch,0,0,1);
  g.finish(opening,'hem','Double-turn pocket mouth',pocketPrep,turnbackMm);
  g.opening('Finished external pocket mouth',[opening],openingWidth,pocketAttach);
  for (const stitch of placement.stitchLines)
    g.dimension(stitch.label+' length',stitch.length,[{ref:line(patch,0,stitch.points)}],'exact',stitch.label);
  for (const [side,name] of [[1,'right'],[2,'bottom'],[3,'left']] as const) {
    const hostLine:Point[]=[host[side],host[(side+1)%4]];
    g.join('Pocket '+name,rim(patch,0,side,side+1),line(wall,0,hostLine),pocketAttach,
      {orientation:'same',overlay:'b',lane:'pocket attachment',registerEnds:true,
       insertion:'Topstitch the folded pocket on the right side of the wall while the band is flat.'});
  }
}
