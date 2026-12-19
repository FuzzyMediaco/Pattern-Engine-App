import {pt} from '../local/developable/geometry';
import {line,rim} from '../local/graphBuilder';
import {rectangle} from '../stitch/jacketWindow';
import {mark} from './mechanisms';
import type {Feature,FeatureWork} from './featureWork';

const roundUp=(mm:number)=>Math.ceil(mm*10)/10;
const show=(value:number)=>+value.toFixed(1);

/** Tape over a rigid circular cross-section touching the fabric. Each
 * tangent run is half the pitch. The exposed circular arc subtends
 * 4 atan(diameter / pitch). This says nothing about crush or friction. */
export function loopPlan(f:Feature<'loops'>) {
  const {pitchMm:p,diameterMm:d,count,widthMm:width}=f;
  const clearance=(p-d)/2;
  if(clearance<3)throw Error('Separate the keeper anchors by at least '+show(d+6)+' mm to allow space for securing stitches.');
  if(f.payloadLengthMm<width+6)throw Error('Leave a grip beyond each side of the elastic or use a narrower width.');
  const loaded=p+2*d*Math.atan(d/p);
  // Work with five points of test extension in reserve. Set a maximum
  // fitted preload of 15%, also checked after permanent set.
  const cut=roundUp(Math.max(p,loaded/(1+Math.min(.15,(f.stretchPct-5)/100))));
  const allowance=2*12;
  const stretch=(loaded/cut-1)*100;
  const residual=cut+(loaded-cut)*(1-f.recoveryPct/100);
  if(f.stretchPct<=5||f.recoveryPct<95||stretch<3||stretch>f.stretchPct-5+.001||residual>loaded/1.02)
    throw Error('The loop cannot retain this diameter after release. Check the swatch returns at least 95% of its extension and reduce the pitch or use a stronger elastic.');
  return {loaded,stretch,residual,cut,total:roundUp(cut*count+allowance),clearance};
}

export function makeLoops(w:FeatureWork,f:Feature<'loops'>,index:number) {
  const plan=loopPlan(f);
  const {count,pitchMm:pitch,widthMm:width,diameterMm:diameter,payloadLengthMm:height}=f;
  const span=count*pitch+24;
  const {host,copy,left,x,y}=w.place('Elastic row',f,span,Math.max(height,width+12),8);
  const pad=w.rect('at-'+index+'-stay','Elastic row backing '+index,span,width+12,'Interfacing');
  const start=left+12;
  const backing=w.prepare('Stabilize elastic row '+index,'Match the backing box on the wrong side of '+host+' copy '+(copy+1)+
    '. Secure the edges before closing the surrounding seams.',[host,pad]);
  w.prepare('Divide elastic row '+index,'Cut '+plan.total+' mm of '+width+' mm elastic. Leave 12 mm at each end. Mark '+count+
    ' intervals of '+plan.cut+' mm on the relaxed tape. Turn the ends under. Match the marks to the printed lines every '+pitch+
    ' mm on the right side. Sew a short, narrow zigzag across the width at each line without catching the free arches.',[host,pad]);
  w.check('Test elastic row '+index,'Insert a '+diameter+' mm round sample through each loop and check the surrounding space. '+
    'Each span grows from '+plan.cut+' to about '+show(plan.loaded)+' mm. Check that it grips and returns when removed. Keep the row accessible.',[host]);
  w.hardware.push({item:'Flat elastic for row '+index,quantity:plan.total+' mm',spec:width+' mm wide. Tested extension '+f.stretchPct+
    '%, recovery '+f.recoveryPct+'% of extension. Includes two 12 mm turnbacks.'});
  w.declarations.push(g=>{
    g.finish(rim(pad,0,0,4),'finish','Backing cut line',backing,0);
    g.join('Reinforcement '+index,rim(pad,0,0,4),line(host,copy,rectangle(x,y,span,width+12)),
      backing,{orientation:'same',overlay:'both'});
    for(let i=0;i<=count;i++){
      const station=start+i*pitch;
      mark(g,host,copy,'Elastic row '+index+' anchor '+(i+1),[pt(station,y-width/2),pt(station,y+width/2)]);
    }
  });
  for(let i=0;i<count;i++){
    w.motion.push({kind:'loop',panel:host,copy,axis:[start+i*pitch,y],minMm:plan.cut,maxMm:plan.loaded,
      positionsMm:[plan.cut,(plan.cut+plan.loaded)/2,plan.loaded],hardwareMm:[diameter,height],apertureMm:[pitch,width],
      anchorMm:12,clearanceMm:plan.clearance,checks:[{label:'Pitch clearance at each side',clearanceMm:plan.clearance},
        {label:'Loaded reserve over recovered length',clearanceMm:plan.loaded-plan.residual}]});
  }
}
