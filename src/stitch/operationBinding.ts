import type { AssemblyStep, ConstructionSize, UniversalPatternBundle } from '../types/pattern';
import { canonicalJson } from './issue';

export function actionHash(value: unknown) {
  let n = 2166136261;
  for (const char of canonicalJson(value)) n = Math.imul(n ^ char.charCodeAt(0), 16777619);
  return (n >>> 0).toString(36);
}

// The graph historically referenced prose headings. Resolve those references
// once at draft time. After that the heading and all teaching text can change.
export const finishId = (f: ConstructionSize['finishes'][number]) =>
  actionHash([f.kind, f.ref, f.allowanceMm]);
export const openingId = (o: ConstructionSize['openings'][number]) => actionHash([o.refs, o.minimumMm]);

export function operationBinding(step: AssemblyStep, graph?: ConstructionSize) {
  const text = step.sourceInstruction ?? step.instruction;
  const techniques: string[] = [];
  const cue = (name: string, match: RegExp) => {
    if (match.test(text)) techniques.push(name);
  };
  // The legacy guide has no separate entries for non-seam operations.
  // Normalize its original action verbs here, never in a renderer.
  cue(
    'mark',
    /\btransfer (the |all |any )?(seam|notch|mark|piece|line|cut|dart|pattern)|^cut (all|the|out)\b/i,
  );
  cue(
    'sample',
    /\btoile|fitting (sample|shell)|test (a |the |on )?(scrap|full layer|stack|strip)|\b(seated|standing)\b/i,
  );
  cue(
    'clip',
    /\b(slit only along (each|the) marked cent(er|re)|slit (the|each) cent(er|re)|cut only the cent(er|re)|cut (a |the )?slit|snip into the (four )?corners)/i,
  );
  cue('turn', /\b(turn (\w+ ){0,5}(through|right side out)|pull (\w+ ){0,5}through to the wrong side)/i);
  cue('stuff', /\b(stuff(?:ing)?|add filling|fill (the )?(body|head|limb)|polyfill|fibrefill)\b/i);
  cue('grade-turn', /\bgrade\b[^.]{0,90}\bturn\b/i);
  cue('crossing', /\bwrist\b[^.]{0,120}\bunderarm\b[^.]{0,90}\bhem\b/i);
  cue('press', /\b(press|iron)\b/i);
  cue('fold', /\bfold\b/i);
  cue('zip', /\b(zipper|zip|coil)\b/i);
  cue(
    'thread',
    /\b(thread (the |a )?(elastic|cord|strap|tape)|feed (the |a )?(elastic|strap|cable|plug)|safety pin)\b/i,
  );
  cue('adjust', /\b(setting|adjustment|buttonhole|pleat|button|buckles?|snaps?|fastener)\b/i);
  cue(
    'hand',
    /\b(hand[- ](?:baste|tack|stitch|sew)|by hand|ladder stitch|slipstitch|slip stitch|embroider|backstitch along)\b/i,
  );
  cue('stack', /wrong sides together/i);
  cue('back', /\b(wrong side of|behind the|to the reverse)\b/i);
  cue('front', /right sides up|on the outside|right side facing up|backing down/i);
  return {
    finishes: graph?.finishes.filter((f) => f.step === step.title).map(finishId) ?? [],
    openings: graph?.openings.filter((o) => o.step === step.title).map(openingId) ?? [],
    techniques,
  };
}

export function assignActions(pattern: UniversalPatternBundle) {
  const graph = pattern.constructionGraph?.sizes.find((g) => g.size === pattern.baseSize);
  for (const step of pattern.techPack.assemblySteps) step.binding = operationBinding(step, graph);
}
