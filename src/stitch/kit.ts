import {strFromU8, strToU8, unzipSync, zipSync, type Zippable} from 'fflate';
import type {jsPDF} from 'jspdf';
import type {PaperFormat, UniversalPatternBundle as Pattern} from '../types/pattern';
import {requireExportable} from '../utils/exportReadiness';
import {buildPatternPdf, buildStandaloneSvg, buildTechPackPdf, paperManifest, type PrintOptions} from '../utils/patternExporter';
import {canonicalJson,issueCode,paperFacts} from './issue';
import {alternateStock,requireStock,type PurchaseRow} from './shopping';
import {notionList} from './stockPlan';
import {sewingWorkbook,type Workbook} from './kitWorkbook';
import {buildPracticePdf} from './practice';

type KitOptions = Pick<PrintOptions, 'multiSize'|'reuseTemplates'|'stock'> & {paper?:PaperFormat};
type Asset = {
  id:string;
  path:string;
  title:string;
  description:string;
  bytes:number;
  pages?:number;
  sha256:string;
};

const label = (format:PaperFormat) => format==='letter' ? 'US Letter' : format.toUpperCase();
const escapeText = (s:string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const hex = (buffer:ArrayBuffer) => Array.from(new Uint8Array(buffer), x=>x.toString(16).padStart(2,'0')).join('');
async function fingerprint(data:Uint8Array){
  if(!globalThis.crypto?.subtle)throw Error('Open the studio over HTTPS to verify the files before packing.');
  return hex(await crypto.subtle.digest('SHA-256',data as Uint8Array<ArrayBuffer>));
}

// Preserve the issue's UTC creation time across downloads, including imports
// in a different time zone. jsPDF accepts explicit dates only through 2037.
// Older projects without a time zone use the same epoch as the ZIP container.
function issueDate(createdAt:string) {
  const time=/(?:Z|[+-]\d\d:\d\d)$/.test(createdAt)?Date.parse(createdAt):NaN;
  const utc=Number.isFinite(time)?new Date(time).toISOString():'';
  const stamp=/^(?:19[89]\d|20[0-2]\d|203[0-7])-/.test(utc)
    ?utc.slice(0,19).replace(/[-T:]/g,''):'19800101000000';
  return "D:"+stamp+"+00'00'";
}

export async function serializeKitPdf(doc:jsPDF,pattern:Pattern,assetId:string) {
  doc.setCreationDate(issueDate(pattern.createdAt));
  const identity=canonicalJson([assetId,paperFacts(pattern)]);
  doc.setFileId((await fingerprint(strToU8(identity))).slice(0,32));
  return new Uint8Array(doc.output('arraybuffer'));
}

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
<p>Extract all files into one folder. Start with the guide, test the tricky seam on scraps, then print the pattern. The guide links to the matching lesson on a signed-in device with this issue.</p>
<nav>${files.map((f,i)=>`<a href="${f.path}"><b>0${i+1}</b><strong>${escapeText(f.title)}${f.pages?' · '+f.pages+(f.pages===1?' page':' pages'):''}</strong><small>${escapeText(f.description)}</small></a>`).join('')}</nav>
<footer>Match the issue code on all sheets. Print at 100% with scaling turned off. Check the 100 mm and 4 inch squares before cutting. Make a sample first. Digital checks cannot establish physical fit or durability.</footer></body></html>`;
}

/** Produce the same validated artifacts as the individual print commands.
 * Serialize each PDF separately to release the document before the next one.
 * Only per-file facts and finished paper settings enter the manifest. */
export async function buildIssueKit(pattern:Pattern, paper:PaperFormat, settings:KitOptions, report?:(text:string)=>void) {
  return buildEdition(pattern,paper,settings,false,report);
}

// Preserve byte-for-byte verification for the original six-file kit. New
// issues use the same board, marks and SVG with a richer guide and index.
async function buildEdition(pattern:Pattern,paper:PaperFormat,settings:KitOptions,legacy:boolean,report?:(text:string)=>void){
  requireExportable(pattern);
  const options:PrintOptions={showSeamAllowance:true,multiSize:settings.multiSize,reuseTemplates:!!settings.reuseTemplates,stock:settings.stock};
  const snapshot=canonicalJson([settings,pattern.proficiencyLevel,paperFacts(pattern)]);
  const material=(r:PurchaseRow)=>({
    zone:r.zone, width:r.width, shrink:r.shrink, repeat:r.repeat,
    lengthMm:r.lengthMm, practiceMm:r.practiceMm, purchaseMm:r.length, cutAreaMm2:Math.round(r.cutAreaMm2),
    scrapAreaMm2:Math.round(r.scrapAreaMm2),
    placements:r.placements.map(({piece,copy,transform,unfolded})=>({piece:piece.pieceKey,copy:copy+1,transform,unfolded})),
    practice:r.practice,
  });
  const rows=requireStock(pattern,options.stock,options.multiSize);
  const stock=rows.map(material);
  const sizes=options.multiSize?alternateStock(pattern,options.stock):[];
  const alternates=sizes.map(({size,rows})=>({size,stock:rows.map(material)}));
  const stepPages:number[]=[];
  const issue=issueCode(pattern);
  const home=paper==='a0'?'a4':paper;
  const variant=(await fingerprint(strToU8(canonicalJson([pattern.proficiencyLevel,stock])))).slice(0,10);
  const id=[issue,paper,options.multiSize?'nested':'single',options.reuseTemplates?'paired':'separate',variant].join('-');
  const archive:Zippable={};
  const files:Asset[]=[];
  async function add(key:string,title:string,description:string,payload:jsPDF|string) {
    const pdf=typeof payload!=='string';
    const assetId=id+'-'+key;
    const data = pdf ? await serializeKitPdf(payload,pattern,assetId) : strToU8(payload);
    const path='0'+(files.length+1)+'-'+key+'-'+issue+(pdf?'.pdf':'.svg');
    const sha256=await fingerprint(data);
    files.push({id:assetId,path,title,description,bytes:data.byteLength,sha256,pages:pdf?payload.getNumberOfPages():undefined});
    // PDFs already contain compressed vector streams.
    archive[path]=[data,{level:pdf?0:4}];
  }

  const workbook:Workbook|undefined=legacy?undefined:{start:[],finish:[],sections:[]};
  report?.('Preparing the sewing guide…');
  await add('guide','Sewing guide','Supplies, cutting layout, seam matches and illustrated assembly steps.',
    await buildTechPackPdf(pattern,true,options.stock,stepPages,false,options.multiSize,{legacy,workbook}));
  report?.('Preparing the practice sheets…');
  await add('practice-'+home,'Practice · '+label(home),'Check the 1 inch square, then trace the practice marks at actual size.',
    buildPracticePdf(pattern,home,options.stock));
  report?.('Preparing the '+label(paper)+' pattern…');
  await add('pattern-'+paper,'Pattern · '+label(paper),
    (paper==='a0'?'Plot at full size.':'Align the crosses with a 5 mm overlap.')+
    (options.reuseTemplates?' Where two pieces share a template, use the marks before and after the slash for each copy.':''),
    await buildPatternPdf(pattern,paper,options,legacy));
  report?.('Packing the full-scale artwork…');
  await add('vector','Full-size SVG','Separate templates in millimeters. This is an alternative to the pattern PDF.',
    buildStandaloneSvg(pattern,options));

  const index=strToU8(workbook?sewingWorkbook(pattern,issue,files,
    [{size:pattern.baseSize,rows,notions:notionList(pattern)},...sizes],stepPages,workbook):startHere(issue,files));
  const indexSha256=await fingerprint(index);
  requireExportable(pattern);
  if(issueCode(pattern)!==issue||snapshot!==canonicalJson([settings,pattern.proficiencyLevel,paperFacts(pattern)]))
    throw Error('The design changed while preparing these files. Download the new issue instead.');
  archive['00-START-HERE.html']=index;
  archive['manifest.json']=strToU8(JSON.stringify({
    version:2,workbook:legacy?undefined:1,id,issue,paper,practicePaper:home,guidePaper:'letter',multiSize:options.multiSize,
    board:paperManifest(pattern,paper,options,legacy),stock,baseSize:pattern.baseSize,alternates,
    stepPages,indexSha256,guideLevel:pattern.proficiencyLevel,
    pairedPrint:options.reuseTemplates,scale:1,units:'mm',allowancesIncluded:true,files,
  },null,2));
  // ZIP stores local wall time. The DOS epoch is identical in every zone.
  return {filename:'pattern-engine-'+id+'.zip',bytes:zipSync(archive,{mtime:new Date(1980,0,1)})};
}

// Earlier kits used jsPDF's local timestamp and random document ID. Keep
// accepting those, and compare every other byte including all streams.
function comparablePdf(data:Uint8Array) {
  return strFromU8(data,true)
    .replace(/^\/CreationDate \(D:\d{14}[-+]\d{2}'\d{2}'\)$/m,'/CreationDate')
    .replace(/^\/ID \[ <([0-9A-F]{32})> <\1> \]$/m,'/ID');
}

/** Read in memory without following links or opening uploaded markup. A
 * locally rebuilt issue checks the artwork even if a stale PDF was rehashed. */
export async function verifyIssueKit(pattern:Pattern,bytes:Uint8Array,settings:KitOptions) {
  requireExportable(pattern);
  const issue=issueCode(pattern);
  const snapshot=canonicalJson([settings,pattern.proficiencyLevel,paperFacts(pattern)]);
  const mismatch=()=>Error('The archive does not match this issue and its paper settings. Download a new kit.');
  if(bytes.byteLength>96*1024*1024)throw mismatch();
  const names=new Set<string>();
  let total=0;
  const files=unzipSync(bytes,{filter:entry=>{
    total+=entry.originalSize;
    if(total>128*1024*1024||names.size>=6||names.has(entry.name)||!/^([\w.-]+)$/.test(entry.name))throw mismatch();
    names.add(entry.name);
    return true;
  }});
  if(names.size!==6||!files['manifest.json']||!files['00-START-HERE.html'])throw mismatch();
  const manifest=JSON.parse(strFromU8(files['manifest.json']));
  if(manifest.version!==2 || manifest.issue!==issue || !['letter','a4','a0'].includes(manifest.paper) ||
     (settings.paper!==undefined && manifest.paper!==settings.paper) ||
     manifest.multiSize!==settings.multiSize || manifest.pairedPrint!==!!settings.reuseTemplates ||
     manifest.guideLevel!==pattern.proficiencyLevel || !Array.isArray(manifest.files)||manifest.files.length!==4)throw mismatch();
  const options={...settings,showSeamAllowance:true};
  if(canonicalJson(manifest.board)!==canonicalJson(paperManifest(pattern,manifest.paper,options,manifest.workbook===undefined)))throw mismatch();
  if((manifest.workbook!==undefined&&manifest.workbook!==1)||
     manifest.indexSha256!==await fingerprint(files['00-START-HERE.html']))throw mismatch();
  const keys=['guide','practice-'+(manifest.paper==='a0'?'a4':manifest.paper),'pattern-'+manifest.paper,'vector'];
  for(const [i,file] of manifest.files.entries()){
    const path='0'+(i+1)+'-'+keys[i]+'-'+issue+(i===3?'.svg':'.pdf');
    const data=files[path];
    if(file.path!==path||!data||data.byteLength!==file.bytes||await fingerprint(data)!==file.sha256)throw mismatch();
    if(i===3&&strFromU8(data)!==buildStandaloneSvg(pattern,options))throw mismatch();
  }
  const rebuilt=unzipSync((await buildEdition(pattern,manifest.paper,settings,manifest.workbook===undefined)).bytes);
  if(strFromU8(files['00-START-HERE.html'])!==strFromU8(rebuilt['00-START-HERE.html']))throw mismatch();
  const expected=JSON.parse(strFromU8(rebuilt['manifest.json']));
  for(const [i,file] of (manifest.files as Asset[]).entries()){
    if(i===3)continue;
    if(comparablePdf(files[file.path])!==comparablePdf(rebuilt[file.path]))throw mismatch();
    expected.files[i].sha256=file.sha256;
  }
  if(canonicalJson(expected)!==canonicalJson(manifest))throw mismatch();
  requireExportable(pattern);
  if(issue!==issueCode(pattern)||snapshot!==canonicalJson([settings,pattern.proficiencyLevel,paperFacts(pattern)]))throw mismatch();
  return {issue,paper:manifest.paper as PaperFormat};
}

export async function downloadIssueKit(pattern:Pattern,paper:PaperFormat,settings:KitOptions,report?:(text:string)=>void,signal?:AbortSignal) {
  signal?.throwIfAborted();
  const {filename,bytes}=await buildIssueKit(pattern,paper,settings,report);
  signal?.throwIfAborted();
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>],{type:'application/zip'}));
  link.href=url;link.download=filename;
  document.body.appendChild(link);
  try {link.click();}
  finally {link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
}
