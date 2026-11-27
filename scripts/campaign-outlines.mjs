import { svgPathProperties } from 'svg-path-properties';
import svgpath from 'svgpath';

// A drawn contour may explicitly join its first point without using a Z command.
export function isClosedPath(d) {
  if (!d || /NaN|Infinity/i.test(d)) return false;
  const segments = svgpath(d).abs().unshort().unarc().segments;
  const starts = segments.flatMap((s, i) => (s[0] === 'M' ? [i] : []));
  return (
    starts.length > 0 &&
    starts.every((start, i) => {
      const sub = segments.slice(start, starts[i + 1] ?? segments.length);
      if (sub.length < 3) return false;
      if (sub.at(-1)[0].toLowerCase() === 'z') return true;
      const path = new svgPathProperties(sub.map((s) => s.join(' ')).join(' '));
      const a = path.getPointAtLength(0),
        b = path.getPointAtLength(path.getTotalLength());
      return Math.hypot(b.x - a.x, b.y - a.y) <= 0.02;
    })
  );
}
