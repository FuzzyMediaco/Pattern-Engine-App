import { ArrowLeft, Pause, Play } from 'lucide-react';
import { IconButton } from './StudioControls';
import { useEffect, useRef, useMemo, useState } from 'react';
import type { UniversalPatternBundle } from '../types/pattern';
import type { solveFabric } from '../local/developable/cloth';
import { loftMesh, supportedLoft, type StudyMaterial } from '../local/developable/loftAssembly';
import ClothWorker from '../local/developable/cloth.worker?worker&inline';

type Study = ReturnType<typeof solveFabric>;

function draw(canvas:HTMLCanvasElement,result:Study,frame:number,angle:number) {
  const width=canvas.clientWidth,height=canvas.clientHeight;
  if(!width||!height)return;
  const density=Math.min(2,window.devicePixelRatio||1);
  canvas.width=width*density; canvas.height=height*density;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  ctx.scale(density,density);
  const points=result.frames[frame], first=result.frames[0];
  const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(let j=0;j<first.length;j+=3)
    for(let i=0;i<3;i++){
      bounds[i]=Math.min(bounds[i],first[j+i]);bounds[3+i]=Math.max(bounds[3+i],first[j+i]);
    }
  const cx=(bounds[0]+bounds[3])/2,cy=(bounds[1]+bounds[4])/2,cz=(bounds[2]+bounds[5])/2;
  const scale=Math.min(width,height)*0.66/Math.max(0.05,bounds[3]-bounds[0],bounds[4]-bounds[1],bounds[5]-bounds[2]);
  const cos=Math.cos(angle),sin=Math.sin(angle), projected:{x:number;y:number;z:number}[]=[];
  for(let i=0;i<points.length;i+=3){
    const x=points[i]-cx,y=points[i+1]-cy,z=points[i+2]-cz;
    const across=x*cos-z*sin, depth=x*sin+z*cos;
    projected.push({x:width/2+across*scale,y:height*0.47+(-y*0.91+depth*0.4)*scale,z:depth*0.91+y*0.4});
  }
  const faces:{a:number;b:number;c:number;z:number}[]=[];
  for(let i=0;i<result.triangles.length;i+=3){
    const a=result.triangles[i],b=result.triangles[i+1],c=result.triangles[i+2];
    faces.push({a,b,c,z:projected[a].z+projected[b].z+projected[c].z});
  }
  faces.sort((a,b)=>a.z-b.z);
  for(const f of faces){
    const {a,b,c}=f,A=projected[a],B=projected[b],C=projected[c];
    const shade=Math.min(77,Math.max(37,56+f.z*30));
    ctx.fillStyle='hsl(328 26% '+shade+'%)';
    ctx.strokeStyle='hsla(328 31% 28% / 0.25)';
    ctx.lineWidth=0.7;
    ctx.beginPath();ctx.moveTo(A.x,A.y);ctx.lineTo(B.x,B.y);ctx.lineTo(C.x,C.y);ctx.closePath();
    ctx.fill();ctx.stroke();
  }
}

export function LoftSimulation({pattern,onClose}:{pattern:UniversalPatternBundle;onClose:()=>void}) {
  const mesh=useMemo(()=>{
    const plan=supportedLoft(pattern);
    return plan?loftMesh(plan):null;
  },[pattern]);
  const [material,setMaterial]=useState<StudyMaterial>('woven');
  const [result,setResult]=useState<Study>();
  const [error,setError]=useState('');
  const [frame,setFrame]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [angle,setAngle]=useState(0.64);
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    if(!mesh)return;
    setResult(undefined);setFrame(0);setPlaying(false);setError('');
    let worker: Worker;
    try {
      worker=new ClothWorker();
    } catch {
      setError('The fabric calculation could not start on this device.');
      return;
    }
    worker.onmessage=({data})=>{
      if(data.error)setError(data.error);
      else setResult(data.result);
    };
    worker.onerror=()=>setError('The fabric calculation could not start on this device.');
    worker.postMessage({mesh,material});
    return()=>worker.terminate();
  },[mesh,material]);
  useEffect(()=>{
    if(!result || !canvas.current)return;
    const surface=canvas.current;
    draw(surface,result,frame,angle);
    const resize=new ResizeObserver(()=>draw(surface,result,frame,angle));
    resize.observe(surface);
    return()=>resize.disconnect();
  },[angle,frame,result]);
  useEffect(()=>{
    if(!playing||!result)return;
    let index=0;
    const timer=window.setInterval(()=>{
      index++;
      setFrame(index);
      if(index>=result.frames.length-1)setPlaying(false);
    },55);
    return()=>clearInterval(timer);
  },[playing,result]);
  if(!mesh)return null;
  const key='min-h-11 rounded-lg border border-edge bg-paper px-3 text-xs';
  return <section className="absolute inset-0 z-20 flex min-h-0 flex-col overflow-auto bg-tinted p-3" aria-label="Fabric study">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h3 className="font-display text-base font-semibold text-ink">Fabric study</h3>
        <p className="text-xs text-muted">{mesh.filled?'Loose filling and floor contact':'Hangs from the upper seam'} · Approximate simulation</p>
      </div>
      <IconButton label="Back to assembly" onClick={onClose}><ArrowLeft aria-hidden /></IconButton>
    </div>
    <canvas ref={canvas} className="min-h-44 w-full flex-1" aria-label="Simulated stitched fabric shell" />
    <p aria-live="polite" className="pb-1 text-xs text-muted">
      {error||(result?`Largest simulated edge stretch ${result.maxExtension.toFixed(1)}%. ${result.volumeRatio!==undefined?`Volume retained ${Math.round(result.volumeRatio*100)}%. `:''}Sew a sample to check fit.`:'Calculating fabric motion on this device…')}
    </p>
    <div className="flex flex-wrap items-end gap-2">
      <label className="block text-xs">Fabric stiffness
        <select className={key+' block'} value={material} onChange={e=>setMaterial(e.target.value as StudyMaterial)}>
          <option value="supple">Supple</option><option value="woven">Medium woven</option><option value="firm">Firm</option>
        </select>
      </label>
      <IconButton label={playing ? 'Pause' : 'Play drape'} disabled={!result} onClick={()=>{if (!playing) setFrame(0);setPlaying(!playing);}}>
        {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </IconButton>
      <label className="block text-xs">Time <input className="block min-h-11" type="range" min="0" max={result?result.frames.length-1:0}
        value={frame} onChange={e=>{setPlaying(false);setFrame(Number(e.target.value));}} /></label>
      <label className="block text-xs">Rotate <input className="block min-h-11" type="range" min="-3.14" max="3.14" step=".03"
        value={angle} onChange={e=>setAngle(Number(e.target.value))} /></label>
    </div>
  </section>;
}
