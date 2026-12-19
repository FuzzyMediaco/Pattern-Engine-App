import { lengthQuantity, normalizeFractions } from '../local/intakeDimensions';

/**
 * Keep adjacent "different one" requests visually distinct while allowing a
 * reproducible series of in-between values. The magnitude and sign vary
 * independently. Otherwise adjacent samples near a sine maximum can produce
 * virtually identical cuts, especially after rounding to a whole millimetre.
 */
export function styleShift(index:number): number {
  return index===0?0:(index%2?1:-1)*(.77+.22*Math.sin(index*2.39996323));
}

// “Another jacket” asks for a variation. “Shorten by another 5 mm” edits
// the current measurement. Keep the original units and the by/to wording.
const distance=new RegExp('^(?:'+lengthQuantity+'|(?:one[- ]?)?half(?: an?)?)\\s*[- ]?(?:mm|cm|in|inch(?:es)?|millimet(?:er|re)s?|centimet(?:er|re)s?)\\b|^'+lengthQuantity+'\\s*["″]','i');
const adjust=/\b(?:by|add|remove|subtract|take off|let out|take in|shorten|lengthen|reduce|increase|decrease|widen|narrow|extend|raise|lower|trim|shorter|longer|wider|deeper|higher|smaller|larger)\b/i;
export function numericRevision(text:string):string {
  return text.replace(/\banother\s+/gi,(word:string,start:number)=>{
    const tail=normalizeFractions(text.slice(start+word.length)).trimStart();
    const amount=tail.match(distance);
    if(!amount)return word;
    const preceding=text.slice(0,start).split(/[,;!?]|\.(?=\s|$)|\b(?:and|but|while)\b/i).at(-1)!;
    const following=tail.slice(amount[0].length);
    if(/\b(?:to|at|of)\s*$/i.test(preceding))return word;
    if(/\b(?:add|remove)\s*$/i.test(preceding)&&!/^\s*(?:$|[.,;!?]|(?:to|from|on|at|of|around|for)\b)/i.test(following))return word;
    return adjust.test(preceding)||/^\s+(?:shorter|longer|wider|deeper|narrower|higher|lower|smaller|larger|more|less)\b/i.test(following)?'':word;
  });
}
