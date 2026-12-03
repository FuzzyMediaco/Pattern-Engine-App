import { pt, type Edge, type Geometry, type Point } from './geometry';
import { loftRing, type Loft, type Point3 } from './loft';

export interface Appendage {
  kind: 'swept-appendage';
  reach: number;
  mouth: number;
  curlDegrees: number;
  tipWidth: number;
  shoulderMm?: number;
  curlAtTip?: boolean;
  straightLeadFraction?: number;
  quarter?: 'dorsal-left' | 'dorsal-right' | 'ventral-left' | 'ventral-right';
}

export const flankStations = 24;

export function appendageAnchor(target: Loft, sector: number, center: number) {
  const base = loftRing(target,0);
  const a = base[sector], b = base[(sector+1)%base.length];
  const bank = Math.hypot(b[0]-a[0],b[2]-a[2]);
  const across: Point3 = [(b[0]-a[0])/bank,0,(b[2]-a[2])/bank];
  const outward: Point3 = [across[2],0,-across[0]];
  const origin: Point3 = [a[0]+(b[0]-a[0])*center,a[1],a[2]+(b[2]-a[2])*center];
  return {bank,across,outward,origin};
}

export function appendageStation(form: Appendage, t: number) {
  const total = form.curlDegrees * Math.PI / 180;
  // Integrate the unit tangent along the true centerline. A tip-biased
  // sweep spends more of the cutting length in a broad base before curling.
  const lead=form.straightLeadFraction;
  const heading = (fraction:number) => total*(lead !== undefined
    ? Math.max(0,(fraction-lead)/(1-lead)) : form.curlAtTip ? fraction*fraction : fraction);
  const angle = heading(t);
  let center: Point;
  if (lead !== undefined && total !== 0) {
    const curvature=total/(form.reach*(1-lead));
    center=pt(form.reach*Math.min(t,lead)+Math.sin(angle)/curvature,(1-Math.cos(angle))/curvature);
  } else if (form.curlAtTip && total !== 0) {
    const intervals = 16;
    let x = 0, y = 0;
    for (let j=0;j<=intervals;j++) {
      const phi=heading(t*j/intervals);
      const weight=j===0 || j===intervals ? 1 : j%2 ? 4 : 2;
      x+=weight*Math.cos(phi);
      y+=weight*Math.sin(phi);
    }
    center=pt(x*form.reach*t/(3*intervals), y*form.reach*t/(3*intervals));
  } else {
    const curvature = total/form.reach;
    center = curvature ? pt(Math.sin(angle)/curvature,(1-Math.cos(angle))/curvature) : pt(form.reach*t,0);
  }
  const normal=pt(-Math.sin(angle),Math.cos(angle));
  let width=form.tipWidth+(form.mouth-form.tipWidth)*(1-t)**.82;
  if (form.shoulderMm !== undefined) {
    const shoulderAt = .22;
    if (t<shoulderAt) {
      const u=t/shoulderAt;
      width=form.mouth+(form.shoulderMm-form.mouth)*u*(2-u);
    } else {
      const u=(t-shoulderAt)/(1-shoulderAt);
      width=form.tipWidth+(form.shoulderMm-form.tipWidth)*(1-u*u)**1.5;
    }
  }
  const halfWidth=width/2;
  const point = (side: number) => pt(center.x + side * halfWidth * normal.x, center.y + side * halfWidth * normal.y);
  return { center, normal, halfWidth, point };
}

/** Neutral seam reach. The outward tangent becomes zero at a right angle;
 * any extra turn after that point returns the tip towards its attachment. */
export function appendageProjection(form:Appendage) {
  const turn=Math.abs(form.curlDegrees);
  const tip=appendageStation(form,1).center.x;
  if(turn<=90)return {outward:tip,inward:0};
  const fraction=90/turn;
  const lead=form.straightLeadFraction;
  const at=lead!==undefined ? lead+(1-lead)*fraction : form.curlAtTip ? Math.sqrt(fraction) : fraction;
  const outward=appendageStation(form,at).center.x;
  return {outward,inward:Math.max(0,outward-tip)};
}

/** A quarter is cut along one half of the swept tube. The shorter curved
 * rail joins the two dorsal skins; the longer rail joins the two ventral
 * skins. The equal intermediate rails join dorsal to ventral on each side. */
function quarterSkin(stations: ReturnType<typeof appendageStation>[], positive: boolean) {
  const tip=stations.at(-1)!;
  const nose=pt(tip.center.x+tip.halfWidth*tip.normal.y,tip.center.y-tip.halfWidth*tip.normal.x);
  const side=positive?1:-1;
  const flank=stations.map(s=>s.point(side));
  const mid=[...stations.map(s=>s.center),nose];
  const rails=positive?[mid,flank]:[flank,mid];
  const ids=positive?['mid','flank']:['flank','mid'];
  const start=rails[1][0];
  const edges:Edge[]=[{id:'root',kind:'line',to:rails[0][0]}];
  const append=(id:string,points:Point[])=>points.forEach((to,i)=>edges.push({id:id+i,kind:'line',to}));
  append(ids[0],rails[0].slice(1));
  const tipStart=edges.length;
  edges.push({id:'tip',kind:'arc',center:tip.center,to:rails[1].at(-1)!,radians:Math.PI/2});
  append(ids[1],rails[1].slice(0,-1).reverse());
  const geometry:Geometry={version:1,start,edges};
  const groups:readonly (readonly [string,number,number])[]=[
    ['root',0,1],[ids[0],1,tipStart],['tip',tipStart,tipStart+1],[ids[1],tipStart+1,edges.length]
  ];
  return {geometry,groups,note:'Cut one with this printed side facing the fabric right side. Transfer the root and midpoint marks. The dorsal pair follows the shorter bend and the ventral pair follows the longer bend. Join the marked root quarters in order to hold the curl upright. Stuff lightly before closing the turning opening.'};
}

/** The two mirrored cloth halves use the same taper and meridian. Only the
 * stitching at the rounded tip is curved separately from the two flanks. */
export function developAppendage(form: Appendage) {
  const turn = Math.abs(form.curlDegrees * Math.PI / 180);
  if (form.tipWidth >= form.mouth)
    throw Error('Increase the limb length or reduce its curl so the tapered edges can be sewn.');
  const right=form.quarter?.endsWith('right') ?? false;
  const cut=form.quarter ? {...form,curlDegrees:(right?-1:1)*Math.abs(form.curlDegrees)} : form;
  const stations = Array.from({ length: flankStations + 1 }, (_, i) => appendageStation(cut, i / flankStations));
  const lead=form.straightLeadFraction;
  // On the circular run the inside rail must stay outside the center of
  // curvature. Width is monotonic between the root, shoulder and tip.
  const widestOnBend=lead===undefined ? 0 : Math.max(appendageStation(cut,lead).halfWidth,
    form.tipWidth/2,lead<=.22 ? (form.shoulderMm??0)/2 : 0);
  const pinched=lead===undefined
    ? stations.some((section,i)=>turn*(form.curlAtTip ? 2*i/flankStations : 1)*(section.halfWidth+3)>=form.reach)
    : turn*(widestOnBend+3)>=form.reach*(1-lead);
  if (pinched)
    throw Error('Reduce the curl or shaft width so the inner edge of the limb can be turned and sewn.');
  if(form.quarter) return quarterSkin(stations, form.quarter.startsWith('dorsal')!==right);
  const start = stations[0].point(1);
  const tip = stations.at(-1)!;
  const edges: Edge[] = [
    { id: 'root', kind: 'line', to: stations[0].point(-1) },
    ...stations.slice(1).map(({point}, i): Edge => ({ id: 'sideA' + i, kind: 'line', to: point(-1) })),
    { id: 'tip', kind: 'arc', to: tip.point(1), center: tip.center, radians: Math.PI },
    ...stations.slice(0, -1).reverse().map(({point}, i): Edge => ({ id: 'sideB' + i, kind: 'line', to: point(1) })),
  ];
  const geometry: Geometry = { version: 1, start, edges };
  return {
    geometry,
    groups: [['root', 0, 1], ['sideA', 1, 1 + flankStations],
      ['tip', 1 + flankStations, 2 + flankStations], ['sideB', 2 + flankStations, edges.length]] as const,
    note: 'This is one skin of a tapered limb. Cut with the printed template facing up on the right side of its fabric. Use the mirror-shaped partner to sew the flanks and rounded tip, leaving the root open.',
  };
}
