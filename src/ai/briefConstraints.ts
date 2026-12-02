import type { BriefChecks } from './protocol';

/** Preserve explicit geometric qualifiers when an intake model omits them.
 * This checks a proposed shape and never chooses its construction. */
export function explicitBriefChecks(text: string, checks: BriefChecks): BriefChecks {
  const result = {...checks};
  const lessRound = /\b(?:less|not|avoid)\s+(?:a\s+)?round\b/i.test(text);
  if (!lessRound && /\b(?:round|rounder|rounded|spherical)\b/i.test(text)) {
    result.minWidthToHeight = Math.max(result.minWidthToHeight ?? 0,.95);
    result.widestSection = {min:.2,max:.8};
    if (/\b(?:round|rounder|rounded|spherical)\b[^.!?]{0,35}\b(?:head|body|plush|toy|creature)\b|\b(?:head|body)\b[^.!?]{0,20}\b(?:round|rounder|rounded|spherical)\b/i.test(text)) result.roundEnds = true;
  }
  if (/\b(?:two|2)\b[^.!?]{0,25}\beyes?\b/i.test(text) && !/\b(?:asymmetric|uneven|different-sized|one-eyed)\b/i.test(text)) {
    result.embroideryCount = 2;
    result.pairedEyes = true;
  }
  return result;
}
