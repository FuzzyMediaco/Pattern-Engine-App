import * as esbuild from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
process.chdir(root);
await fs.mkdir('dist',{recursive:true});
await esbuild.build({entryPoints:['studio/browser.mjs'],bundle:true,format:'iife',platform:'browser',target:['chrome110','firefox115','safari16'],outfile:'web/studio.js',minify:true,legalComments:'linked',loader:{'.txt':'text'},define:{'process.env.NODE_ENV':'"production"'},banner:{js:'/* Pattern Engine 3.0.0. Embedded parametric drafting and vector PDF engine. */'}});
await esbuild.build({entryPoints:['studio/studio.css'],bundle:true,outfile:'web/studio.css',minify:true});
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json','.txt':'text/plain; charset=utf-8'};
const names=['index.html','studio.js','studio.js.LEGAL.txt','studio.css','sw.js','manifest.webmanifest','favicon.svg','icon-180.png','icon-192.png','icon-512.png','icon-maskable-512.png'];
const assets={};for(const name of names){const bytes=await fs.readFile('web/'+name);assets['/'+name]={body:bytes.toString(name.endsWith('.png')?'base64':'utf8'),type:types[path.extname(name)],...(name.endsWith('.png')?{base64:true}:{})};}
if(process.env.PATTERN_QA_LAYOUT==='1')assets['/_test/layout']={body:await fs.readFile('tests/layout.html','utf8'),type:'text/html; charset=utf-8'};
await fs.writeFile('dist/assets.generated.mjs','export const assets='+JSON.stringify(assets)+';\n');
await esbuild.build({entryPoints:['studio/cloudflare-worker.mjs'],bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:'dist/worker.mjs',minify:true,legalComments:'none',define:{'process.env.NODE_ENV':'"production"','__PATTERN_SOURCE_SHA__':JSON.stringify(process.env.PATTERN_SOURCE_SHA||'local')}});
const {portableHTML}=await import('../studio/cloudflare-worker.mjs?build='+Date.now());
await fs.writeFile('dist/Pattern-Engine.html',portableHTML());
const manifest={version:'3.0.0',files:{}};
for(const name of ['web/index.html','web/studio.js','web/studio.css','dist/worker.mjs','dist/Pattern-Engine.html']){const b=await fs.readFile(name);manifest.files[name]={bytes:b.length,sha256:crypto.createHash('sha256').update(b).digest('hex')};}
await fs.writeFile('dist/build-manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify(manifest,null,2));
