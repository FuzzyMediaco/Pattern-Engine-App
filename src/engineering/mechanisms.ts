import {pt} from '../local/developable/geometry';
import {line,rim,type GraphBuilder} from '../local/graphBuilder';
import {rectangle,windowGeometry} from '../stitch/jacketWindow';
import type {Feature,FeatureWork} from './featureWork';

export function mark(g:GraphBuilder,panel:string,copy:number,label:string,points:ReturnType<typeof pt>[]){
  const ref=line(panel,copy,points);
  g.dimension(label+' on '+panel,g.length(ref),[{ref}],'exact',label);
}
export function windowMarks(g:GraphBuilder,panel:string,copy:number,shape:ReturnType<typeof windowGeometry>,height:number){
  for(const points of shape.cuts)mark(g,panel,copy,'Clip after sewing',points);
  for(const {x,y} of shape.stops)mark(g,panel,copy,'Zip stop',[pt(x,y-height/2),pt(x,y+height/2)]);
}

const n=(v:number)=>Number(v.toFixed(3));
const slider=14;
export function makeZip(w:FeatureWork,f:Feature<'zip'>,index:number){
  if(w.base.fill)throw Error('Loose filling cannot share a working opening. Enclose it in a separate insert.');
  const bridge=f.hingeMm??0,count=bridge?2:1;
  const width=(f.lengthMm-bridge)/count,height=10,margin=8;
  if(width<55)throw Error('A '+bridge+' mm hinge leaves only '+n(width)+' mm per zip. Allow at least 55 mm for each slider and its stops.');
  const {host,copy,x,y}=w.place('Working zip',f,f.lengthMm+2*margin,height+2*margin,5,true);
  const stack=w.thickness.get(host)??0;
  const radius=Math.max(3,stack+1);
  if(bridge&&bridge<2*margin+Math.PI*radius/2)throw Error('Keep '+Math.ceil(2*margin+Math.PI*radius/2)+' mm for a flexible hinge clear of both facings.');
  if(stack>5)throw Error('Grade the padded layers back from the zipper tape. A stack over 5 mm needs a separate placket.');
  const face=w.rect('at-'+index+'-zip-facing','Opening facing '+index,width+2*margin,height+2*margin,'Lining',count);
  const support=w.rect('at-'+index+'-zip-support','Zipper support '+index,width+2*margin,height+2*margin,'Interfacing',count);
  w.materials.set(face,['Zip facing','Lightweight stable woven, overcast the raw edge without turning']);
  w.materials.set(support,['Zip support','Thin sew-in stabilizer, cut to the finished line']);
  const layers=w.fullStack(host);
  const full=[host,...layers],keys=[...full,face,support];
  const location=host+' copy '+(copy+1);
  const prepare=w.onStack('Support opening '+index,'Work on '+location+' only. Stack the matching layers wrong sides together. Hand-baste the support inside each marked footprint. Keep all other copies and seam edges clear.',keys);
  const sew=w.onStack('Stitch opening '+index,'Overcast the facing. Center it right sides together on each marked '+n(width)+' × '+height+
    ' mm box. Stitch through the facing and supported stack. Pivot with the needle down. Check both faces and each corner before slashing.',keys);
  w.onStack('Clip opening '+index,'Slit only along each marked center and four diagonal guides, stopping 0.75 mm short of the corner stitches.'+
    (bridge?' Keep the '+bridge+' mm bridge completely intact.':'')+' Turn each facing inside, press and baste flat.',keys);
  const set=w.onStack('Fit coil '+index,'Pin each coil under its window. Place the stops on the marked bars. Keep the slider visible'+
    (bridge?' and park both sliders at the outside ends, away from the hinge':'')+
    '. Edgestitch the tapes, hand-bar the ends clear of hardware, then pull each slider fully open before closing the shell.',keys);
  w.check('Check working opening '+index,'Turn through the unzipped opening if needed. Cycle '+(bridge?'both sliders independently':'the slider')+
    ' and confirm '+n(width-slider)+' mm usable clearance per opening with the pull parked.'+
    (bridge?' Flex the uncut bridge through a quarter turn over a radius of at least '+n(radius)+' mm. Stop if either tape twists.':''),keys);
  const zipMm=width+8;
  w.hardware.push({item:'Closed-end coil zipper',quantity:String(count),spec:n(zipMm)+' mm between stops, 24 mm tape, slider body up to '+slider+' × 8 mm, '+n(width)+' mm window. Check both stops before shortening.'});
  for(let i=0;i<count;i++){
    const cx=x+(count===1?0:(i===0?-1:1)*(width+bridge)/2);
    const cut={widthMm:width,heightMm:height,zipMm};
    const hostPath=windowGeometry(cut,cx,y),local=windowGeometry(cut,width/2+margin,height/2+margin);
    const token='Zip '+index+'.'+(i+1);
    w.motion.push({kind:'zip',panel:host,copy,axis:[cx,y],apertureMm:[width,height],hardwareMm:[slider,8],
      minMm:0,maxMm:width-slider,clearanceMm:(height-8)/2,positionsMm:[0,(width-slider)/2,width-slider]});
    w.declarations.push(g=>{
      g.finish(rim(support,i,0,4),'finish',token+' support edge',prepare,0);
      g.finish(rim(face,i,0,4),'finish',token+' facing edge',sew,0);
      g.join(token+' reinforcement',rim(support,i,0,4),line(host,copy,rectangle(cx,y,width+2*margin,height+2*margin)),prepare,{overlay:'both',orientation:'same'});
      for(const [p,j] of [[face,i],[support,i],...layers.map(p=>[p,copy] as const)] as const){
        const path=p===face||p===support?local:hostPath;
        g.join(token+' box '+p,line(p,j,path.box),line(host,copy,hostPath.box),sew,{orientation:'same',overlay:'both',toleranceMm:.05});
        windowMarks(g,p,j,path,height);
      }
      windowMarks(g,host,copy,hostPath,height);
      const [a,b]=hostPath.box;
      g.dimension(token+' clear window',width,[{ref:line(host,copy,[a,b])}]);
      g.dimension(token+' stop interval',zipMm,[{ref:line(host,copy,hostPath.stops)}]);
      const start=cx-width/2+(i===0?slider:0);
      const usable=line(host,copy,[pt(start,y),pt(start+width-slider,y)]);
      g.opening(token+' permanent access',[usable],width-slider,set);
      g.dimension(token+' slider travel',width-slider,[{ref:usable}],'exact','Slider travel');
    });
  }
  if(bridge){
    w.motion.push({kind:'hinge',panel:host,copy,axis:[x,y],bendRadiusMm:radius,minMm:0,maxMm:Math.PI*radius/2,clearanceMm:bridge-2*margin-Math.PI*radius/2,positionsMm:[0,Math.PI*radius/4,Math.PI*radius/2]});
    w.declarations.push(g=>{
      const hinge=[pt(x,y-height/2-margin),pt(x,y+height/2+margin)];
      g.dimension('Hinge '+index+' uncut width',bridge,[{ref:line(host,copy,[pt(x-bridge/2,y),pt(x+bridge/2,y)])}]);
      g.dimension('Hinge '+index+' flexible axis',height+2*margin,[{ref:line(host,copy,hinge)}],'exact','Flex here · do not cut');
      for(const p of layers)g.join('Hinge '+index+' anchor '+p,line(host,copy,hinge),line(p,copy,hinge),sew,{orientation:'same',overlay:'both',
        insertion:'Secure the center through all layers with a flexible three-step zigzag.'});
    });
    w.through.find(s=>s.title===sew)!.text+=' Secure the marked hinge axis with a flexible three-step zigzag. Keep the rest of the bridge clear.';
  }
}

/** Straight, surface-mounted adjuster. A fastened pleat stores exactly the
 * difference between the loose anchor spacing and the selected setting. */
export function makeTab(w:FeatureWork,f:Feature<'tab'>,index:number,foldedBand=false){
  const {fastener,hardwareMm:hardware,travelMm:travel,widthMm:width,overlapMm:overlap}=f;
  const indexed=fastener==='button'||fastener==='snap';
  const pitch=f.pitchMm??travel,intervals=Math.round(travel/pitch);
  const elastic=fastener==='elastic',buckle=fastener==='buckle',cord=fastener==='cord';
  if(indexed&&(!intervals||intervals>32||Math.abs(intervals*pitch-travel)>.0001||pitch<hardware+4))
    throw Error('Use 1–32 whole tab intervals and allow at least '+(hardware+4)+' mm spacing around the hardware.');
  if(!indexed&&f.pitchMm!==undefined)throw Error('Use pitch only for separate button or snap positions.');
  if(buckle?hardware<width+2||hardware>width+8:width<hardware+6)
    throw Error('Check tab and hardware widths. Keep 3 mm beside each fastener or 2–8 mm free inside a buckle.');
  if(overlap<Math.max(20,hardware+8))throw Error('Keep at least '+Math.max(20,hardware+8)+' mm of tab overlap past the working stop.');
  if(elastic&&(!f.stretchPct||overlap*f.stretchPct/100<travel))throw Error('The measured elastic must extend '+travel+' mm over '+overlap+' mm. Confirm stretch and recovery or lengthen the elastic section.');
  if(!elastic&&f.stretchPct!==undefined)throw Error('Stretch applies only to elastic.');
  const anchor=indexed?Math.max(20,hardware+8):20,tail=overlap,run=overlap+travel,length=anchor+run+tail;
  const {host,copy,left,top}=w.place('Adjuster',f,length+12,width+12,foldedBand?2:8);
  // A folded band has a reserved face entirely inside the seam line and
  // no through operations. The pad projects 4 mm beyond the finished tab,
  // leaving at least 4 mm clear of the fold and waist stitch line.
  const id=(foldedBand?'rail-':'at-')+index;
  const tab=w.rect(id+'-tab','Adjustment '+(cord||elastic?'casing':'tab')+' '+index,length,width,'Main');
  const pads=w.rect(id+'-anchors','Anchor reinforcement '+index,anchor+8,width+8,'Interfacing',2);
  const keeper=buckle?w.rect(id+'-keeper','Folded buckle keeper '+index,2*anchor+width,width):undefined;
  const keys=[tab,host,pads,...(keeper?[keeper]:[])],x=left+6,y=top+6,fix=x+anchor+run;
  const prep=w.prepare('Back tab anchors '+index,'On '+host+' copy '+(copy+1)+', baste the two supports to the wrong side at the marked boxes. Allow the center to fold freely.',keys);
  const steps=indexed?Array.from({length:intervals+1},(_,i)=>overlap+i*pitch):[overlap,overlap+travel/2,run];
  const fixText=indexed?
    (fastener==='button'?'Work the marked buttonholes in the tab. Sew the matching button to the second anchor.':
      'Set the sockets along the marked tab and the matching stud through the second anchor.'):
    buckle?'Fold and finish the keeper. Pass it through the fixed bar of the buckle and box-stitch both ends to the second anchor. Pass the tab over the sliding bar, double back and secure the end stop.':
    cord?'Make the strip into a casing. Hem the exit, stitch the long edges and draw the cord through. Anchor one end, feed the other through the cord lock and knot the stop.':
    'Make a casing along the marked span, turn the ends under and thread the tested elastic. Secure its ends inside the two anchors. Distribute the gathers.';
  const sew=w.prepare('Set adjuster '+index,'Turn the allowances under. Box-stitch the first anchor. '+fixText+' Leave '+tail+' mm for the return and end finish. '+
    (cord||elastic?'Stitch the casing sides on the marked rails only, leaving the outlet open.':'At the smallest setting bring the two outer pleat marks together, folding at the middle mark. Keep the pleat free.'),keys);
  w.check('Test adjustment '+index,'Release from '+overlap+' to '+run+' mm between anchors. Test '+(indexed?'each of the '+steps.length+' settings':'the full travel')+
    ' under light tension. The pleat must release '+travel+' mm and the return must stay clear of the end stop.',keys);
  const items:Record<typeof fastener,[string,string,string]>={
    button:['Button','1',hardware+' mm diameter, verify on a sample buttonhole'],
    snap:['Sew-on snap','1 stud and '+steps.length+' sockets',hardware+' mm'],
    cord:['Cord and lock',(length+40)+' mm cord and one lock',hardware+' mm cord with a matching stop'],
    buckle:['Slider buckle','1',hardware+' mm clear throat for the '+width+' mm fabric keeper. Test with two layers of the finished strap.'],
    elastic:['Elastic',(overlap+2*anchor)+' mm',hardware+' mm wide, at least '+n(100*travel/overlap)+'% tested extension'],
  };
  const [item,quantity,spec]=items[fastener];
  w.hardware.push({item,quantity,spec});
  w.motion.push({kind:fastener,panel:host,copy,axis:[x+anchor,y+width/2],minMm:overlap,maxMm:run,
    anchorMm:anchor,overlapMm:tail,hardwareMm:[hardware,hardware],clearanceMm:buckle?(hardware-width)/2:(width-hardware)/2,positionsMm:steps});
  w.declarations.push(g=>{
    g.finish(rim(tab,0,0,4),'finish','Turn tab allowances',sew);
    for(const [i,cx] of [x+anchor/2,fix].entries()){
      g.finish(rim(pads,i,0,4),'finish','Backing cut line',prep,0);
      g.join('Tab '+index+' anchor '+(i+1),rim(pads,i,0,4),line(host,copy,rectangle(cx,y+width/2,anchor+8,width+8)),prep,{orientation:'same',overlay:'both'});
    }
    g.join('Tab '+index+' box',line(tab,0,rectangle(anchor/2,width/2,anchor-4,width-4)),
      line(host,copy,rectangle(x+anchor/2,y+width/2,anchor-4,width-4)),sew,{orientation:'same',overlay:'both'});
    const size=indexed?hardware+2:width-4;
    const bar=(cx:number,cy:number)=>[pt(cx,cy-size/2),pt(cx,cy+size/2)];
    mark(g,host,copy,'Fastener center',bar(fix,y+width/2));
    if(keeper){
      g.finish(rim(keeper,0,0,4),'finish','Fold keeper edges',sew);
      mark(g,keeper,0,'Pass keeper through fixed bar',[pt(anchor+width/2,0),pt(anchor+width/2,width)]);
      for(const [end,cx] of [anchor/2,1.5*anchor+width].entries())
        g.join('Tab '+index+' keeper '+(end+1),line(keeper,0,rectangle(cx,width/2,anchor-4,width-4)),
          line(host,copy,rectangle(fix,y+width/2,anchor-4,width-4)),sew,{orientation:'same',overlay:'both'});
    }
    if(cord||elastic){
      for(const [side,dy] of [2,width-2].entries()){
        const rail=(u:number,v:number)=>[pt(u+anchor,v+dy),pt(u+anchor+run,v+dy)];
        g.join('Tab '+index+' casing '+(side+1),line(tab,0,rail(0,0)),line(host,copy,rail(x,y)),sew,{orientation:'same',overlay:'both'});
      }
      g.opening('Tab '+index+' casing outlet',[line(tab,0,[pt(anchor+run,2),pt(anchor+run,width-2)])],hardware+2,sew);
    }else{
      const fold=x+anchor+run/2;
      for(const t of [-.5,0,.5])mark(g,host,copy,t?'Match pleat ends':'Fold at smallest setting',
        [pt(fold+t*travel,y),pt(fold+t*travel,y+width)]);
    }
    for(const setting of steps)mark(g,tab,0,(indexed?fastener:'Travel')+' · '+n(setting)+' mm',bar(anchor+setting,width/2));
    g.dimension('Adjustment '+index+' travel',travel,[{ref:line(tab,0,[pt(anchor+overlap,width/2),pt(anchor+run,width/2)])}]);
    g.dimension('Adjustment '+index+' overlap',overlap,[{ref:line(tab,0,[pt(anchor+run,width/2),pt(length,width/2)])}]);
    g.opening('Adjustment '+index+' released span',[line(host,copy,[pt(x+anchor,y+width/2),pt(fix,y+width/2)])],run,sew);
  });
}

/** A vertical faced slit with two doubled flaps. Both anchors stay outside
 * the opening. The upper and lower stops remain stitched as it opens. */
export function makePlacket(w:FeatureWork,f:Feature<'placket'>,index:number) {
  if(w.base.fill)throw Error('A working placket needs a separate closed container for loose fill.');
  const {lengthMm:length,pitchMm:pitch,overlapMm:overlap,hardwareMm:diameter,fastener}=f;
  const button=fastener==='button',slot=10,margin=12;
  const end=Math.max(10,diameter/2+6);
  if(pitch<diameter+8||overlap<Math.max(slot+8,diameter+10))
    throw Error('Allow at least '+(diameter+8)+' mm between fasteners and '+Math.max(slot+8,diameter+10)+' mm of placket overlap.');
  const count=Math.floor((length-2*end)/pitch)+1;
  if(count<2||count>32)throw Error('Space 2–32 fasteners between the two placket stops. Adjust pitch or length.');
  const inset=(length-(count-1)*pitch)/2;
  const {host,copy,x,y}=w.place('Fastened placket',f,overlap+margin*2,length+margin*2,Math.max(w.allowance,7));
  const layers=w.fullStack(host);
  const bulk=w.thickness.get(host)??0;
  if(bulk>4)throw Error('Grade the backing at the placket to 4 mm or less before setting the fasteners.');
  const id='at-'+index,flapW=overlap+Math.PI*(.5+bulk/2)/2;
  const facing=w.rect(id+'-slit','Slit facing '+index,overlap+margin*2,length+margin*2,'Lining');
  const support=w.rect(id+'-stay','Placket stay '+index,overlap+margin*2,length+margin*2,'Interfacing');
  const panel=w.rect(id+'-placket','Folded placket '+index,2*flapW,length,'Main',2);
  w.materials.set(support,['Placket support','Stable woven insert, cut on the finished line']);
  const keys=[host,...layers,facing,support,panel];
  const prep=w.onStack('Back placket '+index,'Baste the stay under the marked slit on '+host+' copy '+(copy+1)+
    '. Put the facing right sides together on top, center both rectangles and sew around all four sides of the narrow box.',keys);
  w.onStack('Turn slit '+index,'Check each corner. Slash the center and clip toward each corner, staying 0.75 mm from the stitches. Pass the facing through and understitch the long edges. Press the opening flat.',keys);
  const sew=w.onStack('Anchor placket '+index,'Fold both strips lengthwise on the marked rolls, right sides together. Sew the ends, turn and press. Attach the lower strip inside on the right anchor and the upper strip outside on the left. Align the ends and bar tack across each stop. Keep the slot free.',keys);
  const fasten=w.onStack('Fit placket '+index,(button?'Work buttonholes in the upper strip and sew buttons on the lower strip':'Set sockets on the upper strip and studs on the lower strip')+
    '. Check all '+count+' positions at '+pitch+' mm pitch first. Protect each anchor while fastening.',keys);
  const usable=length-2*end;
  w.check('Test placket '+index,'Open every '+fastener+' from the top down. Check '+n(usable)+' mm clear between the stops. Close in reverse order. Both flaps must lie flat with '+overlap+' mm of overlap.',keys);
  w.hardware.push({item:button?'Placket buttons':'Placket snap pairs',quantity:String(count),spec:diameter+' mm, sew-on. Confirm against the practice strip.'});
  const stations=Array.from({length:count},(_,i)=>inset+pitch*i);
  w.motion.push({kind:'placket',panel:host,copy,axis:[x,y],minMm:0,maxMm:usable,apertureMm:[slot,length],
    overlapMm:overlap,hardwareMm:[diameter,diameter],clearanceMm:Math.min(inset-diameter/2,(overlap-diameter)/2,(pitch-diameter)/2),
    positionsMm:[0,...stations.slice(1).map((_,i)=>usable*(i+1)/count),usable]});
  w.declarations.push(g=>{
    const cx=overlap/2+margin,cy=length/2+margin,top=y-length/2;
    const hostBox=rectangle(x,y,slot,length);
    g.finish(rim(support,0,0,4),'finish','Cut stay to size',prep,0);
    g.finish(rim(facing,0,0,4),'finish','Finish free facing perimeter',prep);
    g.join('Placket '+index+' stay',rim(support,0,0,4),line(host,copy,rectangle(x,y,2*cx,2*cy)),prep,{orientation:'same',overlay:'both'});
    for(const key of [host,...layers,support,facing]){
      const loose=key===support||key===facing,i=loose?0:copy;
      const u=loose?cx:x,v=loose?cy:y;
      const box=rectangle(u,v,slot,length);
      if(key!==host)g.join('Placket '+index+' slit '+key,line(key,i,box),line(host,copy,hostBox),prep,{orientation:'same',overlay:'both'});
      const a=pt(u,v-length/2+6),b=pt(u,v+length/2-6);
      mark(g,key,i,'Clip after sewing',[a,b]);
      for(const sign of [-1,1])for(const side of [-1,1]){
        const stop=sign===-1?a:b;
        const keep=.75/Math.hypot(slot/2,6);
        mark(g,key,i,'Clip after sewing',[stop,pt(u+side*(1-keep)*slot/2,stop.y+sign*6*(1-keep))]);
      }
    }
    for(const i of [0,1]){
      const axis=x+(i===0?-1:1)*overlap/2;
      g.finish(rim(panel,i,0,4),'finish','Turn folded flap edges',sew);
      mark(g,panel,i,'Roll to inside',[pt(flapW,0),pt(flapW,length)]);
      g.join('Placket '+index+' flap '+(i+1),line(panel,i,[pt(0,0),pt(0,length)]),
        line(host,copy,[pt(axis,top),pt(axis,top+length)]),sew,{orientation:'same',overlay:'both',registerEnds:true});
      const size=button&&i===0?diameter+2:diameter;
      for(const at of stations)mark(g,panel,i,button?(i?'Button':'Buttonhole'):i?'Stud':'Socket',
        [pt(flapW/2-size/2,at),pt(flapW/2+size/2,at)]);
      const stop=top+(i===0?end:length-end);
      mark(g,host,copy,'Placket stop',[pt(x-overlap/2,stop),pt(x+overlap/2,stop)]);
    }
    g.opening('Placket '+index+' permanent access',[line(host,copy,[pt(x,top+end),pt(x,top+length-end)])],usable,fasten);
  });
}
