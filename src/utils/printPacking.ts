// Geometry is already measured and includes the ink clearance and any transfer
// key. A print master may translate, but it never rotates, flips or scales.
export type PrintBox = { width:number; height:number; index:number };
type Space = { left:number; top:number; right:number; bottom:number };
type Placed = PrintBox & { left:number; top:number };
type Media = { tileWidth:number; tileHeight:number };
const gap = 1; // separate the protected rectangles, not the actual cut edges
const headerBottom = 127;

function pack(order:PrintBox[], width:number, headerRight:number, fit:boolean) {
  const depth = order.reduce((sum,r) => sum+r.height+gap,headerBottom);
  const minWidth = Math.min(...order.map(r => r.width))+gap;
  const minHeight = Math.min(...order.map(r => r.height))+gap;
  const placed:Placed[] = [];
  let spaces:Space[] = [{left:gap,top:headerBottom,right:width,bottom:depth}];
  if (headerRight < width) spaces.push({left:headerRight,top:gap,right:width,bottom:depth});
  for (const item of order) {
    const w=item.width+gap,h=item.height+gap;
    let chosen:Space|undefined,score=Infinity;
    for (const free of spaces) {
      // A template wider than this trial strip takes a full row. Its
      // overhang still counts toward every sheet intersecting the template.
      if (free.left+w>free.right+1e-7 && !(free.left===gap && free.right===width)) continue;
      if (free.top+h>free.bottom+1e-7) continue;
      const wasted = Math.min(Math.abs(free.right-free.left-w),free.bottom-free.top-h);
      const cost = free.top + (fit ? wasted : 0);
      if (cost<score || cost===score && chosen && free.left<chosen.left) {
        score=cost;
        chosen=free;
      }
    }
    if (!chosen) return;
    const {left,top}=chosen, right=left+w,bottom=top+h;
    placed[item.index]={...item,left,top};

    // Retain every maximal free rectangle. They can overlap, so subtract
    // this placement from *all* intersecting spaces, not just the chosen one.
    const remaining:Space[]=[];
    const add = (l:number,t:number,r:number,b:number) => {
      if (b-t<minHeight-1e-7 || (r-l<minWidth-1e-7 && !(l===gap && r===width))) return;
      for (let i=remaining.length-1; i>=0; i--) {
        const p=remaining[i];
        if (l>=p.left && r<=p.right && t>=p.top && b<=p.bottom) return;
        if (l<=p.left && r>=p.right && t<=p.top && b>=p.bottom) remaining.splice(i,1);
      }
      remaining.push({left:l,top:t,right:r,bottom:b});
    };
    for (const p of spaces) {
      if (left>=p.right || right<=p.left || top>=p.bottom || bottom<=p.top) {
        add(p.left,p.top,p.right,p.bottom);
        continue;
      }
      if (left>p.left) add(p.left,p.top,left,p.bottom);
      if (right<p.right) add(right,p.top,p.right,p.bottom);
      if (top>p.top) add(p.left,p.top,p.right,top);
      if (bottom<p.bottom) add(p.left,bottom,p.right,p.bottom);
    }
    spaces=remaining;
  }
  return placed;
}

/** Count occupied trim frames including the shared strip on both sheets.
 * The exporter checks the winner again with the actual tile renderer. */
function tileCount(placed:Placed[],media:Media,overlap:number,headerWidth:number) {
  const stepX=media.tileWidth-overlap,stepY=media.tileHeight-overlap;
  // A final 5 mm strip belongs to the last tile, not another column.
  const width=Math.ceil(Math.max(220,...placed.map(p=>p.left+p.width))+gap);
  const height=Math.ceil(Math.max(headerBottom,...placed.map(p=>p.top+p.height))+gap);
  const cols=Math.ceil((width-overlap)/stepX),rows=Math.ceil((height-overlap)/stepY);
  const used=new Set<number>();
  function occupy(left:number,top:number,right:number,bottom:number) {
    const lastX=Math.min(cols,Math.ceil(right/stepX)), lastY=Math.min(rows,Math.ceil(bottom/stepY));
    const firstX=Math.max(0,Math.floor((left-overlap)/stepX));
    const firstY=Math.max(0,Math.floor((top-overlap)/stepY));
    for (let y=firstY;y<lastY;y++) for (let x=firstX;x<lastX;x++) used.add(y*cols+x);
  }
  occupy(0,0,Math.min(width,headerWidth),headerBottom);
  for (const p of placed) occupy(p.left,p.top,p.left+p.width,p.top+p.height);
  return used.size;
}

/** Search near actual sheet boundaries. Keep one common board for all three
 * formats and accept a reduction only if no other paper needs extra tiles. */
export function compactPrintBoard(items:PrintBox[],media:Media[],baseline:number[],overlap:number,
  headerWidth:number,widthLimit?:number) {
  if (items.length<2 || items.length>96) return;
  const [letter,a4,plotter]=media;
  const plotterWidth = plotter.tileWidth;
  const maxWidth=widthLimit ?? (baseline[2]>1?2*plotterWidth-overlap:plotterWidth);
  const widths=new Set([maxWidth]);
  const area=items.reduce((n,p)=>n+p.width*p.height,0);
  // Focus the larger jobs on wider strips, keeping the map readable.
  if (plotterWidth<maxWidth) widths.add(plotterWidth);
  for (const paper of [letter,a4]) {
    for (const columns of (area>1.5e6?[4,8]:[2,3,4,8])) {
      const w=columns*(paper.tileWidth-overlap)+overlap;
      if (w<maxWidth) widths.add(w);
    }
  }
  // Never use the header, calibration squares, or the plotter map area.
  // The latter begins at 325 mm and spans at most 12 mm per column.
  const largest=Math.max(maxWidth,...items.map(i=>i.width+2*gap));
  const columns=Math.ceil(largest/(plotterWidth-overlap));
  const reserve=Math.max(416,338+12*columns);
  const orders:((p:PrintBox)=>number)[]=[
    p=>p.height,p=>p.width,p=>p.width*p.height,p=>p.width+p.height,p=>Math.max(p.height,p.width),
    p=>p.width*p.height*p.height,
  ];
  const cost=(counts:number[])=>counts[0]+counts[1]+8*counts[2];
  let best:Placed[]|undefined, bestCost=cost(baseline), bestArea=Infinity;
  const seen=new Set<string>();
  for (const score of orders) {
    const order=items.slice().sort((a,b)=>score(b)-score(a)||a.index-b.index);
    const id=order.map(p=>p.index).join();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const width of widths) for (const fit of [false,true]) {
      const trial=pack(order,width,reserve,fit);
      if (!trial) continue;
      const counts=media.map(p=>tileCount(trial,p,overlap,headerWidth));
      if (counts.some((n,i)=>n>baseline[i])) continue;
      const value=cost(counts);
      const size=Math.max(...trial.map(p=>p.left+p.width))*Math.max(...trial.map(p=>p.top+p.height));
      if (value<bestCost || (best && value===bestCost && size<bestArea)) {
        best=trial;
        bestArea=size;
        bestCost=value;
      }
    }
  }
  return best;
}
