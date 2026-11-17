import { draft, InputError } from './draft.mjs';
import { makePDF } from './pdf.mjs';
import { DESIGNS, VERSION, optionsFor } from './catalog.mjs';
import { assets } from '../dist/assets.generated.mjs';

const security={
 'X-Content-Type-Options':'nosniff',
 'Referrer-Policy':'no-referrer',
 'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
 'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'self'; object-src 'none'; base-uri 'self'",
};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...security,'Content-Type':'application/json','Cache-Control':'no-store'}});
export function portableHTML(){
  return assets['/index.html'].body.replace(/<link[^>]+href="\.\/(?:favicon\.svg|manifest\.webmanifest)"[^>]*>/g,'')
   .replace(/<link[^>]+href="\.\/studio\.css"[^>]*>/,()=>'<style>'+assets['/studio.css'].body+'</style>')
   .replace(/<script src="\.\/studio\.js" defer><\/script>/,'')
   .replace('</body>',()=>'<script>globalThis.PATTERN_STANDALONE=true;\n'+assets['/studio.js'].body.replace(/<\/script/gi,'<\\/script')+'</script></body>');
}
async function readJSON(request){
  if(!request.headers.get('content-type')?.includes('application/json'))throw new InputError('Send JSON with Content-Type application/json.');
  const reader=request.body?.getReader();if(!reader)throw new InputError('Enter a pattern request.');
  const chunks=[];let bytes=0;
  while(true){const{value,done}=await reader.read();if(done)break;bytes+=value.length;if(bytes>98304){await reader.cancel();throw new InputError('Pattern requests must be smaller than 96 KB.');}chunks.push(value);}
  const body=new Uint8Array(bytes);let offset=0;for(const c of chunks){body.set(c,offset);offset+=c.length;}
  try{return JSON.parse(new TextDecoder().decode(body));}catch{throw new InputError('The pattern request must contain valid JSON.');}
}
export default {
 async fetch(request){
  const path=new URL(request.url).pathname;
  try{
   if(path==='/api/health')return json({status:'ok',version:VERSION,sourceRevision:typeof __PATTERN_SOURCE_SHA__==='string'?__PATTERN_SOURCE_SHA__:'local',engine:'embedded-parametric',offlineGeneration:true,designCount:DESIGNS.length,exports:['letter','a4','a0','full-size-pdf','svg']});
   if(path==='/api/catalog')return json({version:VERSION,designs:DESIGNS.map(({D,i18n,options,...d})=>({...d,options:optionsFor({D,options}).map(({config,...o})=>o)}))});
   if(['/api/pattern','/api/preview'].includes(path)){
    if(request.method!=='POST')return json({detail:'Use POST with a pattern JSON request.'},405);
    const raw=await readJSON(request),result=draft(raw);
    if(path==='/api/preview')return json(result);
    const output=await makePDF(result);
    return new Response(output.bytes,{headers:{...security,'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${output.filename}"`,'Cache-Control':'no-store','X-Pattern-Pages':String(output.pages),'X-Pattern-Pieces':String(result.pieces.length),'X-Pattern-Version':VERSION}});
   }
   if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405,headers:security});
   if(path==='/download/pattern-engine.html'){
    const body=portableHTML();return new Response(request.method==='HEAD'?null:body,{headers:{...security,'Content-Type':'text/html; charset=utf-8','Content-Disposition':'attachment; filename="Pattern-Engine.html"','Cache-Control':'no-cache'}});
   }
   const asset=assets[path==='/'?'/index.html':path];
   if(!asset)return new Response('Not found',{status:404,headers:security});
   const body=asset.base64?Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0)):asset.body;
   return new Response(request.method==='HEAD'?null:body,{headers:{...security,'Content-Type':asset.type,'Cache-Control':path.endsWith('.html')||path==='/'||path.endsWith('sw.js')?'no-cache':'public, max-age=0, must-revalidate','X-Pattern-Version':VERSION}});
  }catch(err){
   if(err instanceof InputError)return json({detail:err.message,fields:err.fields},422);
   console.error(JSON.stringify({event:'pattern-request-failed',name:err.name}));
   return json({detail:'The export was interrupted. Your browser can generate the same pattern locally. Recheck the inputs and try again.'},500);
  }
 }
};
