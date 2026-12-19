import type {VisionImage} from '../ai/protocol';

export const views=['unspecified','front','side','back','top','inside','detail'] as const;
export type ViewLabel=typeof views[number];

// A conservative background model for cropped product photographs. Keep the
// largest coherent subject. Reject busy borders or crops that touch the frame.
// Positions are normalized to the silhouette, never to a presumed body size.
export function silhouette(p:Uint8ClampedArray,w:number,h:number){
  if(w<16||h<16||w*h>512*512||p.length!==w*h*4)return;
  const border:number[]=[];
  for(let x=0;x<w;x++)border.push(x,(h-1)*w+x);
  for(let y=1;y<h-1;y++)border.push(y*w,(y+1)*w-1);
  const med=[0,1,2].map(c=>border.map(i=>p[i*4+c]).sort((a,b)=>a-b)[border.length>>1]);
  const delta=(i:number)=>Math.hypot(p[i*4]-med[0],p[i*4+1]-med[1],p[i*4+2]-med[2]);
  const noise=border.map(delta).sort((a,b)=>a-b)[Math.floor(border.length*.88)];
  if(noise>62)return;
  const mask=new Uint8Array(w*h);
  for(let i=0;i<w*h;i++)mask[i]=Number(delta(i)>Math.max(42,noise*2));
  let best:number[]=[],second=0;
  for(let i=0;i<w*h;i++){
    if(!mask[i])continue;
    const q=[i];mask[i]=0;
    for(let j=0;j<q.length;j++){
      const n=q[j];
      for(const v of [n-w,n+w,n%w?n-1:-1,n%w<w-1?n+1:-1]){
        if(mask[v]){mask[v]=0;q.push(v)}
      }
    }
    if(q.length>best.length){second=best.length;best=q}else second=Math.max(second,q.length);
  }
  if(best.length<w*h*.06||second>best.length*.38)return;
  const min=new Array(h).fill(w),max=new Array(h).fill(-1);
  let first=h,last=0,left=w,right=0;
  for(const i of best){
    const x=i%w,y=Math.floor(i/w);min[y]=Math.min(min[y],x);max[y]=Math.max(max[y],x);
    first=Math.min(first,y);last=Math.max(last,y);left=Math.min(left,x);right=Math.max(right,x);
  }
  if(first===0||left===0||last===h-1||right===w-1)return;
  const xy=Array.from({length:7},(_,i)=>{
    const y=Math.round(first+(last-first)*(i+1)/8);
    return [min[y],max[y]].map(x=>Math.round((x-left)*100/Math.max(right-left,1)));
  });
  return {aspect:+((right-left+1)/(last-first+1)).toFixed(3),xy};
}
export async function photoEvidence(image:VisionImage,view:ViewLabel,n:number){
  const prefix='Reference '+(n+1)+' ('+view+')';
  try{
    const img=new Image();
    img.src='data:'+image.mimeType+';base64,'+image.base64;
    await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=img.width;canvas.height=img.height;
    const ctx=canvas.getContext('2d')!;
    ctx.drawImage(img,0,0);
    const data=silhouette(ctx.getImageData(0,0,img.width,img.height).data,img.width,img.height);
    if(data)return prefix+' · estimated W/H '+data.aspect+', left/right % at eighths '+data.xy.map(v=>v.join('–')).join(', ');
  }catch{/* The model can still inspect the supplied photo. */}
  return prefix+' · outline uncertain. Confirm visible shape against the cropped reference.';
}
