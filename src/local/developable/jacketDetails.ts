import type {PatternPiece} from '../../types/pattern';
import {GraphBuilder,line,rim,traceRef} from '../graphBuilder';
import {bomberIds as ids} from './bomber';
import type {Design} from './design';
import {distance,pt,sampleGeometry,type Point} from './geometry';

type Bomber=NonNullable<Design['bomber']>;
const zipFinish='Topstitch the zipper edges';
const stay='Staystitch the shell neckline';
const pleat='Form the back lining pleat';
const reinforce='Reinforce the pocket openings';
const stayOffset=(allowance:number)=>allowance>=2?1:0;

export function neckAndPleatSteps(bomber:Bomber,allowance:number){
  const {backPleat:p}=bomber;
  const position=stayOffset(allowance)?'1 mm into the allowance from the seamline':'on the seamline';
  return [
    ...(bomber.staystitch?[{title:stay,pieces:[ids.front,ids.back],
      text:'Work on one flat shell layer at a time. Use a 2 mm straight stitch '+position+'. Sew from each shoulder toward center front. Repeat on the back from each shoulder to center back. Support the curves without stretching.'}]:[]),
    ...(p?[{title:pleat,pieces:[ids.liningBack],
      text:'The back lining includes '+p.intakeMm+' mm of movement ease. With right sides together fold lengthwise on the center mark. Match both pairs of anchor lines '+(p.intakeMm/2)+' mm from the fold. Sew the top and bottom anchors '+p.anchorMm+' mm in from each seamline and backstitch. Keep the full span between them free. Lay the tuck to one side on the wrong side and baste its ends across the neckline and hem. Press only the ends. Check the folded edges against the back of the shell.'}]:[]),
  ];
}

export function reinforcementSteps({pocket:p}:Bomber){
  if(!p?.tackMm)return [];
  return [{title:reinforce,pieces:[ids.front,ids.pocket,...(p.backing?[ids.pocketBacking]:[])],
    text:'On a scrap of the same layers test a narrow, dense 2 mm zigzag. Sew a '+p.tackMm+' mm bar tack at each end of both hand openings, four in all. Run along the marked attachment edges through the '+(p.backing?'patch, backing and shell':'patch and shell')+'. Keep the mouth and the jacket lining clear. Check hand access on each side.'}];
}

function edge(piece:PatternPiece,id:string,copy=0){
  const run=sampleGeometry(piece.geometry!).ranges.get(id);
  if(!run)throw Error('Missing jacket edge '+id);
  return rim(piece.pieceKey,copy,run.start,run.end);
}

// Travel from the shoulder to center, both front copies and both back halves.
// Sample the outside normal before reversing the direction for stitching.
function neckline(g:GraphBuilder){
  for(const [key,id,copy,reverse,label] of [
    [ids.front,'neck',0,true,'front neck 1'],[ids.front,'neck',1,true,'front neck 2'],
    [ids.back,'neckRight',0,true,'back neck right'],[ids.back,'neckLeft',0,false,'back neck left'],
  ] as const){
    const piece=g.p(key);
    const curve=traceRef(edge(piece,id,copy),piece);
    if(key===ids.front&&piece.geometry!.edges[0].id==='neckLead')
      curve.unshift(...traceRef(edge(piece,'neckLead',copy),piece).slice(0,-1));
    const shift=stayOffset(g.spec.seamAllowanceMm);
    const path=curve.map((q,i)=>{
      const a=curve[i-1]??q,b=curve[i+1]??q;
      const d=shift/distance(a,b);
      return pt(q.x+(b.y-a.y)*d,q.y-(b.x-a.x)*d);
    });
    const ref=line(key,copy,reverse?path.reverse():path);
    g.dimension('Staystitch '+label,g.length(ref),[{ref}],'exact','Staystitch '+label);
  }
}

function liningPleat(g:GraphBuilder,{intakeMm,anchorMm}:NonNullable<Bomber['backPleat']>){
  const back=g.p(ids.liningBack),cx=back.widthMm/2,top=back.geometry!.start.y,bottom=back.heightMm;
  const axis=line(back.pieceKey,0,[pt(cx,top),pt(cx,bottom)]);
  g.span('Back lining with movement ease',back.pieceKey,'width',g.p(ids.back).widthMm+intakeMm);
  g.dimension('Center back crease',bottom-top,[{ref:axis}],'exact','Center back fold');
  if(bottom-top-2*anchorMm<100)g.block('Leave the middle of the lining pleat free for movement.');
  for(const [name,rail,y,dy] of [['upper','Neck',top,anchorMm],['lower','Hem',bottom,-anchorMm]] as const){
    const leg=(x:number)=>line(back.pieceKey,0,[pt(x,y),pt(x,y+dy)]);
    g.join('Anchor '+name+' pleat',leg(cx-intakeMm/2),leg(cx+intakeMm/2),pleat,
      {orientation:'same',overlay:'both',insertion:'Match the marks and secure only this short length.'});
    const left=edge(back,'pleat'+rail+'Left'),right=edge(back,'pleat'+rail+'Right');
    g.dimension('Back pleat intake at '+rail.toLowerCase(),intakeMm,[{ref:left},{ref:right}]);
    g.join('Secure '+name+' pleat',left,right,pleat,{orientation:'opposite',registerEnds:true,
      insertion:'Baste the folded end flat within the allowance before joining the trim.'});
  }
}

// A short zigzag occupies the retained side of each opening. Nothing crosses
// the free mouth. The two matching paths follow the same physical stitches.
function tacks(g:GraphBuilder,p:NonNullable<Bomber['pocket']>,span:number){
  const {slant,width,top,left,height}=p;
  if((slant&&slant.upperMm<span+3)||height-(slant?.dropMm??0)<span+3)
    throw Error('Leave room for a bar tack at each end of the hand opening.');
  const count=Math.ceil(span/.5);
  const path=(at:(along:number,inset:number)=>Point)=>Array.from({length:count+1},(_,i)=>at(1+span*i/count,1+(i%2)*2));
  const first=path((a,b)=>slant?pt(slant.upperMm-a,b):pt(b,a));
  const last=path((a,b)=>pt(width-b,(slant?.dropMm??0)+a));
  for(const copy of [0,1]){
    for(const [name,stitches] of [['upper',first],['lower',last]] as const){
      const end=slant?name:name==='upper'?'inside':'outside';
      const label='Pocket '+(copy+1)+' '+end+' bar tack';
      const host=stitches.map(q=>pt(q.x+left,q.y+top));
      g.join(label,line(ids.front,copy,host),line(ids.pocket,copy,stitches),reinforce,
        {orientation:'same',overlay:'both',insertion:'Secure through the patch and jacket front along the attachment.'});
    }
  }
}

export function zipperFinishStep(bomber:Bomber){
  if(!bomber.zipperTopstitchMm)return;
  return {title:zipFinish,pieces:[ids.front,ids.facing,bomber.waistTabWidthMm?ids.bandTab:ids.band],
    text:'With the jacket right side out, roll the facing just inside and press. Use a zipper foot to topstitch '+bomber.zipperTopstitchMm+
      ' mm from each finished edge through the front and facing. Continue across the waistband to the fold. Keep the fabric flat, move the slider clear of the foot and test the zipper.'};
}

function zipperEdges(g:GraphBuilder,bomber:Bomber,inset:number){
  const side=bomber.waistTabWidthMm?g.p(ids.bandTab):g.p(ids.band);
  const stitch={orientation:'same',overlay:'both',insertion:'Use a zipper foot to topstitch through both layers.'} as const;
  for(const copy of [0,1]){
    const label='Zipper topstitch '+(copy+1);
    const front=(id:string)=>{
      const piece=g.p(id);
      const top=g.point(edge(piece,'zipper',copy),1);
      return line(id,copy,[pt(top.x+inset,top.y),pt(top.x+inset,piece.heightMm)]);
    };
    g.join(label+' front',front(ids.front),front(ids.facing),zipFinish,stitch);
    const continuous=side.pieceKey===ids.band;
    const x=continuous&&copy?side.widthMm-inset:inset;
    const end=(y:number)=>line(side.pieceKey,continuous?0:copy,[pt(x,y),pt(x,side.heightMm/2)]);
    g.join(label+' waistband',end(0),end(side.heightMm),zipFinish,stitch);
  }
}

export function declareJacketDetails(g:GraphBuilder,bomber:Bomber){
  if(bomber.zipperTopstitchMm)zipperEdges(g,bomber,bomber.zipperTopstitchMm);
  if(bomber.staystitch)neckline(g);
  if(bomber.backPleat)liningPleat(g,bomber.backPleat);
  if(bomber.pocket?.tackMm)tacks(g,bomber.pocket,bomber.pocket.tackMm);
}
