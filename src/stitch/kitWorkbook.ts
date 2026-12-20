import type {UniversalPatternBundle as Pattern} from '../types/pattern';
import type {ConstructionAction} from './timeline';
import {actionNames,copyName} from './timeline';
import {publicGuideText} from './kitPrivacy';
import {materialList,machineSetup,type PurchaseRow} from './stockPlan';
import {sanitizeDiagramSvg} from '../local/librarySvg';
import {matchKey} from '../utils/guideMarkers';

type Supply = Pattern['techPack']['notions'][number];
type Edition = {size:string; rows:PurchaseRow[]; notions:Supply[]};
type Asset = {path:string;title:string;description:string;pages?:number};
type Section = {actions:ConstructionAction[]; art:string[]; hasEndpoints:boolean};
export type Workbook = {sections:Section[]; start:ConstructionAction[]; finish:ConstructionAction[]};

const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');

// A fabric counter often cuts by the eighth. Always round UP from the full
// practice + shrinkage quote. Width is still the required width after washing.
export const yardage=(lengthMm:number)=>Math.ceil(lengthMm*10/1143)/8+' yd';
export function fabricUse(row:PurchaseRow){
  if(row.spec!==row.zone)return '';
  const names=[...new Set(row.placements.map(p=>p.piece.name))];
  return 'For '+names.join(', ')+'. Confirm the fabric type and test it with the other layers before buying.';
}

// Only app-generated lesson drawings are allowed. Never interpolate external
// images, authored HTML, URLs, file paths or manuscript SVG in the booklet.
export function sewingWorkbook(pattern:Pattern,issue:string,files:Asset[],editions:Edition[],pages:number[],book:Workbook){
  const text=(s:string)=>escape(publicGuideText(s,pattern.draftSpec));
  const link=(step:number)=>'<a class="page" href="'+files[0].path+'#page='+pages[step]+'">Guide · page '+pages[step]+'</a>';
  const check=(s:string)=>'<label><input type="checkbox"><span>'+s+'</span></label>';
  const supplies=editions.map(({size,rows,notions},i)=>{
    const fabric=materialList(rows).map(({item,quantity,spec},j)=>
      check('<strong>'+text(item)+'</strong> · '+text(quantity)+'<small>'+yardage(rows[j].length)+' rounded up to the next eighth · '+text(spec)+' '+text(fabricUse(rows[j]))+'</small>'));
    const hardware=notions.map(({item,quantity,spec})=>
      check('<strong>'+text(item)+'</strong> · '+text(quantity)+'<small>'+text(spec)+'</small>'));
    return '<details'+(i?'':' open')+'><summary>Shopping list · '+text(size)+'</summary>'+
      '<div class="inside">'+fabric.join('')+hardware.join('')+'</div></details>';
  }).join('');
  const actionRow=(action:ConstructionAction,previousWarning?:string)=>{
    const cues=new Set<string>();
    if(action.incomplete)cues.add(action.incomplete);
    if(action.warning&&action.warning!==previousWarning)cues.add(action.warning);
    for(const event of action.events){
      if(!event.at||event.label==='Continue'||event.label==='Stop')continue;
      if(event.text!==action.caption)cues.add(event.text);
      if(event.hint)cues.add(event.hint);
    }
    const target=action.join?.id||action.reference||action.opening?.label;
    const member=target||action.copies.length!==1?'':copyName(action.copies[0]);
    const label=[actionNames[action.kind],target||member].filter(Boolean).join(' · ');
    return check('<strong>'+text(label)+'</strong><br>'+text(action.caption)+
      [...cues].map(c=>'<small>'+text(c)+'</small>').join(''));
  };
  const sequence=(actions:ConstructionAction[])=>actions.map((a,i)=>actionRow(a,actions[i-1]?.warning)).join('');
  // Keep the portable HTML small even for projects with many highly sampled
  // curves. The vector guide always contains every illustration.
  let remaining=4_000_000;
  const steps=pattern.techPack.assemblySteps.map((step,i)=>{
    const {actions,art,hasEndpoints}=book.sections[i];
    const diagrams=art.map(svg=>{
      if(svg.length>remaining)return '';
      const drawing=sanitizeDiagramSvg(svg).replace(' xmlns="http://www.w3.org/2000/svg"','');
      remaining-=drawing.length;
      return drawing;
    }).join('');
    return '<details id="step-'+(i+1)+'"><summary><b>'+String(i+1).padStart(2,'0')+'</b>'+text(step.title)+'</summary>'+
      '<div class="inside">'+link(i)+'<p>'+text(step.instruction)+'</p>'+
      (diagrams?'<figure>'+diagrams+'<figcaption>Illustration only. '+(hasEndpoints?matchKey:'Use the full-size pattern for cutting.')+'</figcaption></figure>':'')+
      sequence(actions)+'</div></details>';
  }).join('');
  const cuts=pattern.pieces.reduce((n,p)=>n+p.cutQty,0);
  const title=text(pattern.title);
  const nested=editions.length>1;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title} · ${issue}</title>
<style>
:root{font:16px/1.52 system-ui,sans-serif;color:#362333;--base:#fff;--berry:#843854;--fade:#715d68;--glow:#f5dbeaff;--alt:#f3e9dd}
body{margin:auto;max-width:54rem;padding:1.4rem clamp(1.1rem,6vw,5rem) 5rem;background:radial-gradient(ellipse 66% 24rem at 95% -5%,var(--glow),transparent),radial-gradient(ellipse 74% 32rem at 5% 0%,var(--alt),transparent),var(--base);overflow-wrap:anywhere}
header,nav{display:flex;align-items:center;gap:1rem;justify-content:space-between;flex-wrap:wrap;color:var(--berry);font-size:.9rem}
nav{justify-content:flex-start;gap:1rem 1.6rem;font-weight:600}
a{color:var(--berry);text-underline-offset:.24em}
h1,h2{font:normal clamp(2.45rem,7vw,4.2rem)/1.04 Georgia,serif;letter-spacing:-.046em;margin:1em 0 .3em}
h2{font-size:clamp(1.8rem,5vw,2.3rem);margin-top:1.6em}
p{margin:.7rem 0 1.2rem}h1+p,footer,small,figcaption{color:var(--fade)}small,figcaption{font-size:.9rem;display:block;margin:.18rem 0}
b{font:normal 1rem/1.65 monospace;color:var(--berry);margin:0 1rem 0 .4rem}
strong{font-weight:650}
summary{padding:1rem 0;cursor:pointer;font-size:1.06rem;font-weight:570}
summary::marker{color:var(--berry)}summary:hover,details[open] summary,summary:focus-visible{color:var(--berry)}
details[open]{background:linear-gradient(120deg,color-mix(in srgb,var(--glow) 36%,transparent),transparent 86%);padding:0 1.1rem;margin:0 -1.1rem;border-radius:1.3rem}
.inside{padding-bottom:1rem}label{display:flex;align-items:flex-start;gap:.85rem;padding:.65rem 0;cursor:pointer;break-inside:avoid}
input{width:1.24rem;height:1.24rem;margin:.15rem 0 0;accent-color:var(--berry);flex:none}
label:has(input:checked) strong{text-decoration:line-through;color:var(--fade)}
.links{display:grid;gap:.5rem 1.5rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr))}
.links a{padding:.5rem 0;text-decoration:none}.links strong{text-decoration:underline;text-underline-offset:.25rem}
.page{font-size:.9rem}
figure{margin:1rem auto;text-align:center;break-inside:avoid}
svg{display:block;margin:auto;max-height:18rem;width:100%;background:#fff;border-radius:.9rem}
footer{margin-top:2rem;font-size:.92rem}
@media(prefers-color-scheme:dark){:root{color:#fff9fb;--base:#251c25;--berry:#ffbbd4;--fade:#decfd3;--glow:#5e304a;--alt:#44352d;color-scheme:dark}}
@media print{body{background:white;color:#201c20;--berry:#663247;--fade:#4a3a3f;padding:0}nav,.page{display:none}details[open]{background:none}h2,summary{break-after:avoid}}
</style></head>
<body><header id="top"><strong>Pattern Engine</strong><span>Issue ${issue}</span></header>
<h1>${title}</h1>
<p>${cuts} fabric ${cuts===1?'piece':'pieces'} · ${book.sections.length} steps · ${text(pattern.baseSize)}</p>
<nav><a href="#gather">Supplies</a><a href="#make">Sew along</a><a href="#files">Downloads</a></nav>
<h2 id="files">Your sewing kit</h2>
<p>Extract the files together. Print the practice sheet and check the scale before you print the cutting pattern.</p>
<div class="links">${files.map(f=>'<a href="'+f.path+'"><strong>'+text(f.title)+'</strong><small>'+(f.pages?f.pages+(f.pages===1?' page · ':' pages · '):'')+text(f.description)+'</small></a>').join('')}</div>
<h2 id="gather">Gather supplies</h2>
<p>${nested?'Choose one size. Instructions and practice follow '+text(pattern.baseSize)+'. ':''}Check usable width after washing. If the roll is narrower than listed, update it in Supplies before buying. Purchase lengths include practice strips. Allow extra cloth for a fitting sample.</p>
${supplies}
<details><summary>Machine setup</summary><div class="inside">${machineSetup(pattern).map(s=>check(text(s))).join('')}</div></details>
<h2 id="make">Sew along</h2>
<p>Open a step to see its pieces and follow each action. Checkmarks are temporary. The signed-in studio tracks your project.</p>
<details><summary>Before cutting</summary><div class="inside">${sequence(book.start)}</div></details>
${steps}
<details><summary>Final inspection</summary><div class="inside">${sequence(book.finish)}</div></details>
<footer>Keep issue ${issue} together. Check the 100 mm and 4 inch squares on the full-size pattern at 100% scale. Make a sample before using final cloth. Digital checks cannot establish physical fit or durability.</footer>
<a href="#top">Back to the start</a></body></html>`;
}
