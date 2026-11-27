import { jsPDF } from 'jspdf';
import { stitchMarksPath } from './stitchMarks';
import { safePreviewUrl, sanitizeDiagramSvg } from '../local/librarySvg';
import type { PaperFormat, PatternPiece, Point2D, UniversalPatternBundle } from '../types/pattern';

type PrintOptions = { multiSize: boolean; showSeamAllowance: boolean };
type Bounds = { left: number; top: number; right: number; bottom: number };
interface LayoutSlot {
  piece: PatternPiece;
  x: number;
  y: number;
  bounds: Bounds;
}

const paperMargin = 12;
const overlap = 5;
const svgNamespace = 'http://www.w3.org/2000/svg';
const ink = '#271C24';
const accent = '#7C3F5B';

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
  piece.notches.forEach(enclose);
  [piece.grainlineStart, piece.grainlineEnd, piece.foldEdgeStart, piece.foldEdgeEnd].forEach(p => p && enclose(p));
  piece.darts.forEach(dart => [dart.leg1, dart.leg2, dart.tip].forEach(enclose));
  // Clearance for projecting notch strokes, grain arrows and line width.
  return { left: bounds.left - 6, top: bounds.top - 6, right: bounds.right + 6, bottom: bounds.bottom + 6 };
}

export function packPatternPieces(pieces: PatternPiece[], maxSheetWidthMm = 806) {
  const gap = 10;
  let x = gap;
  let y = 81;
  let rowHeight = 0;
  let right = 175;
  const slots: LayoutSlot[] = [];

  for (const piece of pieces) {
    const box = pieceBounds(piece);
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    if (x > gap && x + width + gap > maxSheetWidthMm) {
      x = gap;
      y += rowHeight + gap;
      rowHeight = 0;
    }
    slots.push({ piece, x: x - box.left, y: y - box.top, bounds: { left: x, top: y, right: x + width, bottom: y + height } });
    right = Math.max(right, x + width);
    rowHeight = Math.max(rowHeight, height);
    x += width + gap;
  }
  return { slots, totalWidthMm: Math.ceil(right + gap), totalHeightMm: Math.ceil(y + rowHeight + gap) };
}

export function pieceDrawing(piece: PatternPiece, options: PrintOptions): string {
  if (piece.catalogDrawing?.svg) {
    const drawing = sanitizeDiagramSvg(piece.catalogDrawing.svg);
    if (drawing) {
      const element = parseSvg(drawing);
      element.setAttribute('width', String(piece.widthMm));
      element.setAttribute('height', String(piece.heightMm));
      if (!options.showSeamAllowance) element.querySelectorAll('.sa').forEach(p => p.remove());
      return new XMLSerializer().serializeToString(element);
    }
  }

  const line = (a: Point2D, b: Point2D, color: string, width: number) =>
    `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${color}" stroke-width="${width}"/>`;
  const path = (d: string, color: string, width: number, dash = 'none') =>
    `<path d="${xml(d)}" stroke="${xml(color)}" stroke-width="${width}"${dash !== 'none' ? ` stroke-dasharray="${xml(dash)}"` : ''} fill="none"/>`;
  const result: string[] = [];

  const graded = options.multiSize && piece.gradedContours.length > 1;
  const exactGrades = graded && piece.gradedContours.every(g => Boolean(g.cutPathD));
  if (!exactGrades && options.showSeamAllowance && piece.seamAllowancePathD) result.push(path(piece.seamAllowancePathD, accent, 0.5, '4 2'));
  if (graded) {
    for (const grade of piece.gradedContours) {
      const outline = exactGrades && options.showSeamAllowance ? grade.cutPathD! : grade.pathD;
      result.push(path(outline, grade.strokeColor, 0.45, grade.dashArray));
      if (exactGrades && grade.marksPathD) result.push(path(grade.marksPathD, grade.strokeColor, 0.45));
    }
  } else {
    result.push(path(piece.pathD, ink, 0.45));
  }
  if (piece.cutOnFold && piece.foldEdgeStart && piece.foldEdgeEnd) {
    const a = piece.foldEdgeStart, b = piece.foldEdgeEnd;
    result.push(line(a, b, '#B83A4B', 0.7));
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
  const label = `Cut ${piece.cutQty}${piece.mirror ? ' mirrored' : ''}${piece.cutOnFold ? ' on fold' : ''} · ${piece.fabricZone}`;
  const size = Math.max(1.5, Math.min(4, piece.widthMm * 1.6 / Math.max(piece.name.length, label.length)));
  result.push(`<g text-anchor="middle" fill="${ink}" font-family="sans-serif" font-size="${size}">
    <text x="${piece.widthMm / 2}" y="${piece.heightMm / 2}" font-weight="bold">${xml(piece.name)}</text>
    <text x="${piece.widthMm / 2}" y="${piece.heightMm / 2 + size * 1.4}">${xml(label)}</text></g>`);
  return result.join('');
}

function prepareSheet(pattern: UniversalPatternBundle, options: PrintOptions) {
  const layout = packPatternPieces(pattern.pieces);
  const { totalWidthMm, totalHeightMm } = layout;
  const slots = layout.slots.map(slot => ({
    ...slot,
    drawing: `<g transform="translate(${slot.x} ${slot.y})">${pieceDrawing(slot.piece, options)}</g>`,
  }));
  const headerWidth = Math.min(totalWidthMm, 310);
  const titleWidth = headerWidth - 89;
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
    <text x="9" y="36" font-size="3.5">${options.showSeamAllowance ? 'Seam allowance shown' : 'Seam allowance hidden'} · ${pattern.seamAllowanceMm} mm</text>
    ${nested ? `<text x="9" y="43" font-size="3.3">${xml(lineKey)}</text>` : ''}
    ${legend}
    <g transform="translate(${headerWidth - 60} 9)" stroke="${ink}" stroke-width="0.35" fill="none">
      <rect width="50" height="50"/><rect width="25.4" height="25.4" stroke="${accent}"/>
    </g>
    <text x="${headerWidth - 35}" y="66" font-size="3.5" text-anchor="middle">50 mm / 1 inch</text></g>`;
  return { slots, totalWidthMm, totalHeightMm, header, headerWidth, gradedAllowances };
}

function svg(view: number[], width: string | number, height: string | number, content: string): string {
  return `<svg xmlns="${svgNamespace}" width="${width}" height="${height}" viewBox="${view.join(' ')}" overflow="hidden">${content}</svg>`;
}

export function buildStandaloneSvg(pattern: UniversalPatternBundle, options: PrintOptions): string {
  const { slots, totalWidthMm: w, totalHeightMm: h, header } = prepareSheet(pattern, options);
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
  pdf.rect(x, y, 50, 50);
  pdf.rect(x, y, 25.4, 25.4);
  pdf.setFontSize(8);
  pdf.text('1 inch', x + 12.7, y + 14, { align: 'center' });
  pdf.text('50 mm', x + 25, y + 46, { align: 'center' });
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
  const { svg2pdf } = await import('svg2pdf.js');
  const { slots, totalWidthMm, totalHeightMm, header, headerWidth, gradedAllowances } = prepareSheet(pattern, options);
  const { width, height, margin, tileWidth, tileHeight } = paperTileLayout(format);
  const { rows, cols } = tileCounts(totalWidthMm, totalHeightMm, format);
  const tiles = [];
  const occupied = new Set<string>();
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const left = c * (tileWidth - overlap), top = r * (tileHeight - overlap);
    const visible = slots.filter(({ bounds: b }) =>
      b.left < left + tileWidth && b.right > left && b.top < top + tileHeight && b.bottom > top);
    const hasHeader = top < 70 && left < headerWidth;
    if (!hasHeader && !visible.length) continue;
    const code = `${sheetRowLabel(r)}${c + 1}`;
    occupied.add(code);
    tiles.push({ code, left, top, hasHeader, visible });
  }
  const pdf = new jsPDF({ unit: 'mm', format: [width, height], precision: 5, compress: true });
  pdf.setProperties({ title: pattern.title, subject: 'Actual-size sewing pattern', creator: 'Pattern Engine' });
  const paper = format === 'letter' ? 'US Letter' : format.toUpperCase();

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
      ...(tiles.length < rows * cols ? ['Blank grid cells have no pattern pieces and do not require a sheet.'] : []),
      'Print at 100% (actual size). Measure both calibration squares before cutting.',
      'Trim to the dashed page borders, overlap the printed area by 5 mm and align the crosses.',
      `Base size ${pattern.baseSize}. Seam allowance ${pattern.seamAllowanceMm} mm (${options.showSeamAllowance ? 'shown' : 'hidden'}).`,
      ...(options.multiSize && pattern.availableSizes.length > 1 ? [
        options.showSeamAllowance && gradedAllowances ? 'Each size line is its cutting outline, with the stated allowance already included.'
          : options.showSeamAllowance ? `Nested lines mark stitching lines. For sizes other than ${pattern.baseSize}, trace the size and add ${pattern.seamAllowanceMm} mm except on fold edges.`
          : `Each size line is its stitching outline. Add ${pattern.seamAllowanceMm} mm except on fold edges before cutting.`,
      ] : []),
    ]) {
      const lines = pdf.splitTextToSize(message, width - 32);
      pdf.text(lines, 16, y);
      y += 4.5 * lines.length + 3;
    }
    calibration(pdf, 16, y + 1);
    y += 64;
    const cell = Math.min(18, (width - 32) / cols, (height - y - 12) / rows);
    if (cell >= 3) {
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        pdf.rect(16 + c * cell, y + r * cell, cell, cell);
        pdf.setFontSize(Math.min(8, cell * 1.1));
        const code = `${sheetRowLabel(r)}${c + 1}`;
        if (occupied.has(code)) pdf.text(code, 16 + (c + 0.5) * cell, y + (r + 0.55) * cell, { align: 'center' });
      }
    }
  }

  for (const [index, { code, left, top, hasHeader, visible }] of tiles.entries()) {
    if (format !== 'a0' || index) pdf.addPage([width, height], 'portrait');
    const content = (hasHeader ? header : '') + visible.map(slot => slot.drawing).join('');
    const tile = parseSvg(svg([left, top, tileWidth, tileHeight], tileWidth, tileHeight, content));
    pdf.saveGraphicsState();
    pdf.rect(margin, margin, tileWidth, tileHeight, null);
    pdf.clip();
    pdf.discardPath();
    await svg2pdf(tile, pdf, { x: margin, y: margin, width: tileWidth, height: tileHeight, loadExternalStyleSheets: false });
    pdf.restoreGraphicsState();
    registration(pdf, margin, margin, tileWidth, tileHeight);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text(`${paper}  ${code}  |  ${pattern.title}`, margin, margin - 4, { maxWidth: width - 2 * margin });
    pdf.text('100% actual size · 5 mm overlap', margin, height - 5);
  }
  pdf.save(`${slugify(pattern.title)}-${format === 'a0' ? 'A0-plotter' : `tiled-${format}`}.pdf`);
}

function imageSvgData(url: string) {
  const comma = url.indexOf(',');
  return /;base64/i.test(url.slice(0, comma)) ? atob(url.slice(comma + 1)) : decodeURIComponent(url.slice(comma + 1));
}

export async function exportTechPackPdf(pattern: UniversalPatternBundle) {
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
  async function drawDiagram(rawSvg: string, maxHeight: number) {
    const drawing = sanitizeDiagramSvg(rawSvg);
    if (!drawing) return;
    const root = parseSvg(drawing);
    const view = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
    if (!view || view.length !== 4 || !(view[2] > 0 && view[3] > 0)) return;
    const scale = Math.min(width / view[2], maxHeight / view[3]);
    const w = view[2] * scale, h = view[3] * scale;
    root.setAttribute('width', String(w));
    root.setAttribute('height', String(h));
    space(h + 5);
    await svg2pdf(root, pdf, { x: margin, y, width: w, height: h, loadExternalStyleSheets: false });
    y += h + 5;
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

  heading('Materials and notions');
  write(pattern.techPack.fabricSummary);
  write(`Estimated fabric: ${pattern.techPack.estimatedYardage}`);
  for (const m of [...pattern.techPack.materials, ...pattern.techPack.notions]) write(`${m.item} · ${m.quantity} · ${m.spec}`);
  heading('Cutting list');
  for (const piece of pattern.pieces) {
    write(`${piece.name} — ${piece.catalogDrawing?.cutInstructions || `Cut ${piece.cutQty}${piece.mirror ? ' mirrored' : ''}${piece.cutOnFold ? ' on fold' : ''} · ${piece.fabricZone}`}`);
    if (piece.sewingNotes) write(piece.sewingNotes, 9);
  }
  for (const note of pattern.techPack.cuttingInstructions) write(note);
  if (pattern.techPack.cuttingLayoutSvg) {
    space(140); heading('Fabric cutting layout');
    await drawDiagram(pattern.techPack.cuttingLayoutSvg, 120);
  }
  for (const step of pattern.techPack.assemblySteps) {
    space(step.diagramSvg ? 111 : 27);
    heading(`Step ${step.stepNumber}. ${step.title}`);
    if (step.piecesUsed.length) write(step.piecesUsed.join(', '), 9);
    if (step.diagramSvg) await drawDiagram(step.diagramSvg, 78);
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
