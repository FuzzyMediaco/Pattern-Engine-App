import { useEffect,useRef,useState } from 'react';

export function ReferenceCrop({src,onApply,onClose}:{src:string;onApply:(data:string)=>void;onClose:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const image=useRef<HTMLImageElement>(null);
  const [crop,setCrop]=useState({left:0,top:0,right:0,bottom:0});
  const [error,setError]=useState('');
  useEffect(()=>{dialog.current?.showModal();},[]);
  function apply() {
    const img=image.current;
    if(!img?.naturalWidth)return;
    const w=img.naturalWidth,h=img.naturalHeight;
    const width=w*(100-crop.left-crop.right)/100,height=h*(100-crop.top-crop.bottom)/100;
    const scale=Math.min(1,1400/Math.max(width,height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
    const ctx=canvas.getContext('2d');
    if(!ctx){setError('The selected crop could not be created.');return;}
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,w*crop.left/100,h*crop.top/100,width,height,0,0,canvas.width,canvas.height);
    onApply(canvas.toDataURL('image/jpeg',.9));
  }
  return <dialog ref={dialog} className="reference-crop" onCancel={onClose} aria-labelledby="crop-title">
    <div className="flex items-center justify-between gap-2">
      <h2 id="crop-title">Crop to the subject</h2>
      <button type="button" onClick={onClose} className="studio-quiet">Cancel</button>
    </div>
    <div className="reference-crop-image">
      <img ref={image} src={src} alt="Uncropped reference" />
      <span aria-hidden="true" style={{left:crop.left+'%',top:crop.top+'%',right:crop.right+'%',bottom:crop.bottom+'%'}} />
    </div>
    <div className="design-fields">
      {(['left','top','right','bottom'] as const).map(edge=>
        <label key={edge} className="studio-field-label">Trim {edge}
          <input type="range" min="0" max="42" step="1" value={crop[edge]} onChange={e=>setCrop({...crop,[edge]:Number(e.target.value)})}/>
        </label>)}
    </div>
    {error && <p role="alert">{error}</p>}
    <button type="button" onClick={apply} className="studio-primary">Use cropped photo</button>
  </dialog>;
}
