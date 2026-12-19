import type {PatternPiece} from '../../types/pattern';
import {GraphBuilder,line,rim,traceRef} from '../graphBuilder';
import type {Design} from './design';
import {bomberIds as ids} from './bomber';
import {pt,sampleGeometry} from './geometry';

type Pocket=NonNullable<NonNullable<Design['bomber']>['pocket']>;
const prepare='Sew the pocket backings';
const turn='Turn and close the patch pockets';
const attach='Apply the front pockets';
export const backingCloth={
  poplin:'Lightweight cotton poplin pocketing',cotton:'Lightweight cotton pocketing',
  linen:'Lightweight linen pocketing',silk:'Silk pocket lining',woven:'Lightweight woven pocketing',
};
export function turnedPatchSteps(pocket:Pocket){
  const {backing,slant}=pocket;
  if(!backing)return [];
  const pair=[ids.pocket,ids.pocketBacking];
  const mouth=slant?'diagonal':'top';
  return [
    {title:prepare,pieces:pair,text:'Match each patch to its mirrored partner in '+backingCloth[backing.fabric].toLowerCase()+
      '. Place right sides together. Sew around the perimeter including the '+mouth+' edge. Stop and backstitch at both marks to leave the central '+
      backing.gapMm+' mm turning gap in the bottom. Keep the jacket front free.'},
    {title:turn,pieces:pair,text:'Grade the allowances and trim the corners clear of the stitches. Turn each pocket through its bottom gap. Ease the corners out. Roll the seam slightly toward the backing and press. Fold the gap allowances in and slipstitch the gap closed. Topstitch 3 mm inside the '+mouth+' edge through the pocket layers only.'},
    {title:attach,pieces:[...pair,ids.front],text:'Place each patch backing down on the matching flat front. Align the transfer lines. Start at one end of the '+mouth+' opening. Edgestitch '+(slant?'the short upper edge, inside, bottom and outside':'both sides and bottom')+' through both pocket layers and the shell. Keep the '+mouth+' edge free of the jacket. Reinforce both opening ends and check hand access before assembling the fronts.'},
  ];
}

function edge(piece:PatternPiece,id:string,copy:number){
  const run=sampleGeometry(piece.geometry!).ranges.get(id);
  if(!run)throw Error('Missing pocket edge '+id);
  return rim(piece.pieceKey,copy,run.start,run.end);
}

/** Sew a turned patch before overlaying it on the host. The closed perimeter
 * and the applied topstitching are separate operations on the same edges. */
export function declareTurnedPatch(g:GraphBuilder,pocket:Pocket,hand?:number){
  const {backing,left,top,slant}=pocket;
  const cloth=g.p(ids.pocket),lining=g.p(ids.pocketBacking),front=g.p(ids.front);
  if(!backing||cloth.cutQty!==2||lining.cutQty!==2||!cloth.mirror||!lining.mirror)
    throw Error('Each front needs its own matching pocket and backing.');
  if(cloth.verticesMm.length!==lining.verticesMm.length||cloth.verticesMm.some((v,i)=>
    Math.hypot(v.x-lining.verticesMm[i].x,v.y-lining.verticesMm[i].y)>.01))
    throw Error('Match the backing shape to the whole patch before turning.');
  for(const copy of [0,1]){
    const label='Pocket '+(copy+1)+' ';
    const patches=(id:string)=>[edge(cloth,id,copy),edge(lining,id,copy)] as const;
    for(const id of ['mouth',...(slant?['upper']:[]),'inside','outside']){
      const [a,b]=patches(id);
      g.join(label+'backing '+id,a,b,prepare,{orientation:'same'});
    }
    const bottom=patches('bottom');
    const margin=(1-backing.gapMm/g.length(bottom[0]))/2;
    if(margin<.08)throw Error('Leave room to anchor both ends of the turning gap.');
    const span=(i:number,from:number,to:number)=>{
      const r=bottom[i];
      return rim(r.piece,copy,g.index(r,from),g.index(r,to));
    };
    g.join(label+'backing bottom start',span(0,0,margin),span(1,0,margin),prepare,{orientation:'same'});
    g.join(label+'backing bottom end',span(0,1-margin,1),span(1,1-margin,1),prepare,{orientation:'same'});
    const gap=span(0,margin,1-margin),mate=span(1,margin,1-margin);
    g.opening(label+'turning gap',[gap],backing.gapMm,turn);
    g.join(label+'turning gap',gap,mate,turn,{orientation:'same',registerEnds:true,
      insertion:'After turning, slipstitch the pressed edges closed.'});
    const mouth=edge(cloth,'mouth',copy);
    const [first,last]=traceRef(mouth,cloth);
    const dx=(last.x-first.x)/g.length(mouth),dy=(last.y-first.y)/g.length(mouth);
    const lip=[pt(first.x+3*(dx-dy),first.y+3*(dx+dy)),pt(last.x-3*(dx+dy),last.y+3*(dx-dy))];
    g.join(label+'mouth topstitch',line(cloth.pieceKey,copy,lip),line(lining.pieceKey,copy,lip),turn,
      {orientation:'same',overlay:'both',insertion:'Stitch the opening 3 mm from the edge before placing it on the jacket.'});
    g.opening('Open pocket mouth '+(copy+1),[mouth],Math.max(94,(hand??164)/2+12),attach);
    for(const id of [...(slant?['upper']:[]),'inside','bottom','outside']){
      const ref=edge(cloth,id,copy);
      const placement=traceRef(ref,cloth).map(p=>pt(left+p.x,top+p.y));
      g.join(label+id,ref,line(front.pieceKey,copy,placement),attach,{
        orientation:'same',overlay:'both',registerEnds:true,
        insertion:'Edgestitch both pocket layers to the matching front. Keep the hand opening free.',
      });
    }
  }
}
