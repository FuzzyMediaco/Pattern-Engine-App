import {strToU8, zipSync, type Zippable} from 'fflate';
import type {jsPDF} from 'jspdf';
import type {PaperFormat, UniversalPatternBundle as Pattern} from '../types/pattern';
import {requireExportable} from '../utils/exportReadiness';
import {buildPatternPdf, buildStandaloneSvg, buildTechPackPdf, type PrintOptions} from '../utils/patternExporter';
import {issueCode} from './issue';
import {buildPracticePdf} from './practice';

type KitOptions = Pick<PrintOptions, 'multiSize'|'reuseTemplates'>;
type Asset = {
  id:string;
  path:string;
  title:string;
  description:string;
  bytes:number;
  pages?:number;
  sha256?:string;
};

const label = (format:PaperFormat) => format==='letter' ? 'US Letter' : format.toUpperCase();
const escapeText = (s:string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const hex = (buffer:ArrayBuffer) => Array.from(new Uint8Array(buffer), x=>x.toString(16).padStart(2,'0')).join('');

// The only links here are to fixed filenames inside the extracted kit. No
// scripts, network dependencies, embedded photos, accounts, or project JSON.
function startHere(issue:string, files:Asset[]) {
  return `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Pattern Engine · ${issue}</title>
<style>
:root{font:16px/1.52 system-ui,sans-serif;color:#33232d;background:#fffaf7;--accent:#86405e;--line:#d5bfc8}
body{max-width:38rem;margin:auto;padding:clamp(1rem,6vw,4rem)}
header{display:flex;flex-wrap:wrap;gap:6px;justify-content:space-between;color:var(--accent)}
h1{font:normal clamp(2rem,7vw,3.25rem)/1.06 Georgia,serif;letter-spacing:-.035em;margin:.85em 0 .3em}
p{margin:0 0 1.4em}a{color:inherit}nav{border-top:1px solid var(--line);margin-bottom:1.6em}
nav a{display:grid;grid-template-columns:auto 1fr;gap:0 1em;padding:1em 0;border-bottom:1px solid var(--line);text-decoration:none}
nav a:hover strong,nav a:focus strong{text-decoration:underline}
b{font:normal 1rem/1.65 monospace;color:var(--accent);grid-row:span 2}strong{color:var(--accent);font-weight:650}
small{font-size:.88rem;display:block}footer{font-size:.9rem}
@media(prefers-color-scheme:dark){:root{color:#fff6f6;background:#261f26;--accent:#ffbad5;--line:#70525f}}
</style>
<body><header><strong>Pattern Engine</strong><span>Issue ${issue}</span></header>
<h1>Your sewing kit</h1>
<p>Extract all files into one folder. Start with the guide, test the tricky seam on scraps, then print the pattern.</p>
<nav>${files.map((f,i)=>`<a href="${f.path}"><b>0${i+1}</b><strong>${escapeText(f.title)}${f.pages?' · '+f.pages+(f.pages===1?' page':' pages'):''}</strong><small>${escapeText(f.description)}</small></a>`).join('')}</nav>
<footer>Match the issue code on all sheets. Print at 100% with scaling turned off. Check the 100 mm and 4 inch squares before cutting. Make a sample first. Digital checks cannot establish physical fit or durability.</footer></body></html>`;
}

/** Produce the same validated artifacts as the individual print commands.
 * Serialize each PDF separately to release the document before the next one.
 * Only per-file facts and finished paper settings enter the manifest. */
export async function buildIssueKit(pattern:Pattern, paper:PaperFormat, settings:KitOptions, report?:(text:string)=>void) {
  requireExportable(pattern);
  const options:PrintOptions={showSeamAllowance:true,multiSize:settings.multiSize,reuseTemplates:!!settings.reuseTemplates};
  const issue=issueCode(pattern);
  const home=paper==='a0'?'a4':paper;
  const id=[issue,paper,options.multiSize?'nested':'single',options.reuseTemplates?'paired':'separate'].join('-');
  const archive:Zippable={};
  const files:Asset[]=[];
  async function add(key:string,title:string,description:string,payload:jsPDF|string) {
    const pdf=typeof payload!=='string';
    const data = pdf ? new Uint8Array(payload.output('arraybuffer')) : strToU8(payload);
    const path='0'+(files.length+1)+'-'+key+'-'+issue+(pdf?'.pdf':'.svg');
    const sha256=globalThis.crypto?.subtle
      ? hex(await crypto.subtle.digest('SHA-256',data as Uint8Array<ArrayBuffer>)) : undefined;
    files.push({id:id+'-'+key,path,title,description,bytes:data.byteLength,sha256,pages:pdf?payload.getNumberOfPages():undefined});
    // PDFs already contain compressed vector streams.
    archive[path]=[data,{level:pdf?0:4}];
  }

  report?.('Preparing the sewing guide…');
  await add('guide','Sewing guide','Supplies, cutting layout, seam matches and illustrated assembly steps.',
    await buildTechPackPdf(pattern,true));
  report?.('Preparing the practice sheets…');
  await add('practice-'+home,'Practice · '+label(home),'Check the 1 inch square, then trace the practice marks at actual size.',
    buildPracticePdf(pattern,home));
  report?.('Preparing the '+label(paper)+' pattern…');
  await add('pattern-'+paper,'Pattern · '+label(paper),
    (paper==='a0'?'Plot at full size.':'Align the crosses with a 5 mm overlap.')+
    (options.reuseTemplates?' Where two pieces share a template, use the marks before and after the slash for each copy.':''),
    await buildPatternPdf(pattern,paper,options));
  report?.('Packing the full-scale artwork…');
  await add('vector','Full-size SVG','Separate templates in millimeters. This is an alternative to the pattern PDF.',
    buildStandaloneSvg(pattern,options));

  if(issueCode(pattern)!==issue)throw Error('The design changed while preparing these files. Download the new issue instead.');
  archive['00-START-HERE.html']=strToU8(startHere(issue,files));
  archive['manifest.json']=strToU8(JSON.stringify({
    version:1,id,issue,paper,practicePaper:home,guidePaper:'letter',multiSize:options.multiSize,
    pairedPrint:options.reuseTemplates,scale:1,units:'mm',allowancesIncluded:true,files,
  },null,2));
  return {filename:'pattern-engine-'+id+'.zip',bytes:zipSync(archive)};
}

export async function downloadIssueKit(pattern:Pattern,paper:PaperFormat,settings:KitOptions,report?:(text:string)=>void) {
  const {filename,bytes}=await buildIssueKit(pattern,paper,settings,report);
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>],{type:'application/zip'}));
  link.href=url;link.download=filename;
  document.body.appendChild(link);
  try {link.click();}
  finally {link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
}
