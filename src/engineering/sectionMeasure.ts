import type {ProgramTool} from './programSchema';
import type {Design} from '../local/developable/design';
import type {UniversalPatternBundle as Pattern,UnitSystem,Point2D} from '../types/pattern';
import {sampleGeometry} from '../local/developable/geometry';
import {lengthMm,lengthQuantity,normalizeFractions} from '../local/intakeDimensions';

const mid=String.raw`(?:cent(?:er|re)(?: front)?|mid(?:dle|point)|halfway point|front midpoint)`;
export function centerMeasure(raw:string,units:UnitSystem){
  const text=normalizeFractions(raw);
  // For a continuous strip closed at the rear, the opposite landmark
  // is halfway around the stitch line. No inferred wearer size.
  const where=/\b(?:nape|back seam|seam (?:at|in) (?:the )?back)\b/i.test(text)?
    '(?:'+mid+'|front|brow|forehead)':mid;
  const station='(?:the |my )?'+where;
  const amount=String.raw`(\b${lengthQuantity})[ -]*(cm\b|mm\b|inches\b|inch\b|in\b|["″”])`;
  const expressions=[
    new RegExp(amount+String.raw`\s+(?:deep|tall|high|in depth)\s+(?:at|across)\s+`+station+'\\b','i'),
    new RegExp('\\b'+station+String.raw`\s+(?:height|depth)(?:\s+(?:is|to|of))?\s*[:=]?\s*`+amount,'i'),
  ];
  for(const re of expressions){
    const m=re.exec(text);
    if(m)return {mm:lengthMm(m[1],m[2],units),from:m.index,to:m.index+m[0].length};
  }
}

export function centerSpan(points:Point2D[]){
  const xs=points.map(p=>p.x),axis=(Math.min(...xs)+Math.max(...xs))/2;
  const cuts:number[]=[];
  for(const [i,a] of points.entries()){
    const b=points[(i+1)%points.length];
    if((a.x<=axis)===(b.x<=axis))continue;
    cuts.push(a.y+(b.y-a.y)*(axis-a.x)/(b.x-a.x));
  }
  if(cuts.length!==2)return;
  return {axis,lower:Math.max(...cuts),height:Math.abs(cuts[1]-cuts[0])};
}

export function verifyCenter(p:Pattern){
  const expected=p.draftSpec?.options?.sectionHeightMm;
  if(expected===undefined)return;
  const section=p.pieces.length===1?centerSpan(p.pieces[0].verticesMm):undefined;
  if(!section||typeof expected!=='number'||!Number.isFinite(expected)||Math.abs(section.height-expected)>.2)
    throw Error('Recheck the specified height halfway across the actual stitch line.');
}

// Adjust a literal ledge only when both ends lie on the same interior
// station and the resulting design still compiles. Never change symbolic
// expressions or a previously accepted source while checking a proposal.
export function resolveCenter(tool:ProgramTool,initial:Design,mm:number,
  compile:()=>Design,notes:string[],allowChange:boolean){
  function measure(d:Design){
    const form=d.panels[0]?.form;
    if(d.panels.length===1&&d.panels[0].quantity===1&&form?.kind==='outline')
      return centerSpan(sampleGeometry(form.geometry).points);
  }
  const before=measure(initial);
  if(before&&Math.abs(before.height-mm)<=.15)return initial;
  const issue='Draft a '+mm+' mm seam-to-seam height halfway across the cut.'+
    (before?' It measures '+before.height.toFixed(2)+' mm there.':' Identify one continuous surface.');
  const panel=tool.panels[0];
  if(!allowChange||!before||!panel||panel.form!=='path'||!panel.path||panel.transforms||panel.shape||
     tool.constraints?.length||tool.calls?.length||tool.groups?.length||tool.variables?.length||tool.features?.length)throw Error(issue);
  for(let i=1;i<panel.path.length-1;i++){
    const prev=panel.path[i-1],edge=panel.path[i],next=panel.path[i+1];
    if((prev.op!=='line'&&prev.op!=='cubic')||edge.op!=='line'||
       (next.op!=='line'&&next.op!=='cubic'))continue;
    const [a,y]=prev.to,[b,v]=edge.to;
    if(typeof a!=='number'||typeof b!=='number'||typeof y!=='number'||v!==y||y!==before.lower||
       Math.min(a,b)>=before.axis||Math.max(a,b)<=before.axis)continue;
    const delta=mm-before.height;
    if(Math.abs(delta)>.33*before.height)throw Error(issue);
    // Translate the adjacent handles with the end so a horizontal
    // tangent at the ledge stays horizontal.
    if(prev.op==='cubic'){
      if(typeof prev.control2[1]!=='number')throw Error(issue);
      prev.control2[1]+=delta;
    }
    if(next.op==='cubic'){
      if(typeof next.control1[1]!=='number')throw Error(issue);
      next.control1[1]+=delta;
    }
    prev.to[1]=edge.to[1]=y+delta;
    const result=compile(),m=measure(result);
    if(!m||Math.abs(m.height-mm)>.15)throw Error(issue);
    notes.push('Set the center depth to '+mm+' mm between the stitch lines and walked the edges again.');
    return result;
  }
  throw Error(issue);
}

// Move two local maxima of a lower edge by a relative amount. Preserve
// the center ledge and end seams. Coordinates are in paper Y-down space.
export function pairDrop(text:string,units:UnitSystem){
  const s=normalizeFractions(text);
  if(!/\b(?:both|two)\b/i.test(s)||!/\b(?:tips?|curves?|ends?|points?|lobes?|dips?|peaks?)\b/i.test(s))return;
  const motion=/\b(lower|drop|raise|lift)\b/i.exec(s);
  const distances=[...s.matchAll(new RegExp(String.raw`\bby\s+(${lengthQuantity})[ -]*(mm\b|cm\b|inches\b|inch\b|in\b|["″”])`,'gi'))];
  if(!motion||distances.length!==1)return;
  return (/lower|drop/i.test(motion[1])?1:-1)*lengthMm(distances[0][1],distances[0][2],units);
}
export function stripPeaks(d?:Design){
  const shape=d?.panels[0]?.form;
  if(!d||d.panels.length!==1||shape?.kind!=='outline')return;
  const pts=sampleGeometry(shape.geometry).points;
  const section=centerSpan(pts);
  if(!section)return;
  const {axis}=section;
  const top=Math.min(...pts.map(p=>p.y));
  const peak=(sign:number)=>Math.max(...pts.filter(p=>sign*(p.x-axis)>0).map(p=>p.y))-top;
  const left=peak(-1),right=peak(1);
  if(Math.min(left,right)<section.lower-top+1||Math.abs(left-right)>.2)return;
  return {left,right,section:section.height,width:Math.max(...pts.map(p=>p.x))-Math.min(...pts.map(p=>p.x))};
}
export function movePair(tool:ProgramTool,expected:number,notes:string[]){
  const p=tool.panels[0];
  const issue='Set both lower points to '+expected+' mm below the upper edge. Preserve the center and side joins.';
  if(!p?.path||!p.start||p.start[1]!==0||tool.panels.length!==1||p.shape||p.transforms||
    tool.constraints?.length||tool.calls?.length||tool.groups?.length||tool.variables?.length||tool.features?.length)throw Error(issue);
  const vertices=p.path.map(e=>'to' in e&&Array.isArray(e.to)&&typeof e.to[1]==='number'?e.to[1]:NaN);
  const tip=Math.max(...vertices);
  if(!Number.isFinite(tip)||Math.min(...vertices)<0||vertices.filter(y=>y===tip).length!==2)throw Error(issue);
  if(Math.abs(tip-expected)<.1)return;
  for(const [i,e] of p.path.entries()){
    if(vertices[i]!==tip)continue;
    const n=p.path[i+1];
    if(!n||(e.op!=='line'&&e.op!=='cubic')||(n.op!=='line'&&n.op!=='cubic'))throw Error(issue);
    e.to[1]=expected;
    if(e.op==='cubic'){
      if(e.control2[1]!==tip)throw Error(issue);
      e.control2[1]=expected;
    }
    if(n.op==='cubic'){
      if(n.control1[1]!==tip)throw Error(issue);
      n.control1[1]=expected;
    }
  }
  notes.push('Moved both lower points to '+expected+' mm from the upper edge.');
}
