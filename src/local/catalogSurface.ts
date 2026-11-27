import { GraphBuilder, rim, type EdgeRef } from './graphBuilder';
import { sampleCatalogOutline } from './catalogDrawing';
const outlines = new WeakMap<GraphBuilder['pieces'][number], { pathD: string; nodes: number[] }>();
export function surface(g: GraphBuilder, name: string) {
  const p = g.pieces.find((piece) => piece.name === name);
  if (!p) throw new Error('Missing catalog surface: ' + name);
  let cached = outlines.get(p);
  if (!cached || cached.pathD !== p.pathD) {
    cached = { pathD: p.pathD, nodes: sampleCatalogOutline(p.pathD).nodes };
    outlines.set(p, cached);
  }
  const { nodes } = cached;
  return {
    p,
    n: nodes.length - 1,
    edge: (copy: number, start: number, end = start + 1) =>
      rim(p.pieceKey, copy, nodes[start], nodes[end]),
  };
}
export function part(g: GraphBuilder, r: EdgeRef, lo: number, hi: number) {
  if (r.kind !== 'rim') throw new Error('An outer sewing-line interval is required.');
  const n = g.n(r.piece);
  const a = g.index(r, lo),
    b = g.index(r, hi);
  return rim(r.piece, r.copy, a >= n ? a - n : a, b);
}
export function walkBand(
  g: GraphBuilder,
  edges: EdgeRef[],
  strip: EdgeRef,
  label: string,
  step: string,
  ratio = 1,
) {
  let walked = 0;
  const total = g.length(strip);
  edges.forEach((edge, i) => {
    const from = walked / total;
    walked += g.length(edge) * ratio;
    // Interior marks are walked along the band. The last mark is its actual
    // endpoint, leaving any aggregate length error visible in the last join.
    const to = i === edges.length - 1 ? 1 : walked / total;
    if (from >= 1 || to > 1 + 0.00001 || to <= from) {
      g.block(label + ' cannot fit the available trim length.');
      return;
    }
    g.join(label + ' ' + (i + 1), part(g, strip, from, Math.min(to, 1)), edge, step, {
      easeRatio: ratio,
      ...(ratio === 1
        ? {}
        : {
            insertion: `Distribute the ${Math.round(ratio * 100)}% ribbing evenly between matching marks.`,
          }),
    });
  });
}
