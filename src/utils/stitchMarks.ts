import type { DartDef, NotchMark, Point2D } from '../types/pattern';

export function stitchMarksPath(notches: NotchMark[], darts: DartDef[], translate: (point: Point2D) => Point2D = point => point): string {
  const segments: string[] = [];
  const coords = (point: Point2D) => Number(point.x.toFixed(2)) + ' ' + Number(point.y.toFixed(2));
  for (const notch of notches) {
    const mark = translate(notch);
    const angle = notch.angleDeg * Math.PI / 180;
    const dx = 3 * Math.cos(angle), dy = 3 * Math.sin(angle);
    for (const parallel of notch.type === 'double' ? [-0.5, 0.5] : [0]) {
      const x = mark.x - dy * parallel, y = mark.y + dx * parallel;
      segments.push('M ' + coords({x: x - dx, y: y - dy}) + ' L ' + coords({x: x + dx, y: y + dy}));
    }
  }
  for (const dart of darts) {
    segments.push('M ' + coords(translate(dart.leg1)) + ' L ' + coords(translate(dart.tip)) + ' L ' + coords(translate(dart.leg2)));
  }
  return segments.join(' ');
}
