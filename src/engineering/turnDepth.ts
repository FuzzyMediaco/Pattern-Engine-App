// Hem turn at the outside of a half bend through the backing stack,
// with 3 mm left to secure the turn. Round up to a whole millimetre.
export function layerDepth(kind:'lining'|'interfacing'|'padding',thicknessMm?:number){
  return thicknessMm??({lining:.3,interfacing:.6,padding:4})[kind];
}
export const minimumHem=(stack:number)=>Math.max(5,Math.ceil(stack*Math.PI/2+3));
