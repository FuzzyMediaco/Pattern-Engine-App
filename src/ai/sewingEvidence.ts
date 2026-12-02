import {z} from 'zod';
import {measureFacePosition} from '../local/developable/facePlacement';
import {measureRef} from '../local/graphBuilder';
import type {UniversalPatternBundle} from '../types/pattern';

const measurement=z.number().finite().nonnegative().max(50000);
const label=z.string().max(120);
export const sewingEvidenceSchema=z.object({
  size:label, flatTemplates:z.number().int().min(1).max(256), fabricCuts:z.number().int().min(1).max(4096),
  seamConnections:z.number().int().nonnegative().max(4096), seamAllowanceMm:measurement,
  materialGroups:z.array(z.object({group:label,cuts:z.number().int().positive().max(4096)}).strict()).max(64).optional(),
  closures:z.array(z.object({kind:z.enum(['invisible zipper','separating zipper','zipper']),
    panelA:label,panelB:label,usableTeethMm:measurement,edgeLengthsMm:z.tuple([measurement,measurement])}).strict()).max(12).optional(),
  openings:z.array(z.object({label,edgeLengthsMm:z.array(measurement).max(12)}).strict()).max(12),
  transferMarks:z.array(z.object({piece:label,mark:label,widthMm:measurement,heightMm:measurement,
    lateralFromCenterMm:z.number().finite().min(-5000).max(5000).optional(),heightAboveBaseMm:measurement.optional()}).strict()).max(24),
}).strict();
export type SewingEvidence=z.infer<typeof sewingEvidenceSchema>;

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
    seamConnections:graph.joins.length, seamAllowanceMm:draft.seamAllowanceMm, openings,closures,materialGroups,transferMarks:transferMarks.slice(0,24),
  };
}
