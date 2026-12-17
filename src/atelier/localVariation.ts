/**
 * Keep adjacent "different one" requests visually distinct while allowing a
 * reproducible series of in-between values. The magnitude and sign vary
 * independently. Otherwise adjacent samples near a sine maximum can produce
 * virtually identical cuts, especially after rounding to a whole millimetre.
 */
export function styleShift(index:number): number {
  return index===0?0:(index%2?1:-1)*(.77+.22*Math.sin(index*2.39996323));
}
