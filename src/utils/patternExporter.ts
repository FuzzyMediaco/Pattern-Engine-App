import { jsPDF } from 'jspdf';
import type { PaperFormat, PatternPiece, UniversalPatternBundle } from '../types/pattern';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface LayoutSlot {
  piece: PatternPiece;
  x: number;
  y: number;
}

export function packPatternPieces(pieces: PatternPiece[], maxSheetWidthMm = 900): {
  slots: LayoutSlot[];
  totalWidthMm: number;
  totalHeightMm: number;
} {
  const padding = 28;
  let x = padding;
  let y = padding + 70; // space for header & calibration block
  let rowHeight = 0;
  let maxUsedW = 320;
  const slots: LayoutSlot[] = [];

  for (const piece of pieces) {
    const pw = piece.widthMm + 36;
    const ph = piece.heightMm + 36;
    if (x + pw > maxSheetWidthMm && x > padding) {
      x = padding;
      y += rowHeight + padding;
      rowHeight = 0;
    }
    slots.push({ piece, x, y });
    x += pw + padding;
    if (x > maxUsedW) maxUsedW = x;
    if (ph > rowHeight) rowHeight = ph;
  }

  return {
    slots,
    totalWidthMm: Math.ceil(maxUsedW + padding),
    totalHeightMm: Math.ceil(y + rowHeight + padding),
  };
}

export function buildStandaloneSvg(
  pattern: UniversalPatternBundle,
  options: { multiSize: boolean; showSeamAllowance: boolean }
): string {
  const { slots, totalWidthMm, totalHeightMm } = packPatternPieces(pattern.pieces, 960);

  const pieceGroups = slots
    .map(({ piece, x, y }) => {
      const gradedMarkup = options.multiSize
        ? piece.gradedContours
            .map(
              (g) =>
                `<path d="${g.pathD}" fill="none" stroke="${g.strokeColor}" stroke-width="0.7" ${
                  g.dashArray !== 'none' ? `stroke-dasharray="${g.dashArray}"` : ''
                } />`
            )
            .join('\n')
        : `<path d="${piece.pathD}" fill="none" stroke="#18181B" stroke-width="1.2" />`;

      const saMarkup = options.showSeamAllowance
        ? `<path d="${piece.seamAllowancePathD}" fill="none" stroke="#9D5C7A" stroke-width="0.8" stroke-dasharray="4 3" />`
        : '';

      const foldMarkup =
        piece.cutOnFold && piece.foldEdgeStart && piece.foldEdgeEnd
          ? `<line x1="${piece.foldEdgeStart.x}" y1="${piece.foldEdgeStart.y}" x2="${piece.foldEdgeEnd.x}" y2="${piece.foldEdgeEnd.y}" stroke="#B83A4B" stroke-width="1.4" />
             <text x="${((piece.foldEdgeStart.x + piece.foldEdgeEnd.x) / 2).toFixed(1)}" y="${(
              (piece.foldEdgeStart.y + piece.foldEdgeEnd.y) /
              2
            ).toFixed(1)}" font-family="sans-serif" font-size="7" fill="#B83A4B" text-anchor="middle">CUT ON FOLD</text>`
          : '';

      const notchMarkup = piece.notches
        .map((n) => {
          const rad = (n.angleDeg * Math.PI) / 180;
          const dx = Math.cos(rad) * 5;
          const dy = Math.sin(rad) * 5;
          return `<line x1="${(n.x - dx).toFixed(1)}" y1="${(n.y - dy).toFixed(1)}" x2="${(
            n.x + dx
          ).toFixed(1)}" y2="${(n.y + dy).toFixed(1)}" stroke="#271C24" stroke-width="1" />`;
        })
        .join('\n');

      const dartMarkup = piece.darts
        .map(
          (d) =>
            `<polyline points="${d.leg1.x},${d.leg1.y} ${d.tip.x},${d.tip.y} ${d.leg2.x},${d.leg2.y}" fill="none" stroke="#271C24" stroke-width="0.9" stroke-dasharray="3 2" />`
        )
        .join('\n');

      return `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})">
        ${saMarkup}
        ${gradedMarkup}
        ${foldMarkup}
        ${notchMarkup}
        ${dartMarkup}
        <line x1="${piece.grainlineStart.x}" y1="${piece.grainlineStart.y}" x2="${piece.grainlineEnd.x}" y2="${piece.grainlineEnd.y}" stroke="#7C3F5B" stroke-width="0.9" />
        <text x="${(piece.widthMm / 2).toFixed(1)}" y="${(piece.heightMm / 2).toFixed(1)}" font-family="sans-serif" font-size="9" font-weight="600" fill="#271C24" text-anchor="middle">${escapeXml(piece.name)}</text>
        <text x="${(piece.widthMm / 2).toFixed(1)}" y="${(piece.heightMm / 2 + 11).toFixed(1)}" font-family="monospace" font-size="6.5" fill="#6E5A67" text-anchor="middle">Cut ${piece.cutQty}${piece.cutOnFold ? ' on fold' : ''} · ${piece.fabricZone}</text>
      </g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidthMm}mm" height="${totalHeightMm}mm" viewBox="0 0 ${totalWidthMm} ${totalHeightMm}">
  <rect width="100%" height="100%" fill="#FFFFFF" />
  <text x="28" y="26" font-family="sans-serif" font-size="14" font-weight="700" fill="#271C24">${escapeXml(pattern.title)} — ${options.multiSize ? 'Multi-Size Graded' : `Single Size (${pattern.baseSize})`}</text>
  <text x="28" y="42" font-family="monospace" font-size="8" fill="#6E5A67">Seam Allowance: ${pattern.seamAllowanceMm}mm · Units: mm · Scale 1:1</text>
  <g transform="translate(${totalWidthMm - 95}, 14)">
    <rect x="0" y="0" width="50" height="50" fill="none" stroke="#271C24" stroke-width="1" />
    <rect x="0" y="0" width="25.4" height="25.4" fill="none" stroke="#9D5C7A" stroke-width="0.8" />
    <text x="25" y="60" font-family="monospace" font-size="6" fill="#271C24" text-anchor="middle">50mm / 1" TEST</text>
  </g>
  ${pieceGroups}
</svg>`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportPatternPdf(
  pattern: UniversalPatternBundle,
  paperFormat: PaperFormat,
  options: { multiSize: boolean; showSeamAllowance: boolean }
) {
  const { slots, totalWidthMm, totalHeightMm } = packPatternPieces(pattern.pieces, 880);

  if (paperFormat === 'a0') {
    const pdf = new jsPDF({
      orientation: totalWidthMm > totalHeightMm ? 'landscape' : 'portrait',
      unit: 'mm',
      format: [Math.max(841, totalWidthMm + 20), Math.max(1189, totalHeightMm + 20)],
    });
    drawPatternSheetIntoPdf(pdf, pattern, slots, 0, 0, options);
    drawCalibrationSquare(pdf, 20, 22);
    pdf.save(`${slugify(pattern.title)}-A0-plotter.pdf`);
    return;
  }

  const pageDims =
    paperFormat === 'a4' ? { w: 210, h: 297, label: 'A4' } : { w: 215.9, h: 279.4, label: 'US Letter' };
  const margin = 12;
  const tileW = pageDims.w - margin * 2;
  const tileH = pageDims.h - margin * 2;
  const cols = Math.max(1, Math.ceil(totalWidthMm / tileW));
  const rows = Math.max(1, Math.ceil(totalHeightMm / tileH));

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: paperFormat === 'a4' ? 'a4' : 'letter',
  });

  // Cover & Calibration Test Page
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text(pattern.title, 18, 24);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(
    `Category: ${pattern.category} · Silhouette: ${pattern.subSilhouette} · Mode: ${
      options.multiSize ? 'Multi-Size Graded' : `Single Size (${pattern.baseSize})`
    }`,
    18,
    33
  );
  pdf.text(
    `Seam Allowance: ${pattern.seamAllowanceMm}mm · Print at 100% Actual Size (Do NOT Scale to Fit)`,
    18,
    40
  );

  drawCalibrationSquare(pdf, 18, 52);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text(`Tile Assembly Grid (${cols} columns x ${rows} rows = ${cols * rows} sheets)`, 18, 122);
  const previewCell = Math.min(22, 160 / Math.max(cols, rows));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = 18 + c * previewCell;
      const py = 128 + r * previewCell;
      pdf.setDrawColor(161, 161, 170);
      pdf.rect(px, py, previewCell, previewCell);
      pdf.setFontSize(8);
      pdf.text(`${String.fromCharCode(65 + r)}${c + 1}`, px + previewCell / 2, py + previewCell / 2 + 2, {
        align: 'center',
      });
    }
  }

  // Render Tiled Sheets
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      pdf.addPage();
      const offsetX = c * tileW;
      const offsetY = r * tileH;
      const tileCode = `${String.fromCharCode(65 + r)}${c + 1}`;

      // Registration border & corner crosses
      pdf.setDrawColor(212, 212, 216);
      pdf.setLineDashPattern([3, 3], 0);
      pdf.rect(margin, margin, tileW, tileH);
      pdf.setLineDashPattern([], 0);

      drawCrosshair(pdf, margin, margin);
      drawCrosshair(pdf, margin + tileW, margin);
      drawCrosshair(pdf, margin, margin + tileH);
      drawCrosshair(pdf, margin + tileW, margin + tileH);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(157, 92, 122);
      pdf.text(
        `TILE ${tileCode} (${pageDims.label}) — ${pattern.title}`,
        margin + 4,
        margin - 3
      );
      pdf.setTextColor(39, 28, 36);

      drawPatternSheetIntoPdf(pdf, pattern, slots, margin - offsetX, margin - offsetY, options, {
        clipX: margin,
        clipY: margin,
        clipW: tileW,
        clipH: tileH,
      });
    }
  }

  pdf.save(`${slugify(pattern.title)}-tiled-${paperFormat}.pdf`);
}

function drawCalibrationSquare(pdf: jsPDF, x: number, y: number) {
  pdf.setDrawColor(39, 28, 36);
  pdf.setLineWidth(0.4);
  pdf.rect(x, y, 50, 50);
  pdf.setDrawColor(157, 92, 122);
  pdf.rect(x, y, 25.4, 25.4);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.text('50mm x 50mm', x + 25, y + 46, { align: 'center' });
  pdf.setTextColor(157, 92, 122);
  pdf.text('1" x 1"', x + 12.7, y + 14, { align: 'center' });
  pdf.setTextColor(39, 28, 36);
}

function drawCrosshair(pdf: jsPDF, x: number, y: number) {
  pdf.setDrawColor(24, 24, 27);
  pdf.setLineWidth(0.3);
  pdf.line(x - 3, y, x + 3, y);
  pdf.line(x, y - 3, x, y + 3);
  pdf.circle(x, y, 1.5);
}

function drawPatternSheetIntoPdf(
  pdf: jsPDF,
  pattern: UniversalPatternBundle,
  slots: LayoutSlot[],
  shiftX: number,
  shiftY: number,
  options: { multiSize: boolean; showSeamAllowance: boolean },
  clip?: { clipX: number; clipY: number; clipW: number; clipH: number }
) {
  for (const { piece, x, y } of slots) {
    const px = x + shiftX;
    const py = y + shiftY;
    if (
      clip &&
      (px + piece.widthMm + 20 < clip.clipX ||
        px - 20 > clip.clipX + clip.clipW ||
        py + piece.heightMm + 20 < clip.clipY ||
        py - 20 > clip.clipY + clip.clipH)
    ) {
      continue;
    }

    const drawPoly = (pts: Array<{ x: number; y: number }>, dash: number[] = []) => {
      if (pts.length < 2) return;
      pdf.setLineDashPattern(dash, 0);
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const x1 = px + a.x;
        const y1 = py + a.y;
        const x2 = px + b.x;
        const y2 = py + b.y;
        if (
          !clip ||
          (Math.max(x1, x2) >= clip.clipX - 2 &&
            Math.min(x1, x2) <= clip.clipX + clip.clipW + 2 &&
            Math.max(y1, y2) >= clip.clipY - 2 &&
            Math.min(y1, y2) <= clip.clipY + clip.clipH + 2)
        ) {
          pdf.line(x1, y1, x2, y2);
        }
      }
      pdf.setLineDashPattern([], 0);
    };

    if (options.showSeamAllowance) {
      pdf.setDrawColor(157, 92, 122);
      pdf.setLineWidth(0.25);
      drawPoly(piece.seamAllowanceVerticesMm || piece.verticesMm, [3, 2]);
    }

    if (options.multiSize && piece.gradedContours.length > 0) {
      for (const grade of piece.gradedContours) {
        pdf.setDrawColor(82, 82, 91);
        pdf.setLineWidth(grade.sizeLabel === pattern.baseSize ? 0.55 : 0.3);
        const dash =
          grade.dashArray === 'none'
            ? []
            : grade.dashArray.split(' ').map((n) => Number(n) * 0.4);
        drawPoly(grade.points, dash);
      }
    } else {
      pdf.setDrawColor(24, 24, 27);
      pdf.setLineWidth(0.5);
      drawPoly(piece.verticesMm);
    }

    // Grainline & Piece Label
    const labelX = px + piece.widthMm / 2;
    const labelY = py + piece.heightMm / 2;
    if (
      !clip ||
      (labelX >= clip.clipX &&
        labelX <= clip.clipX + clip.clipW &&
        labelY >= clip.clipY &&
        labelY <= clip.clipY + clip.clipH)
    ) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.text(piece.name, labelX, labelY, { align: 'center' });
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.5);
      pdf.text(`Cut ${piece.cutQty}${piece.cutOnFold ? ' on fold' : ''}`, labelX, labelY + 4, {
        align: 'center',
      });
    }
  }
}

export function exportTechPackPdf(pattern: UniversalPatternBundle) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  let y = 20;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text(`${pattern.title} — Technical Pack`, 16, y);
  y += 8;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(
    `${pattern.category} · ${pattern.subSilhouette} · Base Size ${pattern.baseSize} · Seam Allowance ${pattern.seamAllowanceMm}mm · Skill ${pattern.proficiencyLevel ?? 4}/10`,
    16,
    y
  );
  y += 8;

  if (pattern.finishedPreviewImageUrl && pattern.finishedPreviewImageUrl.startsWith('data:image/')) {
    try {
      const fmt = pattern.finishedPreviewImageUrl.includes('image/jpeg') ? 'JPEG' : 'PNG';
      pdf.addImage(pattern.finishedPreviewImageUrl, fmt, 16, y, 64, 48);
      y += 54;
    } catch {
      // Ignore if image embedding unsupported
    }
  }

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text('Bill of Materials & Yardage', 16, y);
  y += 6;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.text(`Fabric: ${pattern.techPack.fabricSummary}`, 16, y);
  y += 5;
  pdf.text(`Estimated Yardage: ${pattern.techPack.estimatedYardage}`, 16, y);
  y += 7;

  for (const m of pattern.techPack.materials) {
    pdf.text(`• ${m.item}: ${m.spec} (${m.quantity})`, 18, y);
    y += 5;
  }
  for (const n of pattern.techPack.notions) {
    pdf.text(`• ${n.item}: ${n.spec} (${n.quantity})`, 18, y);
    y += 5;
  }

  y += 6;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text('Assembly Instructions', 16, y);
  y += 7;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  for (const step of pattern.techPack.assemblySteps) {
    if (y > 255) {
      pdf.addPage();
      y = 20;
    }
    pdf.setFont('helvetica', 'bold');
    pdf.text(`Step ${step.stepNumber}: ${step.title}`, 16, y);
    y += 5;
    pdf.setFont('helvetica', 'normal');
    const lines = pdf.splitTextToSize(step.instruction, 178) as string[];
    pdf.text(lines, 18, y);
    y += lines.length * 4.5 + 4;
  }

  pdf.save(`${slugify(pattern.title)}-tech-pack.pdf`);
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'pattern';
}
