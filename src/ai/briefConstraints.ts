import type { BriefChecks } from './protocol';

/** Preserve explicit geometric qualifiers when an intake model omits them.
 * This checks a proposed shape and never chooses its construction. */
export function explicitBriefChecks(text: string, checks: BriefChecks): BriefChecks {
  const result = {...checks};
  // Relative proportion thresholds are only enforced when the user supplied
  // the corresponding qualitative preference. Model guesses remain useful
  // context, but must not invent dimensional requirements.
  if (!/\b(?:short|shorter|shortest|stubby|compact|tiny)\b/i.test(text)) delete result.maxReachToHeight;
  if (!/\b(?:long|longer|longest|extended)\b/i.test(text)) delete result.minReachToHeight;
  // A comparative refers to the active design, not a new absolute ratio.
  if (/\b(?:longer|shorter)\b/i.test(text) && !/\b(?:long|short|stubby|extended)\b/i.test(text)) {
    delete result.minReachToHeight;
    delete result.maxReachToHeight;
  }
  const separatelyShapedHead=/\b(?:turtle|tortoise|dinosaur|dragon|lizard)\b/i.test(text) &&
    /\b(?:rounded?|spherical|oval|broad|wide)\s+(?:\w+\s+)?head\b/i.test(text) &&
    !/\b(?:rounded?|spherical|broad|wide)\s+(?:\w+\s+)?(?:shell|body|torso)\b/i.test(text);
  if (separatelyShapedHead || !/\b(?:round|rounder|rounded|spherical|wide|wider|broad|broader)\b/i.test(text)) {
    delete result.minWidthToHeight;
    delete result.widestSection;
    delete result.roundEnds;
  }
  const lessRound = /\b(?:less|not|avoid)\s+(?:a\s+)?round\b/i.test(text);
  if (lessRound) {
    delete result.minWidthToHeight;
    delete result.widestSection;
    delete result.roundEnds;
  }
  if (!lessRound && !separatelyShapedHead && /\b(?:round|rounder|rounded|spherical)\b/i.test(text)) {
    result.minWidthToHeight = Math.max(result.minWidthToHeight ?? 0,.95);
    result.widestSection = {min:.2,max:.8};
    if (/\b(?:round|rounder|rounded|spherical)\b[^.!?]{0,35}\b(?:head|body|plush|toy|creature)\b|\b(?:head|body)\b[^.!?]{0,20}\b(?:round|rounder|rounded|spherical)\b/i.test(text)) result.roundEnds = true;
  }
  if (/\b(?:two|2)\b[^.!?]{0,25}\beyes?\b/i.test(text) && !/\b(?:asymmetric|uneven|different-sized|one-eyed)\b/i.test(text)) {
    delete result.embroideryCount;
    result.eyeCount = 2;
    result.pairedEyes = true;
  }
  if (/\b(?:smile|smiling)\b/i.test(text) && !/\b(?:no|without|remove)\b[^.!?]{0,20}\b(?:smile|mouth)\b/i.test(text)) result.hasSmile = true;
  if (/\b(?:contrasting|contrast|two[- ]tone)\b[^.!?]{0,25}\b(?:under(?:side)?|bottom|belly)\b/i.test(text))
    result.contrastUnderside = !/\b(?:without|no|remove)\b[^.!?]{0,20}\b(?:contrasting|contrast)\b/i.test(text);
  if (/\b(?:patch|external|exterior|outside|front)[- ]+pocket\b/i.test(text))
    result.externalPocket=!/\b(?:without|no|remove|omit)\b[^.!?]{0,24}\bpocket\b/i.test(text);
  const mixed=/\b(?:some|only|one|front|rear|hind|left|right)\s+(?:pair(?: of)?\s+)?(?:arms?|legs?|limbs?|tentacles?)\b/i.test(text);
  const bodyClause=text.split(/[.!?;]/).some(line=>/\b(?:head|body|shell|mantle|torso)\b/i.test(line) &&
    /\b(?:round|spherical)\b/i.test(line) && /\b(?:broad|wide|squat)\b/i.test(line));
  if(bodyClause&&!lessRound&&!separatelyShapedHead)result.broadRoundBody=true;
  if(separatelyShapedHead)delete result.broadRoundBody;
  if(lessRound)delete result.broadRoundBody;
  if(!mixed && /\b(?:thick|plump|chunky|stout|chubby)\b[^.!?]{0,26}\b(?:arms?|legs?|limbs?|tentacles?)\b/i.test(text))result.thickLimbs=true;
  if(!mixed && /\b(?:upward|upwards|upright|upturned|up)\b/i.test(text) && /\b(?:toward(?:s)?|back to)\s+(?:the |its |their )?(?:body|torso|shell|center|centre)\b/i.test(text))result.inwardLimbTips=true;
  const reject="(?:without|no|avoid|never|not|do not|don[’']t)\\s+(?:a\\s+|an\\s+|any\\s+|too\\s+|make (?:them|it)\\s+|give (?:them|it)\\s+)?";
  if(new RegExp('\\b'+reject+'(?:broad|wide|round|spherical)\\b','i').test(text))delete result.broadRoundBody;
  if(new RegExp('\\b'+reject+'(?:thick|plump|chunky|stout|chubby)\\b','i').test(text) ||
    /\b(?:thin|slim|slender|skinny)\b[^.!?]{0,18}\b(?:arms?|tentacles?|limbs?|legs?)\b/i.test(text))delete result.thickLimbs;
  if(/\b(?:avoid|never|not|without|no|don[’']t)\s+(?:curl(?:ing|ed)?\s+)?(?:them\s+)?(?:inward|upward|back toward|toward the body)/i.test(text))delete result.inwardLimbTips;
  if(mixed){delete result.thickLimbs;delete result.inwardLimbTips;}
  return result;
}

/** Carry the active design's basic construction through conversational edits. */
export function preservePreviousChecks(text: string, prior: import('./protocol').SavedDesign | undefined, checks: BriefChecks) {
  const shape = prior?.proposal.shape;
  if (shape?.kind==='enclosure' && shape.pocket && checks.externalPocket===undefined && !/\b(?:remove|omit|without|no)\b[^.!?]{0,30}\bpocket\b/i.test(text))
    return {...checks,externalPocket:true};
  if (!shape || shape.kind !== 'surface') return checks;
  const next = {...checks};
  if (!/\b(?:more|fewer|less|add|remove|delete|without|no|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b[^.!?]{0,18}\b(?:arms?|limbs?|legs?|tentacles?|roots?)\b/i.test(text))
    next.appendageCount = shape.limbs.length;
  const eyes = shape.embroidery?.filter(detail=>/eye/i.test(detail.name)) ?? [];
  if (eyes.length && !/\b(?:without|remove|delete|no|add|more|fewer)\b[^.!?]{0,18}\beyes?\b/i.test(text)) {
    delete next.embroideryCount;
    next.eyeCount = eyes.length;
    if (eyes.length === 2) {
      const intentionalDifference=/\b(?:asymmetr(?:ic|ical)|asymmetry|uneven|offset one eye|one eye higher|one eye lower)\b|\b(?:move|lower|raise|lift)\s+(?:only\s+)?(?:the\s+)?(?:left|right|one)\s+eye\b/i.test(text);
      next.pairedEyes=!intentionalDifference;
    }
  }
  if (shape.embroidery?.some(detail=>/smile|mouth/i.test(detail.name)) &&
      !/\b(?:without|remove|delete|no)\b[^.!?]{0,18}\b(?:smile|mouth)\b/i.test(text)) next.hasSmile = true;
  if (!/\b(?:without|remove|add|change|no|same)\b[^.!?]{0,25}\b(?:contrast|contrasting|under(?:side)?|bottom|belly)\b/i.test(text))
    next.contrastUnderside = shape.contrast;
  return next;
}
