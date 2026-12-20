import {cordDiagrams} from './guideCord';
import type { ConstructionAction, Copy } from '../stitch/timeline';
import { copyId, copyName } from '../stitch/timeline';
import { endpointMarks, type markedEnds } from './guideMarkers';
import type { Point2D } from '../types/pattern';

const xml = (s:string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const mm = (n:number) => Number(n.toFixed(4));

/** A paper keyframe uses the very copies and tool paths the player follows.
 * Show each ply separately so an inner seam cannot be obscured by the shell. */
type Layer = Copy & {paths:Map<string,string>};
export function actionDiagrams(actions: ConstructionAction[], ends?:ReturnType<typeof markedEnds>) {
  if(actions[0]?.cord)return cordDiagrams(actions[0].cord);
  const layers = new Map<string,Layer>();
  for (const action of actions) {
    const draw = !['pair','pin','layout','sample','check'].includes(action.kind);
    for (const [i,c] of action.copies.entries()) {
      const layer = layers.get(copyId(c)) ?? {...c,paths:new Map<string,string>()};
      layers.set(copyId(c),layer);
      // Several tools can act on the same ply. The Y cuts and center slit
      // are five separate paths on each layer, in that layer's local frame.
      const clips = action.kind==='clip' ? (c.piece.constructionMarks??[]).filter(m=>
        (m.copy===undefined||m.copy===c.copy) && /clip after sewing|cut only after sewing/i.test(m.label)) : [];
      const paths = clips.length ? clips.map(m=>m.points) :
        action.copies.length===1 || (action.kind==='clip' && i===0) ? action.paths : [action.paths[i]];
      function stroke(points:Point2D[]|undefined,color:string,dash=false){
        if (!points || points.length<2) return;
        const d = points.map(({x,y})=>mm(x)+','+mm(y)).join(' ');
        layer.paths.set(d,'<polyline points="'+d+'" stroke="'+color+'" fill="none"'+(dash?' stroke-dasharray="3 2"':'')+'/>');
      }
      if (draw) for (const path of paths) stroke(path,action.kind==='clip'?'#A22E26':'#82365C',action.kind==='clip');
      if (action.kind==='clip' && i===0) stroke(action.opening?.path,'#155E55');
      if (action.kind==='check' && action.copies.length===1 && action.paths[0]?.length===2)
        stroke(action.paths[0],'#82365C');
    }
  }
  const ordered=[...layers.values()];
  const drawings:string[]=[];
  for(let i=0;i<ordered.length;i+=6)drawings.push(layerPanel(ordered.slice(i,i+6),i,ordered.length,ends));
  return drawings;
}

function layerPanel(shown:Layer[],offset:number,total:number,ends?:ReturnType<typeof markedEnds>) {
  const columns=Math.min(shown.length,3);
  const rows=Math.ceil(shown.length/columns);
  const content=shown.map(({piece,copy,paths},i)=>{
    const x=(i%columns)*156,y=Math.floor(i/columns)*134;
    const scale=Math.min(138/Math.max(piece.widthMm,1),91/Math.max(piece.heightMm,1));
    const tx=x+78-piece.widthMm*scale/2,ty=y+50-piece.heightMm*scale/2;
    const tint={Main:'#F8F1E9',Contrast:'#EEE7F8',Lining:'#E3F2F3',Interfacing:'#F3ECEA'}[piece.fabricZone];
    const label=copyName({piece,copy});
    const name=label.length<=31?label:piece.name.slice(0,23)+'... #'+(copy+1);
    const flip=Boolean(piece.flipForLayout)!==Boolean(piece.mirror&&copy%2);
    const side=flip?' translate('+piece.widthMm+' 0) scale(-1 1)':'';
    return '<g transform="translate('+tx+' '+ty+') scale('+scale+')'+side+'">'+
      '<path d="'+xml(piece.pathD)+'" stroke="#53424B" stroke-width="'+1/scale+'" fill="'+tint+'"/>'+
      '<g stroke-width="'+2.3/scale+'" stroke-linejoin="round" stroke-linecap="round">'+[...paths.values()].join('')+'</g>'+endpointMarks(ends?.get(copyId({piece,copy})),scale)+'</g>'+
      '<text x="'+(x+78)+'" y="'+(y+111)+'" font-size="8.4" font-weight="bold" text-anchor="middle">'+xml(name)+'</text>'+
      '<text x="'+(x+78)+'" y="'+(y+123)+'" font-size="8.3" text-anchor="middle">'+xml((piece.materialGroup??piece.fabricZone).slice(0,28))+'</text>';
  }).join('');
  const height=134*rows;
  const summary=total>6?'<text x="6" y="'+(height+8)+'" font-size="9">Copies '+(offset+1)+'–'+(offset+shown.length)+' of '+total+'</text>':'';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(156*columns)+' '+(height+(summary?14:0))+
    '" font-family="sans-serif" fill="#342732">'+content+summary+'</svg>';
}
