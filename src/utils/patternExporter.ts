import {publicGuideText} from '../stitch/kitPrivacy';
import { jsPDF } from 'jspdf';
import { compactPrintBoard } from './printPacking';
import { canonicalJson, issueCode, paperFacts } from '../stitch/issue';
import { alternateStock, machineSetup, materialList, notionList, openingWalks, practiceList, requireStock, type KitStock } from '../stitch/shopping';
import { constructionTimeline, copyId } from '../stitch/timeline';
import { actionDiagrams } from './guideDrawings';
import { markedEnds, matchKey } from './guideMarkers';
import { fabricUse, yardage, type Workbook } from '../stitch/kitWorkbook';
import { windowIds } from '../stitch/jacketWindow';
import { requireExportable } from './exportReadiness';
import { paperPair, paperLabel, labelRuns, reusablePaperTemplates } from './printTemplates';
import { techPackLayoutPanels } from './techPackLayout';
import { copyLabel, seamWalk } from '../local/sewingGuide';
import { stitchMarksPath } from './stitchMarks';
import { loftCircumferenceLoss } from '../local/developable/loft';
import { safePreviewUrl, sanitizeDiagramSvg } from '../local/librarySvg';
import { containsPlacement } from '../local/surfaceContainment';
import type { ConstructionMark, PaperFormat, PatternPiece, Point2D, UniversalPatternBundle } from '../types/pattern';

export type PrintOptions = { multiSize: boolean; showSeamAllowance: boolean; reuseTemplates?: boolean; stock?: KitStock };
type Bounds = { left: number; top: number; right: number; bottom: number };
interface LayoutSlot {
  piece: PatternPiece;
  x: number;
  y: number;
  bounds: Bounds;
  tileInset?: number;
}

const paperMargin = 12;
const overlap = 5;
const maximumHeaderWidth = 310;
const svgNamespace = 'http://www.w3.org/2000/svg';
const ink = '#271C24';
const accent = '#7C3F5B';
const cutPen = '#59324E';

function xml(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]!
  ));
}

export function paperTileLayout(format: PaperFormat) {
  const [width, height] = format === 'a0' ? [841, 1189] : format === 'a4' ? [210, 297] : [215.9, 279.4];
  return { width, height, margin: paperMargin, tileWidth: width - 2 * paperMargin, tileHeight: height - 2 * paperMargin };
}

export function tileCounts(width: number, height: number, format: PaperFormat) {
  const { tileWidth, tileHeight } = paperTileLayout(format);
  const count = (size: number, span: number) => Math.max(1, Math.ceil((size - overlap) / (span - overlap)));
  return { cols: count(width, tileWidth), rows: count(height, tileHeight) };
}

export function sheetRowLabel(row: number): string {
  let result = '';
  for (let i = row + 1; i > 0; i = Math.floor((i - 1) / 26)) {
    result = String.fromCharCode(65 + (i - 1) % 26) + result;
  }
  return result;
}

function pieceBounds(piece: PatternPiece): Bounds {
  const bounds = { left: 0, top: 0, right: piece.widthMm, bottom: piece.heightMm };
  function enclose(p: Point2D) {
    bounds.left = Math.min(bounds.left, p.x);
    bounds.right = Math.max(bounds.right, p.x);
    bounds.top = Math.min(bounds.top, p.y);
    bounds.bottom = Math.max(bounds.bottom, p.y);
  }
  for (const pts of [piece.verticesMm, piece.seamAllowanceVerticesMm || [], ...piece.gradedContours.flatMap(g => [g.points, g.cutPoints || []])]) {
    pts.forEach(enclose);
  }
  for (const marks of [piece.constructionMarks, ...piece.gradedContours.map(g => g.constructionMarks)])
    marks?.forEach(mark => mark.points.forEach(enclose));
  for (const g of piece.gradedContours)
    [g.grainlineStart,g.grainlineEnd,g.foldEdgeStart,g.foldEdgeEnd].forEach(p=>p&&enclose(p));
  piece.notches.forEach(enclose);
  [piece.grainlineStart, piece.grainlineEnd, piece.foldEdgeStart, piece.foldEdgeEnd].forEach(p => p && enclose(p));
  piece.darts.forEach(dart => [dart.leg1, dart.leg2, dart.tip].forEach(enclose));
  // Clearance for projecting notch strokes, grain arrows and line width.
  return { left: bounds.left - 6, top: bounds.top - 6, right: bounds.right + 6, bottom: bounds.bottom + 6 };
}

type Rectangle = {piece:PatternPiece; index:number; box:Bounds; width:number; height:number};
type Layout = {slots:LayoutSlot[]; totalWidthMm:number; totalHeightMm:number};
const printCache = new WeakMap<PatternPiece,{signature:string;layout:Layout}>();
const formats=['letter','a4','a0'] as const;
const printCounts=(plan:Layout)=>formats.map(format=>
  locatePatternTiles(plan,format,Math.min(plan.totalWidthMm,maximumHeaderWidth),true).tiles.length);

export function packPatternPieces(pieces: PatternPiece[], maxSheetWidthMm?:number):Layout {
  // A smaller pocket window can reuse a zipper and pocket bag. Reserve the
  // bag span for its backing to keep nearby pieces in register as the support
  // shrinks. This affects paper packing only, never the actual cutting path.
  const pocket = pieces.find(p => p.pieceKey === windowIds.bag);
  const rectangles = pieces.map((piece,index)=>{
    const box=pieceBounds(piece);
    if (pocket && piece.pieceKey === windowIds.support)
      box.right += Math.max(0, pocket.widthMm - piece.widthMm);
    if (paperPair(piece)) box.bottom += 18; // reserve the transfer key below the actual cut contour
    return {piece,index,box,width:box.right-box.left,height:box.bottom-box.top};
  });
  // Imported artwork reserves the entire SVG viewport. Plain panels include
  // the sampled cut and transfer points, with 3 mm for arrowheads and ink.
  // Keep the full original gutter for darts, projecting ticks and pair keys.
  const padding = rectangles.map(({piece:p})=>p.catalogDrawing ? 2 :
    p.geometry && !p.notches.length && !p.darts.length && !paperPair(p) ? 3 : 6);
  const anchor=pieces[0] && (paperPair(pieces[0])?.[0] ?? pieces[0]);
  // Only geometry affects these origins. Rebind fresh pieces even on a cache
  // hit, so revised labels and copy-specific marks cannot retain old artwork.
  const signature=JSON.stringify([maxSheetWidthMm,padding,rectangles.map(r=>r.box)]);
  const prior=printCache.get(anchor);
  if (prior?.signature===signature) return {...prior.layout,slots:prior.layout.slots.map((s,i)=>
    ({...s,piece:pieces[i],bounds:{...s.bounds}}))};
  let result=originalLayout(rectangles,maxSheetWidthMm??806);
  if (rectangles.length>=2 && rectangles.length<=96) {
    const baseline=printCounts(result);
    const items=rectangles.map(({index,width,height})=>{
      const inset=6-padding[index];
      return {index,width:width-2*inset,height:height-2*inset};
    });
    const compact=compactPrintBoard(items,formats.map(paperTileLayout),baseline,overlap,maximumHeaderWidth,maxSheetWidthMm);
    if(compact){
      const slots=compact.map(({index,left,top,width,height})=>{
        const {piece,box}=rectangles[index], inset=6-padding[index];
        return {piece,x:left-box.left-inset,y:top-box.top-inset,tileInset:0,
          bounds:{left,top,right:left+width,bottom:top+height}};
      });
      const plan={slots,totalWidthMm:Math.ceil(Math.max(220,...slots.map(p=>p.bounds.right))+1),
        totalHeightMm:Math.ceil(Math.max(127,...slots.map(p=>p.bounds.bottom))+1)};
      const counts=printCounts(plan);
      if(counts.every((n,i)=>n<=baseline[i]) && counts.some((n,i)=>n<baseline[i]))result=plan;
    }
  }
  if(anchor)printCache.set(anchor,{signature,layout:{...result,slots:result.slots.map(s=>({...s,bounds:{...s.bounds}}))}});
  return result;
}

// The previous shelf and skyline layouts remain candidates. They also bound
// the number of sheets a denser layout is allowed to use on each medium.
function originalLayout(rectangles:Rectangle[],maxSheetWidthMm:number):Layout {
  const gap=10, clearHeader=133;
  type Placement = LayoutSlot & { index: number };
  function at(item:Rectangle,x:number,y:number):Placement {
    return {piece:item.piece,index:item.index,x:x-item.box.left,y:y-item.box.top,
      bounds:{left:x,top:y,right:x+item.width,bottom:y+item.height}};
  }
  function layout(placed:Placement[]) {
    return {slots:[...placed].sort((a,b)=>a.index-b.index),
      totalWidthMm:Math.ceil(Math.max(220,...placed.map(p=>p.bounds.right))+gap),
      totalHeightMm:Math.ceil(Math.max(clearHeader,...placed.map(p=>p.bounds.bottom))+gap)};
  }
  let x=gap,y=clearHeader,rowHeight=0;
  const shelf=layout(rectangles.map(item=>{
    if(x>gap && x+item.width+gap>maxSheetWidthMm){
      x=gap;
      y+=rowHeight+gap;
      rowHeight=0;
    }
    const placed=at(item,x,y);
    rowHeight=Math.max(rowHeight,item.height);
    x+=item.width+gap;
    return placed;
  }));
  if (rectangles.length<3 || rectangles.length>48) return shelf;
  const baseline=printCounts(shelf);
  let best=shelf;
  const score=(counts:number[],plan:typeof shelf)=>counts[0]+counts[1]+8*counts[2]+
    Math.min(.99,(plan.totalWidthMm*plan.totalHeightMm)/1e7);
  let bestScore=score(baseline,shelf);
  const orders=[
    [...rectangles].sort((a,b)=>b.height-a.height),
    [...rectangles].sort((a,b)=>b.width-a.width),
    [...rectangles].sort((a,b)=>b.width*b.height-a.width*a.height),
  ];
  for (const order of orders) for (const width of new Set([maxSheetWidthMm,...[754,576,412].filter(w=>w<maxSheetWidthMm)])) {
    const placed:Placement[]=[];
    for (const item of order) {
      const xs=[gap,...placed.map(p=>p.bounds.right+gap)].filter(x=>x===gap || x+item.width+gap<=width).sort((a,b)=>a-b);
      let bestX=gap,bestY=Infinity;
      for (const x of xs) {
        let y=clearHeader;
        // Scan existing rows top to bottom. Rotating pieces would make labels
        // and grain arrows inconsistent across the canvas, SVG and PDF maps.
        for (const p of placed) {
          if (x>=p.bounds.right+gap || x+item.width<=p.bounds.left-gap) continue;
          if (y+item.height>p.bounds.top-gap && y<p.bounds.bottom+gap) y=p.bounds.bottom+gap;
        }
        if(y<bestY){bestX=x;bestY=y;}
      }
      const next=placed.findIndex(p=>p.bounds.top>bestY);
      placed.splice(next<0?placed.length:next,0,at(item,bestX,bestY));
    }
    const candidate=layout(placed), counts=printCounts(candidate);
    const candidateScore=score(counts,candidate);
    if (counts.every((count,i)=>count<=baseline[i]) && candidateScore<bestScore) {
      best=candidate;
      bestScore=candidateScore;
    }
  }
  return best;
}

function locatePatternTiles<T extends LayoutSlot>(layout: {
  slots: T[]; totalWidthMm: number; totalHeightMm: number;
}, format: PaperFormat, headerWidth: number, keepGutterSheets=false) {
  const { tileWidth, tileHeight } = paperTileLayout(format);
  const { rows, cols } = tileCounts(layout.totalWidthMm, layout.totalHeightMm, format);
  const tiles = [];
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const left = col * (tileWidth - overlap), top = row * (tileHeight - overlap);
    const visible = layout.slots.filter(({ bounds, piece, tileInset }) => {
      // A six millimetre packing gutter is not painted. Retain clearance for
      // ticks/arrowheads; keep full bounds for catalog art and projecting darts.
      const pad = tileInset ?? (piece.geometry && !piece.notches.length && !piece.darts.length &&
        !piece.catalogDrawing && !paperPair(piece) ? 3.5 : 0);
      return bounds.left+pad < left + tileWidth && bounds.right-pad > left &&
        bounds.top+pad < top + tileHeight && bounds.bottom-pad > top;
    });
    const hasHeader = top < 126 && left < headerWidth;
    // A packed slot includes 3 or 6 mm of unprinted clearance. Sometimes
    // only that gutter reaches an extra page. A plain panel's arrowheads
    // and ticks in this strip are already covered by the neighboring 5 mm
    // overlap. Keep interiors and anything with extra artwork. Scoring and
    // legacy verification retain the original grid, so cut origins stay put.
    if(!keepGutterSheets&&!hasHeader&&visible.every(({bounds:b,tileInset,piece:p})=>{
      if(!p.geometry||p.notches.length||p.darts.length||p.catalogDrawing||paperPair(p))return false;
      const inset=(tileInset===0?3:6)-.5;
      return b.left+inset>=left+tileWidth || b.right-inset<=left ||
        b.top+inset>=top+tileHeight || b.bottom-inset<=top;
    }))continue;
    if (hasHeader || visible.length) {
      tiles.push({ code: sheetRowLabel(row) + (col + 1), left, top, hasHeader, visible });
    }
  }
  return { rows, cols, tiles };
}

export function patternPageMap(layout: ReturnType<typeof packPatternPieces>, format: PaperFormat, headerWidth: number) {
  const { rows, cols, tiles } = locatePatternTiles(layout, format, headerWidth);
  return { rows, cols, occupied: new Set(tiles.map(tile => tile.code)) };
}

// A tile entirely inside one large pattern may show no outline. Removing
// it would leave a hole. Mark these sheets explicitly in the trim margin.
function interiorTemplate(tile:{left:number;top:number;visible:LayoutSlot[]},w:number,h:number) {
  if(tile.visible.length!==1)return;
  const {piece,x,y}=tile.visible[0];
  const left=tile.left-x,top=tile.top-y;
  if(left<0||top<0||left+w>piece.widthMm||top+h>piece.heightMm)return;
  const frame=[{x:left,y:top},{x:left+w,y:top},{x:left+w,y:top+h},{x:left,y:top+h},{x:left,y:top}];
  return containsPlacement(piece.verticesMm,frame,.01)?piece.pieceKey:undefined;
}

const isWindow = (mark: ConstructionMark) =>
  mark.kind === 'placement' && mark.points.length === 5 &&
  /^(Sew box|Exit rectangle [12]|Stabilized exit|Align both openings|Wipe window|Zip \d+\.\d+ box .+)$/.test(mark.label);

// A facing has no room for a centre label or a leader through the opening.
// Print the piece name above and the transfer legend below the actual seam.
function centeredWindow(piece:PatternPiece) {
  if (!piece.constructionMarks) return;
  const mark = piece.constructionMarks.find(isWindow);
  if (!mark) return;
  const [a,,b] = mark.points;
  if (Math.abs(a.x+b.x-piece.widthMm)>.01 || Math.abs(a.y+b.y-piece.heightMm)>.01 || a.y<7) return;
  return {x:piece.widthMm/2,y:a.y/2-0.4,width:piece.widthMm-6,
    font:Math.min(3.8,a.y/3.5),bottom:b.y,w:b.x-a.x,h:b.y-a.y};
}

// A narrow mirrored pair can have the same guide on both copies. Preserve
// every physical mark and title, but share the legend only after checking
// that the two registered sets, including their multiplicities, coincide.
function stripLegend(piece: PatternPiece) {
  const { widthMm: w, heightMm: h, constructionMarks: marks } = piece;
  if (
    !piece.mirror ||
    piece.cutQty !== 2 ||
    piece.cutOnFold ||
    piece.darts.length ||
    piece.notches.length ||
    !marks?.length ||
    h < 26 ||
    h > 36 ||
    w < 30 ||
    w > 350 ||
    piece.geometry?.edges.length !== 4 ||
    !piece.geometry.edges.every((e) => e.kind === 'line') ||
    piece.grainlineStart.y !== h / 2 ||
    piece.grainlineEnd.y !== h / 2 ||
    !piece.verticesMm.every((v) => (v.x === 0 || v.x === w) && (v.y === 0 || v.y === h))
  )
    return;
  const key = (m: ConstructionMark) => m.label.replace(/^(?:Right|Left) /, '');
  const signature = (copy: number) =>
    marks
      .filter((m) => m.copy === copy)
      .map((m) => JSON.stringify([m.kind, key(m), m.points]))
      .sort();
  if (
    marks.some((m) => m.copy !== 0 && m.copy !== 1) ||
    JSON.stringify(signature(0)) !== JSON.stringify(signature(1))
  )
    return;
  const holes: { label: string; x: number }[] = [];
  const guides = new Set<string>();
  let topTick = false;
  for (const m of marks.filter((m) => m.copy === 0)) {
    const [a, b] = m.points;
    if (m.points.length !== 2) return;
    if (
      /^Hole \d+$/.test(m.label) &&
      m.kind === 'placement' &&
      a.x === b.x &&
      a.x >= 72 &&
      a.x <= w - 9 &&
      a.y >= 5 &&
      b.y <= h - 5 &&
      holes.every((t) => Math.abs(t.x - a.x) >= 17)
    ) {
      holes.push({ label: m.label, x: a.x });
    } else if (m.kind === 'placement' && a.y === h / 2 && b.y === a.y && a.x === 0 && b.x === w) {
      guides.add(key(m));
    } else if (m.kind === 'notch' && a.x === w / 2 && a.x === b.x && (a.y === h / 2 || a.y === 0) && b.y - a.y <= 4) {
      guides.add(key(m));
      topTick ||= a.y === 0;
    } else return;
  }
  if (guides.size > 1 || (topTick && h < 32)) return;
  const axis = holes.length ? Math.min(...holes.map((t) => t.x), w / 2) - 3 : w;
  if (holes.length && axis < 54) return;
  const x = axis / 2;
  const zone = piece.materialGroup ?? piece.fabricZone;
  // Some closed rectangles explicitly repeat the first point before Z.
  const boundary = piece.pathD.replace(/ L 0 0 Z$/, ' Z');
  const zero = piece.pathD === piece.seamAllowancePathD || boundary === piece.seamAllowancePathD;
  const line = (str: string, y: number, bold = false) => {
    const font = Math.min(bold ? 3.2 : 2.8, (axis - 3) / (str.length * 0.63));
    return `<text x="${x}" y="${y}" font-size="${font}"${bold ? ' font-weight="bold"' : ''}>${xml(str)}</text>`;
  };
  // Keep the type above and below the grain arrow and the support join.
  // Short backing squares have room for two short lines on each side.
  const small = w < 52;
  if (small && !zero) return;
  const lines = [
    line(piece.name, topTick ? 9 : 5, true),
    line(small ? 'Cut 2 mirrored' : 'Cut 2 mirrored · ' + zone, topTick ? 13.5 : 9.5),
    line(
      small ? zone : (zero ? 'Cut to size' : 'Stitch size') + ' · ' + Number(w.toFixed(2)) + ' × ' + h + ' mm',
      h - 6.4,
    ),
    line(small && zero ? 'No allowance' : ([...guides][0] ?? 'Marks') + ' · both copies', h - 2.2),
    ...holes.map((t) => `<text x="${t.x}" y="${h - 1.8}" font-size="2.35">${xml(t.label)}</text>`),
  ];
  return { zero, svg: `<g text-anchor="middle" font-family="sans-serif" fill="${ink}">${lines.join('')}</g>` };
}

function constructionMarks(
  marks: ConstructionMark[] | undefined,
  piece: PatternPiece,
  color: string,
  labels = true,
) {
  if (!marks?.length) return '';
  const strokes: string[] = [],
    leaders: string[] = [],
    captions: string[] = [];
  const placed: Bounds[] = [];
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  // Keep the centre piece name and cutting quantity readable on studio-drafted pieces.
  const centered = centeredWindow(piece);
  const box = centered ?? paperLabel(piece);
  // Dense curved profiles still need the same checks against the stitch
  // line. Bound scan work by the number of marks times the vertex count.
  const fitCaptions = piece.geometry && marks.length <= 32 &&
    piece.verticesMm.length * Math.max(1,marks.length) <= 12000;
  if (box) placed.push({left:box.x-box.width/2,right:box.x+box.width/2,top:box.y-5,bottom:box.y+13});
  else if (!piece.catalogDrawing)
    placed.push({
      left: piece.widthMm * 0.2,
      right: piece.widthMm * 0.8,
      top: piece.heightMm / 2 - 4,
      bottom: piece.heightMm / 2 + 8,
    });
  // Solid window, short dashes for the Y clips, long dashes for basting.
  // A registration tick generated at the box corner would otherwise look
  // like a fifth cut into the seam. The four corners already register it.
  const windows = marks.filter(isWindow);
  const window = windows[0];
  if (window) {
    const [a,,b] = window.points;
    placed.push({left:a.x - 6, right:b.x + 6, top:a.y - 3, bottom:b.y + 3});
  }
  const clip = (label:string) => label === 'Clip after sewing' || label.startsWith('Cut only after sewing ');
  if (centered && labels && window) {
    const dims = Number(centered.w.toFixed(3))+' × '+Number(centered.h.toFixed(3))+' mm';
    const instruction = marks.some(m=>clip(m.label)) ? 'Dash · clip after sewing' : '';
    const text = ['Sew box '+dims, instruction].filter(Boolean);
    const font = Math.min(centered.font,3,centered.width*1.45/Math.max(...text.map(s=>s.length)));
    const y = (piece.heightMm+centered.bottom)/2+font*(text.length===2?-.3:.3);
    text.forEach((s,i) => captions.push(
      `<text text-anchor="middle" x="${centered.x}" y="${y+i*font*1.3}" font-family="sans-serif" font-size="${font}" fill="${xml(color)}">${xml(s)}</text>`));
    placed.push({left:0,right:piece.widthMm,top:y-font-1,bottom:y+(text.length-1)*font*1.3+1});
  }
  const seen = new Set<string>();
  const painted = new Set<string>();
  for (const mark of marks) {
    if (mark.kind === 'notch' && windows.some(w=>w.label === mark.label)) continue;
    const [a, b] = mark.points;
    if (!a || !b) continue;
    const line = mark.points.map((p, i) => (i ? 'L ' : 'M ') + p.x + ' ' + p.y).join(' ');
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const dx = length ? (b.x - a.x) / length : 0,
      dy = length ? (b.y - a.y) / length : 1;
    const arrow = (point: Point2D, sign: number) => {
      const x = point.x + sign * dx * 3,
        y = point.y + sign * dy * 3;
      return `M ${x + dy} ${y - dx} L ${point.x} ${point.y} L ${x - dy} ${y + dx}`;
    };
    let extra = '';
    if (mark.kind === 'nap' || mark.kind === 'stretch') extra += arrow(b, -1);
    if (mark.kind === 'stretch') extra += ' ' + arrow(a, 1);
    if (mark.kind === 'opening')
      extra = `M ${a.x - dy * 2} ${a.y + dx * 2} L ${a.x + dy * 2} ${a.y - dx * 2}`;
    const dashes = clip(mark.label) ? '0.85 0.75' :
      mark.kind !== 'placement' || isWindow(mark) || mark.label === 'Zip stop' ? '' : '2 1';
    const identity = [line,extra,dashes].join('|');
    // Keep one transfer record per physical copy even when both copies
    // share a printed line. Repainting a line can obscure its dashes.
    const copy = mark.copy === undefined ? '' : ' data-copy="' + (mark.copy + 1) + '"';
    const stroke = painted.has(identity) ? `<path d="${line} ${extra}" display="none"/>` :
      `<path d="${line} ${extra}" fill="none" stroke="${xml(color)}" stroke-width="0.48"${dashes ? ' stroke-dasharray="'+dashes+'"' : ''}/>`;
    strokes.push(`<g${copy}><title>${xml(mark.label)}</title>${stroke}</g>`);
    painted.add(identity);
    if (!labels) continue;
    if (centered && (clip(mark.label) || isWindow(mark))) continue;
    if (window && mark !== window && isWindow(mark) && JSON.stringify(mark.points)===JSON.stringify(window.points)) continue;
    if (clip(mark.label) || mark.label === 'Support outline') {
      const key = mark.label + '-' + mark.copy;
      if (seen.has(key) || mark.kind === 'notch') continue;
      seen.add(key);
    }
    const dimension = mark === window ?
      ' ' + Number(Math.abs(b.x - a.x).toFixed(3)) + ' × ' +
        Number(Math.abs(window.points[2].y - b.y).toFixed(3)) + ' mm' : '';
    const label = mark.label + dimension +
      (piece.cutQty > 1 && mark.copy !== undefined ? ' #' + (mark.copy + 1) : '');
    // A deliberately generous Helvetica text estimate also works in an offline browser
    // without loaded fonts. Leaders preserve the exact dart/notch position as keys move.
    const font = Math.max(
      1.65,
      Math.min(fitCaptions&&mark.kind==='nap'?2.5:3, (piece.widthMm - 3) / Math.max(1, label.length * 0.68)),
    );
    const width = Math.min(piece.widthMm - 1, Math.max(font, label.length * font * 0.68)),
      gap = 1.5;
    const right = a.x > piece.widthMm / 2;
    const x = clamp(right ? a.x - width - 2 : a.x + 2, 0, piece.widthMm - width);
    const y = clamp(a.y + (a.y < piece.heightMm / 2 ? font + 1 : -2), font + 1, piece.heightMm - 1);
    let best = { x, y, overlap: Infinity, cost: Infinity };
    const step = font + gap;
    for (let row = 0; row <= Math.ceil(piece.heightMm / step); row++) {
      const displacements = row ? [row * step, -row * step] : [0];
      for (const move of displacements) {
        const cy = y + move;
        if (cy < font || cy > piece.heightMm) continue;
        // Prefer a label on the physical piece, including concave edges.
        // Keep the former leader placement when a crowded strip has no room.
        const inside = fitCaptions && row <= 8
          ? labelRuns(piece, cy-font/2, font/2+1, 1).filter(([l,r])=>r-l>=width)
            .map(([l,r])=>clamp(x,l,r-width)) : [];
        const candidates = [
          ...inside,
          x,
          clamp(a.x - width / 2, 0, piece.widthMm - width),
          clamp(right ? a.x + 2 : a.x - width - 2, 0, piece.widthMm - width),
          0,
          piece.widthMm - width,
        ];
        for (const cx of candidates) {
          const box = {
            left: cx - 0.5,
            top: cy - font - 0.7,
            right: cx + width + 0.5,
            bottom: cy + 0.8,
          };
          const overlap = placed.reduce(
            (sum, r) =>
              sum +
              Math.max(0, Math.min(box.right, r.right) - Math.max(box.left, r.left)) *
                Math.max(0, Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top)),
            0,
          );
          const cost = Math.abs(cx - x) + Math.abs(cy - y) + (fitCaptions&&!inside.includes(cx)?42:0);
          if (overlap < best.overlap || (overlap === best.overlap && cost < best.cost))
            best = { x: cx, y: cy, overlap, cost };
        }
      }
      if (best.overlap === 0 && row * step >= best.cost) break;
    }
    placed.push({
      left: best.x,
      top: best.y - font - 0.4,
      right: best.x + width,
      bottom: best.y + 0.4,
    });
    if (Math.abs(best.x - x) + Math.abs(best.y - y) > 1) {
      const endX = clamp(a.x, best.x, best.x + width),
        endY = best.y - font * 0.45;
      leaders.push(
        `<path d="M ${a.x} ${a.y} L ${endX} ${endY}" fill="none" stroke="#857980" stroke-width="0.16"/>`,
      );
    }
    captions.push(
      `<text x="${best.x}" y="${best.y}" font-family="sans-serif" font-size="${font}" fill="${xml(color)}">${xml(label)}</text>`,
    );
  }
  return [...strokes, ...leaders, ...captions].join('');
}

// The cut polygon and stitch curve can use different decimal precision, a
// different first vertex, or an explicit final edge before Z. A zero-allowance
// support still has just one physical boundary. Overprinting dashes obscures
// the cut ink, especially at the narrow point of a facing.
function sameBoundary(piece:PatternPiece) {
  if(piece.pathD===piece.seamAllowancePathD)return true;
  const cut=piece.seamAllowanceVerticesMm, seam=piece.verticesMm;
  if(!cut?.length || cut.length!==seam.length)return false;
  const near=(p:Point2D,q:Point2D)=>Math.hypot(p.x-q.x,p.y-q.y)<.001;
  const start=cut.findIndex(p=>near(p,seam[0]));
  return start>=0 && [1,-1].some(direction=>
    seam.every((q,i)=>near(cut[(start+cut.length+direction*i)%cut.length],q)));
}

export function pieceDrawing(piece: PatternPiece, options: PrintOptions): string {
  if (piece.catalogDrawing?.svg) {
    const drawing = sanitizeDiagramSvg(piece.catalogDrawing.svg);
    if (drawing) {
      const element = parseSvg(drawing);
      element.setAttribute('width', String(piece.widthMm));
      element.setAttribute('height', String(piece.heightMm));
      // Some catalog outlines omit a fold edge or have multiple decorative cut strokes.
      // Print the complete verified cutting contour in the piece's own millimetre frame.
      element.querySelectorAll('.sa').forEach(p => p.remove());
      const cut = options.showSeamAllowance && piece.seamAllowancePathD
        ? `<path d="${xml(piece.seamAllowancePathD)}" fill="none" stroke="${cutPen}" stroke-width="0.5" stroke-linejoin="round"/>`
        : '';
      return new XMLSerializer().serializeToString(element) + cut + constructionMarks(piece.constructionMarks, piece, accent);
    }
  }

  const line = (a: Point2D, b: Point2D, color: string, width: number) =>
    `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${color}" stroke-width="${width}"/>`;
  const path = (d: string, color: string, width: number, dash = 'none') =>
    `<path d="${xml(d)}" stroke="${xml(color)}" stroke-width="${width}" stroke-linejoin="round"${dash !== 'none' ? ` stroke-dasharray="${xml(dash)}"` : ''} fill="none"/>`;
  const result: string[] = [];
  const grains = new Set<string>();
  function drawGrain(a:Point2D,b:Point2D,color:string) {
    const key = [a.x,a.y,b.x,b.y].join(',');
    if(grains.has(key))return;
    grains.add(key);
    result.push(line(a,b,color,.35));
    const length=Math.hypot(b.x-a.x,b.y-a.y);
    if(length<=6)return;
    const dx=(b.x-a.x)/length, dy=(b.y-a.y)/length;
    for(const [tip,sign] of [[a,1],[b,-1]] as const)
      for(const side of [-1,1])
        result.push(line(tip,{x:tip.x+sign*3*dx-side*dy,y:tip.y+sign*3*dy+side*dx},color,.35));
  }

  const graded = options.multiSize && piece.gradedContours.length > 1;
  const narrow = graded ? undefined : stripLegend(piece);
  const exactGrades = graded && piece.gradedContours.every(g => Boolean(g.cutPathD));
  const zero=sameBoundary(piece);
  if (graded) {
    for (const grade of piece.gradedContours) {
      const outline = exactGrades && options.showSeamAllowance ? grade.cutPathD! : grade.pathD;
      result.push(`<g data-size="${xml(grade.sizeLabel)}">`);
      result.push(path(outline, grade.strokeColor, 0.45, grade.dashArray));
      if (exactGrades && grade.marksPathD) result.push(path(grade.marksPathD, grade.strokeColor, 0.45));
      if (exactGrades && grade.pathD !== piece.pathD) result.push(constructionMarks(grade.constructionMarks, piece, grade.strokeColor, false));
      if(grade.grainlineStart && grade.grainlineEnd)
        drawGrain(grade.grainlineStart,grade.grainlineEnd,grade.strokeColor);
      if(piece.cutOnFold && grade.foldEdgeStart && grade.foldEdgeEnd &&
        canonicalJson([grade.foldEdgeStart,grade.foldEdgeEnd])!==canonicalJson([piece.foldEdgeStart,piece.foldEdgeEnd]))
        result.push(line(grade.foldEdgeStart,grade.foldEdgeEnd,grade.strokeColor,.7));
      result.push('</g>');
    }
  } else if (!options.showSeamAllowance || (!narrow?.zero && !zero)) {
    // A zero-allowance layer is cut right on the join. Painting an extra
    // dashed line here also misidentifies alignment ticks as cutting ink.
    result.push(path(piece.pathD, ink, 0.45, options.showSeamAllowance ? '3 2' : 'none'));
  }
  if (!exactGrades && options.showSeamAllowance && piece.seamAllowancePathD) result.push(path(piece.seamAllowancePathD, cutPen, 0.5));
  if (piece.cutOnFold && piece.foldEdgeStart && piece.foldEdgeEnd) {
    const a = piece.foldEdgeStart, b = piece.foldEdgeEnd;
    result.push(line(a, b, '#B83A4B', 0.7));
    const length = Math.hypot(b.x-a.x,b.y-a.y);
    if (length > 0) {
      let nx = (a.y-b.y)/length, ny = (b.x-a.x)/length;
      if (nx*(piece.widthMm/2-a.x) + ny*(piece.heightMm/2-a.y) < 0) { nx = -nx; ny = -ny; }
      for (const tip of [a,b]) result.push(line(tip,{x:tip.x+nx*4,y:tip.y+ny*4},'#B83A4B',0.7));
    }
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    let angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    result.push(`<text transform="translate(${x} ${y}) rotate(${angle})" y="-1" fill="#B83A4B" text-anchor="middle" font-size="3">FOLD</text>`);
  }
  if (!exactGrades || !piece.gradedContours.every(g => g.marksPathD !== undefined)) {
    const marks = stitchMarksPath(piece.notches, piece.darts);
    if (marks) result.push(path(marks, ink, 0.4));
  }
  result.push(constructionMarks(piece.constructionMarks, piece, accent, !narrow));
  drawGrain(piece.grainlineStart,piece.grainlineEnd,accent);
  if (narrow) return result.join('') + narrow.svg;
  const label = `Cut ${piece.cutQty}${piece.mirror ? ' mirrored' : ''}${piece.cutOnFold ? ' on fold' : ''} · ${piece.materialGroup ?? piece.fabricZone}`;
  const pair = paperPair(piece);
  const centered = centeredWindow(piece);
  const box = centered ?? paperLabel(piece);
  const tx = box?.x ?? piece.widthMm / 2, ty = box?.y ?? piece.heightMm / 2;
  const detail = options.showSeamAllowance && zero
    ? 'Cut on join · no extra allowance' : piece.geometry ? `${pair ? '' : piece.pieceKey + ' · '}${piece.widthMm.toFixed(1)} × ${piece.heightMm.toFixed(1)} mm stitch` : '';
  const size = Math.max(1.5, Math.min(centered?.font ?? 4, (box?.width ?? piece.widthMm) * 1.5 / Math.max(piece.name.length, label.length, detail.length)));
  result.push(`<g text-anchor="middle" fill="${ink}" font-family="sans-serif" font-size="${size}">
    <text x="${tx}" y="${ty}" font-weight="bold">${xml(piece.name)}</text>
    <text x="${tx}" y="${ty + size * 1.4}">${xml(label)}</text>${detail ? `<text x="${tx}" y="${ty + size * 2.8}">${xml(detail)}</text>` : ''}</g>`);
  if (pair) {
    const bottom = pieceBounds(piece).bottom;
    result.push(`<g transform="translate(0 ${bottom})" fill="${ink}" font-family="sans-serif" font-size="3">
      <text y="0" font-weight="bold">${xml(piece.name)} · Cut 2 · Use marks before / after slash</text>
      ${pair.map((p,i)=>`<text y="${5+i*5}">${i+1}. ${xml(p.name)} · ${xml(p.pieceKey)}</text>`).join('')}
    </g>`);
  }
  return result.join('');
}

export function sheetHeader(pattern: UniversalPatternBundle, options: PrintOptions, totalWidthMm: number) {
  const headerWidth = Math.min(totalWidthMm, maximumHeaderWidth);
  const titleWidth = headerWidth - 146;
  const titleSize = Math.min(9, titleWidth * 1.6 / Math.max(pattern.title.length, 1));
  const grades = options.multiSize && pattern.availableSizes.length > 1 ? pattern.availableSizes.join(' / ') : pattern.baseSize;
  const nested = options.multiSize && pattern.pieces.find(p => p.gradedContours.length > 1)?.gradedContours;
  const gradedAllowances = pattern.pieces.filter(p => p.gradedContours.length > 1)
    .every(p => p.gradedContours.every(g => Boolean(g.cutPathD)));
  const lineKey = !options.showSeamAllowance ? 'Stitching lines by size · Allowance hidden'
    : gradedAllowances ? 'Cutting lines by size · Allowance included'
    : `Stitch lines by size · Cut allowance for ${pattern.baseSize}`;
  const legend = nested ? nested.slice(0, 6).map((g, index) => {
    const x = 9 + (index % 3) * 27, y = 51 + Math.floor(index / 3) * 7;
    return `<g transform="translate(${x} ${y})"><path d="M 0 0 L 8 0" stroke="${xml(g.strokeColor)}" stroke-width="0.5" stroke-dasharray="${xml(g.dashArray)}"/><text x="10" y="1" font-size="3.5">${xml(g.sizeLabel)}</text></g>`;
  }).join('') : '';
  const header = `<g font-family="sans-serif" fill="${ink}">
    <text x="9" y="19" font-size="${titleSize}" font-weight="bold">${xml(pattern.title)}</text>
    <text x="9" y="29" font-size="3.8">Scale 1:1 · Size ${xml(grades)}</text>
    <text x="9" y="36" font-size="3.5">${options.showSeamAllowance ? 'Allowance shown' : 'Allowance hidden'} · Standard seam ${pattern.seamAllowanceMm} mm</text>
    ${nested ? `<text x="9" y="43" font-size="3.3">${xml(lineKey)}</text>` : ''}
    ${!nested && !pattern.pieces.some(p => p.catalogDrawing) && options.showSeamAllowance ? '<text x="9" y="43" font-size="3.3">Solid cutting line · Dashed stitching line</text>' : ''}
    ${legend}
    <text x="9" y="76" font-size="3.4" font-weight="bold">Marking key</text>
    <text x="9" y="83" font-size="3.1">Align the grain arrow with the fabric length.</text>
    <text x="9" y="90" font-size="3.1">Place the bracketed fold edge on folded fabric.</text>
    <text x="9" y="97" font-size="3.1">Match named notches. Leave opening marks unsewn.</text>
    <text x="9" y="104" font-size="3.1">Follow nap and stretch arrows when laying out fabric.</text>
    ${pattern.draftSpec?.cloudDesign?.review?.status==='needs-work' ? '<text x="9" y="114" font-size="3.1">Test draft · Review the assembled shape before cutting final fabric.</text>' : ''}
    <g transform="translate(${headerWidth - 123} 8)" fill="none" stroke-width="0.35">
      <rect width="100" height="100" stroke="${ink}"/>
      <rect x="8" y="8" width="101.6" height="101.6" stroke="${accent}"/>
    </g>
    <text x="${headerWidth - 121}" y="122" font-size="3.5">100 mm square · 4 in (101.6 mm) square</text></g>`;
  return { header, headerWidth, gradedAllowances };
}

function prepareSheet(pattern: UniversalPatternBundle, options: PrintOptions) {
  const layout = packPatternPieces(options.reuseTemplates ? reusablePaperTemplates(pattern.pieces) : pattern.pieces);
  const { totalWidthMm, totalHeightMm } = layout;
  const slots = layout.slots.map(slot => ({
    ...slot,
    drawing: `<g transform="translate(${slot.x} ${slot.y})">${pieceDrawing(slot.piece, options)}</g>`,
  }));
  const { header, headerWidth, gradedAllowances } = sheetHeader(pattern, options, totalWidthMm);
  return { slots, totalWidthMm, totalHeightMm, header, headerWidth, gradedAllowances };
}

/** Exact origins and neighboring sheets for inspecting and reconstructing a
 * downloaded board. The SVG always exposes unpaired, editable templates. */
export function paperManifest(pattern:UniversalPatternBundle,format:PaperFormat,options:PrintOptions,legacy=false) {
  const layout=packPatternPieces(options.reuseTemplates?reusablePaperTemplates(pattern.pieces):pattern.pieces);
  const grid=locatePatternTiles(layout,format,Math.min(layout.totalWidthMm,maximumHeaderWidth),legacy);
  const paper=paperTileLayout(format);
  const tiles=grid.tiles.map(t=>({
    code:t.code, left:t.left, top:t.top, templates:t.visible.map(v=>v.piece.pieceKey),
    interiorOf:interiorTemplate(t,paper.tileWidth,paper.tileHeight),
    neighbors:grid.tiles.filter(q=>q!==t &&
      ((q.left===t.left&&Math.abs(q.top-t.top)<paper.tileHeight) ||
       (q.top===t.top&&Math.abs(q.left-t.left)<paper.tileWidth))).map(q=>q.code),
  }));
  return { ...paper, overlap, registration:registrationCode(layout,format), tiles, templates:layout.slots.map(({piece,x,y})=>({
    id:piece.pieceKey,x,y,parts:(paperPair(piece)??[piece]).map(p=>({id:p.pieceKey,count:p.cutQty,mirror:p.mirror,fold:p.cutOnFold,flipForLayout:p.flipForLayout})),
  })) };
}

function svg(view: number[], width: string | number, height: string | number, content: string): string {
  return `<svg xmlns="${svgNamespace}" width="${width}" height="${height}" viewBox="${view.join(' ')}" overflow="hidden">${content}</svg>`;
}

export function buildStandaloneSvg(pattern: UniversalPatternBundle, options: PrintOptions): string {
  requireExportable(pattern);
  requireStock(pattern,options.stock,options.multiSize);
  const { slots, totalWidthMm: w, totalHeightMm: h, header } = prepareSheet(pattern, { ...options, reuseTemplates: false });
  const drawings = slots.map(({ piece, drawing }) => {
    const metadata = `data-pattern-piece="true" data-piece-key="${xml(piece.pieceKey)}" data-piece-name="${xml(piece.name)}" data-seam-path="${xml(piece.pathD)}" data-cut-qty="${xml(piece.cutQty)}" data-on-fold="${piece.cutOnFold ? 'true' : 'false'}"`;
    return drawing.replace('<g ', () => `<g ${metadata} ${piece.flipForLayout?'data-flip-for-layout="true" ':''}`);
  });
  const issue = issueCode(pattern);
  const stamp = `<text x="9" y="66" font-size="3.1" font-family="sans-serif" fill="${ink}">Issue ${issue}</text>`;
  return svg([0, 0, w, h], `${w}mm`, `${h}mm`, header + stamp + drawings.join(''))
    .replace('<svg ', `<svg data-seam-allowance-mm="${xml(pattern.seamAllowanceMm)}" data-issue="${issue}" `);
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseSvg(markup: string): SVGSVGElement {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  if (doc.documentElement.localName !== 'svg' || doc.querySelector('parsererror')) throw new Error('The pattern drawing could not be read.');
  return doc.documentElement as unknown as SVGSVGElement;
}

function calibration(pdf: jsPDF, x: number, y: number) {
  pdf.setDrawColor(39, 28, 36);
  pdf.setLineWidth(0.35);
  pdf.rect(x, y, 100, 100);
  pdf.setDrawColor(124, 63, 91);
  pdf.rect(x + 8, y + 8, 101.6, 101.6);
  pdf.setFontSize(9);
  pdf.text('100 mm × 100 mm', x + 2, y + 5.5);
  pdf.text('4 in × 4 in (101.6 mm)', x + 106, y + 107, { align: 'right' });
}

function registration(pdf: jsPDF, x: number, y: number, w: number, h: number) {
  pdf.setLineWidth(0.15);
  pdf.setDrawColor(125);
  pdf.setLineDashPattern([1.5, 1], 0);
  pdf.rect(x, y, w, h);
  pdf.setLineDashPattern([], 0);
  for (const cx of [x, x + overlap, x + w - overlap, x + w]) {
    for (const cy of [y, y + h]) {
      pdf.line(cx - 2, cy, cx + 2, cy);
      pdf.line(cx, cy - 2, cx, cy + 2);
    }
  }
  for (const cy of [y + overlap, y + h - overlap]) {
    for (const cx of [x, x + w]) {
      pdf.line(cx - 2, cy, cx + 2, cy);
      pdf.line(cx, cy - 2, cx, cy + 2);
    }
  }
}

export interface ReprintPlan {
  previousIssue: string;
  issue: string;
  mode: 'all' | 'some' | 'none';
  total: number;
  codes: string[];
  reason: string;
  layout: string;
}

// Repacking changes the position of a cut without changing the sewing issue.
// A short human-readable key on every sheet distinguishes earlier boards.
// Replacement eligibility still compares exact coordinates and tile contents.
function registrationCode(layout:Layout,format:PaperFormat) {
  const source=JSON.stringify([paperTileLayout(format),overlap,layout.totalWidthMm,layout.totalHeightMm,
    layout.slots.map(({piece,x,y,bounds})=>[piece.pieceKey,x,y,bounds,paperPair(piece)?.map(p=>p.pieceKey)])]);
  let code=0x811c9dc5;
  for(let i=0;i<source.length;i++)code=Math.imul(code^source.charCodeAt(i),0x01000193);
  return (code>>>0).toString(36).toUpperCase().padStart(7,'0');
}

function paperSettings(format: PaperFormat, options: PrintOptions, layout:Layout) {
  return [format.toUpperCase(), options.multiSize ? 'nested' : 'single',
    options.showSeamAllowance ? 'cut' : 'seam', options.reuseTemplates ? 'paired' : 'separate'].join(' / ')+
    ' · Board '+registrationCode(layout,format);
}

/** The old print must match the issue and paper settings on the replacement cover.
 * Compare placement and full per-slot artwork rather than the input prompt or a
 * hash. A changed slot replaces every sheet it reaches, including the common
 * 5 mm strip on the far side of an apparently unchanged neighbor. */
export function planReprint(previous: UniversalPatternBundle, current: UniversalPatternBundle,
  format: PaperFormat, options: PrintOptions): ReprintPlan {
  requireExportable(current);
  requireStock(current,options.stock,options.multiSize);
  const sheet = prepareSheet(current, options);
  const grid = locatePatternTiles(sheet, format, sheet.headerWidth);
  const codes = grid.tiles.map(t => t.code);
  const base = {
    previousIssue: issueCode(previous), issue: issueCode(current), layout: paperSettings(format, options,sheet),
    total: codes.length,
  };
  const all = (reason: string): ReprintPlan => ({ ...base, mode: 'all', codes, reason });
  if (previous.atelier && current.atelier && previous.atelier.project !== current.atelier.project)
    return all('These editions belong to different projects. Print the complete new set.');
  if(current.atelier?.record?.parentIssue && current.atelier.record.parentIssue!==base.previousIssue)
    return all('The previous board does not match the recorded parent issue. Print the complete new set.');
  try { requireExportable(previous); }
  catch { return all('The earlier issue cannot be checked. Replace the complete board.'); }
  const old = prepareSheet(previous, options);
  const prior = locatePatternTiles(old, format, old.headerWidth);
  if (old.totalWidthMm !== sheet.totalWidthMm || old.totalHeightMm !== sheet.totalHeightMm ||
    old.slots.length !== sheet.slots.length || old.slots.some((slot, i) => {
      const now = sheet.slots[i];
      return slot.piece.pieceKey !== now.piece.pieceKey || slot.x !== now.x || slot.y !== now.y ||
        JSON.stringify(slot.bounds) !== JSON.stringify(now.bounds) ||
        JSON.stringify(paperPair(slot.piece)?.map(p => p.pieceKey)) !==
          JSON.stringify(paperPair(now.piece)?.map(p => p.pieceKey));
    }) || prior.tiles.length !== grid.tiles.length || grid.tiles.some((tile,i) => {
      const p = prior.tiles[i];
      return tile.code !== p.code || tile.left !== p.left || tile.top !== p.top ||
        tile.visible.length !== p.visible.length || tile.visible.some((slot,j) => slot.piece.pieceKey !== p.visible[j].piece.pieceKey);
    }))
    return all('The sheet layout moved. Replace the complete board to keep every seam in register.');
  const changes = grid.tiles.filter((t,i) => (t.hasHeader && old.header !== sheet.header) ||
      t.visible.some((slot, j) => slot.drawing !== prior.tiles[i].visible[j].drawing))
    .map(t => t.code);
  if (!changes.length)
    return { ...base, mode:'none', codes:[], reason:'The printed templates are unchanged. Use the current guide and supply list.' };
  if (format === 'a0' || changes.length === codes.length)
    return all('Replace the full set including its calibration marks.');
  return { ...base, mode:'some', codes:changes,
    reason:'Replace all listed sheets, including overlaps. Print the full set if the old issue or board code is missing or different.' };
}

export async function exportReprintPdf(previous: UniversalPatternBundle, current: UniversalPatternBundle,
  format: PaperFormat, options: PrintOptions, signal?:AbortSignal) {
  const plan = planReprint(previous, current, format, options);
  if (plan.mode === 'none') throw new Error(plan.reason);
  const file = await renderPatternPdf(current, format, options, plan.mode === 'some' ? plan : undefined);
  signal?.throwIfAborted();
  file.pdf.save(file.filename);
}

export async function exportPatternPdf(pattern: UniversalPatternBundle, format: PaperFormat, options: PrintOptions, signal?:AbortSignal) {
  const file = await renderPatternPdf(pattern, format, options);
  signal?.throwIfAborted();
  file.pdf.save(file.filename);
}

export async function buildPatternPdf(pattern: UniversalPatternBundle, format: PaperFormat, options: PrintOptions, legacy=false) {
  return (await renderPatternPdf(pattern, format, options,undefined,legacy)).pdf;
}

async function renderPatternPdf(pattern: UniversalPatternBundle, format: PaperFormat, options: PrintOptions, patch?: ReprintPlan, legacy=false) {
  requireExportable(pattern);
  requireStock(pattern,options.stock,options.multiSize);
  const issue = issueCode(pattern), settings=canonicalJson(options);
  if(patch&&patch.issue!==issue)throw Error('The reprint belongs to a different issue.');
  const { svg2pdf } = await import('svg2pdf.js');
  const sheet=prepareSheet(pattern, options);
  const { slots, totalWidthMm, totalHeightMm, header, headerWidth, gradedAllowances } = sheet;
  const { width, height, margin, tileWidth, tileHeight } = paperTileLayout(format);
  const { rows, cols, tiles: board } = locatePatternTiles({ slots, totalWidthMm, totalHeightMm }, format, headerWidth,legacy);
  const tiles = patch ? board.filter(t => patch.codes.includes(t.code)) : board;
  const stamp = `Issue ${issue} · ${paperSettings(format, options,sheet)}` + (patch ? ' · replaces ' + patch.previousIssue : '');
  const occupied = new Set(tiles.map(tile => tile.code));
  const pdf = new jsPDF({ unit: 'mm', format: [width, height], precision: 5, compress: true });
  pdf.setProperties({ title: pattern.title, subject: 'Actual-size sewing pattern', creator: 'Pattern Engine' });
  const paper = format === 'letter' ? 'US Letter' : format.toUpperCase();
  const sheetPages = new Map<string,number>();
  const mapLinks:{ code:string; page:number; x:number; y:number; size:number }[]=[];
  const mapPages:number[]=[];

  function drawMap(
    x: number,
    y: number,
    cell: number,
    rowStart = 0,
    rowEnd = rows,
    colStart = 0,
    colEnd = cols,
  ) {
    const page=pdf.getCurrentPageInfo().pageNumber;
    mapPages.push(page);
    pdf.setLineWidth(0.2);
    pdf.setDrawColor(98);
    pdf.setTextColor(47);
    pdf.setFontSize(Math.min(8, cell * 1.1));
    for (let r = rowStart; r < rowEnd; r++)
      for (let c = colStart; c < colEnd; c++) {
        const left = x + (c - colStart) * cell,
          top = y + (r - rowStart) * cell,
          code = sheetRowLabel(r) + (c + 1);
        pdf.rect(left, top, cell, cell);
        if (occupied.has(code)) {
          pdf.text(code, left + cell / 2, top + cell * 0.57, { align: 'center' });
          mapLinks.push({code,page,x:left,y:top,size:cell});
        }
      }
  }

  if (format !== 'a0') {
    let y = 22;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    const title = pdf.splitTextToSize(pattern.title, width - 32);
    pdf.text(title, 16, y);
    y += title.length * 6 + 8;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    for (const message of [
      `${paper} · ${cols} × ${rows} tile grid · ${tiles.length} ${tiles.length === 1 ? 'sheet' : 'sheets'}`,
      ...(patch ? [
        `Replacement sheets for issue ${patch.previousIssue}. Blank cells keep the earlier sheets.`,
        'Use only with the same board code and previous issue. Print the full set if either is missing or different.',
      ] : ['Select a numbered tile in the PDF to jump to that sheet. Blank tiles require no paper.']),
      'Print at 100% (actual size). Measure both calibration squares before cutting.',
      'Trim to the dashed page borders, overlap the printed area by 5 mm and align the crosses.',
      `Base size ${pattern.baseSize}. Seam allowance ${pattern.seamAllowanceMm} mm (${options.showSeamAllowance ? 'shown' : 'hidden'}).`,
      ...(options.multiSize && pattern.availableSizes.length > 1 ? [
        options.showSeamAllowance && gradedAllowances ? 'Each size line is a cutting outline. Construction-specific seam and hem allowances are included.'
          : 'These lines show stitching positions. For cutting, print again with the construction-specific seam and hem allowances shown.',
      ] : []),
    ]) {
      const lines = pdf.splitTextToSize(message, width - 32);
      pdf.text(lines, 16, y);
      y += 4.5 * lines.length + 3;
    }
    calibration(pdf, 16, y + 1);
    y += 120;
    const cell = Math.min(18, (width - 32) / cols, (height - y - 12) / rows);
    if(cell>=5)drawMap(16,y,cell);
    else {
      // Large jackets may need more map rows than fit below the cover calibration.
      // Keep tile IDs readable and paginate the map rather than silently omitting it.
      pdf.setFontSize(9);
      pdf.text('The tile map follows this calibration page.',16,y);
      const mapCell=7,maxRows=Math.floor((height-50)/mapCell),maxCols=Math.floor((width-32)/mapCell);
      for(let r=0;r<rows;r+=maxRows)for(let c=0;c<cols;c+=maxCols){
        const endRow=Math.min(rows,r+maxRows),endCol=Math.min(cols,c+maxCols);
        pdf.addPage([width,height],'portrait');pdf.setFontSize(14);
        pdf.text('Pattern tile map',16,20);
        pdf.setFontSize(9);
        pdf.text(`Rows ${sheetRowLabel(r)}–${sheetRowLabel(endRow-1)} · columns ${c+1}–${endCol}. Blank cells need no sheet.`,16,28);
        drawMap(16,35,mapCell,r,endRow,c,endCol);
      }
    }
  }

  for (const [index, { code, left, top, hasHeader, visible }] of tiles.entries()) {
    if (format !== 'a0' || index) pdf.addPage([width, height], 'portrait');
    sheetPages.set(code,pdf.getCurrentPageInfo().pageNumber);
    const content = (hasHeader ? header : '') + visible.map(slot => slot.drawing).join('');
    const tile = parseSvg(svg([left, top, tileWidth, tileHeight], tileWidth, tileHeight, content));
    pdf.saveGraphicsState();
    pdf.rect(margin, margin, tileWidth, tileHeight, null);
    pdf.clip();
    pdf.discardPath();
    await svg2pdf(tile, pdf, { x: margin, y: margin, width: tileWidth, height: tileHeight, loadExternalStyleSheets: false });
    pdf.restoreGraphicsState();
    if(format==='a0' && index===0 && tiles.length>1){
      // A plotter map fits in the unoccupied header band of the first sheet.
      const cell=Math.min(12,94/rows,(width-365)/cols);
      pdf.setFontSize(10);pdf.text('Plotter sheet map · Select a tile to jump',margin+325,margin+14);
      drawMap(margin+325,margin+20,cell);
    }
    registration(pdf, margin, margin, tileWidth, tileHeight);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    const available = width - 2 * margin - pdf.getTextWidth(stamp) - 8;
    pdf.setFontSize(8);
    const tileTitle = pdf.splitTextToSize(`${paper}  ${code}  |  ${pattern.title}`, available);
    pdf.text(tileTitle[0] + (tileTitle.length > 1 ? '...' : ''), margin, margin - 4);
    const interior=interiorTemplate({left,top,visible},tileWidth,tileHeight);
    pdf.text(`Sheet ${index+1} of ${tiles.length}  |  100% actual size · 5 mm overlap`+
      (interior?'  |  Interior sheet · keep for assembly':''), margin, height - 5);
    if (mapPages.length) {
      const map = 'Tile map';
      const x=width-margin-pdf.getTextWidth(map);
      pdf.text(map,x,height-5);
      pdf.link(x-1,height-9,width-margin-x+3,6,{pageNumber:mapPages[0]});
    }
  }
  for (const {code,page,x,y,size} of mapLinks) {
    const target=sheetPages.get(code);
    if (target===undefined) continue;
    pdf.setPage(page);
    pdf.link(x,y,size,size,{pageNumber:target});
  }
  // Keep every downloaded page traceable without touching the calibrated
  // drawing area. A replacement's cover also identifies the retained set.
  for (let n = 1; n <= pdf.getNumberOfPages(); n++) {
    pdf.setPage(n);
    pdf.setTextColor(75, 45, 64);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.text(stamp, width - margin, margin - 4, { align: 'right' });
  }
  requireExportable(pattern);
  if(issue!==issueCode(pattern)||settings!==canonicalJson(options))throw Error('The issue changed while preparing the pattern. Print the current revision.');
  return {pdf, filename:`${slugify(pattern.title)}-${issue}${patch ? '-replacement' : ''}-${format === 'a0' ? 'A0-plotter' : `tiled-${format}`}.pdf`};
}

function imageSvgData(url: string) {
  const comma = url.indexOf(',');
  return /;base64/i.test(url.slice(0, comma)) ? atob(url.slice(comma + 1)) : decodeURIComponent(url.slice(comma + 1));
}

export async function exportTechPackPdf(pattern: UniversalPatternBundle, stock?:KitStock, shareable=false, multiSize=false, signal?:AbortSignal) {
  const pdf = await buildTechPackPdf(pattern,shareable,stock,undefined,false,multiSize);
  signal?.throwIfAborted();
  pdf.save(`${slugify(pattern.title)}-${issueCode(pattern)}-tech-pack.pdf`);
}

/** The shareable issue kit omits the saved preview and body measurement rows.
 * Finished dimensions and actual sewing instructions still belong in the guide. */
export async function buildTechPackPdf(pattern: UniversalPatternBundle, shareable = false, stock?:KitStock, stepPages?:number[], measureOnly=false, multiSize=false, edition?:{legacy?:boolean;workbook?:Workbook}) {
  const modern=!edition?.legacy;
  requireExportable(pattern);
  const rows=requireStock(pattern,stock,multiSize), issue=issueCode(pattern);
  const sizes=multiSize?alternateStock(pattern,stock):[];
  const snapshot=canonicalJson([stock,pattern.proficiencyLevel,paperFacts(pattern)]);
  const { svg2pdf } = await import('svg2pdf.js');
  const pdf = new jsPDF({ unit: 'mm', format: 'letter', compress: true, precision: 5 });
  pdf.setProperties({ title: `${pattern.title} — Tech Pack`, creator: 'Pattern Engine' });
  const margin = 16, bottom = 256, width = pdf.internal.pageSize.getWidth() - margin * 2;
  let y = 22;
  function space(height: number) {
    if (y + height > bottom) { pdf.addPage(); y = 20; }
  }
  function write(text: string, size = 10, bold = false) {
    if(shareable)text=publicGuideText(text,pattern.draftSpec);
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    const lineHeight = size * 0.44;
    for (const line of pdf.splitTextToSize(text, width)) {
      space(lineHeight);
      pdf.text(line, margin, y);
      y += lineHeight;
    }
    y += 2;
  }
  function prepareDiagram(rawSvg: string, maxHeight: number) {
    const drawing = sanitizeDiagramSvg(rawSvg);
    if (!drawing) return;
    const root = parseSvg(drawing);
    const view = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
    if (!view || view.length !== 4 || !(view[2] > 0 && view[3] > 0)) return;
    const scale = Math.min(width / view[2], maxHeight / view[3]);
    const w = view[2] * scale, h = view[3] * scale;
    root.setAttribute('width', String(w));
    root.setAttribute('height', String(h));
    return {root, w, h};
  }
  async function drawPrepared(art: ReturnType<typeof prepareDiagram>) {
    if (!art) return;
    const {root, w, h} = art;
    space(h + 5);
    if(!measureOnly)await svg2pdf(root, pdf, { x: margin, y, width: w, height: h, loadExternalStyleSheets: false });
    y += h + 5;
  }
  const drawDiagram = (svg: string, maxHeight: number) => drawPrepared(prepareDiagram(svg,maxHeight));
  function heightOf(text: string, size: number, bold = false) {
    pdf.setFont('helvetica',bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    return pdf.splitTextToSize(text,width).length * size * 0.44 + 2;
  }
  function heading(text: string) { space(18); y += 2; write(text, 13, true); }

  write(pattern.title, 18, true);
  write(`Technical pack · ${pattern.baseSize} · Seam allowance ${pattern.seamAllowanceMm} mm · Skill ${pattern.proficiencyLevel}/10`);
  pdf.setTextColor(124,63,91).setFontSize(10);
  pdf.textWithLink('Open this lesson in Pattern Engine · Sign in on a device with this issue',margin,y,
    {url:'https://patternengine.app/#sew='+issue});
  pdf.setTextColor(38,28,36);
  y+=8;
  if(modern){
    write('Make a sample before cutting your final fabric. The diagrams show placement and seam matches. Only the cutting pattern is full size.',9);
    if(pattern.proficiencyLevel<=4)
      write('The right side is the face you want to show. Place right sides together before sewing a standard seam. Follow the step when it calls for a different arrangement.',9);
  }
  const picture = shareable ? undefined : safePreviewUrl(pattern.finishedPreviewImageUrl);
  if (picture?.startsWith('data:image/svg+xml')) {
    await drawDiagram(imageSvgData(picture), 62);
  } else if (picture) {
    try {
      const image = pdf.getImageProperties(picture);
      const scale = Math.min(width / image.width, 62 / image.height);
      const h = image.height * scale;
      space(h + 5);
      pdf.addImage(picture, image.fileType, margin, y, image.width * scale, h);
      y += h + 5;
    } catch {
      write('The saved preview image could not be read.', 9);
    }
  }
  if (picture && pattern.finishedPreviewCaption) write(pattern.finishedPreviewCaption, 9);

  const design = pattern.draftSpec?.componentDesign;
  const intent = pattern.draftSpec?.intent;
  if (intent?.kind==='plush-shell') {
    heading('Finished target and fabric layers');
    write('Target height '+intent.height+' mm after stuffing. The opened base and top cap define this design height. Check actual height and shape in a lightly stuffed sample before committing final fabric.',9);
    write(intent.contrast ? 'The underside uses the contrasting fabric. The arm skins have distinct mirrored templates. Place their printed sides up on the right sides of their fabrics.' :
      'Cut both the upper and underside skins from the same fabric. Place each mirror-shaped template printed side up.',9);
  }
  if (design?.fit) {
    heading('Measurements and ease');
    const sizes = [{ label: pattern.baseSize, design }, ...(multiSize?pattern.draftSpec?.componentSizes ?? []:[])];
    for (const size of sizes) {
      const fit = size.design.fit;
      if (!fit || !pattern.availableSizes.includes(size.label)) continue;
      if (!shareable) write(`${size.label}: confirmed body waist ${fit.bodyWaist} mm and hip ${fit.bodyHip} mm. Wearing ease adds ${fit.waistEase} mm at the waist and ${fit.hipEase} mm at the hip.`);
      else write(`Size ${size.label}`, 10, true);
      write(`Finished waist ${fit.bodyWaist + fit.waistEase} mm, hip ${fit.bodyHip + fit.hipEase} mm, length ${fit.length} mm. Measure the hip ${fit.hipDrop} mm below the waist. Use an invisible zipper with ${fit.zipper} mm of usable teeth.`);
    }
    write('Check ease, the hip depth, and access through the zipper in a sample before cutting the final fabric.', 9);
  }
  if (design?.lofts?.length) {
    heading('Measured cross-sections');
    const mm=(n:number)=>Number(n.toFixed(2));
    for (const loft of design.lofts) {
      const losses = loftCircumferenceLoss(loft);
      for (const [i, station] of loft.stations.entries()) {
        write(`Section ${i + 1} at ${mm(station.height)} mm: ${mm(station.width)} × ${mm(station.depth)} mm. Center offset ${mm(station.across)} mm across and ${mm(station.forward)} mm forward. Sewn perimeter ${Math.round(losses[i].measuredMm)} mm.`, 9);
      }
      write(`The sewn perimeter is up to ${Math.max(...losses.map(s => s.differencePercent)).toFixed(1)}% shorter than the smooth ellipse. Check clearance and shape in a sample.`, 9);
    }
  }
  if (design?.fit || design?.lofts?.length) write('Validation level: computationally checked. Physical sample pending.', 9);

  heading('Materials and notions');
  write(pattern.techPack.fabricSummary);
  write('Purchase lengths include the practice cuts below. Width is usable after washing. Buy in 5 cm increments. A separate fitting sample needs additional cloth.',9);
  if(modern&&pattern.draftSpec?.options?.fabricWidthBasis==='estimate')
    write('Default roll widths are estimates. Check usable width before buying. For a narrower roll, change the width in Supplies and download a new layout.',9);
  if(stock?.repeat?.along || stock?.repeat?.across)
    write('Print repeat in mm · '+stock.repeat.across+' across × '+stock.repeat.along+' along. Register motifs at each layout corner and check curved seams by hand.',9);
  if(sizes.length) write('Choose one size. Use only its materials and cutting map. Practice and illustrated seam lengths follow size '+pattern.baseSize+'.',9);
  for(const option of [{size:pattern.baseSize,rows,notions:notionList(pattern)},...sizes]){
    if(sizes.length)write('Size '+option.size,11,true);
    if(modern){
      for(const [i,m] of materialList(option.rows).entries()){
        const row=option.rows[i];
        space(18);
        write(m.item+' · '+m.quantity+' · '+yardage(row.length)+' rounded up to 1/8 yd',10,true);
        write(m.spec,9);
        const use=fabricUse(row);if(use)write(use,9);
      }
      if(option.notions.length){
        space(16);write('Thread, hardware and other notions',10,true);
        for(const m of option.notions)write(m.item+' · '+m.quantity+' · '+m.spec,9);
      }
    }else for (const m of [...materialList(option.rows), ...option.notions]) write(`${m.item} · ${m.quantity} · ${m.spec}`);
  }
  heading('Practice cloth');
  for(const row of rows.filter(r=>r.practice.length)){
    write(row.zone+' · Reserve the last '+row.practiceMm+' mm after the final cuts.',10,true);
    for(const line of practiceList(row))write(line,9);
  }
  heading('Machine setup');
  for(const line of machineSetup(pattern))write(line,9);
  heading('Cutting list');
  for (const piece of pattern.pieces) {
    write(`${piece.name} — ${piece.catalogDrawing?.cutInstructions || `Cut ${piece.cutQty}${piece.mirror ? ' mirrored' : ''}${piece.cutOnFold ? ' on fold' : ''} · ${piece.materialGroup ?? piece.fabricZone}${piece.flipForLayout?' · flip paper':''}`}`);
    if (piece.sewingNotes) write(piece.sewingNotes, 9);
  }
  for (const note of pattern.techPack.cuttingInstructions) write(note);
  const maps=[{size:pattern.baseSize,rows},...sizes].flatMap(option=>
    techPackLayoutPanels(pattern,width,option.rows).map(panel=>({...panel,size:option.size})));
  for(const [i,panel] of maps.entries()){
    const title=`Fabric cutting layout · ${panel.material}${sizes.length?" · "+panel.size:""}`;
    const span=`Panel ${i+1} of ${maps.length} · ${panel.span}`;
    const intro='Use the numbered pieces to arrange the fabric. Cut from the full-size pattern sheets.';
    const drawing=prepareDiagram(panel.diagram,125);
    // A cutting list can run just a few lines onto a fresh page. Add any
    // complete layout and its entire key that fit in the remaining space.
    const total=heightOf(title,14,true)+heightOf(span,9)+heightOf(intro,9)
      +(drawing?.h??0)+10+panel.key.reduce((n,key)=>n+heightOf(key,9),0);
    if(!modern||y+total>bottom){pdf.addPage();y=22;}else y+=5;
    write(title,14,true);
    write(span,9);
    write(intro,9);
    await drawPrepared(drawing);
    for(const item of panel.key)write(item,9);
  }
  const timeline=constructionTimeline(pattern,{stock});
  const book=edition?.workbook;
  if(book){
    book.start=timeline.actions.filter(a=>a.lessonIndex<0&&a.kind!=='finish');
    book.finish=timeline.actions.filter(a=>a.lessonIndex<0&&a.kind==='finish');
  }
  const openings=openingWalks(pattern);
  const done=new Set<string>();
  for (const [index,step] of pattern.techPack.assemblySteps.entries()) {
    const title = `Step ${step.stepNumber}. ${step.title}`;
    const lesson=timeline.list[index];
    if(lesson.requires.some(id=>!done.has(id)))throw Error('Check the prerequisite order before '+title+'.');
    done.add(lesson.id);
    const operation=lesson.operation;
    const actions=timeline.actions.filter(a=>a.lessonIndex===index);
    const notes: string[] = [];
    if (operation.pieces.length) notes.push(operation.pieces.map(copyLabel).join('  /  '));
    else if (step.piecesUsed.length) notes.push(step.piecesUsed.join(', '));
    for (const join of operation.joins) {
      const walk = seamWalk(pattern, join);
      if (!walk) { notes.push(join.id); continue; }
      const {a, b} = walk;
      const side = (s: typeof a) => s.piece.name + ' #' + s.copy + ' (' + Number(s.length.toFixed(3)) + ' mm)';
      if (join.overlay === 'both' && a.piece===b.piece && a.copy===b.copy)
        notes.push(join.id + ' · marked line on ' + side(a));
      else notes.push(join.id + ' · ' + side(a) + ' to ' + side(b) + (join.mechanics && join.mechanics !== 'match' ? ' · '+join.mechanics : ''));
    }
    for(const opening of openings.filter(o=>operation.openings.some(f=>f.label===o.label))) {
      notes.push(opening.label+' · '+Number(opening.length.toFixed(3))+' mm measured · '+Number(opening.minimumMm.toFixed(3))+' mm minimum');
    }
    const warnings=[...new Set(actions.map(a=>a.warning).filter(Boolean))];
    for(const note of warnings)notes.push('Check · '+note);
    const ends=modern?markedEnds(actions):undefined;
    if(ends)notes.push(matchKey);
    if(modern){
      // Keep the actual easing, turning and clip instructions in the paper
      // copy. The player is useful, but the maker may be away from a screen.
      const details=new Set<string>();
      for(const action of actions){
        if(action.incomplete)continue;
        if(action.kind==='pin'&&(action.join?.mechanics==='stretch'||action.caption.startsWith('Distribute '))||
          ['grade','roll','hardware','clip'].includes(action.kind))
          details.add((action.join?.id?action.join.id+' · ':'')+action.caption);
        if(action.kind==='turn'&&action.access)
          details.add('Ease a little through the opening at a time. Stop if it catches. Support the seam ends with your fingers.');
        if(action.kind==='sew'&&action.stitches?.pivots.size)
          details.add('At a corner, stop with the needle down. Raise the foot, pivot the fabric, lower the foot and continue.');
      }
      for(const d of details)if(!step.instruction.includes(d))notes.push(d);
    }
    const panels=actionDiagrams(actions,ends);
    book?.sections.push({actions,art:panels,hasEndpoints:!!ends});
    // Fit short lessons two to a page. Use only single-row app drawings
    // where the smallest 8.3-unit label still prints at least 8.3 points.
    const textHeight=2+heightOf(title,13,true)+notes.reduce((sum,text)=>sum+heightOf(text,9),0)
      +heightOf(shareable?publicGuideText(step.instruction,pattern.draftSpec):step.instruction,10);
    const available=(bottom-22)/2-textHeight-5.1;
    const oneRow=panels.length===1&&new Set(actions.flatMap(a=>a.copies.map(copyId))).size<=3;
    const figureHeight=modern&&oneRow&&available>=48?Math.min(available,76):76;
    const figures=(panels.length?panels:[step.diagramSvg]).map(s=>prepareDiagram(s,figureHeight));
    if(figures.some(d=>!d))throw Error('Rebuild the illustration for '+title+' before printing.');
    // Reserve the actual wrapped text and figure, so a step's directions
    // stay with its picture whenever the complete operation fits one page.
    const total = textHeight+figures.reduce((n,art)=>n+art!.h+5,0);
    space(Math.min(total, bottom - 20));
    heading(title);
    if(stepPages)stepPages[index]=pdf.getCurrentPageInfo().pageNumber;
    for (const note of notes) write(note,9);
    write(step.instruction);
    for(const art of figures){
      if(y+art!.h+5>bottom){pdf.addPage();y=20;write(title+' · continued',10,true);}
      await drawPrepared(art);
    }
  }
  requireExportable(pattern);
  if(issue!==issueCode(pattern)||snapshot!==canonicalJson([stock,pattern.proficiencyLevel,paperFacts(pattern)]))throw Error('The issue changed while preparing the guide.');
  const pages = pdf.getNumberOfPages();
  for (let n = 1; n <= pages; n++) {
    pdf.setPage(n); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8);
    pdf.text(`Pattern Engine · Issue ${issue} · ${n} / ${pages}`, margin, 269);
  }
  return pdf;
}

/** Measure with the same type, wrapping, figures and placement as the shared
 * guide. Omitting vector paint here does not change any page break. */
export async function guideStepPages(pattern:UniversalPatternBundle,stock?:KitStock,multiSize=false) {
  const pages:number[]=[];
  await buildTechPackPdf(pattern,true,stock,pages,true,multiSize);
  return pages;
}

function slugify(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'pattern';
}
