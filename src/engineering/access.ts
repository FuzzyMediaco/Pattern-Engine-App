import {pt,distance} from '../local/developable/geometry';
import {line,rim} from '../local/graphBuilder';
import {rectangle,windowGeometry,bagInsetMm} from '../stitch/jacketWindow';
import type {FeatureWork,Feature} from './featureWork';
import {mark,windowMarks} from './mechanisms';

type Passage={label:string;widthMm:number;heightMm:number;bendRadiusMm?:number};
type Payload={widthMm:number;heightMm:number;lengthMm:number};

/** Sweep a rigid, tangentially aligned rectangular envelope. A corner at a
 * bend is farther out than a cross-section at the center of the payload.
 * Straight runs have no radial penalty. All widths are finished dimensions. */
export function sweepPassage(payload:Payload,sections:Passage[]){
  const {widthMm:width,heightMm:height,lengthMm:length}=payload;
  if(!sections.length||sections.length>128||![width,height,length].every(v=>Number.isFinite(v)&&v>0))
    throw Error('Provide positive payload dimensions and 1–128 measured passage sections.');
  return sections.map(section=>{
    const {widthMm,heightMm,bendRadiusMm:r,label}=section;
    if(![widthMm,heightMm,...(r===undefined?[]:[r])].every(v=>Number.isFinite(v)&&v>0))
      throw Error('Check the measured clearance at '+label+'.');
    const radial=r===undefined?height/2:Math.hypot(r+height/2,length/2)-r;
    const clear=Math.min((widthMm-width)/2,heightMm/2-radial,r===undefined?Infinity:r-height/2);
    if(clear<-.00001)throw Error(label+' lacks '+(-clear).toFixed(2)+' mm of clearance per side. Allow '+width+
      ' × '+(2*radial).toFixed(2)+' mm or move the bend. The opening measures '+widthMm+' × '+heightMm+' mm.');
    return {label,clearanceMm:Math.max(0,clear)};
  });
}

// A temporary turning gap is deliberately excluded. Opening a finished
// pocket or servicing an insert must remain possible after that gap closes.
export function permanentAccess(w:FeatureWork,panel:string,copy:number){
  if(w.base.fill)return 0;
  // A detachable accessory or an overlay on the other side of a lining
  // does not create a route into this cavity. Visit actual sewn copies.
  const key=(p:{panel:string;copy:number})=>p.panel+'.'+p.copy;
  const reachable=new Set([key({panel,copy})]);
  for(const here of reachable)for(const {a,b,overlay} of w.base.joins){
    if(overlay)continue;
    if(key(a)===here)reachable.add(key(b));
    if(key(b)===here)reachable.add(key(a));
  }
  const spans=w.motion.filter(m=>(m.kind==='zip'||m.kind==='placket')&&reachable.has(key(m))).map(m=>m.maxMm);
  for(const j of w.base.joins)if(j.zipperMm&&reachable.has(key(j.a)))spans.push(j.zipperMm-14);
  for(const {edge:e,treatment} of w.base.finishes){
    if(treatment==='finish'||!reachable.has(key(e)))continue;
    const s=w.hosts.find(s=>s.panel.id===e.panel);
    const from=s?.ranges.get(e.edge),to=s?.ranges.get(e.through??e.edge);
    if(!s||!from||!to)continue;
    if(e.window){if(e.window.part==='opening')spans.push(e.window.spanMm);continue;}
    let mm=0;
    for(let i=from.start;i<to.end;i++)mm+=distance(s.points[i],s.points[(i+1)%s.points.length]);
    // A single closed free rim contributes one circumference. An open
    // slit has two lips of the measured length.
    spans.push(to.end-from.start===s.points.length?mm/2:mm);
  }
  return Math.max(0,...spans);
}

export function makePocket(w:FeatureWork,f:Feature<'pocket'>,index:number){
  const {widthMm:width,heightMm:height}=f;
  const {host,copy,top,x}=w.place('Patch and mouth',f,width,height,Math.max(8,w.allowance+2));
  const patch=w.rect('at-'+index+'-patch','Patch pocket '+index,width,height);
  const on=host+' copy '+(copy+1),keys=[patch,host];
  const prep=w.prepare('Hem pocket '+index,'Turn the 20 mm mouth allowance under twice, 10 mm each time. Stitch 8 mm below the fold. Press the other edges under and trim corner bulk.',[patch]);
  const attach=w.prepare('Mount pocket '+index,'Place the patch on '+on+' while flat. Stitch both sides and the base 2 mm in from the folds. Reinforce the upper corners and keep the mouth open.',keys);
  w.check('Check pocket '+index,'Slide a gauge '+(width-4)+' mm wide to the bottom of the pocket. Check no later join obstructs the mouth.',keys);
  w.motion.push({kind:'pocket',panel:host,copy,axis:[x,top],minMm:0,maxMm:width-4,clearanceMm:height-2,positionsMm:[0,width-4]});
  w.declarations.push(g=>{
    const edge=rim(patch,0,0,1);
    g.finish(edge,'hem','Double-turn pocket mouth',prep,20);
    mark(g,patch,0,'Mouth stitching',[pt(0,8),pt(width,8)]);
    const path=rectangle(x,top+height/2,width,height);
    g.join('Pocket '+index+' U',rim(patch,0,1,4),line(host,copy,path.slice(1)),attach,{orientation:'same',overlay:'b',registerEnds:true});
    mark(g,patch,0,'Edge stitching',[pt(width-2,0),pt(width-2,height-2),pt(2,height-2),pt(2,0)]);
    g.opening('Pocket '+index+' permanent mouth',[line(patch,0,[pt(2,0),pt(width-2,0)])],width-4,attach);
  });
}

export function makeWindow(w:FeatureWork,f:Feature<'window'>,index:number){
  const {widthMm:width,heightMm:height,zipMm}=f;
  if(zipMm<width+6||zipMm>width+50)throw Error('Allow 3–25 mm per end outside the pocket window for zipper stops.');
  const b=Math.max(zipMm+16,width+30),d=Math.max(115,height+bagInsetMm+65);
  const {host,copy,top,x}=w.place('Pocket bag and zipper',f,b,d,Math.max(6,w.allowance));
  const layer=w.lining.get(host)??host,cy=top+bagInsetMm;
  if(layer!==host&&permanentAccess(w,host,copy)<55)throw Error('The inside pocket needs a permanent opening at least 55 mm wide on its own assembly. A turning gap will be closed.');
  const bag=w.rect('at-'+index+'-bag','Window pocket bag '+index,b,2*d,'Lining');
  const support=w.rect('at-'+index+'-support','Pocket stabilizer '+index,width+24,height+24,'Interfacing');
  if(w.materials.has(layer))w.materials.set(bag,w.materials.get(layer)!);
  w.materials.set(support,['Pocket support','Lightweight woven sew-in stabilizer']);
  const keys=[layer,bag,support],tag='Pocket '+index,usable=width-14;
  const prep=w.prepare('Back window '+index,'Use '+layer+' copy '+(copy+1)+' only. Baste the support on its wrong side. Keep every other copy and layer clear.',[layer,support]);
  const sew=w.prepare('Sew window '+index,'Lay the unfolded bag right sides together on the marked panel, its long tail down. Match the '+width+' × '+height+' mm boxes and sew all four edges through the supported panel. Pivot needle down.',keys);
  w.prepare('Clip window '+index,'Check all four corners. Cut only the center slit and diagonal guides through the three stitched layers. Stop 0.75 mm short of the corner stitches.',keys);
  w.prepare('Turn window '+index,'Pull the bag through to the wrong side. Roll the seam inward, ease out the corners with a blunt point and press through a cloth.',keys);
  const zip=w.prepare('Set window zipper '+index,'Center the '+zipMm+' mm coil between the stop marks. Keep the slider visible. Baste, test the slide and edgestitch 2 mm outside the box with a zipper foot. Keep the needle clear of the stops.',keys);
  const close=w.prepare('Close window bag '+index,'Fold the free end up on its marked line, right sides together. Sew the top and both sides of the bag alone, keeping the host clear. Finish the raw edges.',[bag,layer]);
  w.check('Test window '+index,'Open and close the slider. Check access to the pocket floor through '+usable+' mm of clear opening with the pull parked.',keys);
  w.hardware.push({item:'Pocket coil zipper',quantity:'1',spec:zipMm+' mm between stops, at least '+(height+14)+' mm total tape width, slider up to 14 × '+(height-1)+' mm.'});
  w.motion.push({kind:'pocket',panel:layer,copy,axis:[x,cy],apertureMm:[width,height],hardwareMm:[14,height-1],
    minMm:0,maxMm:usable,clearanceMm:(zipMm-width)/2,positionsMm:[0,usable/2,usable]});
  w.declarations.push(g=>{
    const front=windowGeometry(f,x,cy),inner=windowGeometry(f,b/2,bagInsetMm);
    g.join(tag+' support',rim(support,0,0,4),line(layer,copy,rectangle(x,cy,width+24,height+24)),prep,{orientation:'same',overlay:'b'});
    const reinforced=windowGeometry(f,width/2+12,height/2+12);
    g.join(tag+' reinforced slit',line(support,0,reinforced.box),line(layer,copy,front.box),sew,{orientation:'same',overlay:'both',toleranceMm:.05});
    for(const points of reinforced.cuts)mark(g,support,0,'Clip after sewing',points);
    g.join(tag+' window',line(layer,copy,front.box),line(bag,0,inner.box),sew,{orientation:'same',overlay:'both',toleranceMm:.05});
    for(const [key,i,path] of [[layer,copy,front],[bag,0,inner]] as const){
      const [a,b,c]=path.box;
      g.dimension(tag+' window length on '+key,width,[{ref:line(key,i,[a,b])}]);
      g.dimension(tag+' window height on '+key,height,[{ref:line(key,i,[b,c])}]);
      g.dimension(tag+' hardware on '+key,zipMm,[{ref:line(key,i,path.stops)}]);
      windowMarks(g,key,i,path,height);
    }
    g.opening(tag+' inside zipper window',[line(layer,copy,[pt(x-width/2,cy),pt(x+width/2,cy)])],width,zip);
    mark(g,bag,0,'Fold up after zipper',[pt(0,d),pt(b,d)]);
    for(const edge of [1,3])g.join(tag+' side '+edge,rim(bag,0,edge,edge+.5),rim(bag,0,edge+.5,edge+1),close);
    g.join(tag+' top',rim(bag,0,0,1),rim(bag,0,2,3),close);
  });
}
