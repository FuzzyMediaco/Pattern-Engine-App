import type { AssemblyStep, ConstructionJoin, ConstructionRef, PatternPiece } from '../../types/pattern';
import { traceRef } from '../graphBuilder';

function escape(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function componentStepDiagram(step: AssemblyStep, pieces: PatternPiece[], joins: ConstructionJoin[]) {
  const items = new Map<string, { piece: PatternPiece; copy: number; refs: ConstructionRef[] }>();
  const current = joins.filter(j => step.joinIds?.includes(j.id));
  for (const join of current)
    for (const edge of [join.a, join.b]) {
      const id = edge.piece + ':' + edge.copy, piece = pieces.find(p => p.pieceKey === edge.piece);
      if (!piece) continue;
      const item = items.get(id) ?? { piece, copy: edge.copy, refs: [] };
      item.refs.push(edge);
      items.set(id, item);
    }
  // Freeform embroidery is a measured placement on one piece. Do not add
  // a duplicate seam just to show its stroke in the construction diagram.
  const embroidery = /^Embroider detail (\d+)$/.exec(step.title);
  if(embroidery && !items.size) {
    const front=pieces.find(p=>p.pieceKey==='face');
    const mark=front?.constructionMarks?.find(m=>m.kind==='placement' && m.label==='Detail '+embroidery[1]);
    if(front && mark) items.set('face:0',{piece:front,copy:0,refs:[{kind:'line',piece:'face',copy:0,points:mark.points}]});
  }
  if (!items.size || items.size > 2) return;
  const content = [...items.values()].map(({ piece, copy, refs }, i) => {
    const slot = items.size === 1 ? 180 : i * 173 + 94;
    const scale = Math.min(148 / piece.widthMm, 108 / piece.heightMm);
    const x = slot - piece.widthMm * scale / 2, y = 25 + (108 - piece.heightMm * scale) / 2;
    const lines = refs.map((ref) => {
      const trace = traceRef(ref, piece);
      return `<polyline points="${trace.map(p => p.x + ',' + p.y).join(' ')}" stroke="#7C3F5B" stroke-width="${3 / scale}" fill="none" stroke-linecap="round"/>`;
    }).join('');
    return `<g transform="translate(${x} ${y}) scale(${scale})"><path d="${piece.pathD}" fill="#F6ECF1" stroke="#271C24" stroke-width="${1.1/scale}"/>${lines}</g><text x="${slot}" y="156" text-anchor="middle" font-size="10" fill="#271C24">${escape(piece.name.slice(0, 24))} · copy ${copy + 1}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 174" role="img" aria-label="Stitch edges highlighted">${content.join('')}</svg>`;
}
