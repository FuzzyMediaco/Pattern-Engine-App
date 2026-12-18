import type {GraphBuilder} from '../graphBuilder';
import {line,rim} from '../graphBuilder';
import {bagInsetMm, rectangle, windowGeometry, windowIds as ids, windowTitles as titles, type WindowPlacement} from '../../stitch/jacketWindow';
import {containsPlacement} from '../surfaceContainment';
import {pt,sampleGeometry} from './geometry';

export function pocketHardware(w: WindowPlacement) {
  return {
    item:'Pocket coil zipper',quantity:'1',
    spec:w.zipMm+' mm stop-to-stop, closed end, fine nylon coil. Check at least '+(w.heightMm+14)+
      ' mm overall tape width, a slider that passes through the '+w.heightMm+' mm gap and '+((w.zipMm-w.widthMm)/2).toFixed(2)+' mm stop clearance per end.',
  };
}

export function pocketSteps(w:WindowPlacement) {
  const text=[
    'Use only the wearer’s left front lining (copy 1). Rehearse on scraps. Center the organza on its wrong side and hand-baste around the support outline. Keep the other lining away. Transfer marks with thread on silk.',
    'Lay the short end of the unfolded pocket bag on the lining, right sides together, matching the two '+w.widthMm+' × '+w.heightMm+' mm rectangles. The long tail points down. Check all four corners with pins. Stitch the complete box through all three layers with a short straight stitch, pivoting with the needle down.',
    'Stop and check the four seams and corners. Open the bag out flat. Cut only the center line and four diagonal clips through the three stitched layers. Stop just short of each corner stitch. Keep the opposite front, shell and zipper clear.',
    'Pull the whole bag through to the wrong side. Roll the seam inward, ease the corners open with a blunt point and press through a cloth. Check the box lies flat. Remove the temporary support basting.',
    'Center the '+w.zipMm+' mm nylon coil between the stop marks, pull facing out through the opening and slider inside the box. Baste the tape to the turned window. Test the slide and item clearance. With a zipper foot, edgestitch 2 mm around the box, moving the pull out of the way. Hand-bar the ends through the coil clear of hard stops. Trim loose tape inside the bag seams.',
    'Lift the lining away. Fold the free end of the bag up on the marked fold toward the zipper tape, right sides together. Match the two short edges. Sew the top and both sides of the bag only, keeping the lining clear. Finish raw edges. Test both zipper travel and access before attaching the facing.',
  ];
  return titles.map((title,i)=>({title,pieces:Object.values(ids),text:text[i]}));
}

/** The support is basted before slashing. The bag temporarily faces the host
 * along an internal box, then turns through it and folds back onto itself. */
export function declareWindow(g:GraphBuilder,w:WindowPlacement) {
  const {cx,cy,widthMm:width,heightMm:height,zipMm,bagWidthMm:b,dropMm:d}=w;
  const bag=g.p(ids.bag), lining=g.p(ids.lining), support=g.p(ids.support);
  const position=rectangle(cx,cy-bagInsetMm+d/2,b,d);
  if (!containsPlacement(lining.verticesMm,position,.01))
    g.block('Move the folded bag clear of the facing, armhole, side seam and hem.');
  const patch=rectangle(cx,cy,width+24,height+24);
  g.join('Support outline',rim(ids.support,0,0,g.n(ids.support)),line(ids.lining,0,patch),titles[0],
    {orientation:'same',overlay:'b',insertion:'Baste to the wrong side of the wearer’s left lining.'});
  g.span('Support length',support.pieceKey,'width',width+24);
  g.span('Support height',support.pieceKey,'height',height+24);
  const face=windowGeometry(w,cx,cy), facing=windowGeometry(w,b/2,bagInsetMm);
  g.join('Sew box',line(ids.lining,0,face.box),line(ids.bag,0,facing.box),titles[1],
    {orientation:'same',overlay:'both',toleranceMm:.05});
  for(const [key,path] of [[ids.lining,face],[ids.bag,facing]] as const) {
    const [a,b,c]=path.box;
    g.dimension('Window length on '+key,width,[{ref:line(key,0,[a,b])}]);
    g.dimension('Window height on '+key,height,[{ref:line(key,0,[b,c])}]);
    g.dimension('Hardware length on '+key,zipMm,[{ref:line(key,0,path.stops)}]);
    for(const [i,cut] of path.cuts.entries()){
      const ref=line(key,0,cut);
      g.dimension('Protected clip '+(i+1)+' on '+key,g.length(ref),[{ref}],'exact','Clip after sewing');
    }
    for(const [i,p] of path.stops.entries()){
      const ref=line(key,0,[pt(p.x,p.y-height/2),pt(p.x,p.y+height/2)]);
      g.dimension('Stop '+(i+1)+' on '+key,height,[{ref}],'exact','Zip stop');
    }
  }
  g.opening('Inside zipper window',[line(ids.lining,0,[pt(cx-width/2,cy),pt(cx+width/2,cy)])],width,titles[4]);
  g.dimension('Pocket fold length',b,[{ref:line(ids.bag,0,[pt(0,d),pt(b,d)])}],'exact','Fold up after zipper');
  const edges=sampleGeometry(bag.geometry!).ranges;
  function edge(key:string){
    const r=edges.get(key)!;
    return rim(ids.bag,0,r.start,r.end);
  }
  for(const [a,b] of [['leftTop','leftBottom'],['rightTop','rightBottom'],['top','bottom']])
    g.join('Close bag '+a,edge(a),edge(b),titles[5],{orientation:'opposite'});
}
