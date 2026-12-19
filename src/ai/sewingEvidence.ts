import {z} from 'zod';
import {windowIds} from '../stitch/jacketWindow';
import {measureFacePosition} from '../local/developable/facePlacement';
import {measureRef} from '../local/graphBuilder';
import {appendageProjection,appendageStation} from '../local/developable/appendage';
import {loftRing} from '../local/developable/loft';
import type {Design} from '../local/developable/design';
import {catalogButtonCenters,catalogButtonDisplayDiameterMm} from '../local/catalogDrawing';
import type {UniversalPatternBundle} from '../types/pattern';

const measurement=z.number().finite().nonnegative().max(50000);
const label=z.string().max(120);
export const sewingEvidenceSchema=z.object({
  size:label, flatTemplates:z.number().int().min(1).max(256), fabricCuts:z.number().int().min(1).max(4096),
  seamConnections:z.number().int().nonnegative().max(4096), seamAllowanceMm:measurement,
  stuffedShape:z.object({
    rings:z.array(z.object({aboveBaseMm:measurement,widthMm:measurement,depthMm:measurement}).strict()).max(9),
    limbs:z.array(z.object({representativePiece:label,sector:z.number().int().min(0).max(11).optional(),
      plane:z.enum(['upright','flat']),centerlineMm:measurement,
      outwardProjectionMm:measurement.optional(),inwardReturnMm:measurement.optional(),
      shoulderRoundDiameterMm:measurement,tipBaseRoundDiameterMm:measurement,
      tipTangentDegreesFromOutward:z.number().min(0).max(180)}).strict()).max(12),
  }).strict().optional(),
  materialGroups:z.array(z.object({group:label,cuts:z.number().int().positive().max(4096)}).strict()).max(64).optional(),
  closures:z.array(z.union([
    z.object({kind:z.enum(['invisible zipper','separating zipper','zipper']),
      panelA:label,panelB:label,usableTeethMm:measurement,edgeLengthsMm:z.tuple([measurement,measurement]),
      segments:z.array(z.object({label,lengthMm:measurement}).strict()).max(4).optional()}).strict(),
    z.object({kind:z.literal('buttons'),piece:label,count:z.number().int().min(1).max(12),
      printedCentersMm:z.array(z.tuple([measurement,measurement])).max(12),displayDiameterMm:measurement}).strict(),
  ])).max(12).optional(),
  pockets:z.array(z.object({location:label,construction:label,registeredSeam:label}).strict()).max(12).optional(),
  openings:z.array(z.object({label,edgeLengthsMm:z.array(measurement).max(12)}).strict()).max(12),
  transferMarks:z.array(z.object({piece:label,mark:label,widthMm:measurement,heightMm:measurement,
    lateralFromCenterMm:z.number().finite().min(-5000).max(5000).optional(),heightAboveBaseMm:measurement.optional()}).strict()).max(24),
}).strict();
export type SewingEvidence=z.infer<typeof sewingEvidenceSchema>;

function stuffedShapeEvidence(design:Design):SewingEvidence['stuffedShape'] {
  const body=design.lofts?.find(loft=>loft.id==='body');
  if (!body || design.fill!=='loose-fiber') return;
  const round=(n:number)=>Math.round(n*100)/100;
  const rings=body.stations.map((s,i)=>{
    const ring=loftRing(body,i);
    const span=(axis:0|2)=>round(Math.max(...ring.map(p=>p[axis]))-Math.min(...ring.map(p=>p[axis])));
    return {aboveBaseMm:round(s.height-body.stations[0].height),widthMm:span(0),depthMm:span(2)};
  });
  // Select one sewn skin from each attachment on the mantle's lower edge.
  const limbs:NonNullable<SewingEvidence['stuffedShape']>['limbs']=[];
  for (const join of design.joins) {
    if (join.a.edge!=='bottom' || !['opening','first-quarter'].includes(join.a.window?.part??'') || join.b.edge!=='root') continue;
    const form=design.panels.find(p=>p.id===join.b.panel)?.form;
    if (form?.kind!=='swept-appendage') continue;
    const circumference=(t:number)=>4*appendageStation(form,t).halfWidth;
    const {outward,inward}=appendageProjection(form);
    const sector=design.panels.find(p=>p.id===join.a.panel)?.form;
    limbs.push({representativePiece:join.b.panel,...(sector?.kind==='loft-sheet' && {sector:sector.sector}),
      plane:form.quarter?'upright':'flat',centerlineMm:round(form.reach),
      outwardProjectionMm:round(outward),inwardReturnMm:round(inward),
      shoulderRoundDiameterMm:round(circumference(.22)/Math.PI),tipBaseRoundDiameterMm:round(circumference(1)/Math.PI),
      tipTangentDegreesFromOutward:round(Math.abs(form.curlDegrees))});
  }
  return {rings,limbs};
}

/** Measurements for the base size pictured in the submitted review images.
 * An opening can have two banks. Report their lengths individually. */
export function sewingEvidence(draft:UniversalPatternBundle):SewingEvidence|undefined {
  const graph=draft.constructionGraph?.sizes.find(size=>size.size===draft.baseSize);
  if (!graph || !draft.pieces.length) return;
  const pieces=new Map(draft.pieces.map(piece=>[piece.pieceKey,piece]));
  const round=(n:number)=>Math.round(n*100)/100;
  const openings=graph.openings.slice(0,12).map(opening=>({
    label:opening.label.slice(0,120),
    edgeLengthsMm:opening.refs.slice(0,12).map(ref=>round(measureRef(ref,pieces.get(ref.piece)!))),
  }));
  const design=draft.draftSpec?.componentDesign;
  const closures:NonNullable<SewingEvidence['closures']>=[];
  const pockets:NonNullable<SewingEvidence['pockets']>=[];
  if (draft.draftSpec?.constructionId==='jaeger') {
    const front=draft.pieces.find(piece=>piece.name==='Front');
    const centers=front && catalogButtonCenters(front);
    if (front && centers?.length) closures.push({kind:'buttons',piece:front.pieceKey,count:centers.length,
      printedCentersMm:centers.map(p=>[round(p.x),round(p.y)]),displayDiameterMm:catalogButtonDisplayDiameterMm});
    for (const [id,location,construction] of [['Breast welt lower lip','wearer’s left chest','single welt'],
      ['Inside welt 1 lip','wearer’s left facing','double welt'],['Patch 1 attachment 0','left hip','lined patch'],
      ['Patch 2 attachment 0','right hip','lined patch']]) {
      if (graph.joins.some(join=>join.id===id)) pockets.push({location,construction,registeredSeam:id});
    }
  }
  if(design?.bomber){
    const tape=graph.measures.find(measure=>measure.label==='Separating zipper usable tape length');
    if (tape && tape.terms.length===2){
      const [front,band]=tape.terms.map(term=>term.ref);
      const segments=[{label:'Shell front below zipper stop',lengthMm:round(measureRef(front,pieces.get(front.piece)!))},
        {label:'Waistband from seam to fold',lengthMm:round(measureRef(band,pieces.get(band.piece)!))}];
      const walked=round(segments[0].lengthMm+segments[1].lengthMm);
      closures.push({kind:'separating zipper',panelA:front.piece,panelB:band.piece,
        usableTeethMm:design.bomber.zipperMm,edgeLengthsMm:[walked,walked],segments});
    }
    const window=design.bomber.window;
    if(window){
      const hardware=(key:string)=>graph.measures.find(m=>m.label==='Hardware length on '+key)?.terms[0]?.ref;
      const lining=hardware(windowIds.lining),bag=hardware(windowIds.bag);
      const seam=graph.joins.find(j=>j.id==='Sew box' && j.a.piece===windowIds.lining && j.b.piece===windowIds.bag);
      if(seam && lining && bag){
        pockets.push({location:'wearer’s left lining',construction:'turned zipper window',registeredSeam:seam.id});
        // The stock zipper is intentionally longer than the visible aperture.
        // Read both marked stop spans. The aperture is listed under openings.
        closures.push({kind:'zipper',panelA:lining.piece,panelB:bag.piece,usableTeethMm:window.zipMm,
          edgeLengthsMm:[round(measureRef(lining,pieces.get(lining.piece)!)),round(measureRef(bag,pieces.get(bag.piece)!))]});
      }
    }
    for(const copy of [1,2]) {
      const registeredSeam='Pocket '+copy+' inside';
      if (graph.joins.some(join=>join.id===registeredSeam)){
        const backed=graph.joins.some(j=>j.id==='Pocket '+copy+' backing mouth');
        const slanted=backed&&graph.joins.some(j=>j.id==='Pocket '+copy+' upper');
        const construction=backed?(slanted?'slanted patch pocket':'patch pocket')+' with '+design.bomber.pocket?.backing?.fabric+' backing':'open patch pocket';
        pockets.push({location:copy===1?'one front':'opposite front',construction,registeredSeam});
      }
    }
  }
  for (const [index,join] of (design?.joins??[]).entries()) {
    if (!join.zipperMm) continue;
    const registered=graph.joins.find(seam=>seam.id==='S'+(index+1) && seam.a.piece===join.a.panel && seam.b.piece===join.b.panel);
    if (!registered) continue;
    closures.push({kind:join.zipperStyle==='invisible'?'invisible zipper':join.zipperStyle==='separating'?'separating zipper':'zipper',
      panelA:join.a.panel,panelB:join.b.panel,usableTeethMm:join.zipperMm,edgeLengthsMm:[
        round(measureRef(registered.a,pieces.get(registered.a.piece)!)),round(measureRef(registered.b,pieces.get(registered.b.piece)!))]});
  }
  const groups=new Map<string,number>();
  for (const piece of draft.pieces) {
    const group=piece.materialGroup ?? piece.fabricZone;
    groups.set(group,(groups.get(group)??0)+piece.cutQty);
  }
  const materialGroups=[...groups.entries()].map(([group,cuts])=>({group:group.slice(0,120),cuts}));
  const details=design?.embroidery??[];
  const transferMarks:SewingEvidence['transferMarks']=[];
  const seen=new Set<string>();
  for (const piece of draft.pieces) {
    for (const mark of piece.constructionMarks??[]) {
      if (mark.kind!=='placement' || mark.points.length<2) continue;
      const key=piece.pieceKey+'|'+mark.label+'|'+JSON.stringify(mark.points);
      if (seen.has(key)) continue;
      seen.add(key);
      const source=details.find(d=>d.panel===piece.pieceKey && 'Embroidery '+d.id===mark.label);
      const xs=mark.points.map(point=>point.x),ys=mark.points.map(point=>point.y);
      const observation={piece:piece.pieceKey.slice(0,120),mark:(source?.label??mark.label).slice(0,120),
        widthMm:round(Math.max(...xs)-Math.min(...xs)),heightMm:round(Math.max(...ys)-Math.min(...ys))};
      // Prefer authored design features to generated seam endpoint ticks.
      if (source) {
        const panel=design?.panels.find(p=>p.id===source.panel);
        const form=panel?.form;
        const loft=form?.kind==='loft-sheet'?design?.lofts?.find(l=>l.id===form.target):undefined;
        const position=loft && form?.kind==='loft-sheet' ? measureFacePosition(loft,{sector:form.sector,triangle:source.triangle,anchor:source.anchor}) : undefined;
        transferMarks.unshift({...observation,...(position && loft && {lateralFromCenterMm:round(position.lateralMm),
          heightAboveBaseMm:round(position.heightMm-loft.stations[0].height)})});
      }
      else if (mark.points.length>2 || Math.max(observation.widthMm,observation.heightMm)>5) transferMarks.push(observation);
    }
  }
  return {
    size:draft.baseSize, flatTemplates:draft.pieces.length, fabricCuts:draft.pieces.reduce((n,piece)=>n+piece.cutQty,0),
    stuffedShape:design && stuffedShapeEvidence(design),
    seamConnections:graph.joins.length, seamAllowanceMm:draft.seamAllowanceMm, openings,closures,materialGroups,
    ...(pockets.length && {pockets}),transferMarks:transferMarks.slice(0,24),
  };
}
