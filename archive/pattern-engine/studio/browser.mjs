import './interaction-kit.js';
import notices from '../THIRD-PARTY-NOTICES.txt';
import { DESIGNS, BY_ID, VERSION, optionsFor, measurementLabel, measurementHelp } from './catalog.mjs';
import { draft, xml, InputError } from './draft.mjs';
import { makePDF, tilePlan } from './pdf.mjs';

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const e=xml, storageKey='pattern-engine-workspace-v3', projectsKey='pattern-engine-projects-v3';
const ICONS={needle:'<path d="M5 20 16 3c2-2 4 0 2 2L6 21 5 20Z"/><path d="m13 7 3-3M3 17c7-15 18-9 12 1-3 5-7 2-3-2"/>',new:'<path d="M12 5v14M5 12h14"/>',open:'<path d="M3 7h7l2 3h9l-3 10H3V7Z"/><path d="M4 7V4h6l2 3h7v3"/>',save:'<path d="M4 3h13l3 3v15H4V3Z"/><path d="M8 3v6h8V3M8 21v-8h8v8"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 16v1"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',fit:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 8h8v8H8Z"/>',pattern:'<path d="m8 3-5 5 4 4v9h10v-9l4-4-5-5c-1 4-7 4-8 0Z"/>',check:'<path d="m5 12 4 4L19 6"/>',file:'<path d="M5 3h9l5 5v13H5V3Z"/><path d="M14 3v6h5M8 13h8m-8 4h8"/>',trash:'<path d="M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',minus:'<path d="M5 12h14"/>',plus:'<path d="M12 5v14M5 12h14"/>'};
const icon=n=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]||ICONS.file}</svg>`;
const btn=(action,label,ic,cls='quiet')=>`<button type="button" class="ui-press ui-focus ${cls}" data-action="${action}" title="${e(label)}" aria-label="${e(label)}">${ic?icon(ic):''}<span class="action-label">${e(label)}</span></button>`;
let memoryProjects=[],toastTimer,saveTimer,referenceURL='',lastTrigger;
const blank=()=>({design:'kimono',title:'',measurements:{},options:{},sa:10,units:'cm',paper:'letter',format:'tiled',notes:'',level:4,custom:[{name:'Panel',shape:'rectangle',width:300,height:400,count:2,fold:false}]});
let saved;try{saved=JSON.parse(localStorage.getItem(storageKey)||'null');}catch{}
const S={...(saved&&BY_ID[saved.design]?{...blank(),...saved}:blank()),revision:0,draftRev:-1,result:null,pdf:null,selected:-1,zoom:1,busy:false,controller:null,storage:true};
function snapshot(){return {design:S.design,title:S.title,measurements:{...S.measurements},options:{...S.options},sa:S.sa,units:S.units,paper:S.paper,format:S.format,notes:S.notes,level:S.level,custom:S.custom};}
function persist(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>{try{localStorage.setItem(storageKey,JSON.stringify(snapshot()));S.storage=true;}catch{S.storage=false;}$('#storage-status').textContent=S.storage?'Draft saved on this device':'Browser storage unavailable. Export a project backup.';},300);}
function status(text){$('#status').textContent=text;}
function toast(text){const el=$('#toast');el.textContent=text;el.classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.add('hidden'),3500);}
function changed(){S.revision++;persist();if(S.result){$('#draft-state').textContent='Settings changed. Generate to update.';$('#draft-state').classList.add('stale');}if(S.pdf)$('#download-status').textContent='Existing download uses the previous settings.';}
const unitFactor=()=>S.units==='in'?25.4:10;
const displayValue=(value,unit)=>value===undefined||value===null||value===''?'':unit==='degrees'||unit==='%'||unit==='count'?value:+(value/unitFactor()).toFixed(3);
function numField(key,label,value,{attr='measure',unit='',min=0,max=9999,help=''}={}){
  const suffix=unit||S.units;
  return `<div class="field"><label for="${attr}-${e(key)}">${e(label)} <span class="muted">(${e(suffix)})</span></label><input class="ui-field" id="${attr}-${e(key)}" data-${attr}="${e(key)}" type="number" inputmode="decimal" step="any" min="${min}" max="${max}" value="${e(displayValue(value,unit))}" ${attr==='measure'?'required':''} ${help?`aria-describedby="hint-${e(key)}"`:''}>${help?`<p id="hint-${e(key)}" class="hint">${e(help)}</p>`:''}</div>`;
}
function shell(){
  $('#app').innerHTML=`<header class="toolbar"><div class="brand">${icon('needle')}Pattern Engine</div><nav class="toolbar-actions" aria-label="Project actions">${btn('new','New','new')}${btn('open','Open project','open')}${btn('save','Save project','save')}${btn('download-tool','Download app','download')}${btn('help','Help','help')}</nav></header>
  <main class="app-layout"><aside class="settings" aria-label="Pattern settings"><form id="pattern-form" class="settings-form" novalidate><div id="settings-controls"><div class="settings-top"><section class="settings-section"><div class="section-header"><h2>Design</h2><div class="unit-switch" role="group" aria-label="Measurement units"><button class="ui-press" type="button" data-unit="cm" aria-pressed="${S.units==='cm'}">cm</button><button class="ui-press" type="button" data-unit="in" aria-pressed="${S.units==='in'}">in</button></div></div><div class="field"><label for="design">Construction</label><select id="design">${[...new Set(DESIGNS.map(d=>d.group))].map(group=>`<optgroup label="${e(group)}">${DESIGNS.filter(d=>d.group===group).map(d=>`<option value="${d.id}" ${d.id===S.design?'selected':''}>${e(d.name)}</option>`).join('')}</optgroup>`).join('')}</select><p class="choice-info" id="design-info"></p></div><div class="field"><label for="title">Project name</label><input class="ui-field" id="title" maxlength="100" value="${e(S.title)}" placeholder="${e(BY_ID[S.design].name)}"></div><details class="ui-disclosure"><summary>Reference photo</summary><div class="dropzone" data-drop="photo"><span>PNG, JPEG or WebP, up to 10 MB. Stays on this device.</span><button type="button" class="ui-press" data-action="photo">Choose photo</button><input id="photo-file" class="hidden" type="file" accept="image/png,image/jpeg,image/webp"><div id="reference"></div></div><p class="field-help">Use the photo as a reference. Confirm construction and enter measured dimensions; a photo alone does not establish fit.</p></details></section><section class="settings-section" id="measurement-section"></section><section class="settings-section" id="options-section"></section></div><div class="settings-lower"><section class="settings-section"><details class="ui-disclosure" open><summary>Print & export</summary><div class="field"><label for="format">PDF layout</label><select id="format"><option value="tiled" ${S.format==='tiled'?'selected':''}>Tiled sheets for home printing</option><option value="a0" ${S.format==='a0'?'selected':''}>A0 copyshop sheets</option><option value="full" ${S.format==='full'?'selected':''}>One full-size sheet per piece</option></select></div><div class="field"><label for="paper">Home printer paper</label><select id="paper"><option value="letter" ${S.paper==='letter'?'selected':''}>US Letter (8.5 × 11 in)</option><option value="a4" ${S.paper==='a4'?'selected':''}>A4 (210 × 297 mm)</option></select></div><div class="field"><label for="sa">Seam allowance (mm)</label><input class="ui-field" type="number" id="sa" min="3" max="30" step="0.5" value="${S.sa}"></div><p class="field-help">Print at actual size. The PDF includes a 100 mm calibration square, assembly map, cut labels and sewing notes.</p></details><details class="ui-disclosure"><summary>Project notes</summary><label class="sr-only" for="notes">Project notes</label><textarea id="notes" maxlength="4000" placeholder="Fabric, changes, fitting notes…">${e(S.notes)}</textarea><p class="field-help">Notes are included in the PDF sewing guide.</p></details></section></div></div><div class="generate-region"><button class="primary ui-press ui-press--on-dark" id="generate" type="submit">${icon('download')}<span>Generate PDF</span></button><button type="button" class="ui-press secondary-generate" data-action="calculate">${icon('pattern')}Calculate pieces</button><div id="progress" class="progress hidden" role="status"><span id="progress-text"></span><progress id="progress-bar"></progress><button type="button" class="quiet ui-press small" data-action="cancel">Cancel export</button></div><div id="form-message" class="message error hidden" role="alert"></div></div></form></aside>
  <section class="workspace" aria-label="Pattern canvas"><header class="canvas-header"><div><h1 id="project-heading">${e(S.title||BY_ID[S.design].name)}</h1><p id="draft-state">Enter measurements to calculate your pattern.</p></div><div class="canvas-tools" aria-label="Canvas controls"><button type="button" class="ui-press" data-action="zoom-out" aria-label="Zoom out">${icon('minus')}</button><output id="zoom-label" aria-label="Canvas zoom">Fit</output><button type="button" class="ui-press" data-action="zoom-in" aria-label="Zoom in">${icon('plus')}</button><button type="button" class="ui-press" data-action="fit">${icon('fit')}Fit</button><button type="button" class="ui-press" data-action="all">All pieces</button></div></header><div class="canvas-viewport" id="viewport"><div class="empty-canvas"><div class="empty-inner">${icon('pattern')}<h2>Your cutting table</h2><p>Choose a construction, enter its measurements, and generate the real pattern pieces.</p></div></div></div><div class="canvas-caption"><span id="canvas-info">Screen zoom never changes the print scale.</span><div class="row"><button type="button" class="quiet ui-press small" data-action="svg">Export SVG</button><button type="button" class="quiet ui-press small" data-action="project-json">Export project</button></div></div><section id="download-result" class="settings-section hidden" aria-label="Generated PDF"><h2 id="download-title"></h2><p id="download-status" class="small muted"></p><div id="download-actions" class="download-actions"></div></section></section>
  <aside class="piece-panel" id="piece-panel" aria-label="Pattern pieces"><h2>Pieces</h2><p class="piece-stats">No draft yet</p><div class="piece-list"></div><details class="ui-disclosure"><summary>Fabric & construction</summary><p id="fabric-note" class="cut-note"></p><p class="small muted">Sew a test version before using final fabric. Pattern geometry cannot verify physical fit.</p></details></aside></main>
  <footer class="statusbar"><span id="status" role="status">Engine ready on this device</span><span id="storage-status">Draft saves on this device</span></footer><dialog class="modal ui-pop-in" id="dialog" aria-labelledby="dialog-title"></dialog><div id="toast" class="toast hidden" role="status"></div>`;
  renderFields();renderCanvas();renderPieces();renderDownload();
}
function renderFields(){
  const d=BY_ID[S.design];$('#design-info').textContent=d.info;$('#fabric-note').textContent=d.fabric;
  $('#measurement-section').innerHTML=`<div class="section-header"><h2>${d.measurements.length?'Measurements':'Dimensions'}</h2>${d.measurements.length?`<span class="small muted">${d.measurements.length} required</span>`:''}</div>${d.measurements.length?`<div class="measurement-grid">${d.measurements.map(k=>numField(k,measurementLabel(k),S.measurements[k],{unit:k==='shoulderSlope'?'degrees':'',help:measurementHelp(k)})).join('')}</div><details class="ui-disclosure"><summary>How to measure</summary><dl class="measure-help">${d.measurements.map(k=>`<div><dt>${e(measurementLabel(k))}</dt><dd>${e(measurementHelp(k))}</dd></div>`).join('')}</dl></details>`:`<p class="small muted">${d.id==='panel'?'Add and size the pieces below.':'Set the finished sizes below. No body measurements are needed.'}</p>`}`;
  $('#options-section').innerHTML=`<div class="section-header"><h2>${d.id==='panel'?'Custom pieces':'Construction settings'}</h2></div>${optionsFor(d).map(o=>{
    const v=S.options[o.key]??o.value;
    if(o.unit==='boolean')return `<div class="field switch-label"><label for="option-${o.key}">${e(o.label)}</label><input type="checkbox" id="option-${o.key}" data-option="${o.key}" ${v?'checked':''}></div>`;
    if(o.unit==='select')return `<div class="field"><label for="option-${o.key}">${e(o.label)}</label><select id="option-${o.key}" data-option="${o.key}">${o.choices.map(c=>`<option ${String(v)===String(c)?'selected':''}>${e(c)}</option>`).join('')}</select></div>`;
    return numField(o.key,o.label,v,{attr:'option',unit:['%','count','degrees'].includes(o.unit)?o.unit:'',min:o.unit==='mm'?o.min/unitFactor():o.min,max:o.unit==='mm'?o.max/unitFactor():o.max});
  }).join('')|| (d.id==='panel'?customMarkup():'<p class="small muted">This construction uses the entered measurements and seam allowance.</p>')}`;
}
function customMarkup(){return `<p class="small muted">Coordinates use millimetres. Polygon points scale to the entered width and height.</p>${S.custom.map((c,i)=>`<div class="custom-piece"><div class="row"><strong>Piece ${i+1}</strong><button type="button" class="quiet ui-press" data-remove-piece="${i}" aria-label="Remove piece ${i+1}">${icon('trash')}</button></div><div class="field"><label for="custom-${i}-name">Name</label><input id="custom-${i}-name" data-custom="${i}" data-key="name" value="${e(c.name)}" maxlength="60"></div><div class="field"><label for="custom-${i}-shape">Shape</label><select id="custom-${i}-shape" data-custom="${i}" data-key="shape">${['rectangle','ellipse','polygon'].map(s=>`<option value="${s}" ${c.shape===s?'selected':''}>${s}</option>`).join('')}</select></div><div class="options-grid">${['width','height','count'].map(k=>`<div><label for="custom-${i}-${k}">${k==='count'?'Cut quantity':k+' (mm)'}</label><input id="custom-${i}-${k}" type="number" min="1" max="10000" data-custom="${i}" data-key="${k}" value="${e(c[k])}"></div>`).join('')}</div>${c.shape==='polygon'?`<div class="field"><label for="custom-${i}-points">Polygon coordinates: x,y; x,y; …</label><textarea class="custom-coordinates" id="custom-${i}-points" data-custom="${i}" data-key="points">${e((c.points||[[0,0],[300,0],[200,400],[0,400]]).map(p=>p.join(',')).join('; '))}</textarea></div>`:''}<div class="field"><label for="custom-${i}-note">Construction note</label><input id="custom-${i}-note" data-custom="${i}" data-key="note" maxlength="300" value="${e(c.note||'')}"></div></div>`).join('')}<button class="ui-press" type="button" data-action="add-piece">${icon('plus')}Add piece</button>`;}
function renderCanvas(fit=true){
  const v=$('#viewport');if(!S.result)return;
  const p=S.selected>=0?S.result.pieces[S.selected]:S.result;
  v.innerHTML=`<div class="paper" id="pattern-paper" aria-label="${e(p.name||S.result.title)} calculated pattern">${p.svg}</div>`;
  if(fit)S.zoom=Math.min(1,(v.clientWidth-48)/p.width,(Math.max(360,v.clientHeight)-48)/p.height);
  applyZoom();$('#canvas-info').textContent=`${p.width.toFixed(1)} × ${p.height.toFixed(1)} mm ${S.selected<0?'layout':'piece bounds'}`;
}
function applyZoom(){const p=S.selected>=0?S.result?.pieces[S.selected]:S.result;if(!p||!$('#pattern-paper'))return;$('#pattern-paper').style.width=p.width*S.zoom+'px';$('#pattern-paper').style.height=p.height*S.zoom+'px';$('#zoom-label').textContent=(S.zoom*100).toFixed(0)+'%';}
function renderPieces(){
  if(!S.result)return;
  const d=S.result;
  $('#piece-panel').innerHTML=`<h2>Pieces</h2><p class="piece-stats">${d.pieces.length} pieces<br>${tilePlan(d).length} ${S.format==='a0'?'A0':S.format==='full'?'full-size':S.paper==='a4'?'A4':'Letter'} pattern sheets</p><div class="piece-list">${d.pieces.map((p,i)=>`<button type="button" class="piece-button ui-press" data-piece="${i}" aria-pressed="${S.selected===i}"><span class="piece-number">${i+1}</span><span><strong>${e(p.name)}</strong><small>${p.width.toFixed(0)} × ${p.height.toFixed(0)} mm</small></span></button>`).join('')}</div>${S.selected>=0?`<p class="cut-note">${e(d.pieces[S.selected].cut)}${d.pieces[S.selected].note?'<br>'+e(d.pieces[S.selected].note):''}</p>`:''}<details class="ui-disclosure" open><summary>Draft checks</summary><ul class="checks">${d.checks.map(c=>`<li>${e(c)}</li>`).join('')}</ul></details><details class="ui-disclosure"><summary>Fabric & construction</summary><p id="fabric-note" class="cut-note">${e(d.fabric)}</p><p class="small muted">Sew a test version before using final fabric. Geometry checks do not verify physical fit.</p>${d.source?`<p class="cut-note"><a href="${d.source}" target="_blank" rel="noopener">Full construction guide</a></p>`:''}</details>`;
}
function error(err){
  const box=$('#form-message');box.textContent=err.message||'Generation was interrupted. Your measurements are still here. Try generating again.';box.classList.remove('hidden');
  $$('[aria-invalid=true]').forEach(el=>{el.removeAttribute('aria-invalid');el.removeAttribute('aria-errormessage');});
  for(const k of err.fields||[]){const input=$(`#measure-${k}`)||$(`#option-${k}`)||$(`#${k}`);if(input){input.setAttribute('aria-invalid','true');input.setAttribute('aria-errormessage','form-message');}}
  const target=$('[aria-invalid=true]');target?.focus();status('Check the highlighted fields');
}
function progress(stage,completed,total){$('#progress').classList.remove('hidden');$('#progress-text').textContent=total?`${stage}: ${completed} of ${total}`:stage;const bar=$('#progress-bar');if(total){bar.max=total;bar.value=completed;}else bar.removeAttribute('value');}
const yieldPaint=()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));
async function run(pdf=true){
  if(S.busy)return;
  S.busy=true;S.controller=new AbortController();const rev=S.revision,req=snapshot();
  $('#form-message').classList.add('hidden');$$('[aria-invalid=true]').forEach(el=>el.removeAttribute('aria-invalid'));
  $('#generate').disabled=true;$('#generate').setAttribute('aria-busy','true');$('#generate span').textContent='Drafting pieces…';
  $$('[data-action=calculate]').forEach(b=>b.disabled=true);
  try{
    progress('Calculating pattern geometry');await yieldPaint();
    if(S.controller.signal.aborted)return;
    const result=draft(req);
    if(rev!==S.revision){status('Settings changed during drafting. Generate again.');return;}
    S.result=result;S.draftRev=rev;S.selected=-1;renderCanvas();renderPieces();$('#draft-state').classList.remove('stale');$('#draft-state').textContent='Calculated from your measurements';$('#project-heading').textContent=result.title;
    if(matchMedia('(max-width: 759px)').matches)$('.workspace').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
    status(`${result.pieces.length} real pattern pieces calculated`);
    if(!pdf){toast('Pattern pieces updated');return;}
    $('#generate span').textContent='Building PDF…';await yieldPaint();
    const output=await makePDF(result,{signal:S.controller.signal,onProgress:p=>progress(p.stage,p.completed,p.total)});
    if(rev!==S.revision){status('Settings changed during export. Generate again for the current measurements.');return;}
    if(S.pdf)URL.revokeObjectURL(S.pdf.url);
    S.pdf={...output,url:URL.createObjectURL(new Blob([output.bytes],{type:'application/pdf'}))};delete S.pdf.bytes;
    renderDownload();downloadURL(S.pdf.url,S.pdf.filename);status(`${output.pages} PDF pages ready`);toast('PDF generated. Your download is ready.');
  }catch(err){if(err.name==='AbortError'){status('Export cancelled. Your draft is preserved.');toast('Export cancelled');}else error(err);}
  finally{S.busy=false;$('#generate').disabled=false;$('#generate').removeAttribute('aria-busy');$('#generate span').textContent='Generate PDF';$$('[data-action=calculate]').forEach(b=>b.disabled=false);$('#progress').classList.add('hidden');}
}
function renderDownload(){if(!S.pdf)return;$('#download-result').classList.remove('hidden');$('#download-title').textContent=`PDF ready: ${S.pdf.pages} pages`;$('#download-status').textContent=`${S.pdf.sheets} pattern sheets plus the print check and sewing guide. Print at actual size.`;$('#download-actions').innerHTML=`<a class="button primary ui-press" href="${S.pdf.url}" download="${e(S.pdf.filename)}">${icon('download')}Download PDF</a><a class="button ui-press" href="${S.pdf.url}" target="_blank" rel="noopener">Open PDF for printing</a>`;}
function downloadURL(url,name){const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();}
function downloadBlob(body,type,name){const url=URL.createObjectURL(new Blob([body],{type}));downloadURL(url,name);setTimeout(()=>URL.revokeObjectURL(url),60000);}
function projectExport(){downloadBlob(JSON.stringify({format:'pattern-engine',version:VERSION,project:snapshot()},null,2),'application/json',(S.title||BY_ID[S.design].name).replace(/[^\w-]+/g,'-')+'.pattern.json');toast('Project backup downloaded');}
function getProjects(){try{return JSON.parse(localStorage.getItem(projectsKey)||'[]');}catch{return memoryProjects;}}
function save(){
  const all=getProjects(),p={id:S.projectId||crypto.randomUUID?.()||String(Date.now()),name:S.title||BY_ID[S.design].name,date:new Date().toISOString(),project:snapshot()};
  const index=all.findIndex(x=>x.id===p.id);if(index<0)all.unshift(p);else all[index]=p;S.projectId=p.id;memoryProjects=all;
  try{localStorage.setItem(projectsKey,JSON.stringify(all));toast('Project saved on this device');}catch{toast('Browser storage unavailable. Downloading a project backup.');projectExport();}persist();
}
function modal(title,body){lastTrigger=document.activeElement;const el=$('#dialog');el.innerHTML=`<header><h2 id="dialog-title">${e(title)}</h2><button type="button" class="quiet ui-press" data-action="close" aria-label="Close">${icon('close')}</button></header>${body}`;el.showModal();}
function openProjects(){const all=getProjects();modal('Open project',`${all.length?all.map(p=>`<div class="project-entry"><button class="quiet ui-press" type="button" data-open-project="${e(p.id)}">${e(p.name)}</button><span class="small muted">${e(new Date(p.date).toLocaleDateString())}</span></div>`).join(''):'<p>No saved projects on this device yet.</p>'}<div class="dropzone" data-drop="project"><span>Drop a Pattern Engine JSON project here.</span><button type="button" class="ui-press" data-action="import">Choose project file</button><span class="muted">JSON, up to 1 MB</span><input type="file" id="project-file" class="hidden" accept=".json,application/json"></div><div id="import-message" class="message error hidden" role="alert"></div>`);}
function close(){const el=$('#dialog');el.close();lastTrigger?.focus();}
function loadProject(p,id){
  if(!p||!BY_ID[p.design]||!p.measurements||typeof p.measurements!=='object'||Array.isArray(p.measurements)||!p.options||typeof p.options!=='object'||Array.isArray(p.options)||typeof p.title!=='string'||(p.custom!==undefined&&(!Array.isArray(p.custom)||p.custom.length>40||p.custom.some(c=>!c||typeof c.name!=='string'||!['rectangle','ellipse','polygon'].includes(c.shape)))))throw new Error('This file is not a supported Pattern Engine project. Choose a version 3 project JSON file.');
  const next=blank();for(const key of Object.keys(next))if(p[key]!==undefined)next[key]=p[key];
  if(!['cm','in'].includes(next.units)||!['letter','a4'].includes(next.paper)||!['tiled','a0','full'].includes(next.format))throw new Error('This project contains unsupported units or paper settings.');
  if(S.pdf)URL.revokeObjectURL(S.pdf.url);Object.assign(S,next,{revision:S.revision+1,result:null,pdf:null,selected:-1,projectId:id||null});shell();persist();toast('Project opened. Generate to calculate its pattern.');
}
async function importFile(file){try{if(file.size>1024*1024)throw new Error('Project file exceeds 1 MB. Choose a smaller JSON backup.');const data=JSON.parse(await file.text());if(data.format!=='pattern-engine'||!data.project)throw new Error('Choose a Pattern Engine project JSON backup.');loadProject(data.project);}catch(err){const el=$('#import-message');if(el){el.textContent=err.message;el.classList.remove('hidden');}else error(err);}}
async function photoFile(file){try{if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('Choose a PNG, JPEG or WebP reference photo.');if(file.size>10*1024*1024)throw new Error('Choose a photo smaller than 10 MB.');if(referenceURL)URL.revokeObjectURL(referenceURL);referenceURL=URL.createObjectURL(file);$('#reference').innerHTML=`<img class="reference-image" src="${referenceURL}" alt="Your sewing reference"><button type="button" class="quiet ui-press" data-action="remove-photo">Remove photo</button>`;toast('Reference photo added on this device');}catch(err){error(err);}}
async function downloadTool(){
  try{
    if(location.protocol==='file:'){downloadBlob('<!doctype html>\n'+document.documentElement.outerHTML,'text/html','Pattern-Engine.html');toast('Standalone app saved');return;}
    const response=await fetch('./download/pattern-engine.html');if(!response.ok)throw new Error('Unable to download the app. Your pattern engine still works here. Try the download again when online.');
    const body=await response.blob();downloadBlob(body,'text/html','Pattern-Engine.html');toast('App downloaded. Open the HTML file to work offline.');
  }catch(err){error(err);}
}
function help(){modal('Using Pattern Engine',`<ol><li>Choose the construction you want. Enter your own body measurements, or set finished dimensions for toys, bags and home projects.</li><li>Choose your seam allowance and paper layout. Generate PDF calculates the pieces and downloads the print file.</li><li>Print the calibration page at actual size. Its square must measure exactly 100 mm. Tape each piece’s sheets using the row and column labels and 5 mm overlap.</li><li>Sew a test version and adjust fit before using final fabric.</li></ol><p><b>Offline use:</b> Download app saves a complete HTML application. Open it in Chrome, Edge, Firefox or Safari. The drafting engine, garment algorithms and vector PDF exporter are built in.</p><button type="button" class="ui-press primary" data-action="download-tool">${icon('download')}Download app</button><p><b>Custom pieces:</b> add rectangles, ellipses or polygon coordinates in millimetres. Pattern Engine adds cut outlines, seam allowance and grain marks. You supply the construction plan for custom assemblies.</p><p><b>Scope:</b> the listed construction types are implemented. A photograph or description cannot establish arbitrary garment geometry or guarantee physical fit. Stretch gloves use a simple knit construction; the tailored jacket uses Jaeger’s full garment draft.</p><p><b>Your work:</b> measurements and notes stay on your device. Save project keeps browser-local copies. Export project makes a portable JSON backup.</p><p><b>Other designs:</b> garment and soft-toy geometry incorporates the MIT-licensed FreeSewing 4.10.2 collection. Detailed construction references are available beside each applicable draft.</p><details class="ui-disclosure"><summary>Third-party notices</summary><pre style="white-space:pre-wrap;font-size:12px;overflow-wrap:anywhere">${e(notices)}</pre></details><footer>Pattern Engine ${VERSION}. <a href="https://github.com/FuzzyMediaco/Pattern-Engine" target="_blank" rel="noopener">Source code</a></footer>`);}
shell();globalThis.BetterUI.init(document);
document.addEventListener('submit',ev=>{if(ev.target.id==='pattern-form'){ev.preventDefault();run(true);}});
document.addEventListener('input',ev=>{
 const t=ev.target;
 if(t.matches('[data-measure]')){const key=t.dataset.measure;if(t.value==='')delete S.measurements[key];else S.measurements[key]=Number(t.value)*(key==='shoulderSlope'?1:unitFactor());changed();}
 else if(t.matches('[data-option]')){const o=optionsFor(BY_ID[S.design]).find(o=>o.key===t.dataset.option);S.options[o.key]=o.unit==='boolean'?t.checked:o.unit==='select'?t.value:Number(t.value)*(o.unit==='mm'?unitFactor():1);changed();}
 else if(t.id==='title'){S.title=t.value;$('#project-heading').textContent=t.value||BY_ID[S.design].name;changed();}
 else if(t.id==='notes'){S.notes=t.value;changed();}
 else if(t.id==='sa'){S.sa=Number(t.value);changed();}
 else if(t.matches('[data-custom]')){const c=S.custom[Number(t.dataset.custom)],key=t.dataset.key;if(key==='points'){c.points=t.value.split(';').map(p=>p.split(',').map(Number));}else c[key]=['width','height','count'].includes(key)?Number(t.value):t.value;changed();}
 t.removeAttribute('aria-invalid');
});
document.addEventListener('change',ev=>{
 const t=ev.target;
 if(t.id==='design'){S.design=t.value;S.title='';S.options={};S.sa=BY_ID[S.design].defaultSa??10;$('#sa').value=S.sa;changed();$('#title').value='';$('#title').placeholder=BY_ID[S.design].name;$('#project-heading').textContent=BY_ID[S.design].name;renderFields();$('#form-message').classList.add('hidden');}
 else if(t.id==='paper'||t.id==='format'){S[t.id]=t.value;changed();}
 else if(t.id==='project-file'&&t.files[0])importFile(t.files[0]);
 else if(t.id==='photo-file'&&t.files[0])photoFile(t.files[0]);
 else if(t.dataset.key==='shape'){if(t.value==='polygon'&&!S.custom[Number(t.dataset.custom)].points)S.custom[Number(t.dataset.custom)].points=[[0,0],[300,0],[200,400],[0,400]];renderFields();}
});
document.addEventListener('click',async ev=>{
 const t=ev.target.closest('button');if(!t)return;
 if(t.dataset.unit){S.units=t.dataset.unit;changed();$$('[data-unit]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.unit===S.units)));renderFields();return;}
 if(t.dataset.piece!==undefined){S.selected=Number(t.dataset.piece);renderCanvas();renderPieces();return;}
 if(t.dataset.removePiece!==undefined){S.custom.splice(Number(t.dataset.removePiece),1);changed();renderFields();return;}
 if(t.dataset.openProject){const p=getProjects().find(p=>p.id===t.dataset.openProject);if(p){close();loadProject(p.project,p.id);}return;}
 switch(t.dataset.action){
 case 'new':if(S.result||S.title||Object.keys(S.measurements).length)save();if(S.pdf)URL.revokeObjectURL(S.pdf.url);Object.assign(S,blank(),{result:null,pdf:null,projectId:null,revision:S.revision+1,selected:-1});shell();persist();toast('New project opened');break;
 case 'open':openProjects();break;case 'save':save();break;case 'download-tool':downloadTool();break;case 'help':help();break;case 'close':close();break;
 case 'calculate':run(false);break;case 'cancel':S.controller?.abort();break;
 case 'zoom-in':S.zoom=Math.min(8,S.zoom*1.3);applyZoom();break;case 'zoom-out':S.zoom=Math.max(.015,S.zoom/1.3);applyZoom();break;
 case 'fit':renderCanvas();break;case 'all':S.selected=-1;renderCanvas();renderPieces();break;
 case 'project-json':projectExport();break;
 case 'svg':try{if(!S.result||S.draftRev!==S.revision){S.result=draft(snapshot());S.draftRev=S.revision;S.selected=-1;renderCanvas();renderPieces();}downloadBlob(S.result.svg,'image/svg+xml',(S.title||BY_ID[S.design].name).replace(/[^\w-]+/g,'-')+'.svg');toast('Full-size SVG downloaded');}catch(err){error(err);}break;
 case 'import':$('#project-file').click();break;case 'photo':$('#photo-file').click();break;case 'remove-photo':URL.revokeObjectURL(referenceURL);referenceURL='';$('#reference').innerHTML='';break;
 case 'add-piece':S.custom.push({name:'Piece '+(S.custom.length+1),shape:'rectangle',width:300,height:400,count:2});changed();renderFields();break;
 }
});
document.addEventListener('dragover',ev=>{if([...ev.dataTransfer.types].includes('Files')){ev.preventDefault();const zone=ev.target.closest('[data-drop]');$$('[data-drop]').forEach(z=>z.classList.toggle('drag-over',z===zone));}});
document.addEventListener('dragleave',ev=>{if(!ev.relatedTarget)$$('[data-drop]').forEach(z=>z.classList.remove('drag-over'));});
document.addEventListener('drop',ev=>{if(!ev.dataTransfer.files.length)return;ev.preventDefault();$$('[data-drop]').forEach(z=>z.classList.remove('drag-over'));const zone=ev.target.closest('[data-drop]');if(zone?.dataset.drop==='project')importFile(ev.dataTransfer.files[0]);else if(zone?.dataset.drop==='photo')photoFile(ev.dataTransfer.files[0]);else toast('Drop files in the photo or project area. Your draft is preserved.');});
document.addEventListener('paste',ev=>{if(ev.target.matches('input,textarea'))return;const f=[...(ev.clipboardData?.files||[])][0];if(f?.type.startsWith('image/')){ev.preventDefault();photoFile(f);}});
document.addEventListener('keydown',ev=>{if((ev.ctrlKey||ev.metaKey)&&ev.key.toLowerCase()==='s'){ev.preventDefault();save();}});
if('serviceWorker'in navigator&&location.protocol==='https:'&&!globalThis.PATTERN_STANDALONE)navigator.serviceWorker.register('./sw.js').catch(()=>{});
// The exact same engine is available to integrations and to the portable HTML.
globalThis.PatternEngine=Object.freeze({version:VERSION,draft,makePDF,tilePlan,designs:DESIGNS.map(({D,i18n,...d})=>d)});
