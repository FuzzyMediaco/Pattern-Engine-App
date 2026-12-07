import ClipperLib from 'clipper-lib';
import type { Point2D } from '../../types/pattern';
import { offsetBoundaries, preservesOffsetChannels } from '../offsetBoundaries';
import { containsPlacement } from '../surfaceContainment';

/** Replace local self-crossing corner joins with a true uniform polygon
 * offset when the requested allowance still fits throughout the channel.
 * Variable allowances and turned hems must keep their registered transitions. */
export function offsetCadCut(points: Point2D[], allowances: number[], hems: ReadonlySet<number>) {
  try { return offsetBoundaries(points, allowances, hems); }
  catch (error) {
    const radius = allowances[0];
    if (hems.size || !(radius > 0) || !allowances.every(value => value === radius) || points.length > 2000) throw error;
    const scale = 10_000;
    const contour = points.map(({ x, y }) => ({ X: Math.round(x*scale), Y: Math.round(y*scale) }));
    const offset = new ClipperLib.ClipperOffset(2, .025 * scale);
    const candidates: { X: number; Y: number }[][] = [];
    offset.AddPath(contour, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
    offset.Execute(candidates, radius * scale);
    if (candidates.length !== 1) throw error;
    const cut = candidates[0].map(({ X, Y }) => ({ x: X / scale, y: Y / scale }));
    if (!preservesOffsetChannels(points, cut, radius) || !containsPlacement(cut, [...points, points[0]], .06)) throw error;
    return cut;
  }
}
