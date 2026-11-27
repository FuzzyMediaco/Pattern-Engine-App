import { sharkFit } from './shark-fit.mjs';
import { plugin as theme } from '@freesewing/plugin-theme';
import { plugin as intl } from '@freesewing/plugin-i18n';
import { i18n as annotationI18n } from '@freesewing/plugin-annotations';
import ClipperLib from 'clipper-lib';
import { BY_ID, VERSION, optionsFor, measurementLabel, humanize } from './catalog.mjs';

export const xml = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export class InputError extends Error { constructor(message,fields=[]){super(message);this.name='InputError';this.fields=fields;} }
const finite = (v,min,max) => typeof v==='number' && Number.isFinite(v) && v>=min && v<=max;
export function validate(raw) {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw new InputError('Choose a design and enter its measurements.');
  const design=BY_ID[raw.design];
  if(!design) throw new InputError('Choose one of the available construction types.',['design']);
  const measurements={}, fields=[];
  for(const key of design.measurements) {
    const v=raw.measurements?.[key];
    if(!finite(v,key==='shoulderSlope'?0:10,key==='shoulderSlope'?45:3500)) fields.push(key);
    else measurements[key]=v;
  }
  if(fields.length) throw new InputError('Enter '+fields.map(measurementLabel).join(', ')+'.',fields);
  for(const [back,whole] of [['waistBack','waist'],['seatBack','seat'],['crossSeamFront','crossSeam'],['shoulderToElbow','shoulderToWrist'],['waistToKnee','waistToFloor'],['waistToHips','waistToFloor']]) {
    if(measurements[back] && measurements[whole] && measurements[back]>=measurements[whole]) throw new InputError(`${measurementLabel(back)} must be smaller than ${measurementLabel(whole).toLowerCase()}.`,[back,whole]);
  }
  const sa=raw.sa??design.defaultSa??10;
  if(!finite(sa,3,30)) throw new InputError('Seam allowance must be between 3 and 30 mm.',['sa']);
  if(design.id==='glove'&&sa>5)throw new InputError('Use a 3–5 mm seam allowance for stretch gloves, so the finger gaps remain cuttable.',['sa']);
  const options={};
  for(const o of optionsFor(design)) {
    const v=raw.options?.[o.key]??o.value;
    if(o.unit==='select') { if(!o.choices.includes(String(v))) throw new InputError('Choose a valid '+o.label.toLowerCase()+'.',[o.key]); options[o.key]=String(v); }
    else if(o.unit==='boolean'){if(typeof v!=='boolean')throw new InputError('Set '+o.label+'.',[o.key]);options[o.key]=v;}
    else {if(!finite(v,o.min,o.max))throw new InputError(`${o.label} must be between ${o.min} and ${o.max}${o.unit==='%'?'%':''}.`,[o.key]);options[o.key]=v;}
  }
  const title=String(raw.title||design.name).trim().slice(0,100);
  if(!title)throw new InputError('Enter a project name.',['title']);
  return {design:design.id,title,measurements,options,sa,units:raw.units==='in'?'in':'cm',paper:raw.paper==='a4'?'a4':'letter',format:['tiled','a0','full'].includes(raw.format)?raw.format:'tiled',notes:String(raw.notes||'').slice(0,4000),level:Math.min(10,Math.max(1,Number(raw.level)||4)),custom:raw.custom};
}
const svgOpen=(w,h,view=`0 0 ${w} ${h}`)=>`<svg class="freesewing pe-pattern" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}mm" height="${h}mm" viewBox="${view}">`;
const svgStyle=`<style>svg.pe-pattern path,svg.pe-pattern polyline,svg.pe-pattern line,svg.pe-pattern rect,svg.pe-pattern ellipse{fill:none;stroke:#222;stroke-width:.45;stroke-linejoin:round;stroke-linecap:round}svg.pe-pattern text{font-family:Helvetica,Arial,sans-serif;fill:#222;stroke:none}svg.pe-pattern .seam{stroke-dasharray:3 2;stroke-width:.3;stroke:#666}svg.pe-pattern .grain{stroke-width:.3}svg.pe-pattern .fold{stroke-dasharray:6 2 1 2}svg.pe-pattern .label{font-size:4px}svg.pe-pattern .name{font-size:5px;font-weight:bold}</style>`;
const polyPath=pts=>'M '+pts.map(p=>p.map(x=>+x.toFixed(4)).join(' ')).join(' L ')+' Z';
const bounds=pts=>({x:Math.min(...pts.map(p=>p[0])),y:Math.min(...pts.map(p=>p[1])),right:Math.max(...pts.map(p=>p[0])),bottom:Math.max(...pts.map(p=>p[1]))});
const offset=(pts,amount)=>{
  const off=new ClipperLib.ClipperOffset(2,0.1*1000), sol=new ClipperLib.Paths();
  off.AddPath(pts.map(([x,y])=>({X:Math.round(x*1000),Y:Math.round(y*1000)})),ClipperLib.JoinType.jtRound,ClipperLib.EndType.etClosedPolygon);off.Execute(sol,amount*1000);
  if(sol.length!==1)throw new InputError('This outline crosses itself or is too narrow for the chosen seam allowance. Reduce the seam allowance or widen the piece.',['sa']);
  return sol[0].map(p=>[p.X/1000,p.Y/1000]);
};
const ellipse=(w,h,n=96)=>Array.from({length:n},(_,i)=>[w/2+w/2*Math.cos(i/n*2*Math.PI),h/2+h/2*Math.sin(i/n*2*Math.PI)]);
const rectangle=(w,h)=>[[0,0],[w,0],[w,h],[0,h]];
function piece(name,pts,{sa=10,cut='Cut 2 mirrored',fold=false,note='',marks=[],grainX,grainY,grainSize}={}) {
  let outline=offset(pts,sa);
  if(fold) outline=outline.map(([x,y])=>[Math.max(0,x),y]);
  const b=bounds(outline),pad=8,w=b.right-b.x+pad*2,h=b.bottom-b.y+pad*2;
  if(!finite(w,1,15000)||!finite(h,1,15000))throw new InputError('This piece is outside the supported drafting size.');
  const seamBounds=bounds(pts),cw=seamBounds.right-seamBounds.x,cx=seamBounds.x+cw*.15,cy=(seamBounds.y+seamBounds.bottom)/2,labelX=seamBounds.x+cw*.58;
  const grain=grainSize??Math.min(60,(seamBounds.bottom-seamBounds.y)*.36),gx=grainX??cx,gy=grainY??cy;
  let body=`<path d="${polyPath(outline)}"/><path class="seam" d="${polyPath(pts)}"/>`;
  body+=`<line class="grain" x1="${gx}" y1="${gy-grain}" x2="${gx}" y2="${gy+grain}"/><path class="grain" d="M ${gx-2} ${gy-grain+4} L ${gx} ${gy-grain} L ${gx+2} ${gy-grain+4}"/>`;
  const shortCut=cut.replace(/;.*/,''),fitFont=(text,size)=>Math.min(size,cw*.72/(text.length*.58));
  body+=`<text class="name" text-anchor="middle" style="font-size:${fitFont(name,5)}px" x="${labelX}" y="${cy-8}">${xml(name)}</text><text class="label" text-anchor="middle" style="font-size:${fitFont(shortCut,4)}px" x="${labelX}" y="${cy-2}">${xml(shortCut)}</text><text class="label" text-anchor="middle" style="font-size:${fitFont('SA '+sa+' mm',4)}px" x="${labelX}" y="${cy+4}">SA ${sa} mm</text>`;
  if(fold)body+=`<line class="fold" x1="0" y1="0" x2="0" y2="${seamBounds.bottom}"/><text class="label" x="3" y="${seamBounds.bottom*.6}" transform="rotate(-90 3 ${seamBounds.bottom*.6})">Place on fold. No allowance on fold edge.</text>`;
  for(const [x,y]of marks)body+=`<path d="M ${x-2} ${y} L ${x} ${y-2} L ${x+2} ${y}"/>`;
  const content=`<g transform="translate(${-b.x+pad} ${-b.y+pad})">${body}</g>`;
  return {name,width:w,height:h,svg:svgOpen(w,h)+svgStyle+content+'</svg>',content,style:svgStyle,cut,note,sa};
}
function freeSewingPieces(d,r) {
  const options=Object.fromEntries(optionsFor(d).map(o=>[o.key,o.unit==='%'?r.options[o.key]/100:r.options[o.key]]));
  const p=new d.D({measurements:r.measurements,options,sa:r.sa,margin:10,locale:'en',units:'metric',scale:1,metadata:{setName:r.title}}).use(theme).use(intl,(text,locale)=>{
    const key=String(text);const translated=d.i18n?.[locale]?.[key]||annotationI18n?.[locale]?.[key];
    return translated||(key.includes(':')?humanize(key):/\s/.test(key)?key:humanize(key));
  });
  if(d.id==='hi')p.use(sharkFit);
  p.draft();
  const errors=[...p.store.logs.error,...p.setStores.flatMap(s=>s.logs.error)];
  if(errors.length)throw new InputError('The drafting solver could not fit these measurements. Recheck shoulder, chest, rise and length measurements before trying again.');
  if(d.id==='jaeger'){
    // 4.10.2 leaves the inherited block's fold/back cutlist in place. The
    // finished jacket has a shaped centre-back seam and a vent, so it requires
    // mirrored back panels. Keep the published garment cutting contract here.
    const store=p.setStores[0],cut=(n,extra={})=>({cut:n,identical:false,onBias:false,onFold:false,...extra});
    store.set(['cutlist','jaeger.back','materials'],{fabric:[cut(2)],lining:[cut(2)]});
    store.unset(['cutlist','jaeger.back','cutOnFold']);
    store.set(['cutlist','jaeger.front','materials'],{fabric:[cut(2)],canvas:[cut(2,{onBias:true})]});
    store.set(['cutlist','jaeger.chestPiece','materials'],{canvas:[cut(2,{onBias:true})]});
    store.set(['cutlist','jaeger.chestPocketWelt','materials'],{fabric:[cut(1)]});
    store.set(['cutlist','jaeger.innerPocketWelt','materials'],{lining:[cut(2)]});
  }
  // Inherited block annotations may be created before the final garment updates
  // its cutlist. Refresh from the resolved cutlist, never from stale block text.
  for(const [id,part]of Object.entries(p.parts[0])){
    const {store,points}=part.shorthand(),ids=store.getMacroIds('title','title',id)?.points;
    if(!ids)continue;
    const materials=store.get(['cutlist',id,'materials'],{}),notes=[];
    for(const [material,cuts]of Object.entries(materials))for(const cut of cuts){
      notes.push(`Cut ${cut.cut}${!cut.identical&&cut.cut>1?' mirrored':''}${cut.onFold?' on the fold':''}${cut.onBias?' on the bias':''} from ${material}.`,'\n');
    }
    if(points[ids.notes]&&notes.length)points[ids.notes].attr('data-text',notes,true);
    // Keep only cutting information, piece name and number in the work area.
    delete points[ids.name];delete points[ids.date];
  }
  p.render();
  const pieces=[];
  for(const [id,layout]of Object.entries(p.svg.layout)){
    const s=p.stacks[id],pad=5,w=s.width+pad*2,h=s.height+pad*2;
    const head=p.svg.head.replace(/font-family:[^;}]+/g,'font-family:Helvetica,Arial,sans-serif')+`<style>svg.freesewing path.fabric,svg.freesewing path.lining,svg.freesewing path.interfacing,svg.freesewing path.canvas{stroke-dasharray:3 2;stroke-width:.35}svg.freesewing path.sa{stroke-dasharray:none;stroke-width:.5}</style>`;
    const content=`<g transform="translate(${-s.topLeft.x+pad} ${-s.topLeft.y+pad})">${layout.svg}</g>`;
    const materials=p.setStores[0].get(['cutlist',id,'materials'],{});
    const cutText=Object.entries(materials).flatMap(([material,cuts])=>cuts.map(c=>`Cut ${c.cut}${!c.identical&&c.cut>1?' mirrored':''}${c.onFold?' on the fold':''}${c.onBias?' on the bias':''} from ${material}`)).join('; ');
    pieces.push({name:humanize(id),width:w,height:h,content,style:head,svg:svgOpen(w,h)+head+content+'</svg>',cut:cutText||'Follow the cutting labels on the piece',note:d.id==='jaeger'&&materials.canvas?'Canvas: cut on the stitching outline, without seam allowance. For front and chest canvas, use the bias grain.':'' ,sa:r.sa});
  }
  const warnings=[...p.store.logs.warn,...p.setStores.flatMap(s=>s.logs.warn)].map(w=>typeof w==='string'?w:String(w.msg||w.message||'Drafting adjustment'));
  return {pieces,warnings};
}
function customPieces(d,r){
  const m=r.measurements,o=r.options,sa=r.sa,pieces=[],add=(name,pts,cfg={})=>pieces.push(piece(name,pts,{sa,...cfg}));
  const rect=(name,w,h,cfg={})=>add(name,rectangle(w,h),cfg);
  if(d.id==='kimono'){
    const body=(Math.max(m.chest,m.hips)+o.ease)/4,neck=Math.min(95,body*.28),len=m.garmentLength;
    const sleeve=Math.max(100,m.shoulderToWrist-(body-m.shoulderToShoulder/2)),depth=Math.max(o.sleeveDepth,(m.biceps+100)/2);
    if(len<=depth+100)throw new InputError('Garment length must exceed sleeve depth by at least 10 cm.',['garmentLength','sleeveDepth']);
    add('Back',[[0,25],[neck,0],[body,0],[body,len],[0,len]],{cut:'Cut 1 on fold',fold:true,note:'Join front to back along shoulders. Leave the upper sleeve-depth section open at each side.'});
    add('Front',[[-o.overlap/2,neck+60],[neck,0],[body,0],[body,len],[-o.overlap/2,len]],{note:'Cut a mirrored pair. The diagonal is the front neckline. The shoulder seam matches the back shoulder exactly.'});
    rect('Sleeve',sleeve,depth*2,{cut:'Cut 2',note:'Fold each sleeve along its length. Match its centre to the shoulder seam. Underarm seam finishes at the cuff.'});
    // Measure both sloping front necklines, both front edges, and the back neck seam.
    const frontNeck=Math.hypot(neck+o.overlap/2,neck+60),backNeck=Math.hypot(neck,25);
    rect('Front and neck band',2*(len-(neck+60)+frontNeck+backNeck),80,{cut:'Cut 1; may be joined with a straight seam',note:'Fold in half lengthwise. Match the band centre to the centre back neckline.'});
    rect('Tie belt',Math.max(m.chest,m.hips)*1.7,90,{cut:'Cut 1; may be joined',note:'Fold lengthwise, sew and turn. Allowance included at all edges.'});
  }else if(d.id==='glove'){
    const pw=(m.hand+o.ease)/2,pl=m.palmLength,cuff=o.cuffLength,fw=m.fingerCirc/2;
    if(fw*3.7>pw*1.5)throw new InputError('Finger circumference is too large relative to hand circumference. Recheck both.',['fingerCirc','hand']);
    // Two matching stretch-knit panels. A side thumb is integrated into the outline.
    const weights=[.88,1,.94,.75],lengths=[m.indexLength,m.middleLength,m.ringLength,m.littleLength];
    const widths=weights.map(v=>pw*v/weights.reduce((a,b)=>a+b,0)),angles=[-15,-5,7,22];let x=0;
    const tr=fw*.45,tu=[-Math.SQRT1_2,-Math.SQRT1_2],tv=[-Math.SQRT1_2,Math.SQRT1_2],tb=[0,pl*.6],tc=[tu[0]*(m.thumbLength-tr),pl*.6+tu[1]*(m.thumbLength-tr)];
    const pts=[[0,pl+cuff],[(pw-m.wrist/2)/2,pl],[0,pl*.8],[tb[0]+tv[0]*tr,tb[1]+tv[1]*tr]];
    for(let j=0;j<=12;j++){const theta=j*Math.PI/12;pts.push([tc[0]+tv[0]*tr*Math.cos(theta)+tu[0]*tr*Math.sin(theta),tc[1]+tv[1]*tr*Math.cos(theta)+tu[1]*tr*Math.sin(theta)]);}
    pts.push([tb[0]-tv[0]*tr,tb[1]-tv[1]*tr],[0,0]);
    for(let i=0;i<4;i++){
      const width=widths[i],length=lengths[i],base=i===3?pl*.16:0,angle=angles[i]*Math.PI/180;
      const u=[Math.sin(angle),-Math.cos(angle)],v=[Math.cos(angle),Math.sin(angle)],radius=width/2;
      const tip=[x+radius+u[0]*(length-radius),base+u[1]*(length-radius)];
      pts.push([x,base]);
      for(let j=0;j<=12;j++){const theta=Math.PI-j*Math.PI/12;pts.push([tip[0]+v[0]*radius*Math.cos(theta)+u[0]*radius*Math.sin(theta),tip[1]+v[1]*radius*Math.cos(theta)+u[1]*radius*Math.sin(theta)]);}
      pts.push([x+width,base]);x+=width;
    }
    pts.push([pw,pl*.7],[pw-(pw-m.wrist/2)/2,pl],[pw,pl+cuff]);
    add('Glove',pts,{cut:'Cut 4: two mirrored pairs',grainX:pw*.14,grainY:pl*.5,grainSize:pl*.3,note:'For stretch knit only. Match and sew mirrored panels around fingers and side thumb. Clip the finger valleys up to, but never through, the stitching. Cuff allowance is the same as the other edges. Add a separate cuff or bind the wrist opening.'});
  }else if(d.id==='plush'){
    const w=o.width,h=o.height;
    add('Body',ellipse(w,h),{cut:'Cut 2',note:'Match front and back. Insert ears and limbs at the marked positions. Leave a turning opening in the side.',marks:[[w*.25,h*.08],[w*.75,h*.08],[w*.08,h*.5],[w*.92,h*.5],[w*.35,h*.95],[w*.65,h*.95]]});
    const ear=ellipse(Math.min(w*.3,o.earLength*.6),o.earLength);add('Ear',ear,{cut:'Cut 4',note:'Sew pairs, turn, and leave the base unstuffed for attaching.'});
    add('Arm',ellipse(w*.22,o.limbLength),{cut:'Cut 4',note:'Sew pairs. Lightly stuff and leave the top edge open for attaching.'});
    add('Leg',ellipse(w*.27,o.limbLength),{cut:'Cut 4',note:'Sew pairs. Lightly stuff and leave the top edge open for attaching.'});
  }else if(d.id==='tote'){
    const w=o.width+o.depth,h=o.height+o.depth/2,b=o.depth/2;
    add('Bag body',[[0,0],[w,0],[w,h-b],[w-b,h-b],[w-b,h],[b,h],[b,h-b],[0,h-b]],{cut:'Cut 2 outer; cut 2 lining if lined',note:'The corner squares form the box base. Match the side seam to the bottom seam and sew each corner across.'});
    rect('Strap',100-2*sa,o.strapLength,{cut:'Cut 2',note:'The cut strip is 100 mm wide. Press long edges to centre, fold in half again, and topstitch for a 25 mm strap. Turn under the short ends by the indicated seam allowance.'});
  }else if(d.id==='pillow'){
    rect('Cushion front',o.width,o.height,{cut:'Cut 1'});
    rect('Back overlap panel',o.width,(o.height+o.overlap)/2,{cut:'Cut 2',note:'Double-turn the overlapping edge using its seam allowance. Overlap panels to match front, then sew the outer rectangle.'});
  }else if(d.id==='panel'){
    const input=r.custom;
    if(!Array.isArray(input)||!input.length||input.length>40)throw new InputError('Add between 1 and 40 custom pieces.',['custom']);
    for(const [i,c]of input.entries()){
      if(!c||!finite(c.width,10,10000)||!finite(c.height,10,10000)||!Number.isInteger(c.count)||!finite(c.count,1,50))throw new InputError(`Check dimensions and cut count for piece ${i+1}.`,['custom']);
      if(!['rectangle','ellipse','polygon'].includes(c.shape))throw new InputError(`Choose a rectangle, ellipse or polygon for piece ${i+1}.`,['custom']);
      let pts=c.shape==='ellipse'?ellipse(c.width,c.height):rectangle(c.width,c.height);
      if(c.shape==='polygon'){
        if(!Array.isArray(c.points)||c.points.length<3||c.points.length>100||c.points.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!finite(v,0,10000))))throw new InputError('Polygon coordinates must be 3 to 100 pairs of millimetre coordinates.',['custom']);
        const b=bounds(c.points),pw=b.right-b.x,ph=b.bottom-b.y;
        if(pw<1||ph<1)throw new InputError('A polygon needs non-zero width and height.',['custom']);
        pts=c.points.map(([x,y])=>[(x-b.x)*c.width/pw,(y-b.y)*c.height/ph]);
      }
      add(String(c.name||`Piece ${i+1}`).slice(0,60),pts,{cut:`Cut ${c.count}`,note:String(c.note||'').slice(0,300),fold:!!c.fold});
    }
  }
  return {pieces,warnings:[]};
}
export function assemble(pieces){
  let x=0,y=0,row=0,width=0;const gutter=18,maxWidth=Math.max(1100,...pieces.map(p=>p.width));let content='';
  for(const [i,p]of pieces.entries()){
    if(x+p.width>maxWidth && x){x=0;y+=row+gutter;row=0;}
    p.placement={x,y};content+=`<svg x="${x}" y="${y}" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">${p.style}${p.content}</svg>`;
    x+=p.width+gutter;row=Math.max(row,p.height);width=Math.max(width,x-gutter);
  }
  return {svg:svgOpen(width,y+row)+content+'</svg>',width,height:y+row};
}
export function draft(raw){
  const r=validate(raw),d=BY_ID[r.design];let result;
  try{
    if(r.design==='tracksuit'){
      const a=freeSewingPieces(BY_ID.hugo,{...r,options:Object.fromEntries(optionsFor(BY_ID.hugo).map(o=>[o.key,o.value]))});
      const b=freeSewingPieces(BY_ID.paco,{...r,options:Object.fromEntries(optionsFor(BY_ID.paco).map(o=>[o.key,o.value]))});
      a.pieces.forEach(p=>p.name='Hoodie: '+p.name);b.pieces.forEach(p=>p.name='Joggers: '+p.name);result={pieces:[...a.pieces,...b.pieces],warnings:[...a.warnings,...b.warnings]};
    }else result=d.D?freeSewingPieces(d,r):customPieces(d,r);
  }catch(e){if(e instanceof InputError)throw e;throw new InputError('The draft could not be resolved from these measurements. Recheck the measurement guide and try again.');}
  if(!result.pieces.length)throw new InputError('The design produced no pieces. Check its dimensions.');
  for(const p of result.pieces){
    if(!finite(p.width,1,15000)||!finite(p.height,1,15000)||/\b(?:NaN|Infinity)\b/.test(p.svg))throw new InputError('The draft contains an invalid dimension. Recheck the measurements.');
  }
  const layout=assemble(result.pieces);
  return {...result,...layout,request:r,title:r.title,version:VERSION,designName:d.name,fabric:d.fabric,source:d.source||'',checks:[`${result.pieces.length} pieces calculated from the saved dimensions`,'Finite geometry and positive dimensions checked',`${r.sa} mm seam allowance included`,'Vector output uses millimetres at 1:1 scale']};
}
