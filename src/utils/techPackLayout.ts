import { planCuttingLayout } from '../local/materialLayout';
import type { PurchaseRow } from '../stitch/shopping';
import type { UniversalPatternBundle } from '../types/pattern';

const xml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
  );
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** These diagrams use the same copy, mirror, fold, grain and material placement as the cutting calculation. */
export function techPackLayoutPanels(pattern: UniversalPatternBundle, pageWidthMm: number, measured?: PurchaseRow[]) {
  const standard = pattern.constructionGraph!.sizes.find((s) => s.size === pattern.baseSize)!
    .brief.fabricWidthMm;
  const result: Array<{ material: string; span: string; diagram: string; key: string[] }> = [];
  const rows = measured ?? planCuttingLayout(pattern.pieces, standard).map(row => ({ ...row, width: standard }));
  for (const row of rows) {
    const fabricWidth = row.width;
    const scale = pageWidthMm / fabricWidth;
    const maxLength = 125 / scale;
    const tagged = row.placements.map((placement, i) => ({ ...placement, tag: String(i + 1) }));
    for (let start = 0; start < row.lengthMm; start += maxLength) {
      const end = Math.min(row.lengthMm, start + maxLength),
        height = end - start;
      const visible = tagged.filter((p) => p.bounds.bottom > start && p.bounds.top < end);
      // Restrict the key to ten physical copies per page. Additional groups show the same
      // surrounding outlines faintly, with only this page's numbered copies emphasised.
      for (let first = 0; first < visible.length; first += 10) {
        const current = visible.slice(first, first + 10),
          ids = new Set(current.map((p) => p.tag));
        const shapes: string[] = [],
          leaders: string[] = [],
          labels: string[] = [],
          occupied: Array<[number, number]> = [];
        for (const p of visible) {
          const active = ids.has(p.tag),
            fill = active ? '#F4E5EB' : '#F5F3F4',
            stroke = active ? '#613A50' : '#CFC9CC';
          for (const mat of [p.transform, p.unfolded]) {
            if (!mat) continue;
            shapes.push(
              `<g transform="matrix(${mat.map((n) => n.toFixed(5)).join(' ')})"><path d="${xml(p.piece.seamAllowancePathD)}" fill="${fill}" stroke="${stroke}" stroke-width="${0.3 / scale}"/>`,
            );
            if (active) {
              const a = p.piece.grainlineStart,
                b = p.piece.grainlineEnd;
              shapes.push(
                `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#977989" stroke-width="${0.18 / scale}"/>`,
              );
            }
            shapes.push('</g>');
          }
        }
        const radius = 2.6 / scale;
        for (const p of current) {
          const x = (p.bounds.left + p.bounds.right) / 2,
            y = (Math.max(start, p.bounds.top) + Math.min(end, p.bounds.bottom)) / 2 - start;
          const sx = clamp(x, radius, fabricWidth - radius),
            sy = clamp(y, radius, Math.max(radius, height - radius));
          let point: [number, number] = [sx, sy],
            clear = false;
          for (let ring = 0; ring <= 10 && !clear; ring++)
            for (let angle = 0; angle < 8; angle++) {
              const rad = (angle * Math.PI) / 4,
                cx = clamp(sx + ring * radius * 2.3 * Math.cos(rad), radius, fabricWidth - radius),
                cy = clamp(
                  sy + ring * radius * 2.3 * Math.sin(rad),
                  radius,
                  Math.max(radius, height - radius),
                );
              if (occupied.every(([ox, oy]) => Math.hypot(cx - ox, cy - oy) > radius * 2.15)) {
                point = [cx, cy];
                clear = true;
                break;
              }
            }
          occupied.push(point);
          if (Math.hypot(x - point[0], y - point[1]) > radius)
            leaders.push(
              `<line x1="${x}" y1="${y}" x2="${point[0]}" y2="${point[1]}" stroke="#513044" stroke-width="${0.28 / scale}"/>`,
            );
          labels.push(
            `<circle cx="${point[0]}" cy="${point[1]}" r="${radius}" fill="#FFF" stroke="#613A50" stroke-width="${0.27 / scale}"/><text x="${point[0]}" y="${point[1] + 1.05 / scale}" font-family="sans-serif" text-anchor="middle" font-size="${3.3 / scale}" fill="#291522">${p.tag}</text>`,
          );
        }
        const plotHeight = Math.max(height, 6 / scale);
        const diagram = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fabricWidth} ${plotHeight}"><defs><clipPath id="pe-marker-window"><rect width="${fabricWidth}" height="${height}"/></clipPath></defs><rect x="0" y="0" width="${fabricWidth}" height="${height}" fill="#FFF" stroke="#91858C" stroke-width="${0.4 / scale}"/><g clip-path="url(#pe-marker-window)"><g transform="translate(0 ${-start})">${shapes.join('')}</g></g>${leaders.join('')}${labels.join('')}</svg>`;
        const key = current.map(
          (p) =>
            `${p.tag}   ${p.piece.name} · copy ${p.copy + 1} of ${p.piece.cutQty}${p.unfolded ? ' · cut on fold' : ''}${p.transform[0]*p.transform[3]-p.transform[1]*p.transform[2]<0 ? ' · flip paper' : ''}`,
        );
        result.push({
          material: row.zone,
          span: `${+fabricWidth.toFixed(3)} mm wide · ${Math.round(start)}–${Math.round(end)} mm from the start of the cloth · ${row.lengthMm} mm for final cuts`,
          diagram,
          key,
        });
      }
    }
  }
  return result;
}
