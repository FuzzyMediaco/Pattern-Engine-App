/**
 * A two-layer sewing experiment, separate from the canonical flat draft.
 * The lower panel lies on the table. A virtual hand holds the leading upper
 * edge and progressively brings its stitch stations onto the stationary one.
 * Remaining vertices are free under gravity, stretch and bend constraints.
 * This does not estimate anatomical fit, fabric strength or garment tension.
 */
export type PinPanel = {
  vertices: Float32Array;
  triangles: Uint16Array;
  rimCount: number;
};
export type SeamRig = {
  lower: PinPanel;
  upper: PinPanel;
  fractions: number[];
  lift: number;
};
export type Handle = 'soft' | 'woven' | 'firm';
const profiles = {
  soft: {extension: 0.000006, bend: 0.0018},
  woven: {extension: 0.000001, bend: 0.00032},
  firm: {extension: 0.00000025, bend: 0.000035},
};

// All positions and output distances are in millimetres.
export function settleSeam(rig: SeamRig, handle: Handle) {
  const start = performance.now();
  const {upper, lower, fractions} = rig;
  const n = upper.vertices.length / 3;
  const fixed = fractions.length;
  const timeStep = 1 / 120;
  const {extension, bend} = profiles[handle];
  if (
    n < fixed ||
    n > 480 ||
    upper.triangles.length > 3000 ||
    fixed < 2 ||
    fixed > 80 ||
    lower.vertices.length < fixed * 3
  )
    throw Error('Check edge samples.');
  const rest = upper.vertices;
  const xyz = new Float64Array(rest);
  const prev = xyz.slice();
  const distance = (p: Float64Array | Float32Array, a: number, b: number) =>
    Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
  const constraint = (a: number, b: number, compliance: number) => ({
    a,
    b,
    length: distance(rest, a, b),
    alpha: compliance / (timeStep * timeStep),
    lambda: 0,
  });
  const bars: ReturnType<typeof constraint>[] = [];
  const folds: typeof bars = [];
  const adjoining = new Map<number, number>();
  const t = upper.triangles;
  for (let i = 0; i < t.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const u = t[i + j],
        v = t[i + ((j + 1) % 3)],
        w = t[i + ((j + 2) % 3)];
      const key = Math.min(u, v) * n + Math.max(u, v);
      if (u >= n || v >= n || w >= n) throw Error('Missing panel landmark.');
      const other = adjoining.get(key);
      if (other !== undefined) folds.push(constraint(w * 3, other * 3, bend));
      else {
        adjoining.set(key, w);
        bars.push(constraint(u * 3, v * 3, extension));
      }
    }
  }
  // Apply stretch after bend. Short segments have the largest relative
  // error from a given displacement, so resolve them last on uneven meshes.
  bars.sort((a, b) => b.length - a.length);
  const links = folds.concat(bars);
  // Offset on the table avoids coplanar surfaces in the teaching view.
  const plane = 1;
  const frames: Float32Array[] = [Float32Array.from(xyz)];
  const joined = [0];
  const total = 144;
  for (let tick = 1; tick <= total; tick++) {
    let held = 0;
    // Bring in the first dot, follow the seam, then settle the released cloth.
    for (let index = 0; index < fixed; index++) {
      const local = Math.min(1, Math.max(0, (tick / total - 0.58 * fractions[index]) / 0.26));
      if (local === 1) held++;
      const progress = local * local * (3 - 2 * local);
      const i = 3 * index;
      xyz[i] = rest[i] + (lower.vertices[i] - rest[i]) * progress;
      xyz[i + 1] = rest[i + 1] + (plane - rest[i + 1]) * progress;
      xyz[i + 2] = rest[i + 2] + (lower.vertices[i + 2] - rest[i + 2]) * progress;
    }
    for (let i = 3 * fixed; i < xyz.length; i++) {
      const now = xyz[i];
      xyz[i] += (now - prev[i]) * 0.947 - (i % 3 === 1 ? 9810 * timeStep * timeStep : 0);
      prev[i] = now;
    }
    for (const c of links) c.lambda = 0;
    const passes = tick > total - 6 ? 18 : 8;
    for (let iter = 0; iter < passes; iter++) {
      for (const c of iter < passes - 2 ? links : bars) {
        const {a, b} = c;
        const wa = a >= 3 * fixed ? 1 : 0,
          wb = b >= 3 * fixed ? 1 : 0;
        if (!wa && !wb) continue;
        const x = xyz[b] - xyz[a],
          y = xyz[b + 1] - xyz[a + 1],
          z = xyz[b + 2] - xyz[a + 2];
        const length = Math.sqrt(x * x + y * y + z * z);
        if (length < 1e-6) continue;
        const dl = (length - c.length - c.alpha * c.lambda) / (wa + wb + c.alpha);
        c.lambda += dl;
        const f = dl / length;
        xyz[a] += wa * f * x;
        xyz[a + 1] += wa * f * y;
        xyz[a + 2] += wa * f * z;
        xyz[b] -= wb * f * x;
        xyz[b + 1] -= wb * f * y;
        xyz[b + 2] -= wb * f * z;
      }
      for (let i = 3 * fixed + 1; i < xyz.length; i += 3) {
        if (xyz[i] < plane) {
          xyz[i] = prev[i] = plane;
          for (const j of [i - 1, i + 1]) prev[j] += (xyz[j] - prev[j]) * 0.22;
        }
      }
    }
    if (tick % 3 === 0) {
      if (!xyz.every((v) => Number.isFinite(v) && Math.abs(v) < 30000)) throw Error('Fabric study is unstable.');
      frames.push(Float32Array.from(xyz));
      joined.push(held);
    }
  }
  let maxStrain = 0;
  for (const c of bars) {
    if (c.length >= 1) maxStrain = Math.max(maxStrain, Math.abs(distance(xyz, c.a, c.b) / c.length - 1));
  }
  return {frames, joined, maxStrain, elapsedMs: performance.now() - start};
}
export type PinStudy = ReturnType<typeof settleSeam>;
