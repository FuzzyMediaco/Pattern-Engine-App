import {providerNames} from '../ai/client';
import type { UniversalPatternBundle } from '../types/pattern';

export function PrintStatus({
  pattern,
  blockers,
}: {
  pattern: UniversalPatternBundle;
  blockers: string[];
}) {
  const garment =
    /cloth|garment|apparel/i.test(pattern.category) ||
    /skirt|coat|shirt|trousers|crewneck|hoodie|kimono/i.test(pattern.subSilhouette);
  const cloud = pattern.draftSpec?.cloudDesign;
  const review = cloud?.review;
  const headline = blockers.length ? 'Printing needs a correction' :
    !cloud ? 'Construction checked · Before you cut' :
    review?.status === 'passed' ? 'Construction checked · Review the appearance' :
    review?.status === 'needs-work' ? 'Construction checked · Visual issues to review' :
    'Construction checked · Visual review unavailable';
  return (
    <details className="print-status" open={blockers.length > 0}>
      <summary>
        {headline}
      </summary>
      {blockers.length > 0 ? (
        <>
          <ul>
            {blockers.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <p>Edit the measurements or save a project file in your library to revise later.</p>
        </>
      ) : (
        <>
          <p>
            The software checked the drafted edges and their specified joins. Your fabric and
            printer can change the result.
          </p>
          {cloud?.provider && <p>Design proposed by {providerNames[cloud.provider]}{cloud.model && ' (' + cloud.model + ')' }.</p>}
          {review?.status === 'passed' && <p>AI reviewed the approximate assembly. Compare it with your request and make a sample before cutting final fabric.</p>}
          {review?.findings.length ? <ul>{review.findings.map((finding,index) =>
            <li key={index}>{finding}</li>)}</ul> : null}
          <p>
            Print the first page at 100%. Measure both sides of the 100 mm and 4 in squares with a
            ruler.
          </p>
          {garment ? (
            <p>Sew a test version first to check the fit and the ease of movement.</p>
          ) : (
            <p>
              Try unfamiliar fabrics, openings and closures on scrap before cutting your final
              fabric.
            </p>
          )}
        </>
      )}
    </details>
  );
}
