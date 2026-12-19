// Keep coordinated exclusions together, but end them before a new request.
// "No straps, pockets or lining" omits all three. "No straps, add a lining"
// still requires a lining. Numbers, actions and arbitrary prose do not match.
const negative=/\b(?:no|without|omit(?:ted)?|remov(?:e|ed)|skip(?:ped)?|avoid(?:ed)?|leave out|left out|do not add|don['’]t add)\s+/gi;
const noun=/^(?:(?:the|any|an?)\s+)?(?:(?:extra|additional|inside|outside|internal|external|inner|outer|front|back|side|hand|slanted|patch|zippered|removable|adjustable|silk|fleece|cotton|canvas|metal|plastic|elastic|magnetic|reinforced|padded)\s+){0,3}(?:lining|handles?|straps?|pockets?|zippers?|zips?|padding|insulation|batting|wadding|interfacing|reinforcement|flaps?|plackets?|rivets?|snap(?:s| fasteners?)?|buttons?|buttonholes?|buckles?|hooks?|elastic|cords?|drawstrings?|drawcords?|hardware|dividers?|compartments?|casings?|stays?|boning|magnets?|gussets?|sleeves?|closures?)\b(?!\s+(?:is|must|should|required|needed|with|in|to|for|only|on)\b)/i;
const edgeFinish=/^(?:(?:the|any|an?)\s+)?(?:(?:edge|bias)\s+)?(?:binding|piping|trim|tape|fringe)\b(?!\s+(?:is|must|should|required|needed|with|in|to|for|only|on)\b)/i;
const separator=/^(?:\s*,\s*(?:(?:and|or|nor)\s+)?|\s+(?:and|or|nor)\s+)/i;

export function featureClauses(input:string){
  let from=0,text='',excludeLining=false;
  const omitted=new Set<string>();
  for(const m of input.matchAll(negative)){
    if(m.index<from)continue;
    let i=m.index+m[0].length;
    let end=i;
    for(let n=0;n<16;n++){
      const next=input.slice(i,i+160);
      const part=noun.exec(next)??edgeFinish.exec(next);
      if(!part)break;
      if(/\blining\b/i.test(part[0]))excludeLining=true;
      // Do not interpret a qualified exclusion like "no extra pockets"
      // as a request to delete every existing pocket.
      const broad=part[0].replace(/^(?:(?:the|any|an?)\s+)?/i,'').toLowerCase();
      if(!broad.includes(' '))omitted.add(broad.replace(/s$/,''));
      end=i+part[0].length;
      const sep=separator.exec(input.slice(end,end+32));
      if(!sep)break;
      i=end+sep[0].length;
    }
    if(end===m.index+m[0].length)continue;
    text+=input.slice(from,m.index)+' ';
    from=end;
  }
  text+=input.slice(from);
  return {text,omitted,excludeLining:excludeLining&&!/\b(?:lining|lined)\b/i.test(text)};
}
