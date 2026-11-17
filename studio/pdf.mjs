import PDFDocument from 'pdfkit/js/pdfkit.standalone.js';
import SVGtoPDF from 'svg-to-pdfkit';
import { measurementLabel } from './catalog.mjs';

export const PT = 72/25.4;
const PAPER={letter:[215.9,279.4],a4:[210,297],a0:[841,1189]};
const clean=s=>String(s??'').replace(/[^\x20-\x7e\n]/g,' ');
export function tilePlan(result,format=result.request.format){
  if(format==='full')return result.pieces.map((p,i)=>({piece:i,row:0,col:0,rows:1,cols:1,width:p.width+20,height:p.height+28,x:0,y:0,viewWidth:p.width,viewHeight:p.height}));
  const [w,h]=PAPER[format==='a0'?'a0':result.request.paper],vw=w-20,vh=h-28,overlap=5;
  const tiles=[];
  result.pieces.forEach((p,i)=>{
    const cols=Math.max(1,Math.ceil((p.width-overlap)/(vw-overlap))),rows=Math.max(1,Math.ceil((p.height-overlap)/(vh-overlap)));
    for(let row=0;row<rows;row++)for(let col=0;col<cols;col++)tiles.push({piece:i,row,col,rows,cols,width:w,height:h,x:col*(vw-overlap),y:row*(vh-overlap),viewWidth:vw,viewHeight:vh});
  });
  if(tiles.length>1200)throw new Error('This draft exceeds 1,200 tiled sheets. Choose full-size PDF or A0 to reduce the sheet count.');
  return tiles;
}
const STEPS={
 kimono:['Cut the back on the fold, two mirrored fronts, two sleeves, the band and belt. Transfer the shoulder and sleeve opening marks.','With right sides together, sew each front to the corresponding back shoulder. Press seams open.','Fold each sleeve in half. Centre the sleeve fold on the shoulder seam and sew the sleeve to the open armhole section.','Sew each sleeve underarm and continue down the matching body side seam. Finish raw edges.','Join the front band if needed. Fold lengthwise wrong sides together. Match its centre to the back neck; sew both raw edges around the neckline and front edges.','Hem the sleeves and lower edge with the included allowance. Sew and turn the belt, press, and fit the wrap overlap.'],
 glove:['Cut four glove panels in stretch knit, as two mirrored pairs. Greatest stretch goes across the hand.','Place each pair right sides together. Sew around fingers and thumb with a narrow stretch stitch, leaving the wrist open.','Clip carefully into finger valleys without cutting stitching. Turn each finger with a blunt tool.','Try on and adjust the finger seams before finishing. Bind the cuff edge, or attach a separate knit cuff.'],
 plush:['Cut two bodies, four ears, four arms and four legs. Transfer attachment marks to the fabric wrong side.','Sew matching ears and limbs right sides together. Leave their attachment edges open, turn, and lightly stuff the limbs.','Baste ears and limbs at matching body marks, pointing inward between the body panels.','Sew body panels right sides together, leaving a turning opening in the side. Clip curves carefully.','Turn, stuff evenly and close the opening with ladder stitch. Embroider eyes and details; avoid loose parts on toys for young children.'],
 tote:['Cut two body panels and two straps. If lining, also cut two lining panels.','Press and topstitch each strap. Baste strap ends to the top edges, checking both handles are equal and untwisted.','Place body panels right sides together. Sew the side and bottom seams.','Open each boxed corner. Match side seam to bottom seam, then sew across the straight edge.','Repeat for lining, leaving a turning opening. Sew outer to lining around the top with handles between them, turn and topstitch. If unlined, bind the top edge and reinforce handle attachments.'],
 pillow:['Cut one front and two back panels. Finish one overlapping long edge of each back panel with a narrow double-turn hem.','Place front right side up. Place both back panels right side down, matching outer edges; overlap at the centre.','Sew the outside rectangle, finish the seam, clip corners, turn and press. Insert the cushion through the overlap.'],
 jaeger:['Cut and label shell, lining, facing, canvas and interfacing pieces following the labels on each piece. Transfer roll lines, darts, pocket placement and notches.','Baste a complete test jacket first. Check shoulder balance, chest, waist, sleeve pitch and button stance. Transfer adjustments before cutting the final fabric.','Construct and press darts, welt pockets and chest pocket. Apply interfacing and canvas to the appropriate fronts and collar.','Assemble front, side and back panels. Press and shape the lapels along their roll lines. Join shoulders, assemble collar and attach facings.','Join upper and under sleeves. Prepare vents, ease sleeve caps into armholes, and baste for a fitting before final stitching. Add sleeve heads and shoulder pads as needed.','Assemble the lining, join to facings, finish hems and vents, and add buttonholes and buttons. Use the linked design guide for the complete tailoring sequence.'],
 hugo:['Cut front, back, sleeves, hood sections, pocket and ribbing following the on-piece cutting labels.','Construct the kangaroo pocket, finish its openings and attach it to the front.','Join raglan sleeve seams to front and back, then sew sleeve underarm and body side seams.','Sew the hood panels, finish or line the hood, and attach it at the neckline matching notches.','Join cuff and waistband loops, fold in half, distribute the stretch evenly and attach. Press with a cloth.'],
 sven:['Cut all body, sleeve, cuff, neckband and waistband pieces as labelled.','Join shoulder seams. Set sleeves into the open armholes, matching front and back notches.','Sew sleeves and body sides in one continuous seam on each side.','Join ribbing into loops. Fold, quarter-mark, and attach cuffs, neckband and waistband with even stretch.'],
 teagan:['Cut front, back, sleeves and neckband as labelled, with greatest stretch across the body.','Join shoulder seams and stabilize them with knit stay tape if needed.','Attach sleeves to the open armholes matching notches, then sew sleeve and side seams.','Join neckband into a loop, fold in half and attach evenly around the neckline. Finish the sleeve and lower hems with a stretch-compatible stitch.'],
 paco:['Cut front and back legs, waistband, pockets and any selected cuffs as labelled. Transfer pocket marks and notches.','Construct front and back pockets before joining the legs. Interface welt areas if used.','Join front to back at the side and inside leg seams. Place one leg inside the other, right sides together, and sew the crotch seam.','Assemble the waistband with an elastic insertion opening. Attach to the waist, insert and fit elastic, join its ends, and close the opening.','Finish legs with the selected elastic cuffs or hem. Check rise, crotch balance and seated comfort in a test pair.'],
 simon:['Cut body, yoke, collar, stand, sleeves, cuffs and plackets as labelled. Apply interfacing to collar, stand, cuffs and button bands as required.','Prepare front button bands, darts and pockets. Join the yoke and shoulders and assemble the back.','Construct sleeve plackets, set in sleeves matching notches, and sew underarm and side seams.','Construct collar and stand and attach to the neckline. Attach cuffs, hem the shirt, and sew buttonholes and buttons.'],
 sandy:['Cut skirt sections and waistband as labelled. Mark the waist and panel notches.','Join skirt panels, leaving the selected closure opening. Fit the waist before attaching the interfaced waistband.','Install the closure and finish the waistband. Hang the skirt for at least 24 hours to allow the bias to settle.','Re-level the lower edge and sew a narrow hem.'],
 tamiko:['Lay out pieces with the grain direction and cutting labels shown.','Join the indicated shoulder sections and check the head and arm openings.','Sew side seams. Finish neckline, armholes and hem using a binding or a narrow turned edge.'],
 octoplushy:['Cut head sections, arm sections and fabric eyes according to the cutting labels. The arm pieces are repeated to produce eight arms.','Sew head sections together matching seam marks. Sew each arm pair right sides together, leaving attachment edges open.','Turn and stuff arms lightly. Attach fabric eyes with secure stitching.','Distribute the eight arms evenly around the lower head opening. Join, turn, stuff and ladder-stitch the opening closed.'],
 hi:['Cut body, belly, fins, tail and mouth components as labelled. Transfer all matching notches.','Assemble fins and tail right sides together, turn and lightly stuff. Prepare fabric eyes and mouth details.','Join body panels and belly, inserting fins at the marked positions. Match the mouth and tail junctions carefully.','Leave a turning opening, turn and stuff evenly, then close securely with ladder stitch.'],
 panel:['Cut the quantity specified on each piece. Transfer grain directions and any marks you added.','Custom pieces contain cutting geometry and seam allowances. Plan and verify the assembly order, matching seam lengths and closures for your own design before cutting fabric.'],
};
export async function makePDF(result,{format=result.request.format,onProgress=()=>{},signal}={}){
  const tiles=tilePlan(result,format),paper=PAPER[result.request.paper];
  const doc=new PDFDocument({autoFirstPage:false,compress:true,margin:0,info:{Title:clean(result.title),Author:'Pattern Engine',Subject:'Custom sewing pattern. Print at actual size.',Creator:`Pattern Engine ${result.version}`}});
  const chunks=[];
  const finished=new Promise((resolve,reject)=>{doc.on('data',c=>chunks.push(c));doc.on('error',reject);doc.on('end',()=>{const length=chunks.reduce((n,c)=>n+c.length,0);const out=new Uint8Array(length);let i=0;for(const c of chunks){out.set(c,i);i+=c.length;}resolve(out);});});
  let pages=0;
  function page(w=paper[0],h=paper[1]){doc.addPage({size:[w*PT,h*PT],margin:0});pages++;doc.font('Helvetica').fontSize(9).fillColor('#25202b');return [w,h];}
  const text=(s,x,y,size=10,w=paper[0]-30)=>doc.font('Helvetica').fontSize(size).fillColor('#25202b').text(clean(s),x*PT,y*PT,{width:w*PT,lineGap:3});
  const title=(s,y=18)=>{doc.font('Helvetica-Bold').fontSize(20).text(clean(s),15*PT,y*PT,{width:(paper[0]-30)*PT});};
  page();title(result.title);text(`${result.designName} | ${result.pieces.length} pattern pieces | ${tiles.length} pattern sheets`,15,35,10);
  text('PRINT AT 100% / ACTUAL SIZE',15,48,12);text('Disable Fit to page and any printer scaling. Print this page first. Measure the square and line below before printing the pattern sheets.',15,58,10);
  // A square of exactly 100 mm in PDF points, independent of rasterization or browser DPI.
  doc.save().lineWidth(.6).strokeColor('#222').rect(20*PT,87*PT,100*PT,100*PT).stroke().restore();
  text('100 mm x 100 mm',28,125,14,85);text('10 cm x 10 cm',30,137,11,80);
  doc.save().lineWidth(.6).moveTo(20*PT,201*PT).lineTo(121.6*PT,201*PT).moveTo(20*PT,198*PT).lineTo(20*PT,204*PT).moveTo(121.6*PT,198*PT).lineTo(121.6*PT,204*PT).stroke().restore();
  text('This line must measure exactly 4 inches',20,208,10);
  text(`Seam allowance: ${result.request.sa} mm included. Solid lines are cutting outlines. Dashed lines show stitching or construction lines. Fold edges are marked on each piece.`,15,226,10);
  text('Sew a test version to check fit and construction before using final fabric.',15,248,10);
  page();title('Cutting & assembly');
  let yy=36;
  const paragraph=(s,size=10)=>{
    const height=doc.heightOfString(clean(s),{width:(paper[0]-30)*PT,fontSize:size,lineGap:3})/PT+6;
    if(yy+height>paper[1]-18){page();title('Cutting & assembly');yy=36;}
    text(s,15,yy,size);yy+=height;
  };
  paragraph('Fabric: '+result.fabric);
  paragraph('All dimensions are real millimetres. Grain arrows run parallel to the fabric selvedge. Follow cut counts, mirrored-pair and fold labels on individual pieces. Lining and interfacing are separate materials where labelled.');
  paragraph(`Assembly: each piece is tiled separately. Match the piece number, row and column in the page header. Neighbouring tiles repeat 5 mm of the drawing. Trim a right or bottom margin at the inner dashed line. Match the next sheet's outside left or top border to that inner line, checking the repeated drawing, and tape. Never rescale a pattern to fit a page.`);
  result.pieces.forEach((p,i)=>paragraph(`${i+1}. ${p.name}: ${p.width.toFixed(1)} x ${p.height.toFixed(1)} mm on the pattern sheet. ${p.cut}${p.note?' '+p.note:''}`,9));
  page();title('Sheet assembly maps');yy=36;
  for(const [i,p]of result.pieces.entries()){
    const group=tiles.filter(t=>t.piece===i),first=group[0],cell=Math.min(14,(paper[0]-30)/first.cols,95/first.rows),height=first.rows*cell+20;
    if(yy+height>paper[1]-18){page();title('Sheet assembly maps');yy=36;}
    text(`${i+1}. ${p.name}`,15,yy,10);yy+=8;
    for(const t of group){
      const x=15+t.col*cell,y=yy+t.row*cell;
      doc.save().strokeColor('#777').lineWidth(.4).rect(x*PT,y*PT,cell*PT,cell*PT).stroke().restore();
      if(cell>=7)text(`${t.row+1},${t.col+1}`,x+1,y+cell*.3,7,cell-2);
    }
    yy+=height-8;
  }
  paragraph('Map cells show row,column for each piece. These maps are assembly diagrams, not cutting templates.',9);
  page();title('Sewing sequence');yy=36;
  let steps=STEPS[result.request.design]||[];
  if(result.request.design==='tracksuit')steps=[...STEPS.hugo.map(s=>'Hoodie: '+s),...STEPS.paco.map(s=>'Joggers: '+s)];
  steps.forEach((s,i)=>paragraph(`${i+1}. ${s}`));
  if(result.source)paragraph('Detailed design and construction reference: '+result.source,9);
  if(result.request.notes)paragraph('Your notes: '+result.request.notes);
  paragraph('Construction notes are a guide. Draft checks cannot establish sewn fit, fabric behaviour or workmanship. Make and adjust a test garment.');
  if(result.request.design==='jaeger')paragraph('Tailoring requires pad stitching, fitting and shaping skills. Follow the detailed Jaeger guide for collar roll, canvas, sleeve support and lining construction.');
  page();title('Measurement record');yy=36;
  for(const [key,value]of Object.entries(result.request.measurements))paragraph(`${measurementLabel(key)}: ${value.toFixed(1)} ${key==='shoulderSlope'?'degrees':'mm'}`,10);
  for(const [key,value]of Object.entries(result.request.options))paragraph(`${key}: ${value}`,9);
  paragraph(`Engine ${result.version}. ${result.checks.join('. ')}.`);
  if(result.warnings.length)paragraph('Drafting notes: '+[...new Set(result.warnings)].join('; '),9);
  if(result.source)paragraph('Drafting geometry by FreeSewing contributors (MIT). '+result.source,9);
  for(let i=0;i<tiles.length;i++){
    if(signal?.aborted)throw new DOMException('Export cancelled','AbortError');
    const tile=tiles[i],p=result.pieces[tile.piece];
    page(tile.width,tile.height);
    text(`${tile.piece+1}. ${p.name}`,10,4,9,tile.width-20);
    text(`Row ${tile.row+1}/${tile.rows}  Column ${tile.col+1}/${tile.cols}    Sheet ${i+1}/${tiles.length}    Actual size`,10,tile.height-8,8,tile.width-20);
    doc.save().rect(10*PT,14*PT,tile.viewWidth*PT,tile.viewHeight*PT).clip();
    // svg-to-pdfkit only supports simple CSS selectors. Scope is retained in the
    // browser SVG; remove its ancestor selector for this isolated PDF rendering.
    const pdfSvg=p.svg.replace(/svg\.(?:freesewing|pe-pattern)\s+/g,'').replace(/\/\*[\s\S]*?\*\//g,'');
    SVGtoPDF(doc,pdfSvg,(10-tile.x)*PT,(14-tile.y)*PT,{width:p.width*PT,height:p.height*PT,assumePt:true,preserveAspectRatio:'xMinYMin meet',warningCallback:()=>{},fontCallback:(_f,bold,italic)=>bold?(italic?'Helvetica-BoldOblique':'Helvetica-Bold'):(italic?'Helvetica-Oblique':'Helvetica')});
    doc.restore();
    doc.save().strokeColor('#888').lineWidth(.25).dash(2,{space:2}).rect(10*PT,14*PT,tile.viewWidth*PT,tile.viewHeight*PT).stroke().undash().restore();
    if(tile.col<tile.cols-1)doc.save().strokeColor('#888').lineWidth(.25).dash(2,{space:2}).moveTo((10+tile.viewWidth-5)*PT,14*PT).lineTo((10+tile.viewWidth-5)*PT,(14+tile.viewHeight)*PT).stroke().undash().restore();
    if(tile.row<tile.rows-1)doc.save().strokeColor('#888').lineWidth(.25).dash(2,{space:2}).moveTo(10*PT,(14+tile.viewHeight-5)*PT).lineTo((10+tile.viewWidth)*PT,(14+tile.viewHeight-5)*PT).stroke().undash().restore();
    // A matching cross at all four paper-window corners is repeated on adjacent sheets.
    for(const x of [10,10+tile.viewWidth])for(const y of [14,14+tile.viewHeight])doc.save().lineWidth(.45).moveTo((x-2)*PT,y*PT).lineTo((x+2)*PT,y*PT).moveTo(x*PT,(y-2)*PT).lineTo(x*PT,(y+2)*PT).stroke().restore();
    onProgress({stage:'Rendering PDF sheets',completed:i+1,total:tiles.length});
    // Let the browser paint progress and accept Cancel during large exports.
    if(i%2===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  doc.end();const bytes=await finished;
  return {bytes,pages,sheets:tiles.length,filename:result.title.replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,65)+'-'+format+'.pdf'};
}
