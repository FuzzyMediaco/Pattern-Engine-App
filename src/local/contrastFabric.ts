import {resolvePrimaryColorHex} from './geometryTools';

/** A suggested second stock for filled cloth objects when only the main dye
 * was supplied. Store the selected hex on the compiled construction. */
export function suggestUndersideColor(primary:string) {
  const rgb=resolvePrimaryColorHex(primary).slice(1);
  const channels=[0,2,4].map(i=>{
    const c=parseInt(rgb.slice(i,i+2),16)/255;
    return c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4;
  });
  const luminance=.2126*channels[0]+.7152*channels[1]+.0722*channels[2];
  // A light underside matches common countershading. On near-white stock
  // a deeper accent is needed for the second material to remain distinct.
  return luminance>.49 ? '#6a514d' : '#f4e5c9';
}
