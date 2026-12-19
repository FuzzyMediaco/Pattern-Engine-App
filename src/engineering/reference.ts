import type {VisionImage} from '../ai/protocol';

export const views=['unspecified','front','side','back','top','inside','detail'] as const;
export type ViewLabel=typeof views[number];

// A conservative background model for cropped product photographs. Keep the
// largest coherent subject. Reject busy borders or crops that touch the frame.
// Positions are normalized to the silhouette, never to a presumed body size.
function foreground(p:Uint8ClampedArray,w:number,h:number){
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
  return {best,min,max,first,last,left,right};
}
export function silhouette(p:Uint8ClampedArray,w:number,h:number){
  const subject=foreground(p,w,h);
  if(!subject)return;
  const {min,max,first,last,left,right}=subject;
  const xy=Array.from({length:7},(_,i)=>{
    const y=Math.round(first+(last-first)*(i+1)/8);
    return [min[y],max[y]].map(x=>Math.round((x-left)*100/Math.max(right-left,1)));
  });
  return {aspect:+((right-left+1)/(last-first+1)).toFixed(3),xy};
}
// Walk exposed pixel edges clockwise from the topmost point. The exterior
// loop retains concavities, unlike a convex hull or seven width estimates.
// Refuse ambiguous junctions instead of stepping across a diagonal contact.
export function traceSilhouette(p:Uint8ClampedArray,w:number,h:number){
  const subject=foreground(p,w,h);
  if(!subject)return;
  const mask=new Uint8Array(w*h);
  for(const cell of subject.best)mask[cell]=1;
  const stride=w+1,edges=new Map<number,number>();
  const add=(a:number,b:number)=>{
    if(edges.has(a))return false;
    edges.set(a,b);return true;
  };
  for(const i of subject.best){
    const a=i+Math.floor(i/w);
    if(!mask[i-w]&&!add(a,a+1))return;
    if(!mask[i+1]&&!add(a+1,a+1+stride))return;
    if(!mask[i+w]&&!add(a+1+stride,a+stride))return;
    if(!mask[i-1]&&!add(a+stride,a))return;
  }
  const start=subject.first*stride+subject.min[subject.first];
  let at=start;
  const boundary:number[]=[];
  do {
    boundary.push(at);
    const next=edges.get(at);
    if(next===undefined||boundary.length>edges.size)return;
    at=next;
  }while(at!==start);
  // The tracing board uses SVG xMidYMid meet on a 500 × 500 viewBox.
  // Keep the simplifier bounded for noisy borders and detailed silhouettes.
  const scale=500/Math.max(w,h);
  const points:[number,number][]=[];
  for(let i=0;i<boundary.length;i+=Math.ceil(boundary.length/400)){
    const vertex=boundary[i];
    points.push([250+(vertex%stride-w/2)*scale,250+(Math.floor(vertex/stride)-h/2)*scale]);
  }
  return points;
}
async function readPixels(image:VisionImage){
  const img=new Image();
  img.src='data:'+image.mimeType+';base64,'+image.base64;
  await img.decode();
  if(img.width>512||img.height>512)return;
  const canvas=document.createElement('canvas');
  canvas.width=img.width;canvas.height=img.height;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  ctx.drawImage(img,0,0);
  return ctx.getImageData(0,0,img.width,img.height);
}
export async function suggestTrace(image:VisionImage){
  const pixels=await readPixels(image);
  return pixels&&traceSilhouette(pixels.data,pixels.width,pixels.height);
}
export async function photoEvidence(image:VisionImage,view:ViewLabel,n:number){
  const prefix='Reference '+(n+1)+' ('+view+')';
  try{
    const pixels=await readPixels(image);
    const data=pixels&&silhouette(pixels.data,pixels.width,pixels.height);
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
  // Collapse duplicate legacy slots, preserving distinct same-view images
  // from a single turn. Retain one cue per angle before extra views.
  const slots=new Map<string,string>();
  for(const s of [...keep,...images]){
    const key=s.match(machineRecord)?.[0];
    if(key){slots.delete(key);slots.set(key,s)}
  }
  const measured=[...slots.values()];
  while(measured.length>views.length){
    const extra=measured.findIndex((s,i)=>measured.some((t,j)=>j>i&&view(s)===view(t)));
    measured.splice(extra,1);
  }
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
