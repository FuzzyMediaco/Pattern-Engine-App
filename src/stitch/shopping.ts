import type { LibraryWorkspace } from '../local/library';
import type { PaperFormat, UniversalPatternBundle as Pattern } from '../types/pattern';
import { reusablePaperTemplates } from '../utils/printTemplates';
import { defaultStock, type KitStock } from './stockPlan';
export * from './stockPlan';

export type KitSettings = { stock: KitStock; paper: PaperFormat; multiSize: boolean; reuseTemplates: boolean };

// Paper and available cloth are maker preferences. Keep them out of the
// shared design, and restore them only in the same account and project.
const settingsKey = (p:Pattern,w:LibraryWorkspace) => JSON.stringify([w??'legacy',p.atelier?.project??p.id]);
const localSettings = new Map<string,KitSettings>();
export function saveKitSettings(p:Pattern,w:LibraryWorkspace,settings:KitSettings) {
  if(w===null)return;
  const key=settingsKey(p,w);
  try {
    localStorage.setItem('pe:material:v2:'+key,JSON.stringify(settings));
    localSettings.delete(key);
  } catch { localSettings.set(key,settings); }
}
export function readKitSettings(p:Pattern,w?:LibraryWorkspace):KitSettings {
  const pair=reusablePaperTemplates(p.pieces).length<p.pieces.length;
  const initial:KitSettings={paper:'letter',multiSize:false,reuseTemplates:pair,stock:defaultStock};
  if(w===null)return initial;
  const key=settingsKey(p,w);
  try {
    const value=localSettings.get(key) ?? JSON.parse(localStorage.getItem('pe:material:v2:'+key)??'null');
    const stock:KitStock=value?.stock ?? {
      widths:JSON.parse(localStorage.getItem('pe:material:v1:'+key)??'{}'),shrink:3,
    };
    if(!stock.widths || typeof stock.widths!=='object' || Array.isArray(stock.widths) ||
      !Object.values(stock.widths).every(Number.isFinite) || !Number.isFinite(stock.shrink) ||
      (stock.repeat && ![stock.repeat.across,stock.repeat.along].every(Number.isFinite))) return initial;
    return {
      paper:value?.paper==='a0'||value?.paper==='a4'?value.paper:'letter',
      reuseTemplates:pair && value?.reuseTemplates!==false,
      multiSize:p.availableSizes.length>1 && value?.multiSize===true,
      stock,
    };
  } catch { return initial; }
}
