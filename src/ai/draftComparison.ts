import {canonicalJson} from '../stitch/issue';
import type {UniversalPatternBundle} from '../types/pattern';

/** Compare printable geometry and seam relationships, ignoring rendering, titles and prose. */
export function sameDraftGeometry(previous: UniversalPatternBundle, next: UniversalPatternBundle) {
  const geometry = (pattern: UniversalPatternBundle) => ({
    pieces: pattern.pieces.map(piece => ({
      id:piece.pieceKey, cut:piece.seamAllowancePathD, stitch:piece.pathD, graded:piece.gradedContours.map(contour => ({
        size:contour.sizeLabel, stitch:contour.pathD, cut:contour.cutPathD, marks:contour.marksPathD,
      })),
      copies:piece.cutQty, fold:piece.cutOnFold, mirror:piece.mirror, flip:piece.flipForLayout,
      notches:piece.notches, darts:piece.darts, marks:piece.constructionMarks?.map(mark => [mark.kind,mark.points,mark.copy]),
    })),
    seams: pattern.constructionGraph?.sizes.map(({size, joins}) => ({ size,
      joins: joins.map(({a,b,orientation,easeRatio,mechanics}) => ({a,b,orientation,easeRatio,mechanics})),
    })),
  });
  return canonicalJson(geometry(previous)) === canonicalJson(geometry(next));
}
