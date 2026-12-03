import { Aaron } from '@freesewing/aaron';
import { Hortensia } from '@freesewing/hortensia';
import { Octoplushy } from '@freesewing/octoplushy';
import { Sandy } from '@freesewing/sandy';
import { Teagan } from '@freesewing/teagan';
import { pluginTheme } from '@freesewing/plugin-theme';
import { DOMParser, XMLSerializer, type Element } from '@xmldom/xmldom';
import { svgPathProperties } from 'svg-path-properties';
import svgpath from 'svgpath';
import { sampleCatalogOutline } from '../src/local/catalogDrawing';
import { catalogOutsideAllowance } from '../src/local/catalogContours';
import { hasCrossingBoundary } from '../src/local/offsetBoundaries';
import type { Point2D } from '../src/types/pattern';
import type { CorpusDraftResult, CorpusMatch } from '../src/corpus/types';
import { compareCorpus, requestedFeatures, type CorpusIndex, type CorpusRecord, type Outline } from './corpusSearch';

const designs={aaron:Aaron,teagan:Teagan,sandy:Sandy,hortensia:Hortensia,octoplushy:Octoplushy};

function classes(element:Element) {
  return (element.getAttribute('class') ?? '').split(/\s+/);
}

function pieceName(value:string) {
  const name=value.replace(/^([\w.-]+:)/,'').replace(/([a-z0-9])([A-Z])/g,'$1 $2')
    .replace(/_/g,' ').trim().toLowerCase();
  if (/^(?:front body|body front|front panel|cutting front)$/.test(name)) return 'front';
  if (/^(?:back body|body back|back panel|cutting back)$/.test(name)) return 'back';
  if (/^short sleeves?$/.test(name)) return 'sleeve';
  return name==='straight waistband' ? 'waistband' : name;
}

const distance=(a:Point2D,b:Point2D)=>Math.hypot(a.x-b.x,a.y-b.y);
const polyline=(points:Point2D[])=>points.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' ')+' Z';

function metrics(path: string, role: Outline['role'], onFold: boolean, basis: string): Outline {
  const source = new svgPathProperties(path);
  const segments = source.getParts().map(s=>s.length);
  const perimeter = source.getTotalLength();
  if (!Number.isFinite(perimeter) || perimeter<4 || perimeter>30_000) throw new Error('Invalid template boundary.');
  const sampled=sampleCatalogOutline(path).points;
  const points=sampled.filter((p,i)=>i===0 || distance(p,sampled[i-1])>.001);
  if (points.length>2 && distance(points[0],points.at(-1)!)<.001)
    points.pop();
  const area=points.reduce((sum,p,i)=>{
    const q=points[(i+1)%points.length];
    return sum+p.x*q.y-q.x*p.y;
  },0);
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const width=Math.max(...xs)-Math.min(...xs), height=Math.max(...ys)-Math.min(...ys);
  if (points.length<3 || ![width,height,area].every(Number.isFinite) || Math.min(width,height)<1 ||
      Math.abs(area)<2 || hasCrossingBoundary(points)) throw new Error('A printed outline crosses itself or is too small.');
  return {role,side:onFold ? 'fold' : 'unspecified',basis,width,height,perimeter,
    segments:segments.length<=64 ? segments : []};
}

/** Some authors draw edge-specific allowances and cut directly on the
 * remaining stitch edges. Check the physical boundary made by those strokes. */
function partialAllowance(base:string, open:string[]) {
  const original=sampleCatalogOutline(base).points;
  const points=original.filter((p,i)=>i===0 || distance(p,original[i-1])>.001);
  if (distance(points[0],points.at(-1)!)<.001) points.pop();
  const count=points.length;
  const covered=new Set<number>();
  const edits=new Map<number,{pieces:Point2D[];end:number}>();
  for (const path of open) {
    const src=new svgPathProperties(path);
    const start=points.findIndex(p=>distance(p,src.getPointAtLength(0))<.04);
    const end=points.findIndex(p=>distance(p,src.getPointAtLength(src.getTotalLength()))<.04);
    if (start<0 || end<0 || start===end) throw new Error('An allowance does not meet the marked seam boundary.');
    for (let i=start;i!==end;i=(i+1)%count) {
      if (covered.has(i)) throw new Error('Two cut allowances overlap the same edge.');
      covered.add(i);
    }
    edits.set(start,{pieces:sampleCatalogOutline(path).points,end});
  }
  const cut:Point2D[]=[];
  const first=edits.keys().next().value!;
  let at=first;
  do {
    const edit=edits.get(at);
    if (edit) cut.push(...edit.pieces);
    else cut.push(points[at]);
    at=edit?.end??(at+1)%count;
  } while (at!==first);
  return polyline(cut);
}

function draftGeometry(group:Element,design:string,adjustments:string[]) {
  const paths=Array.from(group.getElementsByTagName('path')).filter(el=>el.getAttribute('d'));
  const bounds=paths.filter(el=>{
    const c=classes(el);
    return !c.some(t=>['help','dashed','dotted','note','mark','hidden','invisible'].includes(t)) &&
      (!c.some(Boolean) || c.some(t=>['fabric','lining','various','interfacing','cut','seam','sa'].includes(t)));
  }).map(el=>{
    // Authored paths use local millimetres. The packer only translates whole
    // templates. Reject path transforms we cannot independently measure.
    if (el.hasAttribute('transform') || el.parentNode!==group) throw new Error('Unexpected outline transform.');
    const normalized=svgpath(el.getAttribute('d')!).abs().unshort().toString();
    return {el,d:normalized, sa:classes(el).includes('sa'), single:(normalized.match(/m/gi)??[]).length===1};
  });
  const endings = (d:string) => /z$/i.test(d);
  const allowance=bounds.filter(p=>p.sa);
  const base=bounds.filter(p=>!p.sa && p.single && endings(p.d));
  const fold=(group.textContent??'').includes('cutOnFold');
  if (!base.length) throw new Error('Could not verify the template’s printed boundary.');
  const flat=base[0];
  const baseMetrics=metrics(flat.d,'base',fold,'authored_svg_base_outline_candidate');
  if (!allowance.length) return baseMetrics;
  const cut=allowance[0];
  if (allowance.some(p=>!p.single)) throw new Error('Unresolved segments on the cutting line.');
  if (allowance.length>1) {
    if (allowance.some(p=>endings(p.d))) throw new Error('Multiple possible cutting outlines.');
    metrics(partialAllowance(flat.d,allowance.map(p=>p.d)),'cut',fold,'authored_svg_allowance_path');
    return baseMetrics;
  }
  if (endings(cut.d)) {
    try { return metrics(cut.d,'cut',fold,'authored_svg_allowance_path'); }
    catch (error) {
      // The existing Octoplushy studio resolves intersections at the root of
      // the compound head-and-arm gore using the authored stitch contour.
      if (design!=='octoplushy' || fold) throw error;
      const rebuilt=polyline(catalogOutsideAllowance(sampleCatalogOutline(flat.d).points,'Octoplushy gore',10));
      const checked=metrics(rebuilt,'cut',false,'studio_outside_allowance');
      cut.el.setAttribute('d',rebuilt);
      adjustments.push('Rebuilt the crossed 10 mm cutting line from the original stitch contour.');
      return checked;
    }
  }
  const props=new svgPathProperties(cut.d), start=props.getPointAtLength(0),
    end=props.getPointAtLength(props.getTotalLength());
  if (!fold || Math.min(Math.abs(start.x-end.x),Math.abs(start.y-end.y))>.03)
    throw new Error('An allowance boundary has no verified fold closure.');
  // The author draws the fold as a separate printed mark. Close it for
  // validation. Retain the base for like-role comparison with corpus SVGs.
  metrics(cut.d+' Z','cut',true,'authored_svg_allowance_path');
  return baseMetrics;
}

export function generateCorpusDraft(index:CorpusIndex, record:CorpusRecord, offer:NonNullable<CorpusMatch['draft']>,
  sizePercent?:number):Omit<CorpusDraftResult,'runId'> {
  const design=record.design as keyof typeof designs;
  if (!Object.hasOwn(designs,design)) throw new Error('This reference has no supported author preset.');
  if (offer.scale ? sizePercent!==undefined && (sizePercent<offer.scale.min || sizePercent>offer.scale.max) :
    sizePercent!==undefined) throw new Error('That scale is outside the author’s supported options.');
  const Pattern=designs[design];
  const base=record.profile ? index.profiles[record.profile]?.values : undefined;
  const required=Pattern.patternConfig.measurements as readonly string[];
  if (Object.keys(offer.overrides??{}).some(key=>!required.includes(key)))
    throw new Error('The author preset does not use one of those body measurements. Try the original or change the measurements.');
  const measurements=Object.fromEntries(required.map(k=>[k,offer.overrides?.[k]??base?.[k]]));
  if (Object.entries(measurements).some(([key,v])=>v===undefined || !Number.isFinite(v) ||
    (key==='shoulderSlope' ? v<0 || v>60 : v<5 || v>3000)))
    throw new Error('The reference is missing a valid drafting measurement.');
  const options=sizePercent===undefined ? {} : {size:sizePercent/100};
  const draft=new Pattern({measurements,options,sa:10,complete:true,embed:true});
  draft.use(pluginTheme);
  draft.draft();
  const svg=draft.render();
  const expected=Object.entries(draft.parts[0])
    .filter(([,p])=>!p.hidden && p.width>1 && p.height>1).map(([id])=>id);
  if (expected.length<1 || expected.length>60 || svg.length>600_000 ||
      /<!DOCTYPE|<!ENTITY|<(?:script|foreignObject)\b|\b(?:NaN|Infinity)\b/i.test(svg))
    throw new Error('FreeSewing did not produce a valid printable drawing.');
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
  const root=doc.documentElement!;
  const viewBox=root.getAttribute('viewBox')?.trim().split(/\s+/).map(Number);
  if (viewBox?.length!==4 || viewBox.slice(0,2).some(n=>n!==0) ||
    viewBox.slice(2).some(n=>!Number.isFinite(n) || n<=10 || n>10_000))
    throw new Error('The draft has invalid print dimensions.');
  const desc=doc.createElementNS(root.namespaceURI,'desc');
  desc.appendChild(doc.createTextNode(record.designTitle+' by '+(record.designer||'FreeSewing contributors')+
    '. FreeSewing 4.10.2 draft. Source '+record.source));
  root.insertBefore(desc,root.firstChild);
  const groups=Array.from(root.getElementsByTagName('g')).filter(n=>expected.some(id=>n.getAttribute('id')?.endsWith('-part-'+id)));
  if (groups.length!==expected.length) throw new Error('The SVG piece inventory did not match the draft.');

  const inventory:Record<string,number>=Object.create(null);
  const outlines:Record<string,Outline>=Object.create(null);
  const adjustments:string[]=[];
  const pieces=groups.map(group=>{
    const display=(Array.from(group.getElementsByTagName('text')).find(node=>{
      const cls=classes(node);return cls.includes('text-lg') && cls.includes('font-bold');
    })?.textContent??group.getAttribute('id')!.split('-part-').at(-1)!.split('.').at(-1)!).trim();
    const name=pieceName(display);
    try {
      const outline=draftGeometry(group,design,adjustments);
      if (inventory[name]) delete outlines[name];
      else outlines[name]=outline;
      inventory[name]=(inventory[name]??0)+1;
    } catch (e) {
      throw new Error('Could not verify '+name+'. '+(e instanceof Error ? e.message : ''));
    }
    return name;
  });
  // Leave physical clearance for repaired allowances and give every author
  // preset, including plush, a standalone measurable print calibration.
  const pad=adjustments.length ? 12 : 4;
  const width=Math.max(116,viewBox[2]+2*pad), height=viewBox[3]+2*pad+72;
  root.setAttribute('viewBox',[-pad,-pad-72,width,height].join(' '));
  root.setAttribute('width',width+'mm');
  root.setAttribute('height',height+'mm');
  const calibration=new DOMParser().parseFromString(
    '<g xmlns="http://www.w3.org/2000/svg" id="pe-print-scale">'+
    '<rect x="1" y="-61" width="50" height="50" style="fill:none;stroke:#222;stroke-width:.35"/>'+
    '<path d="M 1 -4 H 101 M 1 -6 V -2 M 101 -6 V -2" style="fill:none;stroke:#222;stroke-width:.35"/>'+
    '<text x="57" y="-44" style="font-size:4px;fill:#222">Print at actual size</text>'+
    '<text x="57" y="-37" style="font-size:4px;fill:#222">50 mm square · 100 mm rule</text></g>','image/svg+xml').documentElement!;
  root.insertBefore(doc.importNode(calibration,true),desc.nextSibling);
  const featureText=record.designTitle+' '+pieces.join(' ');
  const features=requestedFeatures(featureText).included;
  if (pieces.some(p=>/\bsleeve\b/.test(p))) features.push('sleeve');
  if (/(?:^|:|,)lining(?:,|$)/im.test(root.textContent??'')) features.push('lining');
  const candidate={design,pieceCount:pieces.length,pieceNames:inventory,positive:[...new Set(features)],
    negative:[],outlines,stitch:{}};
  return {referenceId:record.id,title:record.designTitle,svg:new XMLSerializer().serializeToString(doc),
    comparison:compareCorpus(candidate,record,index.weights),pieceCount:pieces.length,pieces,adjustments,
    parameters:{profile:offer.profile,overrides:offer.overrides,sizePercent:offer.scale ? sizePercent??100 : undefined}};
}
