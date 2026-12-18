import {jsPDF} from 'jspdf';
import type {Point2D as Point, UniversalPatternBundle as Pattern} from '../types/pattern';
import {seamWalk} from '../local/sewingGuide';
import {requireExportable} from '../utils/exportReadiness';
import {carryLayout,carryClips} from './carryLayout';
import {windowPractice, type WindowInput} from './jacketWindow';
import {waistPlan} from './trouserWaist';
import type {TrouserPlan} from './plan';
import {issueCode} from './issue';

type Exercise = {
  title:string; subtitle:string;
  width:number; height:number;
  draw:(pdf:jsPDF, left:number, top:number)=>void;
  actions:[string,string,string,string];
  check:string;
};
const ink='#2E222D', wine='#85365B', teal='#155E55';
const mm=(n:number)=>Number(n.toFixed(3))+' mm';
const size=(x:number,y:number)=>Number(x.toFixed(3))+' × '+mm(y);
const box=(pdf:jsPDF,x:number,y:number,w:number,h:number)=>{
  pdf.setDrawColor(ink).setLineWidth(.25).setLineDashPattern([],0).rect(x,y,w,h);
};
function stroke(pdf:jsPDF,x:number,y:number,line:Point[],style:'clip'|'guide'|'stitch'='stitch'){
  pdf.setDrawColor(style==='clip'?wine:style==='guide'?teal:ink);
  pdf.setLineWidth(style==='guide'?.22:.35);
  pdf.setLineDashPattern(style==='clip'?[.85,.75]:style==='guide'?[3,1.5]:[],0);
  pdf.lines(line.slice(1).map((p,i)=>[p.x-line[i].x,p.y-line[i].y]),x+line[0].x,y+line[0].y);
  pdf.setLineDashPattern([],0);
}
function caption(pdf:jsPDF,s:string,x:number,y:number,maxWidth=165){
  pdf.setFont('helvetica','bold').setFontSize(8).setTextColor(teal);
  if(pdf.getTextWidth(s)>maxWidth)pdf.setFontSize(8*maxWidth/pdf.getTextWidth(s));
  pdf.text(s,x,y,{align:'center'});
}

function pocket(input:WindowInput):Exercise {
  const t=windowPractice(input);
  const w=t.sheetWidthMm,h=t.sheetHeightMm;
  return {
    title:'Turn a zipper window',
    subtitle:'Practice lining + pocketing + support     /     Stitch box '+size(input.widthMm,input.heightMm),
    width:w, height:h,
    draw(pdf,x,y){
      box(pdf,x,y,w,h);
      pdf.setDrawColor(teal).setLineDashPattern([3,1.5],0)
        .rect(x+(w-t.supportWidthMm)/2,y+(h-t.supportHeightMm)/2,t.supportWidthMm,t.supportHeightMm)
        .setLineDashPattern([],0);
      stroke(pdf,x,y,t.box);
      t.cuts.forEach(path=>stroke(pdf,x,y,path,'clip'));
      for(const stop of t.stops) {
        const px=x+stop.x,py=y+stop.y;
        pdf.setDrawColor(ink).setLineWidth(.32).line(px,py-input.heightMm/2,px,py+input.heightMm/2);
      }
    },
    actions:[
      'Cut the outer rectangle twice, once in lining and once in pocketing. Baste '+size(t.supportWidthMm,t.supportHeightMm)+' of support behind the lining on the long dashes.',
      'Place right sides together. Sew all four solid sides of the inner box. Leave the two short zipper-stop marks outside it unsewn. Inspect both faces before clipping.',
      'Snip the short dashes from the center toward each Y, stopping short of the corner stitches. Turn the pocketing through to the back, smooth the corners and press with a cloth.',
      'Baste a '+mm(input.zipMm)+' coil zipper behind the window. Align both stops, try the slider and topstitch with a zipper foot. Handwheel near the coil. Keep the needle clear of stops.',
    ],
    check:'The slider clears the lining. Both ends lie flat and no corner thread has been cut.',
  };
}

function adjuster(t:TrouserPlan,sa:number):Exercise {
  const w=waistPlan(t);
  const usable=Math.min(3,w.settings.length);
  if(t.adjuster==='tabs'){
    const width=40+(usable-1)*w.pitch;
    return {
      title:'Fit a button through the tab',
      subtitle:'Outside tab     /     '+mm(w.pitch)+' center spacing     /     '+mm(w.tabWidth)+' finished width',
      width,height:w.tabWidth,draw(pdf,x,y) {
        box(pdf,x,y,width,w.tabWidth);
        for(let i=0;i<usable;i++){
          const cx=x+20+i*w.pitch,cy=y+w.tabWidth/2;
          pdf.setDrawColor(wine).setLineWidth(.4).line(cx,cy-7.5,cx,cy+7.5);
          pdf.line(cx-2,cy,cx+2,cy);
        }
      },
      actions:[
        'Prepare a double layer of waistband fabric with the same support as the tab. Transfer the finished outline and vertical marks. Leave scrap cloth beyond the outline.',
        'Use the buttonhole foot and a 12 mm button. Sew a complete 15 mm test buttonhole around each vertical line. Make sure both end bars are intact.',
        'Protect both ends with pins before opening the slits. Test the spare button in each setting. Stop if the woven edge frays or the fabric pulls out of shape.',
        'Move both sides one setting together. The nominal circumference changes by '+mm(2*w.pitch)+'. Try the rear pleat open and closed before sewing the actual tabs.',
      ],
      check:'The button goes through without force and stays secure when the folded tab is pulled.',
    };
  }
  const width=160, height=2*(w.depth+sa), center=width/2;
  return {
    title:'Thread the adjustable band',
    subtitle:'Practice side seam     /     '+mm(w.elasticWidth)+' buttonhole elastic     /     '+mm(w.slotEnd-w.slotStart)+' exit',
    width,height,
    draw(pdf,x,y){
      box(pdf,x,y,width,height);
      const cy=y+height/2, cx=x+center;
      stroke(pdf,x,cy,[{x:0,y:0},{x:width,y:0}],'guide');
      const a=cy+w.slotStart, b=cy+w.slotEnd;
      pdf.setDrawColor(ink).setLineWidth(.4).line(cx,y,cx,a).line(cx,b,cx,y+height);
      for(const yy of [a,b])pdf.line(cx-2,yy,cx+2,yy);
      pdf.setDrawColor(teal).setLineWidth(.22).setLineDashPattern([3,1.5],0);
      for(const sign of [-1,1])pdf.line(cx+sign*sa,y,cx+sign*sa,y+height);
      pdf.setLineDashPattern([],0).circle(cx+w.button,cy+w.depth/2,6);
      caption(pdf,'BACK',x+width*.25,y+14);
      caption(pdf,'FRONT',x+width*.75,y+14);
      caption(pdf,'FOLD',x+18,cy-3);
      caption(pdf,'BUTTON',cx+w.button,cy+w.depth/2+11);
    },
    actions:[
      'Cut two waistband scraps each '+size(center+sa,height)+'. Trace separate halves of this map. Add '+mm(sa)+' beyond the center seam for each side. Dashed verticals show the pressed allowances.',
      'Place right sides together. Stitch only the solid portions of the center seam. Backstitch the gap ends, press open and finish around the exit. Put the button on the inner front layer only.',
      'Fold on the dashed horizontal and baste the lower edge, leaving the back end free. Feed the elastic through the rear channel and out the slot. Keep the tape flat.',
      'Check the slot spacing on real tape against '+mm(w.pitch)+'. Button through adjacent holes. One step on both sides changes nominal length by '+mm(2*w.pitch)+'. Release both for dressing.',
    ],
    check:'The tape slides, returns without twisting and stays secure under the keeper. Check comfort on a test band.',
  };
}

type Lead=NonNullable<ReturnType<typeof carryLayout>['route']>;
function passThrough(t:Lead):Exercise {
  const {patchW:w,patchH:h,slotW:a,slotH:b}=t;
  return {
    title:'Pass the plug through',
    subtitle:'Removable lead     /     Sewn exit '+size(a,b)+'     /     Facing '+size(w,h),
    width:w, height:h,
    draw(pdf,x,y) {
      box(pdf,x,y,w,h);
      const cx=w/2,cy=h/2;
      box(pdf,x+cx-a/2,y+cy-b/2,a,b);
      carryClips(cx,cy,a,b).forEach(path=>stroke(pdf,x,y,path,'clip'));
    },
    actions:[
      'Use unplugged hardware. Transfer the outer rectangle to scraps of the actual panel fabric, reinforcement and facing. Put reinforcement on the wrong side of the panel.',
      'With facing and panel right sides together, sew all four sides of the inner box. Inspect the back for skipped stitches. Keep the cable and battery away from the needle.',
      'Cut only the short dashed paths. Stop just before the stitches. Turn the facing through to the back. Roll the seam to the reverse and press. Repeat the test on the lining.',
      'Slide the largest connector through the finished route in both directions. Leave at least '+mm(t.bendMm)+' bend radius. Remove all electronics before washing.',
    ],
    check:'The connector passes without pulling stitches. Verify both openings with the actual lead and bag loaded.',
  };
}

type Bay=NonNullable<ReturnType<typeof carryLayout>['bays']>;
function wipeWindow(t:Bay):Exercise {
  const {wipeSlotW:w,wipeSlotH:h}=t;
  return {
    title:'Turn the wipe opening',
    subtitle:'Refill pocket     /     Clear opening '+size(w,h)+'     /     Facing stitch frame '+size(w+24,h+22),
    width:w+24,height:h+22,
    draw(pdf,x,y){
      box(pdf,x,y,w+24,h+22);
      box(pdf,x+12,y+11,w,h);
      carryClips((w+24)/2,(h+22)/2,w,h).forEach(path=>stroke(pdf,x,y,path,'clip'));
    },
    actions:[
      'Cut two scraps larger than the outer frame. Trace the frame on your facing and transfer the inner rectangle to both scraps. Finish the facing edges.',
      'Lay the facing on the pocket, right sides together. Match the rectangles. Sew the solid inner box, shortening stitches at the corners. Inspect both faces.',
      'Make the center slit on the short dashes. Snip toward each corner without cutting a stitch. Pull the facing through to the reverse, roll the edges and press.',
      'Topstitch the opening. Try dispensing a wipe from the real pack. Keep the refill edge free when you transfer this window to the pocket.',
    ],
    check:'The pack stays behind the window, a wipe pulls freely and none of the corners pucker.',
  };
}

function binding(t:Bay,sa:number):Exercise {
  const span=75, tape=t.rimWidth+2*sa;
  return {
    title:'Bind a loaded rim',
    subtitle:'Bottle sleeve     /     '+mm(t.bore)+' clear diameter     /     '+mm(t.outer)+' outside the insulation',
    width:165,height:Math.max(48,tape),
    draw(pdf,x,y){
      box(pdf,x,y,span,48);
      box(pdf,x+90,y,span,tape);
      for (const at of [sa,tape-sa])
        stroke(pdf,x+90,y,[{x:0,y:at},{x:span,y:at}],'guide');
      caption(pdf,'LAYER STACK',x+span/2,y+21);
      caption(pdf,'RIM STRIP',x+90+span/2,y+tape/2+1);
    },
    actions:[
      'Cut a 75 × 48 mm scrap in the shell and lining'+(t.foam?' and a piece of '+mm(t.foam)+' insulation':'')+'. Use two matching clips to keep the layers even.',
      'Cut a '+size(span,tape)+' strip of the planned binding. Test the stack on your machine. Handwheel over the thickest point before sewing at low speed.',
      'Sew the inner edge to the lining first. Roll over the stack, turn the free allowance under at the second dash and stretch gently around the shell. Edgestitch through both faces.',
      'Bend the sample around the widest part of the actual bottle. Check clearance and whether the tape can follow the curve. Try the complete sleeve before closing the bag.',
    ],
    check:'The binding catches both faces. The edge curves without skipped stitches or hard folds. Check access with the cap on.',
  };
}

// Trace the first part of the *actual* pair, with the second edge already
// oriented for sewing. Rotate and translate, never stretch to fit a page.
function trace(points:Point[],span:number) {
  const out=[points[0]];
  let left=span;
  for(let i=1;i<points.length && left>0;i++){
    const a=points[i-1],b=points[i],len=Math.hypot(b.x-a.x,b.y-a.y);
    if(!len)continue;
    const u=Math.min(1,left/len);
    out.push({x:a.x+u*(b.x-a.x),y:a.y+u*(b.y-a.y)});
    left-=len;
  }
  if (left>.02 || out.length<2) return;
  const origin=out[0],end=out.at(-1)!;
  const angle=Math.atan2(end.y-origin.y,end.x-origin.x),c=Math.cos(angle),s=Math.sin(angle);
  const path=out.map(({x,y})=>({x:(x-origin.x)*c+(y-origin.y)*s,y:(y-origin.y)*c-(x-origin.x)*s}));
  const xs=path.map(p=>p.x),ys=path.map(p=>p.y);
  const lo=Math.min(...xs),top=Math.min(...ys),h=Math.max(...ys)-top;
  if(h>26)return;
  return path.map(p=>({x:p.x-lo,y:p.y-top-h/2}));
}

function seamSample(pattern:Pattern):Exercise|undefined {
  const graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  for(const join of graph?.joins??[]) {
    if(join.overlay || (join.mechanics && join.mechanics!=='match'))continue;
    const walk=seamWalk(pattern,join);
    if(!walk)continue;
    const {a,b}=walk;
    const length=Math.min(100, Math.floor(Math.min(a.length,b.length)));
    if (length<30) continue;
    const left=trace(a.path,length), right=trace(join.orientation==='opposite'?[...b.path].reverse():b.path,length);
    if(!left || !right)continue;
    const label=(q:typeof a)=>q.piece.name+' #'+q.copy;
    return {
      title:'Match two stitch lines',subtitle:'Actual seam    /    '+join.id+'    /    First '+mm(length)+' of each mating edge',
      width:134,height:98,
      draw(pdf,x,y){
        [left,right].forEach((path,i)=>{
          const dy=y+30+48*i;
          caption(pdf,label(i?b:a),x+67,dy-19,130);
          stroke(pdf,x+17,dy,path);
          const p=path[0],q=path.at(-1)!;
          pdf.setDrawColor(teal).setLineWidth(.3).circle(x+17+p.x,dy+p.y,1.75);
          pdf.rect(x+17+q.x-1.5,dy+q.y-1.5,3,3);
        });
      },
      actions:[
        'Use scraps of the two named pieces in the planned grain direction. Transfer the solid stitch lines at full size, leaving extra fabric on all sides.',
        'Match circles together, then squares. Join the faces as shown in the sewing guide. Pin the curves between those points. These are practice landmarks only.',
        'Baste along the line, remove the pins, then sew slowly. Stop before a tuck forms. Lift the foot with the needle down and smooth the lower layer.',
        'Check the reverse for missed areas. Open the sample, smooth the join and test a press on the scrap. Follow the project guide for the complete seam and its allowance.',
      ],
      check:'Both ends line up and the seam lies smooth. These two traces show stitch paths only. Keep scissors off them.',
    };
  }
}

function machineSample(pattern:Pattern):Exercise {
  return {
    title:'Test your fabric layers',subtitle:'Machine setup    /    '+mm(pattern.seamAllowanceMm)+' standard allowance',
    width:120,height:52,
    draw(pdf,x,y){
      box(pdf,x,y,120,52);
      stroke(pdf,x,y,[{x:0,y:pattern.seamAllowanceMm},{x:120,y:pattern.seamAllowanceMm}],'guide');
    },
    actions:[
      'Cut two practice rectangles from the main fabric using the outer line. Match the grain and mark the dashed line on one wrong side.',
      'Set the needle and thread for this fabric. Stack right sides together. Handwheel slowly through the first few stitches to check clearance.',
      'Stitch along the marked line. Inspect both sides for loops or puckers and adjust the machine on scraps before working on the real pieces.',
      'Try the pressing temperature on a hidden corner. Use the individual pattern markings for any seam that differs from this practice strip.',
    ],
    check:'Both stitch faces sit flat. Check the seam against a ruler before using the same machine guide.',
  };
}

function exercises(pattern:Pattern) {
  const spec=pattern.draftSpec,plan=spec?.stitch;
  const cards:Exercise[]=[];
  if(plan?.window)cards.push(pocket(plan.window));
  if(plan?.trousers && plan.trousers.adjuster!=='none')cards.push(adjuster(plan.trousers,pattern.seamAllowanceMm));
  if(spec && (plan?.route || plan?.bays)){
    const {route,bays}=carryLayout(spec);
    if(route)cards.push(passThrough(route));
    if(bays?.bottle)cards.push(binding(bays,pattern.seamAllowanceMm));
    if(bays?.wipes)cards.push(wipeWindow(bays));
  }
  if(!cards.length)cards.push(seamSample(pattern)??machineSample(pattern));
  return cards;
}

type HomePaper='letter'|'a4';

/** 1 unit = 1 mm. Long templates continue horizontally on registered sheets.
 * No scale-to-fit, rasterized screenshots, transcript or source photographs. */
export function buildPracticePdf(pattern: Pattern,format:HomePaper='letter') {
  requireExportable(pattern);
  const pdf=new jsPDF({unit:'mm',format,compress:true,precision:5});
  const issue=issueCode(pattern);
  pdf.setProperties({title:pattern.title+' - Practice '+issue,creator:'Pattern Engine'});
  const {pageSize}=pdf.internal;
  const width=pageSize.getWidth(),height=pageSize.getHeight();
  const span=width-24,overlap=10;
  let pages=0;
  const line=(x:number,y:number,w:number)=>pdf.setLineWidth(.22).setDrawColor('#C8B6C1').line(x,y,x+w,y);
  const cards=exercises(pattern);
  for(const [index,card] of cards.entries()){
    if(!(card.height>0 && card.height<=120 && card.width>0 && card.width<=420))
      throw Error('This practice template needs a different sheet format. Check the material stack and allowance.');
    const n=Math.max(1,Math.ceil((card.width-overlap)/(span-overlap)));
    const slice=(card.width+(n-1)*overlap)/n;
    for(let i=0;i<n;i++){
      if (pages++)pdf.addPage();
      const left=(width-slice)/2,top=102-card.height/2;
      const printed=(n>1?'   /   Part '+(i+1)+' of '+n:'');
      pdf.setFont('helvetica','normal').setFontSize(8).setTextColor(ink);
      pdf.text(pdf.splitTextToSize(pattern.title,width-30)[0],15,10);
      pdf.setFont('helvetica','bold').setFontSize(9).setTextColor(wine);
      pdf.text('PATTERN ENGINE    /    PRACTICE '+(index+1)+' OF '+cards.length+printed,15,16);
      pdf.text('Issue '+issue,width-15,16,{align:'right'});
      pdf.setTextColor(ink).setFont('times','normal').setFontSize(22).text(card.title,15,28);
      pdf.setFont('helvetica','normal').setFontSize(10);
      pdf.text(pdf.splitTextToSize(card.subtitle,width-30).slice(0,2),15,35);
      if(n>1){
        pdf.setTextColor(wine).setFontSize(9).text('Join left to right. Overlap by 10 mm and line up both crosses before tracing.',15,43);
      }
      line(15,47,width-30);
      pdf.saveGraphicsState();
      pdf.rect(left-.25,top-.25,slice+.5,card.height+.5,null);
      pdf.clip();
      pdf.discardPath();
      card.draw(pdf,left-i*(slice-overlap),top);
      pdf.restoreGraphicsState();
      if(n>1){
        for(const x of [i?left+overlap/2:0,i+1<n?left+slice-overlap/2:0].filter(Boolean))
          for(const y of [top-5,top+card.height+5]){
            pdf.setDrawColor(ink).setLineWidth(.25).line(x-2,y,x+2,y).line(x,y-2,x,y+2);
          }
      }
      const y0= Math.max(142,top+card.height+(n>1?10:5));
      line(15,y0,width-30);
      let y=y0+8;
      const stop=height-50;
      const paragraphs=card.actions.map(action=>pdf.setFont('helvetica','normal').setFontSize(10).splitTextToSize(action,width-43));
      const rows=paragraphs.reduce((a,b)=>a+b.length,0);
      const leading=Math.min(4.4,(stop-y-9)/rows);
      if(leading<3.6)throw Error('The practice notes need more space before they can print.');
      paragraphs.forEach((lines,i)=>{
        pdf.setFont('helvetica','bold').setFontSize(10).setTextColor(wine).text('0'+(i+1),15,y);
        pdf.setFont('helvetica','normal').setFontSize(10).setTextColor(ink);
        for(const text of lines){pdf.text(text,27,y);y+=leading;}
        y+=3;
      });
      line(15,stop+2,width-30);
      pdf.setFont('helvetica','bold').setFontSize(9).setTextColor(teal).text('CHECK BEFORE MOVING ON',15,stop+10);
      pdf.setFont('helvetica','normal').setFontSize(10).setTextColor(ink);
      pdf.text(pdf.splitTextToSize(card.check,width-64),15,stop+16);
      // A long rule makes small driver scaling errors easier to spot.
      const ruler=stop+32;
      pdf.setDrawColor(ink).setTextColor(ink).setLineWidth(.2).line(15,ruler,115,ruler);
      for(let n=0;n<=100;n+=5){
        const x=15+n;
        pdf.line(x,ruler,x,ruler-(n%10===0?3:1.5));
        if(n%20===0)pdf.setFontSize(7).text(n===100?'100 mm':String(n),x,ruler-4.5,{align:'center'});
      }
      const scaleX=width-48, scaleY=stop+8;
      box(pdf,scaleX,scaleY,25.4,25.4);
      caption(pdf,'1 inch',scaleX+12.7,scaleY+11);
      caption(pdf,'25.4 mm',scaleX+12.7,scaleY+16);
      pdf.setFont('helvetica','normal').setFontSize(8).setTextColor(ink);
      pdf.text('Print at 100% on '+(format==='letter'?'US Letter':'A4')+'. Measure the square in both directions before tracing.',15,height-16);
    }
  }
  return pdf;
}

export async function printPractice(pattern: Pattern,format:HomePaper='letter'):Promise<void> {
  buildPracticePdf(pattern,format).save('pattern-engine-'+issueCode(pattern)+'-practice-'+format+'.pdf');
}
