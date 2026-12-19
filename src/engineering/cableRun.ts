import {pt} from '../local/developable/geometry';
import {line,rim} from '../local/graphBuilder';
import {carryClips,insertLayout} from '../stitch/carryLayout';
import {rectangle} from '../stitch/jacketWindow';
import {emptyPlan} from '../stitch/plan';
import {permanentAccess,sweepPassage} from './access';
import type {ProgramFeature} from './featureSchema';
import type {Feature,FeatureWork} from './featureWork';
import {opposingPair} from './inserts';
import {mark} from './mechanisms';

const round=(mm:number)=>Number(mm.toFixed(2));
const end=(name:string,widthMm:number,heightMm:number,lengthMm:number)=>({
  name,widthMm,heightMm,lengthMm,slotW:widthMm+8,slotH:heightMm+8,w:widthMm+36,h:heightMm+36,
});

/** Two separate textile exits. Unfasten the entire channel before threading
 * either plug. A closed channel contains only the flexible cable. */
export function makeCableRun(w:FeatureWork,f:Feature<'cableRun'>,index:number,features:ProgramFeature[]){
  const {panel:host,portSpacingMm:spacing,cableDiameterMm:diameter,bendMm:R,leadMm}=f;
  const stack=(w.thickness.get(host)??0)+1,layers=w.fullStack(host);
  const lining=w.lining.get(host)??host;
  if(stack>5)throw Error('Grade the layers at both cable ports to a finished stack of 5 mm or less.');
  const pair=opposingPair(w,host);
  if(!pair&&w.hosts.find(s=>s.panel.id===host)?.panel.form.kind==='band')
    throw Error('Place the cable on a flat face clear of corners.');
  const available=pair&&pair.band.height-2*stack;
  if(available===undefined&&!f.depthMm)throw Error('Measure the free depth behind both ports or register their panel on a perimeter band.');
  if(available!==undefined&&f.depthMm&&f.depthMm>available)throw Error('The measured port depth exceeds the lined body.');
  let depth=f.depthMm??available!,minLeft=0;
  const organizer=features.find((v):v is Feature<'organizer'>=>v.kind==='organizer');
  if(organizer&&w.insertFrame?.host===host){
    const {kind,panel,...bays}=organizer;
    const b=insertLayout({scaleMm:w.insertFrame,stitch:{...emptyPlan(),bays}}).bays!;
    minLeft=b.lane+(bays.divider?b.railW:0)+6;
    depth-=b.wipeGussetD||b.packD;
  }
  const a=end('A',f.plugWidthMm,f.plugHeightMm,f.plugLengthMm);
  const b=end('B',f.returnWidthMm,f.returnHeightMm,f.returnLengthMm);
  if(R<diameter||diameter>Math.min(a.slotW,a.slotH,b.slotW,b.slotH)-4)
    throw Error('Check cable diameter, both plug envelopes and the minimum bend radius.');
  const setback=(p:typeof a)=>Math.max(p.h/2,R+p.lengthMm/2)+6;
  const length=spacing-setback(a)-setback(b);
  if(length<45)throw Error('Move the ports at least '+Math.ceil(45-length)+' mm farther apart to clear both turns and the release tape.');
  // Two quarter circles, the intervening straight and two wall crossings.
  const path=spacing-2*R+Math.PI*R+2*stack;
  const required=Math.ceil(path+Math.max(25,.15*path));
  if(leadMm<required)throw Error('Allow '+required+' mm of flexible lead between plug shoulders for both bends and service slack.');
  const anchor=12,lap=16,r=(diameter+4)/2,arc=2*R+Math.PI*r;
  const width=anchor+arc+lap,footprint=Math.max(a.w,b.w,2*(lap+r));
  const {copy,x,top}=w.place('Removable cable and both turns',f,footprint,spacing+(a.h+b.h)/2,8,false,minLeft);
  const mouth=permanentAccess(w,host,copy),y=top+a.h/2;
  if(mouth<Math.max(60,a.widthMm+a.heightMm+8,b.widthMm+b.heightMm+8))
    throw Error('Keep a permanent service opening large enough to retrieve both plugs and release the full sleeve.');
  const group='Lead '+index,base='at-'+index+'-lead-',stackKeys=[host,...layers];
  const describe=(p:typeof a)=>p.name+' '+p.widthMm+' × '+p.heightMm+' × '+p.lengthMm+' mm';
  w.hardware.push({item:'Removable extension lead',quantity:'1',
    spec:leadMm+' mm flexible length, '+diameter+' mm diameter. Plugs including boots '+describe(a)+', '+describe(b)+'. Minimum bend radius '+R+' mm.'});
  for(const [p,cy] of [[a,y],[b,y+spacing]] as const){
    const title=group+' port '+p.name;
    const withdraw=depth-p.lengthMm-4;
    if(withdraw<0||depth<=R+4+p.lengthMm/2)throw Error(title+' needs more clear depth behind the plug for straight withdrawal and turning.');
    const checks=sweepPassage(p,[
      {label:title+' finished window',widthMm:p.slotW,heightMm:p.slotH},
      {label:title+' service bend',widthMm:footprint,heightMm:2*(depth-R-4-p.lengthMm/2),bendRadiusMm:R},
      {label:title+' open channel',widthMm:footprint,heightMm:depth},
      {label:title+' retrieval',widthMm:mouth-p.heightMm,heightMm:depth},
    ]);
    checks.push({label:title+' straight withdrawal',clearanceMm:withdraw});
    const travel=stack+p.lengthMm+4+Math.PI*R/2;
    w.motion.push({kind:'leadPort',panel:host,copy,axis:[x,cy],apertureMm:[p.slotW,p.slotH],
      hardwareMm:[p.widthMm,p.heightMm],hardwareDepthMm:p.lengthMm,bendRadiusMm:R,
      minMm:0,maxMm:travel,positionsMm:[0,stack,stack+p.lengthMm+4,travel],checks,
      clearanceMm:Math.min(...checks.map(c=>c.clearanceMm))});
    const support=w.rect(base+p.name+'-support',title+' support',p.w,p.h,'Interfacing');
    const facing=w.rect(base+p.name+'-facing',title+' facing',p.w,p.h,'Lining');
    w.materials.set(support,['Cable support','Light sew-in stabilizer, cut on finished line']);
    w.materials.set(facing,['Port facing','Light stable woven, overcast without turning']);
    const keys=[...stackKeys,support,facing];
    const prep=w.onStack(title+' reinforcement','Compare unplugged plug '+describe(p)+' against its paper gauge. Remove all hardware. On '+host+' copy '+(copy+1)+', baste the stabilizer inside the marked rectangle. Overcast its edges and the facing.',keys);
    const sew=w.onStack(title+' box','Position the matching facing right sides together on the outside. Sew the '+p.slotW+' × '+p.slotH+' mm box through all registered layers and support. Pivot needle down. Check the corners.',keys);
    w.onStack(title+' slit','Cut through the sewn stack only along the center and diagonal clip guides. Stop 0.7 mm before each corner stitch. Keep the other copies clear.',keys);
    const turn=w.onStack(title+' finish','Turn the facing inside. Roll the seam, press and edgestitch 2 mm outside the box. Secure the facing edges over the support. Check the finished window with the paper plug gauge.',keys);
    w.declarations.push(g=>{
      const box=rectangle(x,cy,p.slotW,p.slotH);
      g.finish(rim(support,0,0,4),'finish',title+' support edge',prep,0);
      g.finish(rim(facing,0,0,4),'finish',title+' facing edge',prep,0);
      g.join(title+' backing',rim(support,0,0,4),line(host,copy,rectangle(x,cy,p.w,p.h)),prep,{overlay:'both',orientation:'same'});
      for(const key of [support,facing,...layers]){
        const local=key===support||key===facing;
        g.join(title+' box '+key,line(key,local?0:copy,local?rectangle(p.w/2,p.h/2,p.slotW,p.slotH):box),
          line(host,copy,box),sew,{overlay:'both',orientation:'same',toleranceMm:.05});
      }
      for(const pts of carryClips(p.w/2,p.h/2,p.slotW,p.slotH))mark(g,facing,0,'Clip after sewing',pts);
      mark(g,support,0,'Plug '+p.name+' gauge · do not cut',rectangle(p.w/2,p.h/2,p.widthMm,p.heightMm));
      g.opening(title+' clear width',[line(host,copy,[box[0],box[1]])],p.slotW,turn);
      g.dimension(title+' clear height',p.slotH,[{ref:line(host,copy,[box[1],box[2]])}]);
    });
  }
  const channel=w.rect(base+'sleeve',group+' release sleeve',width,length,'Lining');
  w.materials.set(channel,['Release sleeve','Thin non-fraying woven, cut to finished edge']);
  const keys=[channel,...stackKeys],start=y+setback(a);
  const tape=round(length-6);
  w.hardware.push({item:'Sew-on hook and loop tape',quantity:'1 pair',spec:'12 mm wide × '+tape+' mm for the full-length cable release.'});
  const prep=w.prepare(group+' release flap','Finish the sleeve without turning its edges. Sew the hook strip to the underside of the release margin along the guide, 3 mm short at each end.',[channel]);
  const mount=w.onStack(group+' channel','On the inside, stitch the fixed edge on its transfer line. Center the soft loop tape on the opposite rail. Shape the sleeve over a '+(2*r)+' mm gauge with its center '+R+' mm above the panel, fasten it and check both ends stay open. Remove the gauge.',keys);
  w.motion.push({kind:'cable',panel:channel,copy:0,axis:[anchor,0],anchorMm:anchor,overlapMm:lap,
    apertureMm:[2*r,length],minMm:0,maxMm:path,positionsMm:[0,path/2,path],clearanceMm:2,bendRadiusMm:R});
  w.declarations.push(g=>{
    g.finish(rim(channel,0,0,4),'finish',group+' sleeve edge',prep,0);
    for(const [name,u,v,pad] of [['fixed',anchor/2,x-r-anchor/2,0],['release',width-lap/2,x+r+lap/2,3]] as const){
      g.join(group+' '+name,line(channel,0,[pt(u,pad),pt(u,length-pad)]),
        line(lining,copy,[pt(v,start+pad),pt(v,start+length-pad)]),mount,{orientation:'same',overlay:'both'});
    }
    for(const u of [anchor,width-lap])mark(g,channel,0,'Shape over gauge',[pt(u,0),pt(u,length)]);
    g.dimension(group+' port spacing',spacing,[{ref:line(host,copy,[pt(x,y),pt(x,y+spacing)])}]);
  });
  w.check(group+' service test','After assembly open the main entry and release the entire sleeve. Feed each disconnected plug straight out through its own port from inside. Lay only flexible cable in the sleeve. Keep '+R+' mm bend radius and '+round(leadMm-path)+' mm total external slack. Fasten the tape without pinching.',keys);
  w.check(group+' washing removal','Unplug both ends. Open the main entry and peel the sleeve fully open. Draw each plug straight inward before turning it. Lift out the entire lead before washing. This checks mechanical fit only. Follow the device maker’s electrical and heat limits.',keys);
}
