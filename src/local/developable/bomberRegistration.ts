import type {PatternPiece} from '../../types/pattern';
import {GraphBuilder,line,rim} from '../graphBuilder';
import {bomberIds as ids} from './bomber';
import type {Design} from './design';
import {distance,pt,sampleGeometry} from './geometry';

type Bomber=NonNullable<Design['bomber']>;

export function declareRegistration(g:GraphBuilder,bomber:Bomber){
  const edge=(piece:PatternPiece,id:string,copy:number)=>{
    const span=sampleGeometry(piece.geometry!).ranges.get(id);
    if(!span)throw Error('Missing registration edge '+id);
    return rim(piece.pieceKey,copy,span.start,span.end);
  };
  const tick=(ref:ReturnType<typeof rim>,along:number,label:string)=>{
    const t=along/g.length(ref),p=g.point(ref,t);
    const a=g.point(ref,t-.001),b=g.point(ref,t+.001);
    const n=6/distance(a,b);
    const q=pt(p.x-(b.y-a.y)*n,p.y+(b.x-a.x)*n);
    const mark=line(ref.piece,ref.copy,[p,q]);
    g.dimension(label+' on '+g.p(ref.piece).name+' '+(ref.copy+1),6,[{ref:mark}],'exact',label);
  };
  for(const copy of [0,1]){
    if(bomber.collarSetbackMm){
      for(const key of [ids.front,ids.facing]){
        const lead=edge(g.p(key),'neckLead',copy);
        g.dimension('Collar setback on '+g.p(key).name+' '+(copy+1),bomber.collarSetbackMm,[{ref:lead}]);
        tick(lead,g.length(lead),'Collar stop');
      }
    }
    const pitch=bomber.sleevePitchMm;
    if(pitch===undefined)continue;
    for(const [front,back,arm] of [[ids.front,ids.back,ids.sleeve],[ids.liningFront,ids.liningBack,ids.liningSleeve]]){
      if(!g.pieces.some(p=>p.pieceKey===arm))continue;
      const sleeve=g.p(arm),capFront=edge(sleeve,'capFront',copy);
      const label=sleeve.name+' '+(copy+1);
      tick(capFront,g.length(capFront),'Sleeve crown');
      // Distances are walked from the underarm on both pieces. Only the
      // upper side of each pitch receives ease, up to the shoulder.
      for(const rear of [false,true]){
        const cap=rear?edge(sleeve,'capBack',copy):capFront;
        const armhole=rear?edge(g.p(back),copy?'armholeLeft':'armholeRight',0):edge(g.p(front),'armhole',copy);
        const name=rear?'Back':'Front';
        const ease=rear?bomber.backCapEaseMm:bomber.frontCapEaseMm;
        if(ease!==undefined)g.dimension(name+' cap ease on '+label,ease,[{ref:cap},{ref:armhole,factor:-1}]);
        for(const ref of [cap,armhole]){
          const fromStart=ref===cap?!rear:rear&&copy===1;
          const at=(mm:number)=>fromStart?mm:g.length(ref)-mm;
          tick(ref,at(pitch),name+' pitch');
          if(rear)tick(ref,at(pitch-4),'Second back pitch');
        }
      }
    }
  }
  if(bomber.bandSpanMm!==undefined && bomber.bandLengthMm!==undefined){
    g.span('Relaxed waistband rib',ids.band,'width',bomber.bandLengthMm);
    g.dimension('Waistband attachment between woven ends',bomber.bandSpanMm,[
      ...[0,1].map(copy=>({ref:edge(g.p(ids.front),'hem',copy)})),
      ...['hemRight','hemLeft'].map(id=>({ref:edge(g.p(ids.back),id,0)})),
    ]);
  }
  if(bomber.waistTabWidthMm){
    const tab=g.p(ids.bandTab),y=tab.heightMm/2;
    if(tab.cutQty!==2||!tab.mirror)g.block('Cut a mirrored pair of woven waistband ends.');
    for(const copy of [0,1]){
      const fold=line(ids.bandTab,copy,[pt(0,y),pt(tab.widthMm,y)]);
      g.dimension('Woven tab fold '+(copy+1),bomber.waistTabWidthMm,[{ref:fold}],'exact','Fold woven tab here');
      g.dimension('Flat waistband tab '+(copy+1),bomber.waistTabWidthMm,[{ref:edge(g.p(ids.front),'hemTab',copy)}]);
    }
  }
}
