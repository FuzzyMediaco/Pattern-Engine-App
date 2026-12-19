// JSON.parse silently accepts duplicate keys and keeps only the last one.
// Reject ambiguous extension objects, including escaped spellings of the same
// key. The scanner sees only complete JSON tokens after syntax validation.
export function boundedJson(text:string):unknown {
  if(text.length>6500)throw new SyntaxError('Oversized JSON value.');
  let value:unknown;
  try{value=JSON.parse(text);}catch{throw new SyntaxError('Invalid JSON value.');}
  const objects:Set<string>[]=[];
  for(const match of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\]]/g)) {
    const token=match[0];
    if(token==='{'||token==='[') {
      if(objects.length>=24)throw new SyntaxError('Too many nested levels.');
      objects.push(new Set());
    } else if(token==='}'||token===']')objects.pop();
    else if(/^\s*:/.test(text.slice(match.index!+token.length))) {
      const key=JSON.parse(token) as string;
      const keys=objects[objects.length-1];
      if(keys.has(key))throw new SyntaxError('Repeated JSON field.');
      keys.add(key);
    }
  }
  return value;
}
