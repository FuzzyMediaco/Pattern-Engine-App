import {suggestTrace,views,type ViewLabel} from '../engineering/reference';
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { ArrowUp, Camera, Check, Crop, LoaderCircle, Mic, Paperclip, Pencil, Square, Trash2, Undo2, X } from 'lucide-react';
import { providerNames, resizeReference, transcribeVoiceClip } from '../ai/client';
import type { VisionImage } from '../ai/protocol';
import { ReferenceCrop } from '../components/ReferenceCrop';
import { IconButton, StudioSheet } from '../components/StudioControls';
import { VoiceClip } from '../components/VoiceClip';
import { hasCrossingBoundary } from '../local/offsetBoundaries';
import './composer.css';

type Point = [number, number];
type Sketch = { points: Point[], smooth: boolean, reference?: number };
export type ComposerEntry = { sharePriorWith?:'openai'|'anthropic',text: string, photos: VisionImage[], views?: ViewLabel[], shareTrace?:boolean, sketch?: Point[], aspect?: number, smooth?: boolean };
// Keep a local tracing underlay only as long as its originating form is
// recoverable. It is never added to an Order, transcript or retry journal.
const underlays=new WeakMap<ComposerEntry,{photos:VisionImage[],angles:ViewLabel[],drawing:Sketch}>();
type Props = {
  privateContour?:boolean;
  onSubmit: (entry: ComposerEntry) => void;
  busy: boolean;
  onCancel: () => void;
  provider: 'openai' | 'anthropic' | null;
  voice: boolean;
  compact: boolean;
  initial?: string;
  resume?: ComposerEntry;
  placeholder?: string;
};

const imageSrc = (image: VisionImage) => 'data:image/jpeg;base64,' + image.base64;
const limit = 1500;
async function preparePhoto(src: string) {
  const image = await resizeReference(src);
  if (image.base64.length > 180_000) throw Error('This image is too detailed. Try a smaller crop.');
  return image;
}

async function filePhoto(file: File) {
  if (!/^image\/(jpeg|png|webp|avif|heic|heif)$/i.test(file.type) || file.size > 20 * 1024 * 1024)
    throw Error('Choose a photo under 20 MB. JPEG, PNG and WebP work best.');
  const src = URL.createObjectURL(file);
  try { return await preparePhoto(src); }
  catch (error) {
    if (error instanceof DOMException) throw Error('This browser could not open the photo. Try a JPEG.');
    throw error;
  }
  finally { URL.revokeObjectURL(src); }
}

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function turn(a: Point,b: Point,c: Point) {
  return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
}

function midpoint(a: Point,b: Point): Point { return [(a[0]+b[0])/2,(a[1]+b[1])/2]; }

// Match the compiler's quadratic midpoint construction while the maker edits.
function contourPath(points: Point[],smooth: boolean) {
  if (points.length<2) return '';
  if (!smooth || points.length<3) return 'M'+points.join(' L')+' Z';
  return 'M'+midpoint(points.at(-1)!,points[0])+points.map((p,i)=>
    ' Q'+p+' '+midpoint(p,points[(i+1)%points.length])).join('')+' Z';
}

// Remove tiny pointer movements before fitting the perimeter. Preserve corners by
// removing the point with the smallest deviation from its neighbors first.
function simplify(points: Point[]) {
  const result = points.slice();
  while (result.length > 5) {
    let best = Infinity, remove = 0;
    for (let i=0; i<result.length; i++) {
      const a=result[(i+result.length-1)%result.length], b=result[i], c=result[(i+1)%result.length];
      const error = Math.abs(turn(a,b,c)) / Math.max(.01, distance(a,c));
      const cost = Math.min(error, distance(a,b) / 3, distance(b,c) / 3);
      if (cost < best) { best=cost; remove=i; }
    }
    if (result.length <= 44 && best>3.8) break;
    result.splice(remove, 1);
  }
  return result;
}

function normalize(points: Point[]) {
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  const x=Math.min(...xs), y=Math.min(...ys);
  const w=Math.max(...xs)-x, h=Math.max(...ys)-y;
  if (points.length<3 || w<24 || h<24) throw Error('Draw a wider area with at least three corners.');
  if (points.length>44) throw Error('Finish the stroke before continuing.');
  if (points.some((a,i)=>distance(a, points[(i+1)%points.length])<2))
    throw Error('Two points overlap. Move one of them or undo the last point.');
  if (hasCrossingBoundary(points.map(([x,y])=>({x,y}))))
    throw Error('The outline crosses itself. Move a point to untangle it.');
  const area=Math.abs(points.reduce((sum,p,i)=>sum+turn([0,0],p,points[(i+1)%points.length]),0));
  if (area<.001) throw Error('Draw an outline that encloses an area.');
  const outline=points.slice();
  // Populate the contour schema for shapes with only three or four corners.
  while (outline.length<5) {
    const lengths=outline.map((p,i)=>distance(p,outline[(i+1)%outline.length]));
    const longest=lengths.indexOf(Math.max(...lengths));
    outline.splice(longest+1,0,midpoint(outline[longest],outline[(longest+1)%outline.length]));
  }
  return { sketch: outline.map(([px,py]):Point=>[(px-x)/w,(py-y)/h]), aspect:w/h };
}

function SketchSheet({ current, images, onClose, onUse }: {
  current?: Sketch, images: VisionImage[], onClose: ()=>void, onUse: (sketch: Sketch)=>void,
}) {
  const [points, setPoints] = useState<Point[]>(current?.points ?? []);
  const [smooth, setSmooth] = useState(current?.smooth ?? false);
  const [reference, setReference] = useState(current?.reference??0);
  const source=images[reference];
  const [estimate,setEstimate]=useState<{source:VisionImage;points?:Point[]}>();
  useEffect(()=>{
    if(!source)return;
    let active=true;
    void suggestTrace(source).then(raw=>{
      if(!active)return;
      const points=raw&&simplify(raw);
      if(points)normalize(points);
      setEstimate({source,points});
    }).catch(()=>{if(active)setEstimate({source})});
    return ()=>{active=false};
  },[source]);
  const [error, setError] = useState('');
  const [cursor, setCursor] = useState<Point>();
  const drag = useRef<{id:number, move:number, start:Point[], path:Point[], rect:DOMRect} | null>(null);
  // Hold a single coordinate frame through each stroke even if the browser's
  // keyboard or sheet transition moves the containing element during drawing.
  const position = (e: PointerEvent<SVGSVGElement>,rect:DOMRect):Point => {
    return [Math.min(500, Math.max(0, 500*(e.clientX-rect.left)/rect.width)),
      Math.min(500, Math.max(0, 500*(e.clientY-rect.top)/rect.height))];
  };
  const close = (path: Point[]) => path.length>3 && distance(path[0],path.at(-1)!)<12 ? path.slice(0,-1) : path;
  function apply() {
    const contour=close(points);
    try { normalize(contour); onUse({points:contour,smooth,reference}); }
    catch (e) { setError((e as Error).message); }
  }
  return <StudioSheet title={images.length ? 'Trace your shape' : 'Draw your shape'} onClose={onClose}
    className="atc-sheet" footer={<>
      <div className="atc-row">
        <IconButton label="Undo point" tip="above" disabled={!points.length} onClick={()=>{setError('');setPoints(points.slice(0,-1));}}><Undo2/></IconButton>
        <IconButton label="Clear drawing" tip="above" disabled={!points.length} onClick={()=>{setPoints([]);setSmooth(false);setError('');}}><Trash2/></IconButton>
      </div>
      <button type="button" className="atc-apply" disabled={points.length<3} onClick={apply}><Check size={17}/> Use outline</button>
    </>}>
    <p id="atc-draw-help">Draw the perimeter or tap each corner. The last point joins the first. Drag a point to refine it.</p>
    {images.length>1 && <div className="atc-row">{images.map((image,i)=>
      <button type="button" className="atc-source" key={i} aria-pressed={reference===i}
        aria-label={'Trace photo '+(i+1)} onClick={()=>{setReference(i);setError('')}}>
        <img alt="" src={imageSrc(image)}/>
      </button>)}</div>}
    {source&&<button type="button" className="atc-trace"
      disabled={points.length>0||estimate?.source!==source}
      onClick={()=>{
        if(!estimate?.points){setError('The edge is unclear. Crop to one complete shape or trace it by hand.');return}
        setError('');setPoints(estimate.points);
      }}>Suggest outline on device</button>}
    {error && <p role="alert">{error}</p>}
    <svg className="atc-board" viewBox="0 0 500 500" role="application" tabIndex={0}
      aria-label="Outline editor. Arrow keys move the cursor, Space adds a point and Backspace removes one."
      aria-describedby="atc-draw-help"
      onKeyDown={event=>{
        const [x,y]=cursor ?? [250,250];
        const step=event.shiftKey?25:5;
        switch(event.key) {
          case 'ArrowLeft':setCursor([Math.max(0,x-step),y]);break;
          case 'ArrowRight':setCursor([Math.min(500,x+step),y]);break;
          case 'ArrowUp':setCursor([x,Math.max(0,y-step)]);break;
          case 'ArrowDown':setCursor([x,Math.min(500,y+step)]);break;
          case ' ':case 'Enter':if (points.length<44) setPoints([...points,[x,y]]);break;
          case 'Backspace':setPoints(points.slice(0,-1));break;
          default:return;
        }
        event.preventDefault();setError('');
      }}
      onPointerDown={e=>{
        if (drag.current || e.button!==0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const rect=e.currentTarget.getBoundingClientRect();
        const p=position(e,rect), move=points.findIndex(pt=>distance(pt,p)<13);
        setError('');setCursor(undefined);
        drag.current={id:e.pointerId,move,start:points,path:[p],rect};
        if (move<0 && points.length<44) setPoints([...points,p]);
      }}
      onPointerMove={e=>{
        const d=drag.current;
        if (e.pointerId!==d?.id) return;
        const p=position(e,d.rect);
        if (d.move>=0) { setPoints(d.start.map((pt,i)=>i===d.move?p:pt)); return; }
        if (distance(p,d.path.at(-1)!)<5 || d.path.length>=400) return;
        d.path.push(p); setPoints([...d.start,...d.path]);
      }}
      onPointerUp={e=>{
        const d=drag.current;
        if (e.pointerId!==d?.id) return;
        drag.current=null;
        if (d.move>=0) return;
        if (d.path.length<3) {
          setPoints([...d.start,d.path[0]].slice(0,44));
          if (d.start.length===44) setError('All 44 points are in use. Drag a point or remove one.');
        } else {
          setPoints(simplify(close([...d.start,...d.path]))); setSmooth(true);
        }
      }}
      onPointerCancel={()=>{if(drag.current)setPoints(drag.current.start);drag.current=null;}}>
      {images[reference] && <image href={imageSrc(images[reference])} width="500" height="500" opacity=".8"/>}
      <path d={contourPath(points,smooth)} stroke="#963956" strokeWidth="3" fill="#bc51782c" strokeLinejoin="round"/>
      {points.map(([cx,cy],i)=><circle key={i} cx={cx} cy={cy} r={i===0?6:4} fill="#fff" stroke="#963956" strokeWidth="2"/>)}
      {cursor&&<circle cx={cursor[0]} cy={cursor[1]} r="10" stroke="#29283d" strokeWidth="2" fill="white" fillOpacity=".55"/>}
    </svg>
    <label className="atc-option"><input type="checkbox" checked={smooth} onChange={e=>setSmooth(e.target.checked)}/> Smooth the corners</label>
    <p>Use this outline directly as a pattern. Add a width or height in your message to set its scale.</p>
  </StudioSheet>;
}

export function Composer({ privateContour,onSubmit, busy, onCancel, provider, voice, compact, initial='', resume, placeholder }: Props) {
  const [text,setText]=useState(initial);
  const [angles,setAngles]=useState<ViewLabel[]>([]);
  const [photos,setPhotos]=useState<VisionImage[]>([]);
  const [sketch,setSketch]=useState<Sketch>();
  const [dialog,setDialog]=useState<'draw'|'voice'|number>();
  const [sharePrior,permitPrior]=useState<Props['provider']>(null);
  const [approved,setApproved]=useState<Props['provider']>(null);
  const [loading,setLoading]=useState(false);
  const [issue,setIssue]=useState('');
  const picker=useRef<HTMLInputElement>(null), camera=useRef<HTMLInputElement>(null), field=useRef<HTMLTextAreaElement>(null);
  const hasPhotos=photos.length>0 && !sketch;
  const waiting=loading || busy;
  useEffect(()=>{setApproved(null);permitPrior(null);},[photos,provider,sketch]);
  useEffect(()=>{if(!voice && dialog==='voice') setDialog(undefined);},[voice,dialog]);
  useEffect(()=>{setText(initial.slice(0,limit));},[initial]);
  // Restore attempted work if validation or the network interrupts a turn.
  // New submissions still require explicit photo consent.
  useEffect(()=>{
    if(!resume)return;
    const local=underlays.get(resume);
    setText(resume.text);setPhotos(local?.photos??resume.photos);setAngles(local?.angles??resume.views??[]);setApproved(null);
    if(local){setSketch(local.drawing);return;}
    const aspect=resume.aspect??1;
    const w=440*Math.min(1,aspect),h=440*Math.min(1,1/aspect);
    setSketch(resume.sketch?{smooth:!!resume.smooth,points:resume.sketch.map(([x,y])=>[250+w*(x-.5),250+h*(y-.5)])}:undefined);
  },[resume]);
  useLayoutEffect(()=>{
    const el=field.current;
    if (!el) return;
    function resize() {
      if (!el) return;
      el.style.height='auto';
      el.style.height=el.scrollHeight+'px';
    }
    resize();
    window.addEventListener('resize',resize);
    return ()=>window.removeEventListener('resize',resize);
  },[text,compact]);

  async function add(files:File[]) {
    if (waiting || !files.length) return;
    if (sketch) { setIssue('Remove the outline first to add a photo.'); return; }
    if (files.length+photos.length>3) { setIssue('Choose up to three photos. Remove one to make room.'); return; }
    setLoading(true);setIssue('');
    try { setPhotos([...photos,...await Promise.all(files.map(filePhoto))]); }
    catch(e) { setIssue(e instanceof Error ? e.message : 'This image could not open. Try a JPEG.'); }
    finally { setLoading(false); }
  }
  async function crop(index:number,src:string) {
    setDialog(undefined);setLoading(true);setIssue('');
    try {
      const image=await preparePhoto(src);
      setPhotos(photos.map((p,i)=>i===index ? image : p));
    } catch { setIssue('The crop could not be saved. Try a smaller image.'); }
    finally { setLoading(false); }
  }
  function submit() {
    if (waiting || dialog!==undefined || (!text.trim() && !hasPhotos && !sketch)) return;
    if (hasPhotos && (!provider || approved!==provider)) {
      setIssue(provider?'Allow photo sharing or trace the outline here.':'Trace the outline or remove the photo to continue.');
      return;
    }
    const entry:ComposerEntry={...(privateContour&&provider&&sharePrior===provider&&{sharePriorWith:provider}),text:text.trim(),photos:sketch ? [] : photos,views:sketch?[]:photos.map((_,i)=>angles[i]??views[0]),
      ...(sketch && {shareTrace:!!provider&&approved===provider,...normalize(sketch.points),smooth:sketch.smooth})};
    if(sketch)underlays.set(entry,{photos,angles,drawing:sketch});
    permitPrior(null);onSubmit(entry);
    setText('');setSketch(undefined);setPhotos([]);setAngles([]);setIssue('');
    field.current?.blur();
  }
  const close=()=>setDialog(undefined);
  const files=(el: HTMLInputElement)=>{void add(Array.from(el.files ?? []));el.value='';};
  return <div className="atc" data-compact={compact || undefined} onDragOver={e=>{
    if (e.dataTransfer.types.includes('Files')) e.preventDefault();
  }} onDrop={e=>{
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    if (dialog!==undefined) return;
    void add(Array.from(e.dataTransfer.files));
  }}>
    {(photos.length>0 || sketch) && <div className="atc-tray">
      {sketch ? <div className="atc-item">
        <button type="button" className="atc-thumb" title="Edit outline" aria-label="Edit outline" onClick={()=>setDialog('draw')}>
          <svg viewBox="0 0 500 500"><path fill="currentColor" d={contourPath(sketch.points,sketch.smooth)}/></svg>
        </button>
        <IconButton label="Remove sketch" tip="off" onClick={()=>{setSketch(undefined);setIssue('');}}><X/></IconButton>
      </div> : photos.map((photo,i)=><div key={i} className="atc-item">
        <button type="button" className="atc-thumb" disabled={waiting} title="Crop photo" aria-label={'Crop photo '+(i+1)} onClick={()=>setDialog(i)}>
          <img alt="" src={imageSrc(photo)}/><Crop size={14}/>
        </button>
        <select className="atc-angle" aria-label={'View for photo '+(i+1)} value={angles[i]??views[0]} onChange={event=>{
          const view=event.target.value as ViewLabel;
          setAngles(photos.map((_,k)=>k===i?view:angles[k]??views[0]));
        }}>{views.map(v=><option key={v} value={v}>{v===views[0]?'Angle':v}</option>)}</select>
        <IconButton label={'Remove photo '+(i+1)} tip="off" disabled={waiting} onClick={()=>{setAngles(photos.map((_,k)=>angles[k]??views[0]).filter((_,j)=>j!==i));setPhotos(photos.filter((_,j)=>j!==i));setIssue('');}}><X/></IconButton>
      </div>)}
      {sketch ? <><span>Outline ready{photos.length>0?' · photo stays here':''}</span>
        {provider&&<label className="atc-option"><input type="checkbox" checked={approved===provider} onChange={e=>setApproved(e.target.checked?provider:null)}/>Share drawn contour with {providerNames[provider]} for custom construction</label>}</>
        : provider && <label className="atc-option">
          <input type="checkbox" checked={approved===provider} onChange={e=>{setApproved(e.target.checked?provider:null);setIssue('');}}/>
          Share {photos.length===1?'photo':'photos'} with {providerNames[provider]}
        </label>}
      {!sketch && <button type="button" className="atc-trace" disabled={waiting} onClick={()=>setDialog('draw')}>Trace locally</button>}
    </div>}
    {privateContour&&provider&&<label className="atc-option">
      <input type="checkbox" checked={sharePrior===provider} disabled={waiting}
        onChange={e=>permitPrior(e.target.checked?provider:null)}/>
      Share this private outline with {providerNames[provider]} for one message
    </label>}
    <textarea ref={field} rows={1} value={text} maxLength={limit} autoComplete="off" aria-label="Project description"
      enterKeyHint="send" placeholder={placeholder ?? (compact?'Describe a change…':'What would you like to sew?')}
      onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();void add(Array.from(e.clipboardData.files));}}}
      onChange={e=>setText(e.target.value)} onKeyDown={e=>{
        if (e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing) {e.preventDefault();submit();}
      }}/>
    {issue && <div className="atc-error"><span role="alert">{issue}</span>
      <IconButton label="Dismiss message" tip="off" onClick={()=>setIssue('')}><X/></IconButton></div>}
    <div className="atc-row atc-tools">
      <input ref={picker} type="file" multiple hidden accept="image/*" aria-label="Reference photos" onChange={e=>files(e.currentTarget)}/>
      <input ref={camera} type="file" capture="environment" hidden accept="image/*" aria-label="Take a photo" onChange={e=>files(e.currentTarget)}/>
      <IconButton label="Add photos" tip="above" disabled={waiting||photos.length===3||!!sketch} onClick={()=>picker.current?.click()}><Paperclip/></IconButton>
      <IconButton label="Open camera" className="atc-camera" tip="above" disabled={waiting||photos.length===3||!!sketch} onClick={()=>camera.current?.click()}><Camera/></IconButton>
      <IconButton label={photos.length?'Trace outline':'Draw outline'} tip="above" disabled={waiting} onClick={()=>setDialog('draw')}><Pencil/></IconButton>
      {voice && <IconButton label="Voice input" tip="above" disabled={waiting} onClick={()=>setDialog('voice')}><Mic/></IconButton>}
      <span className="atc-meter" role="status">{loading?'Preparing…':text.length>=limit-100?(limit-text.length)+' left':''}</span>
      {busy ? <IconButton label="Cancel generation" tip="above" className="atc-send" onClick={onCancel}><Square size={14} fill="currentColor"/></IconButton> :
        <IconButton label="Send" tip="above" className="atc-send" disabled={waiting||(!text.trim()&&!hasPhotos&&!sketch)} onClick={submit}>
          {loading ? <LoaderCircle className="studio-spinner"/> : <ArrowUp strokeWidth={2.4}/>}
        </IconButton>}
    </div>
    {dialog==='draw' && <SketchSheet current={sketch} images={photos} onClose={close}
      onUse={drawing=>{setSketch(drawing);close();setIssue('');}}/>}
    {dialog==='voice' && voice && <StudioSheet title="Voice input" className="atc-sheet" onClose={close}>
      <VoiceClip serviceName={provider?providerNames[provider]:'your studio'}
        transcribe={(clip,signal)=>transcribeVoiceClip(clip,signal,{})}
        insert={words=>{
          const complete=[text.trim(),words].filter(Boolean).join(' ');
          setText(complete.slice(0,limit));
          if (complete.length>limit) setIssue('The transcript ran over the message limit. Check the end before sending.');
          close();requestAnimationFrame(()=>field.current?.focus());
        }}/>
    </StudioSheet>}
    {typeof dialog==='number' && photos[dialog] && <ReferenceCrop src={imageSrc(photos[dialog])}
      onClose={close} onApply={data=>void crop(dialog,data)}/>}
  </div>;
}
