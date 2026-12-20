import type {CordLesson} from '../stitch/drawcordLesson';
import type {Point2D as Point} from '../types/pattern';
const ink='#382835',teal='#186561',plum='#882F59',sand='#F5EDE4';
const xml=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const text=(x:number,y:number,label:string,size=10,bold=false,color=ink)=>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${color}"${bold?' font-weight="bold"':''}>${xml(label)}</text>`;
const path=(d:string,color:string,width:number,dash=false)=>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"${dash?' stroke-dasharray="4 2"':''}/>`;
const arrow=(x:number,y:number)=>`<path d="M${x} ${y} l-7 -4 v8 z" fill="${teal}"/>`;

// Enlarged outside view with the rim above the tape. Scale the two ends
// and outlet together, independent of the garment's orientation on paper.
function detail({stage,tailMm}:CordLesson){
  const mark=stage==='mark',sew=stage==='sew';
  const instructions=mark?['Chalk only. Do not cut the opening.','Measure 6 mm each way from centre.','Keep the two ends 12 mm apart.']:
    sew?['Sew the flanges, never the tunnel.','Turn 10 mm under at each tape end.','Cross the seams, leaving the gap free.']:
    ['Feed from one exit to the other.','Use one hole for each '+tailMm+' mm tail.','Tie the ends separately. Test release.'];
  let art=text(7,12,'OUTSIDE   /   BOUND RIM UP',9,true,teal)+text(233,12,mark?'01   MARK':sew?'02   STITCH':'03   THREAD',9,true,teal);
  art+='<rect x="7" y="24" width="209" height="60" fill="'+sand+'"/>';
  for(const [x,w] of [[7,92],[123,93]]){
    art+=`<rect x="${x}" y="24" width="${w}" height="40" fill="${mark?sand:'#D9EAE5'}"/>`;
    if(!mark)art+=path('M'+x+' 34h'+w+'M'+x+' 54h'+w,'#A6CEC3',1);
    if(sew)art+=path('M'+x+' 28h'+w+'M'+x+' 60h'+w,plum,1.7,true);
    if(mark)art+=path('M'+x+' 64h'+w,plum,1.2,true);
    if(!mark&&!sew)art+=path('M'+x+' 44h'+w,teal,2.6)+arrow(x+56,44);
  }
  art+=path('M7 24H216',ink,1.2)+path('M99 24V64 M123 24V64',plum,1.6);
  if(mark||sew){
    art+=path('M99 67V77 M123 67V77 M99 72H123',ink,.9)+text(128,76,'12 mm gap',9,true);
    if(mark)art+=path('M111 20V66',ink,.8,true)+text(12,77,'20 mm guide',9,true);
  }else{
    art+=path('M99 44Q105 44 105 53V80 M123 44Q117 44 117 53V80',teal,2.6)+
      '<rect x="96" y="59" width="30" height="11" rx="3" fill="'+ink+'"/>'+
      path('M105 60V69 M117 60V69','#E6D4B9',3)+text(131,68,'Cord lock',9,true);
    for(const x of [105,117])art+='<circle cx="'+x+'" cy="79" r="3" fill="'+teal+'"/>';
  }
  return art+instructions.map((s,i)=>text(233,32+i*17,s,i?10:11,!i)).join('');
}

export function cordDiagrams(sheet:CordLesson){
  const {stage,banks,exits}=sheet;
  const figures:string[]=[];
  for(let offset=0;offset<banks.length;offset+=4){
    let svg=detail(sheet)+text(7,102,'Follow the arrows in number order. Return to the other exit on piece 1.',10,true,teal);
    for(const [j,b] of banks.slice(offset,offset+4).entries()){
      const {piece,copy}=b.copy,x=115*j+7;
      const scale=Math.min(98/piece.widthMm,70/piece.heightMm);
      const flip=Boolean(piece.flipForLayout)!==Boolean(piece.mirror&&copy%2);
      const side=flip?' translate('+piece.widthMm+' 0) scale(-1 1)':'';
      const line=(points:Point[],color:string,width:number)=>path('M'+points.map(q=>q.x+' '+q.y).join('L'),color,width/scale);
      const [a,z]=b.rim,theta=Math.atan2(z.y-a.y,z.x-a.x)*180/Math.PI;
      svg+='<g transform="translate('+(x+50-piece.widthMm*scale/2)+' '+(145-piece.heightMm*scale/2)+') scale('+scale+')'+side+'">'+
        '<path d="'+xml(piece.pathD)+'" fill="'+sand+'" stroke="'+ink+'" stroke-width="'+.85/scale+'"/>';
      const runs=stage==='mark'?b.guides:stage==='sew'?b.runs.flatMap(r=>r.flanges):b.runs.map(r=>r.thread);
      svg+=runs.map(r=>line(r,stage==='thread'?teal:plum,stage==='sew'?1.25:1.95)).join('');
      if(!j&&!offset)svg+=exits.map(r=>line(r,plum,1.4)).join('');
      const pos=b.runs[0].thread,[u,v]=pos;
      svg+='<g transform="translate('+(.46*u.x+.54*v.x)+' '+(.46*u.y+.54*v.y)+') rotate('+theta+') scale('+(1/scale)+')">'+
        path('M-6 0H4',teal,1.8)+arrow(6,0)+'</g></g>';
      const name=piece.name.length>14?piece.name.slice(0,12)+'...':piece.name;
      svg+=text(x,193,(offset+j+1)+'   '+name,9,true)+text(x,205,'Copy '+(copy+1)+' / '+Number(b.mm.toFixed(1))+' mm',8.8);
    }
    figures.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 462 211" font-family="sans-serif">'+svg+'</svg>');
  }
  return figures;
}
