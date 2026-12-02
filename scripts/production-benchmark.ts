import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { draftLocalPattern } from '../src/local/construction';
import { solveFabric } from '../src/local/developable/cloth';
import { loftMesh, supportedLoft } from '../src/local/developable/loftAssembly';
import type { ConfirmedDraftSpec } from '../src/types/pattern';

const cases: {id:string;spec:ConfirmedDraftSpec}[] = JSON.parse(readFileSync(process.argv[2], 'utf8'));
Object.assign(globalThis, {DOMParser, XMLSerializer, document: {implementation: new DOMImplementation()}});
const report = (result: number[]) => {
  const ranked = result.sort((a,b)=>a-b);
  return {runs:result.length,medianMs:+ranked[Math.floor(ranked.length/2)].toFixed(1),
    p95Ms:+ranked[Math.ceil(ranked.length*.95)-1].toFixed(1)};
};
const result = cases.map(({id,spec}) => {
  for (let i=0;i<5;i++) draftLocalPattern(spec);
  const times:number[]=[];
  for (let i=0;i<30;i++) {
    const start=performance.now();
    draftLocalPattern(spec);
    times.push(performance.now()-start);
  }
  const shell=supportedLoft(draftLocalPattern(spec));
  if (!shell) return {id,draft:report(times)};
  const mesh=loftMesh(shell);
  for (let i=0;i<5;i++) solveFabric(mesh,'woven');
  const simulation:number[]=[];
  for (let i=0;i<30;i++) simulation.push(solveFabric(mesh,'woven').elapsedMs);
  return {id,draft:report(times),simulation:report(simulation),vertices:mesh.vertices.length/3,triangles:mesh.triangles.length/3};
});
console.log(JSON.stringify({node:process.version,cpu:cpus()[0].model,maxFrames:21,result},null,2));
