import {COLOR_NAME_MAP} from '../local/geometryTools';
import type {ConfirmedDraftSpec as Spec} from '../types/pattern';

// Only explicit material assignments survive a revision. A main swatch
// never replaces the colour of a different named roll.
const extra:Record<string,string>={
  'forest green':'#24523D','deep green':'#1E503E','dark brown':'#4B3024',
  'sky blue':'#88AACB','navy blue':'#273752','royal blue':'#3059B4','deep blue':'#183E7A',
};
const palette:Record<string,string>={...COLOR_NAME_MAP,...extra};
const shade='(#[0-9a-f]{6}|'+Object.keys(palette).sort((a,b)=>b.length-a.length).join('|')+')';
const stock=['Lining','Corduroy','Pocketing','Rib knit'] as const;
type Zone=typeof stock[number];
const cloth:Record<Zone,string>={
  Lining:'(?:(?:silk|satin|woven|cotton|polyester|twill|rayon|viscose|taffeta) ){0,2}(?:lining|underside|reverse side|backing)',
  Corduroy:'(?:fine wale )?corduroy(?! lining)',
  Pocketing:'(?:(?:cotton|poplin) ){0,2}pocketing',
  'Rib knit':'(?:rib knit|ribbing)',
};
export function shadeOptions(request:string,prior?:Spec){
  const text=request.toLowerCase().replace(/[-\s]+/g,' ');
  const out:Record<string,string>={};
  for(const zone of stock){
    const key='shade'+zone.replace(' ','');
    const old=prior?.options?.[key];
    if(typeof old==='string'&&valid(old))out[key]=old;
    const noun=cloth[zone];
    const find=new RegExp('(?:^|[ (,:])'+shade+' '+noun+'\\b|\\b'+noun+' (?:in |to |is |color |colour )?'+shade+'\\b','g');
    for(const m of text.matchAll(find)){
      if(/\b(?:avoid|not|no|without)\s*$/.test(text.slice(0,m.index)))continue;
      out[key]=m[1]??m[2];
    }
    if(new RegExp('\\b(?:match|matching|same) (?:the )?(?:shell|main) (?:on |for )?(?:the )?'+noun+'\\b').test(text))delete out[key];
  }
  return out;
}
function valid(name:string){
  return /^#[a-f0-9]{6}$/i.test(name)||Object.hasOwn(palette,name);
}
export function materialShade(spec:Spec|undefined,group:string){
  const zone=stock.find(s=>s===group);
  if(!zone)return;
  const name=spec?.options?.['shade'+zone.replace(' ','')];
  if(typeof name==='string'&&valid(name))return {name,hex:palette[name]??name};
}
