import type {ConfirmedDraftSpec} from '../types/pattern';

// A personal fitting summary also used to be copied into the instructions.
// Remove the original block wholesale before drawing or paginating a shared
// kit, including saved garment drafts with free-form fitting notes. Keep
// seam and material dimensions required to actually make the piece.
const fitting='Fit a toile before cutting the final fabric. Check the measurements on the wearer.';
export function publicGuideText(text:string,spec?:ConfirmedDraftSpec){
  const note=spec?.additionalNotes?.trim();
  if(note&&(spec?.cloudDesign?.proposal.shape.kind==='garment'||spec?.componentDesign?.bomber))
    text=text.split(note).join(fitting);
  // Older saved guides can lack the spec or retain only a line of it.
  // Match the labelled summary without stripping the practical directions
  // that follow it. Decimal points are not sentence boundaries.
  text=text.replace(/Fit\s+a\s+toile\s+using\s+(?:entered\s+measurements|sample\s+block)\b[\s\S]*?(?:\bmm\s*\.(?=\s|$)|$)/gi,fitting)
    .replace(/\bbust\s*\/\s*chest\s+[\d.]+,\s*waist\s+[\d.]+,\s*hip\s+[\d.]+\s*mm\.?/gi,'check the measurements on the wearer.')
    .replace(/\bFront\s+bust\s+arc\s+[\d.]+\s*mm(?:\s+before\s+ease)?\.?/gi,'Check the front arc before adding ease.')
    .replace(/Draft uses a [\d.]+\s*(?:mm|cm|in) body waist, [\d.]+\s*(?:mm|cm|in) hip and /gi,'Check the waist and hip on the wearer. The pattern uses ');
  return text
    .replace(/The (?:entered|estimated) hand circumference is [\d.]+ mm\.?/gi,'Check the hand measurement on the wearer.')
    .replace(/(?:confirmed )?body (waist|hip|chest|bust|wrist|seat) [\d.]+ mm/gi,'$1 measured on wearer')
    .replace(/\bInseam [\d.]+ mm\./gi,'Check the finished inseam on the wearer.');
}
