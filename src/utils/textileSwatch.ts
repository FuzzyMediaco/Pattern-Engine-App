import { inferMaterialFinish } from '../local/geometryTools';
import type { PatternPiece, Piece3DMaterialFinish, UniversalPatternBundle } from '../types/pattern';

/** Select the actual panel stock. Imported projects may predate assembly material metadata. */
export function pieceFinish(pattern: UniversalPatternBundle, piece: PatternPiece) {
  if (piece.assembly3D?.materialFinish) return piece.assembly3D.materialFinish;
  if (piece.materialSpec) return inferMaterialFinish(piece.materialSpec,'Main');
  return inferMaterialFinish(pattern.draftSpec?.fabricType || '',piece.fabricZone);
}

const size = 128;
export const swatchSize = size;
const swatches = new Map<Piece3DMaterialFinish, Uint8Array>();
const wrap = (x:number,n:number) => ((x%n)+n)%n;
function hash(x:number,y:number) {
  let h = Math.imul(x+19,374761393)+Math.imul(y+11,668265263);
  h=Math.imul(h^(h>>>13),1274126177);
  return ((h^(h>>>16))>>>0)/4294967295;
}

function noise(x:number,y:number,cols:number,rows:number) {
  const u=x*cols/size, v=y*rows/size, i=Math.floor(u), j=Math.floor(v);
  const sx=u-i, sy=v-j;
  const a=sx*sx*(3-2*sx), b=sy*sy*(3-2*sy);
  const corner=(dx:number,dy:number)=>hash(wrap(i+dx,cols),wrap(j+dy,rows));
  return (1-b)*((1-a)*corner(0,0)+a*corner(1,0)) + b*((1-a)*corner(0,1)+a*corner(1,1));
}

/** Periodic pile or yarn height. One tile covers 100 mm of flat cloth on developed panels.
 * The GPU and print-package rasterizer sample the same weave. No external textures. */
export function textileSwatch(finish:Piece3DMaterialFinish) {
  const existing=swatches.get(finish);
  if(existing)return existing;
  const texels=new Uint8Array(size*size);
  const tau=2*Math.PI/size;
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const fleck=hash(x,y);
    const warp=Math.cos(x*tau*32);
    const weft=Math.cos(y*tau*32);
    let height;
    if(finish==='minky-plush' || finish==='felt-matte') {
      const nap=noise(x,y,6,7);
      const tuft=noise(x+nap*3,y,36,22);
      const fibre=noise(x+tuft*4,y,64,32);
      height=.36*nap+.38*tuft+.17*fibre+.09*fleck;
    } else if(finish==='denim-twill' || finish==='canvas-waxed') {
      const rib=Math.cos((x+y)*tau*22);
      height=.5+.18*rib+.13*warp+.09*weft+.1*(fleck-.5);
    } else if(finish==='rib-knit') {
      height=.5+.24*Math.cos(x*tau*20 + .8*Math.sin(y*tau*12))+.14*weft+.1*(fleck-.5);
    } else if(finish==='leather-trim' || finish==='satin-silk') {
      height=.3+.22*noise(x,y,7,7)+.15*noise(x,y,26,38)+.12*fleck;
    } else {
      const over=(Math.floor(x/4)+Math.floor(y/4))%2===0;
      height=.5+.20*(over ? warp : weft)+.1*(over ? weft : warp)+.16*(fleck-.5);
    }
    texels[y*size+x]=Math.round(255*Math.min(1,Math.max(0,height)));
  }
  swatches.set(finish,texels);
  return texels;
}

export const textileAppearance: Record<Piece3DMaterialFinish,{roughness:number;sheen:number;relief:number;contrast:number}> = {
  'minky-plush':{roughness:.90,sheen:.6,relief:.85,contrast:.39},
  'felt-matte':{roughness:.98,sheen:.27,relief:.55,contrast:.27},
  'denim-twill':{roughness:.86,sheen:.16,relief:.50,contrast:.30},
  'canvas-waxed':{roughness:.78,sheen:.12,relief:.56,contrast:.24},
  'woven-cotton':{roughness:.88,sheen:.16,relief:.32,contrast:.20},
  'rib-knit':{roughness:.91,sheen:.24,relief:.68,contrast:.26},
  'satin-silk':{roughness:.38,sheen:.67,relief:.10,contrast:.09},
  'leather-trim':{roughness:.51,sheen:.16,relief:.26,contrast:.14},
};
