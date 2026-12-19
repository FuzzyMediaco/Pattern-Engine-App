import { flatAssembly } from './programFlat';
import * as THREE from 'three';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';
import { developStrip, type Strip } from '../local/developable/panelStrip';
import { composedAssembly } from '../utils/composedAssembly';
import { contourAssembly } from '../utils/contourAssembly';
import type { FabricPose } from '../utils/sewnForms';

// Use the same diagonal as the flat development. UVs and the seam trace
// reference the same vertices as the cut, including on a twisted rail pair.
function developed(form: Strip, unit: number) {
  const { flat, triangles, boundary } = developStrip(form.rows);
  const vertices = form.rows.flat().map(([x, y, z]) => new THREE.Vector3(x, -y, z).multiplyScalar(unit));
  const center = new THREE.Box3().setFromPoints(vertices).getCenter(new THREE.Vector3());
  for (const p of vertices) p.sub(center);
  const geometry = new THREE.BufferGeometry().setFromPoints(vertices).setIndex(triangles);
  geometry.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(
      flat.flatMap((p) => [p.x / 100, p.y / 100]),
      2,
    ),
  );
  geometry.computeVertexNormals();
  const edge = [vertices[0], ...boundary.map(({ b }) => vertices[b])];
  return {
    geometry,
    seamLineGeometry: new THREE.BufferGeometry().setFromPoints(edge),
    scale: new THREE.Vector3(1, 1, 1),
    instances: [
      { position: new THREE.Vector3(), rotation: new THREE.Euler(), explode: new THREE.Vector3(0, 0, 0.28) },
    ],
  };
}

/** Recognize verified sewing relationships, independent of the project's
 * subject and the names picked by the model. Adapt only the render inputs.
 * Unsupported graphs stay in the existing schematic physical-cut view. */
export function programAssembly(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const spec = pattern.draftSpec,
    design = spec?.componentDesign;
  if (!design || !spec || !pattern.validation.passed || !piece.geometry) return;
  const { panels, joins } = design;
  if(joins.some(j=>j.a.walk||j.b.walk))return;
  const flat = flatAssembly(pattern, piece, unit, design);
  if (flat) return {...flat,technical:true as const};
  if (panels.length === 1 && panels[0].form.kind === 'developed-strip' && panels[0].quantity === 1 && !joins.length)
    return developed(panels[0].form, unit);
  if (joins.some((j) => j.mode !== 'match' || j.a.window || j.b.window || j.a.through || j.b.through)) return;
  const bands = panels.filter((p) => p.form.kind === 'band');
  if (bands.length > 1) return;
  const band = bands[0],
    wall = band?.form.kind === 'band' ? band.form : undefined;
  const profile = wall?.profile ?? panels[0]?.id;
  const panel = panels.find((p) => p.id === profile);
  const face = pattern.pieces.find((p) => p.pieceKey === profile);
  if (!panel || !face?.geometry || !['panel', 'ellipse', 'circle', 'outline'].includes(panel.form.kind)) return;
  const ids = face.geometry.edges.map((e) => e.id);
  if (wall) {
    if (
      band.quantity !== 1 ||
      !joins.some(
        (j) =>
          j.a.panel === band.id &&
          j.b.panel === band.id &&
          j.orientation === 'opposite' &&
          [j.a.edge, j.b.edge].sort().join('/') === 'seamEnd/seamStart',
      )
    )
      return;
    // The band follows the face in reverse on the near rim, then forward
    // on the far rim. Do not assemble misplaced equal-length edges.
    function attached(copy: number, rim: 'near' | 'far') {
      return ids.every((id) =>
        joins.some((j) => {
          const [a, b] = j.a.panel === profile ? [j.a, j.b] : [j.b, j.a];
          return (
            a.panel === profile &&
            a.edge === id &&
            a.copy === copy &&
            b.panel === band.id &&
            b.edge === rim + '-' + id &&
            j.orientation === (rim === 'near' ? 'opposite' : 'same')
          );
        }),
      );
    }
    if (!attached(0, 'near')) return;
    if (panel.quantity === 1) {
      if (joins.some((j) => !j.overlay && (j.a.edge.startsWith('far-') || j.b.edge.startsWith('far-')))) return;
      // Reuse the fitted-cover renderer for one open perimeter band. Its
      // pocket placement is measured on the same wall in cutting space.
      if (
        panels.some(
          (p) =>
            ![profile, band.id, design.patchPocket?.panel].includes(p.id) &&
            !(
              p.quantity === 1 &&
              ids.every((edge) =>
                joins.some(
                  (j) =>
                    j.overlay &&
                    j.a.panel === p.id &&
                    j.b.panel === profile &&
                    j.a.edge === edge &&
                    j.b.edge === edge,
                ),
              )
            ),
        )
      )
        return;
      const directed = joins.map((j) =>
        j.b.panel === profile && j.a.panel === band.id ? { ...j, a: j.b, b: j.a } : j,
      );
      return composedAssembly(
        {
          ...pattern,
          draftSpec: {
            ...spec,
            componentDesign: { ...design, joins: directed },
            intent: {
              version: 1,
              kind: 'padded-cover',
              width: face.widthMm,
              length: face.heightMm,
              depth: wall.depth,
              padded: false,
            },
          },
        },
        piece,
        unit,
      );
    }
    if (panels.length !== 2 || !attached(1, 'far')) return;
  } else {
    if (panels.length !== 1) return;
    if (
      panel.quantity === 2 &&
      !ids.every((edge) =>
        joins.some(
          (j) => j.a.edge === edge && j.b.edge === edge && j.orientation === 'same' && j.a.copy !== j.b.copy,
        ),
      )
    )
      return;
    if (panel.quantity === 1 && joins.length) return;
  }
  if (panel.quantity > 2) return;
  // The contour renderer expects roles named face and wall. Both skin
  // instances derive from the same template. Mirror through the seam plane,
  // never across the contour, so asymmetrical profiles still meet.
  const front = { ...face, pieceKey: 'face' };
  const contour = contourAssembly(
    {
      ...pattern,
      pieces: [front],
      draftSpec: {
        ...spec,
        componentDesign: { ...design, freeform: wall ? 'gusset' : design.fill ? 'padded' : 'flat' },
      },
    },
    piece.pieceKey === profile ? front : { ...piece, pieceKey: 'wall' },
    unit,
  );
  if(contour && !wall && !design.fill)Object.assign(contour,{technical:true});
  if (!contour || piece.pieceKey !== profile || panel.quantity === 1) return contour;
  const frontPose = contour.instances[0];
  if (!wall && !design.fill) frontPose.position.z = unit * 0.4; // half a fabric layer
  const rearPose: FabricPose = {
    mirrorZ: true,
    position: frontPose.position.clone().negate(),
    rotation: frontPose.rotation.clone(),
    explode: frontPose.explode.clone().negate(),
  };
  return { ...contour, instances: [frontPose, rearPose] };
}
