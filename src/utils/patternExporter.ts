import { jsPDF } from 'jspdf';
import { requireExportable } from './exportReadiness';
import { paperPair, paperLabel, labelRuns, reusablePaperTemplates } from './printTemplates';
import { techPackLayoutPanels } from './techPackLayout';
import { copyLabel, guideOperation, seamWalk } from '../local/sewingGuide';
import { stitchMarksPath } from './stitchMarks';
import { loftCircumferenceLoss } from '../local/developable/loft';
import { safePreviewUrl, sanitizeDiagramSvg } from '../local/librarySvg';
import type { ConstructionMark, PaperFormat, PatternPiece, Point2D, UniversalPatternBundle } from '../types/pattern';

type PrintOptions = { multiSize: boolean; showSeamAllowance: boolean; reuseTemplates?: boolean };
type Bounds = { left: number; top: number; right: number; bottom: number };
interface LayoutSlot {
  piece: PatternPiece;
  x: number;
  y: number;
  bounds: Bounds;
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
  piece.notches.forEach(enclose);
  [piece.grainlineStart, piece.grainlineEnd, piece.foldEdgeStart, piece.foldEdgeEnd].forEach(p => p && enclose(p));
  piece.darts.forEach(dart => [dart.leg1, dart.leg2, dart.tip].forEach(enclose));
  // Clearance for projecting notch strokes, grain arrows and line width.
  return { left: bounds.left - 6, top: bounds.top - 6, right: bounds.right + 6, bottom: bounds.bottom + 6 };
}

export function packPatternPieces(pieces: PatternPiece[], maxSheetWidthMm = 806) {
  const gap=10, clearHeader=133;
  const rectangles = pieces.map((piece,index)=>{
    const box=pieceBounds(piece);
    if (paperPair(piece)) box.bottom += 18; // reserve the transfer key below the actual cut contour
    return {piece,index,box,width:box.right-box.left,height:box.bottom-box.top};
  });
  type Rectangle = typeof rectangles[number];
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
  const formats=['letter','a4','a0'] as const;
  const printCounts=(plan:typeof shelf)=>formats.map(format=>locatePatternTiles(plan,format,Math.min(plan.totalWidthMm,maximumHeaderWidth)).tiles.length);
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
}, format: PaperFormat, headerWidth: number) {
  const { tileWidth, tileHeight } = paperTileLayout(format);
  const { rows, cols } = tileCounts(layout.totalWidthMm, layout.totalHeightMm, format);
  const tiles = [];
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const left = col * (tileWidth - overlap), top = row * (tileHeight - overlap);
    const visible = layout.slots.filter(({ bounds }) => bounds.left < left + tileWidth &&
      bounds.right > left && bounds.top < top + tileHeight && bounds.bottom > top);
    const hasHeader = top < 126 && left < headerWidth;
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
  const box = paperLabel(piece);
  const fitCaptions = piece.geometry && piece.verticesMm.length <= 160 && marks.length <= 32;
  if (box) placed.push({left:box.x-box.width/2,right:box.x+box.width/2,top:box.y-5,bottom:box.y+13});
  else if (!piece.catalogDrawing)
    placed.push({
      left: piece.widthMm * 0.2,
      right: piece.widthMm * 0.8,
      top: piece.heightMm / 2 - 4,
      bottom: piece.heightMm / 2 + 8,
    });
  for (const mark of marks) {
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
    strokes.push(
      `<g><title>${xml(mark.label)}</title><path d="${line} ${extra}" fill="none" stroke="${xml(color)}" stroke-width="0.48"${mark.kind === 'placement' ? ' stroke-dasharray="2 1"' : ''}/></g>`,
    );
    if (!labels) continue;
    const label =
      mark.label + (piece.cutQty > 1 && mark.copy !== undefined ? ' #' + (mark.copy + 1) : '');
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

  const graded = options.multiSize && piece.gradedContours.length > 1;
  const exactGrades = graded && piece.gradedContours.every(g => Boolean(g.cutPathD));
  if (!exactGrades && options.showSeamAllowance && piece.seamAllowancePathD) result.push(path(piece.seamAllowancePathD, cutPen, 0.5));
  if (graded) {
    for (const grade of piece.gradedContours) {
      const outline = exactGrades && options.showSeamAllowance ? grade.cutPathD! : grade.pathD;
      result.push(path(outline, grade.strokeColor, 0.45, grade.dashArray));
      if (exactGrades && grade.marksPathD) result.push(path(grade.marksPathD, grade.strokeColor, 0.45));
      if (exactGrades && grade.pathD !== piece.pathD) result.push(constructionMarks(grade.constructionMarks, piece, grade.strokeColor, false));
    }
  } else {
    result.push(path(piece.pathD, ink, 0.45, options.showSeamAllowance ? '3 2' : 'none'));
  }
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
  result.push(constructionMarks(piece.constructionMarks, piece, accent));
  const a = piece.grainlineStart, b = piece.grainlineEnd;
  result.push(line(a, b, accent, 0.35));
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length > 6) {
    const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length;
    for (const [tip, sign] of [[a, 1], [b, -1]] as const) {
      for (const side of [-1, 1]) {
        result.push(line(tip, { x: tip.x + sign * 3 * dx - side * dy, y: tip.y + sign * 3 * dy + side * dx }, accent, 0.35));
      }
    }
  }
  const label = `Cut ${piece.cutQty}${piece.mirror ? ' mirrored' : ''}${piece.cutOnFold ? ' on fold' : ''} · ${piece.materialGroup ?? piece.fabricZone}`;
  const pair = paperPair(piece);
  const box = paperLabel(piece);
  const tx = box?.x ?? piece.widthMm / 2, ty = box?.y ?? piece.heightMm / 2;
  const detail = piece.geometry ? `${pair ? '' : piece.pieceKey + ' · '}${piece.widthMm.toFixed(1)} × ${piece.heightMm.toFixed(1)} mm stitch` : '';
  const size = Math.max(1.5, Math.min(4, (box?.width ?? piece.widthMm) * 1.5 / Math.max(piece.name.length, label.length, detail.length)));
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

function svg(view: number[], width: string | number, height: string | number, content: string): string {
  return `<svg xmlns="${svgNamespace}" width="${width}" height="${height}" viewBox="${view.join(' ')}" overflow="hidden">${content}</svg>`;
}

export function buildStandaloneSvg(pattern: UniversalPatternBundle, options: PrintOptions): string {
  requireExportable(pattern);
  const { slots, totalWidthMm: w, totalHeightMm: h, header } = prepareSheet(pattern, { ...options, reuseTemplates: false });
  const drawings = slots.map(({ piece, drawing }) => {
    const metadata = `data-pattern-piece="true" data-piece-key="${xml(piece.pieceKey)}" data-piece-name="${xml(piece.name)}" data-seam-path="${xml(piece.pathD)}" data-cut-qty="${xml(piece.cutQty)}" data-on-fold="${piece.cutOnFold ? 'true' : 'false'}"`;
    return drawing.replace('<g ', () => `<g ${metadata} `);
  });
  return svg([0, 0, w, h], `${w}mm`, `${h}mm`, header + drawings.join(''))
    .replace('<svg ', `<svg data-seam-allowance-mm="${xml(pattern.seamAllowanceMm)}" `);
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

export async function exportPatternPdf(pattern: UniversalPatternBundle, format: PaperFormat, options: PrintOptions) {
  requireExportable(pattern);
  const { svg2pdf } = await import('svg2pdf.js');
  const { slots, totalWidthMm, totalHeightMm, header, headerWidth, gradedAllowances } = prepareSheet(pattern, options);
  const { width, height, margin, tileWidth, tileHeight } = paperTileLayout(format);
  const { rows, cols, tiles } = locatePatternTiles({ slots, totalWidthMm, totalHeightMm }, format, headerWidth);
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
      'Select a numbered tile in the PDF to jump to that sheet. Blank tiles require no paper.',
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
    pdf.setFontSize(8);
    pdf.text(`${paper}  ${code}  |  ${pattern.title}`, margin, margin - 4, { maxWidth: width - 2 * margin });
    pdf.text(`Sheet ${index+1} of ${tiles.length}  |  100% actual size · 5 mm overlap`, margin, height - 5);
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
  pdf.save(`${slugify(pattern.title)}-${format === 'a0' ? 'A0-plotter' : `tiled-${format}`}.pdf`);
}

function imageSvgData(url: string) {
  const comma = url.indexOf(',');
  return /;base64/i.test(url.slice(0, comma)) ? atob(url.slice(comma + 1)) : decodeURIComponent(url.slice(comma + 1));
}

export async function exportTechPackPdf(pattern: UniversalPatternBundle) {
  requireExportable(pattern);
  const { svg2pdf } = await import('svg2pdf.js');
  const pdf = new jsPDF({ unit: 'mm', format: 'letter', compress: true, precision: 5 });
  pdf.setProperties({ title: `${pattern.title} — Tech Pack`, creator: 'Pattern Engine' });
  const margin = 16, bottom = 256, width = pdf.internal.pageSize.getWidth() - margin * 2;
  let y = 22;
  function space(height: number) {
    if (y + height > bottom) { pdf.addPage(); y = 20; }
  }
  function write(text: string, size = 10, bold = false) {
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
    await svg2pdf(root, pdf, { x: margin, y, width: w, height: h, loadExternalStyleSheets: false });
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
  const picture = safePreviewUrl(pattern.finishedPreviewImageUrl);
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
    const sizes = [{ label: pattern.baseSize, design }, ...(pattern.draftSpec?.componentSizes ?? [])];
    for (const size of sizes) {
      const fit = size.design.fit;
      if (!fit || !pattern.availableSizes.includes(size.label)) continue;
      write(`${size.label}: confirmed body waist ${fit.bodyWaist} mm and hip ${fit.bodyHip} mm. Wearing ease adds ${fit.waistEase} mm at the waist and ${fit.hipEase} mm at the hip.`);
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
  write(`Estimated fabric: ${pattern.techPack.estimatedYardage}`);
  for (const m of [...pattern.techPack.materials, ...pattern.techPack.notions]) write(`${m.item} · ${m.quantity} · ${m.spec}`);
  heading('Cutting list');
  for (const piece of pattern.pieces) {
    write(`${piece.name} — ${piece.catalogDrawing?.cutInstructions || `Cut ${piece.cutQty}${piece.mirror ? ' mirrored' : ''}${piece.cutOnFold ? ' on fold' : ''} · ${piece.materialGroup ?? piece.fabricZone}`}`);
    if (piece.sewingNotes) write(piece.sewingNotes, 9);
  }
  for (const note of pattern.techPack.cuttingInstructions) write(note);
  const maps=techPackLayoutPanels(pattern,width);
  for(const [i,panel] of maps.entries()){
    pdf.addPage(); y=22;
    write(`Fabric cutting layout · ${panel.material}`,14,true);
    write(`Panel ${i+1} of ${maps.length} · ${panel.span}`,9);
    write('Use the numbered pieces to arrange the fabric. Cut from the full-size pattern sheets.',9);
    await drawDiagram(panel.diagram,125);
    for(const item of panel.key)write(item,9);
  }
  for (const step of pattern.techPack.assemblySteps) {
    const title = `Step ${step.stepNumber}. ${step.title}`;
    const operation = guideOperation(pattern, step);
    const notes: string[] = [];
    if (operation.pieces.length) notes.push(operation.pieces.map(copyLabel).join('  /  '));
    else if (step.piecesUsed.length) notes.push(step.piecesUsed.join(', '));
    for (const join of operation.joins) {
      const walk = seamWalk(pattern, join);
      if (!walk) { notes.push(join.id); continue; }
      const {a, b} = walk;
      const side = (s: typeof a) => s.piece.name + ' #' + s.copy + ' (' + Number(s.length.toFixed(1)) + ' mm)';
      if (join.overlay === 'both' && a.piece===b.piece && a.copy===b.copy)
        notes.push(join.id + ' · marked line on ' + side(a));
      else notes.push(join.id + ' · ' + side(a) + ' to ' + side(b) + (join.mechanics && join.mechanics !== 'match' ? ' · '+join.mechanics : ''));
    }
    const art = step.diagramSvg ? prepareDiagram(step.diagramSvg, 61) : undefined;
    // Reserve the actual wrapped text and figure, so a step's directions
    // stay with its picture whenever the complete operation fits one page.
    const total = 2 + heightOf(title,13,true) + notes.reduce((sum,text)=>sum+heightOf(text,9),0)
      + (art ? art.h + 5 : 0) + heightOf(step.instruction,10);
    space(Math.min(total, bottom - 20));
    heading(title);
    for (const note of notes) write(note,9);
    await drawPrepared(art);
    write(step.instruction);
  }
  const pages = pdf.getNumberOfPages();
  for (let n = 1; n <= pages; n++) {
    pdf.setPage(n); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8);
    pdf.text(`Pattern Engine · ${n} / ${pages}`, margin, 269);
  }
  pdf.save(`${slugify(pattern.title)}-tech-pack.pdf`);
}

function slugify(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'pattern';
}
