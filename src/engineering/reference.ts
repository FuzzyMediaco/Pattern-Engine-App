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

// Preserve the most recent local measurement per camera view independently
// of model prose. Replacing a photo invalidates the old estimate even if the
// new subject is too hard to segment. Never carry image bytes across turns.
const machineRecord=/^Reference [1-9]\d* \((front|side|back|top|inside|detail|unspecified)\) · /;
export function referenceMemory(previous:string[],images:string[],observed:string[]=[]){
  const view=(s:string)=>s.match(machineRecord)?.[1];
  const replaced=new Set(images.map(view).filter(Boolean));
  const keep=previous.filter(s=>view(s)&&!replaced.has(view(s)));
  const measured=[...keep,...images.filter(s=>view(s))].slice(-6);
  const comments=[...new Set([...previous,...observed].filter(s=>s&&!view(s)))];
  return [...comments.slice(measured.length-8),...measured];
}

// Compare silhouettes at the same normalized heights as the local crop.
// This is a weak ranking term, never a dimensional lock or assembly verdict.
export function outlinePenalty(observations:string[],vertices:{x:number;y:number}[]){
  const line=observations.slice().reverse().find(s=>machineRecord.test(s)&&s.includes('(front)'));
  const aspect=Number(line?.match(/estimated W\/H ([\d.]+)/)?.[1]);
  if(!line||!(aspect>0)||!Number.isFinite(aspect)||vertices.length<3)return 0;
  const xs=vertices.map(v=>v.x),ys=vertices.map(v=>v.y);
  const left=Math.min(...xs),top=Math.min(...ys),w=Math.max(...xs)-left,h=Math.max(...ys)-top;
  if(w<=0||h<=0)return 1;
  const error=Math.min(1,Math.abs(Math.log(w/h/aspect)));
  const spans=Array.from(line.matchAll(/(\d{1,3})–(\d{1,3})/g),m=>[Number(m[1])/100,Number(m[2])/100]);
  if(spans.length!==7||spans.some(([a,b])=>b<a||b>1))return error;
  let diff=0;
  for(let k=0;k<spans.length;k++){
    const y=top+h*(k+1)/8;
    let lo=1,hi=0;
    for(let i=0;i<vertices.length;i++){
      const a=vertices[i],b=vertices[(i+1)%vertices.length];
      if((y>=a.y)===(y>=b.y))continue;
      const x=(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y)-left)/w;
      lo=Math.min(lo,x); hi=Math.max(hi,x);
    }
    diff+=Math.abs(spans[k][0]-lo)+Math.abs(spans[k][1]-hi);
  }
  return Math.min(1,error+diff/7);
}
