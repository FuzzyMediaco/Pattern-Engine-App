import type { DurableObjectStorage } from '@cloudflare/workers-types';
import { conceptSchema, type Concept } from '../src/atelier/contract';
import { programTool, type ProgramTool } from '../src/engineering/programSchema';
import { reviewedTopics } from './methodResearch';
import { digest } from './reviewTicket';

// This store contains construction strategies. Projects, words, photos, wearer
// measurements, colors and owner identities have no place in the shared index.
export type MethodHint = {
  id: string;
  tags: string[];
  method: string;
  recipe: string;
  successes: number;
  failures: number;
  lessons?:string[];
};
const lessonTypes=['turning access','allowance clearance','seam matching','attachment clearance','visual correction','change of method','fit and ease','size reconciliation'];
export function repairClass(text:string|undefined){
  if(!text)return;
  if(/assembled view/i.test(text))return lessonTypes[4];
  if(/turning|stuffing|gap|opening/i.test(text))return lessonTypes[0];
  if(/allowance|self.intersect/i.test(text))return lessonTypes[1];
  if(/seam|edge|walk/i.test(text))return lessonTypes[2];
  if(/attachment|overlap|clearance/i.test(text))return lessonTypes[3];
  if(/fit|ease/i.test(text))return lessonTypes[6];
  if(/size|depth|width|height/i.test(text))return lessonTypes[7];
  return lessonTypes[5];
}
const approved=new Set([...lessonTypes,...reviewedTopics.map(t=>t.title)]);
const version = 1;
const lifetime = 10 * 60_000;
const maxHints = 3;
const maxRecipe = 1050;
const maxContext = 1450;

// Match the mechanism even if the maker uses another name for the object.
// A parsed term alone never supplies a feature for a conventional draft.
const terms: Record<string, RegExp> = {
  trousers: /\b(?:pants|trouser|trousers|slacks|culottes|palazzo|maternity)\b/i,
  adjustment: /\b(?:adjust\w*|expand\w*|let out|loosen|waistband|grow\w*|travel|pregnan\w*)\b/i,
  tabs: /\b(?:tabs?|pleats?|non[- ]elastic|without elastic|no elastic)\b/i,
  elastic: /\b(?:buttonhole elastic|elasticated|elastic)\b/i,
  bag: /\b(?:bags?|carryall|rucksacks?|backpacks?|daypacks?|satchels?|totes?|pouch(?:es)?|cases?)\b/i,
  pack: /\b(?:rucksacks?|backpacks?|daypacks?)\b/i,
  tote: /\b(?:totes?|diaper bag|nappy bag|shopper)\b/i,
  pouch: /\bpouch(?:es)?\b/i,
  routing: /\b(?:usb|cables?|cord route|charg\w*|wire exits?|power bank|pass[- ]?through)\b/i,
  divider: /\b(?:partition|divider|compartment|section)s?\b/i,
  sleeve: /\b(?:bottles?|cup sleeve|drink holder|insulat\w*|thermal)\b/i,
  dispenser: /\b(?:refill|wipes?|tissues?|dispenser)\b/i,
  coat: /\b(?:bomber|jacket|coat)s?\b/i,
  dress: /\b(?:gowns?|dress(?:es)?|bridal|wedding)\b/i,
  overskirt: /\b(?:overskirt|organza|overlay)\b/i,
  collar: /\b(?:collar|lapel|neckband)s?\b/i,
  pocket: /\b(?:pocket|pockets|welt)\b/i,
  lining: /\b(?:lined|lining|linings)\b/i,
  zipper: /\b(?:zip(?:s|per|pered|pers|ped)?|zip[- ]?up)\b/i,
  drawstring: /\b(?:drawstring|drawcord)s?\b/i,
  cover: /\b(?:slipcovers?|covers?|enclosures?)\b/i,
  padded: /\b(?:padded|stuffed|stuffing|filled|plush|soft toy|cushion|pillow)s?\b/i,
  limbs: /\b(?:arms?|limbs?|flippers?|wings?|appendages?|tentacles?)\b/i,
  body: /\b(?:shell|round body|inflated|soft sculpture|sculptural)\b/i,
  knit: /\b(?:hoodies?|sweaters?|knit|jersey|t[- ]?shirts?)\b/i,
  shirt: /\b(?:shirt|shirts|button[- ]up|button[- ]down)\b/i,
  skirt: /\b(?:skirt|skirts|kilt|kilts)\b/i,
  fabric: /\b(?:banner|mat|placemat|runner|scarf|napkin|panel)s?\b/i,
  contour: /\b(?:silhouette|irregular|contour|outline|traced|scallop\w*|asymmetric|polygon\w*)\b/i,
  gusset: /\b(?:gusset\w*|sidewall|side wall|band around|boxing strip)\b/i,
  circular: /\b(?:circle|disc|disk|oval|ellipse|circular|round|elliptical)\b/i,
  tapered: /\b(?:taper\w*|tubes?|cylind\w*|cones?|conical|frustum)\b/i,
  radial: /\b(?:radial|gores?|gored|dome|sphere|spherical|segmented)\b/i,
  slot: /\b(?:slots?|slits?|access opening|aperture|port)\b/i,
  gathering: /\b(?:gather\w*|ruffle\w*|ruched)\b/i,
  binding: /\b(?:binding|bound edges?|bound seam)\b/i,
  fold: /\b(?:fold\w*|multi[- ]panel|custom panels?|joined panels?|sewn panels?)\b/i,
};
const hosts = new Set(['bag', 'trousers', 'coat', 'dress', 'skirt', 'cover', 'shirt']);
function requested(text: string) {
  const brief = text.slice(0, 1500);
  const include = brief.replace(/\b(?:without|no|remove|omit|exclude)\b[^,.;!?]{0,46}/gi, '');
  const found = Object.keys(terms).filter((key) => terms[key].test(include));
  if (/\b(?:no|without) elastic\b/i.test(brief) && !found.includes('tabs')) found.push('tabs');
  return found;
}
function exclusions(brief: string) {
  const banned = new Set<string>();
  const words = brief.slice(0, 1500);
  if (/\bunlined\b/i.test(words)) banned.add('lining');
  if (/\bnon[- ]elastic\b/i.test(words)) banned.add('elastic');
  for (const x of words.matchAll(/\b(?:without|no|remove|omit|exclude)\b\s+([^,.;!?]{1,46})/gi)) {
    const scope = x[1].split(/\b(?:instead|with|use|but|then|add)\b/i)[0];
    for (const tag of requested(scope)) if (!hosts.has(tag)) banned.add(tag);
  }
  return banned;
}

// Preserve reusable connections, dependencies and mathematical operations,
// never the maker's panel names, declared variable names or absolute numbers.
// A '?' is an explicit parameter hole for replanning, never evaluated.
const edges =
  /^(?:all|top|bottom|left|right|base|crown|seamStart|seamEnd|near|far|large|small|e(?:[1-9]|[1-3]\d|40))$/;
const math = /^(?:width|height|depth|pi|sa|min|max|sqrt|hypot|sin|cos|abs|round|ceil|floor)$/;
function sketch(tool: ProgramTool, tags: Set<string>, dims: Pick<Concept, 'width' | 'height' | 'depth'>) {
  const ids = new Map(tool.panels.map((p, i) => [p.id, 'p' + (i + 1)]));
  const variables = new Map(Object.keys(tool.lets ?? {}).map((k, i) => [k, 'v' + (i + 1)]));
  const edge = (ref: string) => {
    const [id, ...path] = ref.split('.');
    const ends = path
      .pop()!
      .split(':')
      .map((k) => (edges.test(k) ? k : '?'))
      .join(':');
    return [ids.get(id) ?? '?', ...path.map((k) => (/^(?:[1-9]|1[0-6]|next|\*)$/.test(k) ? k : '?')), ends].join(
      '.',
    );
  };
  const alias = (n: number) => {
    if (n === 0) return '0';
    const roles = (['width', 'height', 'depth'] as const).filter((key) => dims[key] === n);
    return roles.length === 1 ? roles[0] : '?';
  };
  const expr = (value: string | number) => {
    if (typeof value !== 'string') return alias(value);
    if (/^\d+(?:\.\d+)?$/.test(value)) return alias(Number(value));
    const tokens = value.match(/walk\([^()]+\)|[A-Za-z][\w]*|(?:\d*\.)?\d+|[^\s]/g) ?? [];
    if (tokens.length > 28) return '?';
    return tokens
      .map((k, i) => {
        if (/^walk\([a-zA-Z]\w*\.[a-zA-Z]\w*\)$/.test(k)) return 'walk(' + edge(k.slice(5, -1)) + ')';
        if (math.test(k) || /^[()+*/,\-]$/.test(k)) return k;
        // Only preserve small dimensionless factors, never a literal offset.
        if (/^[234]$/.test(k) && ['/', '*'].includes(tokens[i - 1])) return k;
        return variables.get(k) ?? '?';
      })
      .join('');
  };
  const fragments = Object.entries(tool.lets ?? {}).map(([k, v]) => variables.get(k) + '=' + expr(v));
  for (const p of tool.panels) {
    if (p.form === 'path' || p.form === 'strip') tags.add('contour');
    if (p.form === 'rect') tags.add('fabric');
    if (p.form === 'band') tags.add('gusset');
    if (p.form === 'tube') tags.add('tapered');
    if (p.form === 'disc' || p.form === 'ellipse') tags.add('circular');
    if (p.form === 'gore') tags.add('radial');
    if (p.material === 'Lining') tags.add('lining');
    const args = p.points ? ['redraw-profile'] : (p.size ?? []).map(expr);
    if (p.profile) args.unshift(ids.get(p.profile) ?? '?');
    fragments.push(
      ids.get(p.id) +
        '=' +
        p.form +
        '(' +
        args.join(',') +
        ')' +
        (p.copies && p.copies > 1 ? ' x' + p.copies : '') +
        (p.mirror ? ' mirror' : '') +
        (p.material ? ' ' + p.material : ''),
    );
  }
  for (const join of tool.joins ?? []) {
    if (join.opening != null) tags.add('slot');
    if (join.zip != null) tags.add('zipper');
    if (join.kind === 'gather') tags.add('gathering');
    fragments.push(
      [
        edge(join.a),
        join.kind ?? 'match',
        edge(join.b),
        join.orientation ?? '',
        join.gap != null ? 'turning-gap' : '',
        join.opening != null ? 'opening' : '',
        join.zip != null ? 'zip' : '',
        join.ratio != null ? 'ratio=' + expr(join.ratio) : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }
  for (const f of tool.finishes ?? []) {
    if (f.how === 'bind') tags.add('binding');
    fragments.push(f.how + ' ' + edge(f.edge));
  }
  if (tool.pocket) {
    tags.add('pocket');
    fragments.push('pocket on ' + (ids.get(tool.pocket.wall) ?? '?'));
  }
  if (tool.fill) {
    tags.add('padded');
    fragments.push('stuff after turning');
  }
  // If every scalar is symbolic, keep the complete algorithm. Construct a
  // fresh object from an explicit field list. No copied labels, named handles,
  // traced coordinates or fixed measurements can enter this projection.
  const reusable = {
    method: 'program',
    lets: tool.lets && Object.fromEntries(Object.entries(tool.lets).map(([k, v]) => [variables.get(k), expr(v)])),
    panels: tool.panels.map((p) => ({
      id: ids.get(p.id),
      form: p.form,
      copies: p.copies,
      mirror: p.mirror,
      material: p.material,
      profile: p.profile && (ids.get(p.profile) ?? '?'),
      size: p.size?.map(expr),
      points: p.points?.map((row) => row.map(expr)),
    })),
    joins: tool.joins?.map((j) => ({
      a: edge(j.a),
      b: edge(j.b),
      kind: j.kind,
      orientation: j.orientation,
      ratio: j.ratio != null ? expr(j.ratio) : undefined,
      gap: j.gap != null ? expr(j.gap) : undefined,
      zip: j.zip != null ? expr(j.zip) : undefined,
      opening: j.opening != null ? expr(j.opening) : undefined,
      at: j.at != null ? expr(j.at) : undefined,
    })),
    finishes: tool.finishes?.map((f) => ({
      edge: edge(f.edge),
      how: f.how,
      allowance: f.allowance != null ? expr(f.allowance) : undefined,
      folds: f.folds,
    })),
    fill: tool.fill,
    pocket: tool.pocket && {
      wall: ids.get(tool.pocket.wall),
      width: expr(tool.pocket.width),
      height: expr(tool.pocket.height),
      top: expr(tool.pocket.top),
      center: tool.pocket.center != null ? expr(tool.pocket.center) : undefined,
      contrast: tool.pocket.contrast,
    },
  };
  // Include metadata and quote escaping when sizing the actual context.
  // A useful compact sketch is preferable to an unreachable large entry.
  const fits = (recipe: string) =>
    recipe.length <= maxRecipe &&
    JSON.stringify({
      id: '0'.repeat(64),
      tags: [...tags],
      method: 'program',
      recipe,
      successes: 999999,
      failures: 999999,
    }).length +
      2 <=
      maxContext;
  const program = programTool.safeParse(reusable);
  if (program.success) {
    const recipe = JSON.stringify(program.data);
    if (fits(recipe) && !recipe.includes('?')) return recipe;
  }
  const header = 'program. Recompute all dimensions and ? values. ';
  const whole = header + fragments.join(' | ');
  if (fits(whole)) return whole;
  // Omit the topology as a whole if it cannot fit the context, rather than
  // returning a truncated seam graph that sounds like a complete instruction.
  const forms = [...new Set(tool.panels.map((p) => p.form))].sort();
  const joins = [...new Set((tool.joins ?? []).map((j) => j.kind ?? 'match'))].sort();
  return (
    'Program strategy only. Combine ' +
    forms.join(', ') +
    ' panels with ' +
    joins.join(', ') +
    ' joins. Rebuild every connection and dimension from the new brief.'
  );
}

function abstractMethod(c: Concept, brief: string) {
  const t = c.tool;
  const tags = new Set<string>();
  let method = '';
  switch (t.method) {
    case 'program':
      // This network may implement a carrier without a named template.
      for (const word of requested(brief))
        if (hosts.has(word) || word === 'fold' || word === 'fabric') tags.add(word);
      // An extended program cannot be reconstructed from a legacy sketch.
      // Return only a controlled vocabulary of techniques. Never serialize an
      // author's variables, numerical dimensions or free-text identifiers.
      if(t.allowanceMm!==undefined||t.methods||t.calls||t.features||t.variables||t.constraints||t.groups||t.states||
        t.panels.some(p=>Object.keys(p).some(k=>!['id','form','size','profile','points','copies','mirror','label','material'].includes(k)))||
        t.joins?.some(j=>j.notches||j.toleranceMm)){
        const kinds=[...new Set(t.features?.map(f=>f.kind))].sort();
        for(const k of kinds)if(k in terms)tags.add(k);
        const forms=[...new Set(t.panels.map(p=>p.form))].sort();
        method='Recompute '+forms.join(', ')+' surfaces. Walk the seam partners, check clearances'+
          (t.allowanceMm!==undefined?', recalculate seam allowance from the new brief':'')+
          (kinds.length?' and derive '+kinds.join(', ')+' after fitting':'')+'.';
      }else method = sketch(t, tags, c);
      break;
    case 'carry':
      tags.add('bag').add(t.style === 'backpack' ? 'pack' : t.style);
      if (t.lining) tags.add('lining');
      if (t.pocket) tags.add('pocket');
      if (t.closure !== 'open') tags.add(t.closure);
      method =
        'carry ' +
        t.style +
        ' with ' +
        t.closure +
        ' top. ' +
        (t.lining ? 'Line separately. ' : '') +
        (t.pocket ? 'Apply patch pockets before closing sides. ' : '') +
        'Reserve opening clearance before placing inserts.';
      break;
    case 'fitted':
      tags.add(t.style === 'bomber' ? 'coat' : 'dress');
      if (t.pockets) tags.add('pocket');
      if (t.lining) tags.add('lining');
      if (t.layer) tags.add('overskirt');
      method =
        'fitted ' +
        t.style +
        (t.style === 'bomber' ? '. Walk cap and armhole. ' : '. Walk side seams and check neckline. ') +
        (t.lining ? 'Turn through the lining. ' : '') +
        (t.pockets ? 'Transfer paired pocket positions. ' : '') +
        (t.layer ? 'Recompute overlay drop independently of foundation.' : '');
      break;
    case 'volume':
      tags.add('body').add('padded');
      if (t.groups.length) tags.add('limbs');
      method =
        'volume with ' +
        t.sides +
        ' gores. Reconcile the bottom rim with ' +
        (t.groups.length
          ? 'attachment banks [' +
            t.groups
              .map((g) => [g.count, g.lift ? 'upright' : 'flat', g.bend ? 'curved' : 'straight'].join(' '))
              .join(', ') +
            ']'
          : 'a closure panel') +
        (t.underside ? ' and contrasting underside.' : '.') +
        ' Check root spacing before taper.';
      break;
    case 'outline':
      tags.add('contour').add(t.build === 'flat' ? 'fabric' : 'padded');
      if (t.build === 'gusset') tags.add('gusset');
      method =
        'outline ' +
        t.build +
        '. Redraw a ' +
        (t.smooth ? 'smooth' : 'segmented') +
        ' perimeter. ' +
        (t.build === 'gusset'
          ? 'Walk the perimeter for the side strip, match stations and leave a turning gap.'
          : t.build === 'flat'
            ? 'Finish the free edge.'
            : 'Match both faces and leave a turning gap.');
      break;
    case 'wrap':
      tags.add(t.filled ? 'padded' : 'cover');
      if (t.pocket) tags.add('pocket');
      if (t.outline === 'ellipse') tags.add('circular');
      method =
        'wrap ' +
        t.outline +
        ' with ' +
        (t.filled ? 'closed base' : 'open underside') +
        (t.pocket ? ' and a side pocket' : '') +
        (t.reinforce ? ' and reinforcement' : '') +
        '. Walk sidewalls around the finished perimeter.';
      break;
    case 'block':
      tags.add(
        {
          teagan: 'knit',
          simon: 'shirt',
          hugo: 'knit',
          sven: 'knit',
          paco: 'trousers',
          sandy: 'skirt',
          tailored: 'trousers','measured-skirt':'skirt',tailoring:'coat',
        }[t.style],
      );
      method = 'block ' + t.style + '. Recompute fit from this wearer and material.';
      break;
    default:
      return null;
  }
  // A removal edits a prior design rather than teaching an independent
  // method. Never reintroduce removed steps as positive recommendations.
  if (c.operations?.some((o) => o.op.startsWith('remove-'))) return null;
  const ops = [...new Set(c.operations?.map((o) => o.op) ?? [])].sort();
  for (const op of ops) {
    if (op === 'divider') tags.add('divider');
    if (op === 'wipes') tags.add('dispenser');
    if (op === 'bottle-bay') tags.add('sleeve');
    if (op.startsWith('cable-')) tags.add('routing');
    if (op === 'zip-window') tags.add('zipper').add('pocket').add('lining');
    if (op.endsWith('-collar')) tags.add('collar');
    if (op.endsWith('-lining')) tags.add('lining');
    if (op === 'button-elastic') tags.add('elastic').add('adjustment');
    if (op === 'side-tabs') tags.add('tabs').add('adjustment');
  }
  if (t.method === 'program' && ops.length) return null;
  if (ops.length) {
    method += ' Operations: ' + ops.join(', ') + '.';
    if (tags.has('routing')) method += ' Check plug clearance before facing both exits. Keep the lead removable.';
    if (tags.has('sleeve'))
      method += ' Keep the bore fixed. Offset insulation and shell radially, then recheck divider clearance.';
    if (tags.has('zipper') && tags.has('coat'))
      method += ' Match both windows to the same stitch box before slitting.';
    if (tags.has('adjustment')) method += ' Match paired fastener pitch and verify dressing clearance at release.';
  }
  if (!tags.size || method.length > maxRecipe) return null;
  return { method: t.method, tags: [...tags].sort(), recipe: method.trim() };
}

// Sorted object members allow the same checked concept to cross JSON and
// schema boundaries. Array order, labels, observations and dimensions matter.
function canonical(value: unknown) {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  });
}

type Store = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>;

// Only authenticated Worker code calls these methods. The user cannot submit
// a replacement recipe, an evaluation score, or the text of a method.
export class SolutionLibrary {
  private get sql() {
    return this.store.sql;
  }
  constructor(private readonly store: Store) {
    const sql = store.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS craft_methods(
      id TEXT PRIMARY KEY, revision INTEGER NOT NULL, method TEXT NOT NULL, recipe TEXT NOT NULL,
      tags TEXT NOT NULL, successes INTEGER NOT NULL, failures INTEGER NOT NULL, touched INTEGER NOT NULL
    )`);
    sql.exec('CREATE INDEX IF NOT EXISTS craft_recency ON craft_methods(touched,id)');
    sql.exec(`CREATE TABLE IF NOT EXISTS craft_terms(
      tag TEXT NOT NULL, ref TEXT NOT NULL REFERENCES craft_methods(id) ON DELETE CASCADE,
      PRIMARY KEY(tag,ref)
    )`);
    sql.exec('CREATE INDEX IF NOT EXISTS craft_parent ON craft_terms(ref)');
    sql.exec(`CREATE TABLE IF NOT EXISTS craft_pending(
      id TEXT PRIMARY KEY, check_hash TEXT NOT NULL, ref TEXT NOT NULL, vote TEXT NOT NULL,
      method TEXT NOT NULL, recipe TEXT NOT NULL, tags TEXT NOT NULL, expires INTEGER NOT NULL
    )`);
    sql.exec('CREATE TABLE IF NOT EXISTS craft_pending_notes(ticket TEXT PRIMARY KEY REFERENCES craft_pending(id) ON DELETE CASCADE, notes TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS craft_lessons(ref TEXT NOT NULL REFERENCES craft_methods(id) ON DELETE CASCADE, topic TEXT NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY(ref,topic))');
    sql.exec('CREATE INDEX IF NOT EXISTS craft_expiry ON craft_pending(expires)');
    sql.exec('CREATE TABLE IF NOT EXISTS craft_votes(id TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    sql.exec('CREATE INDEX IF NOT EXISTS craft_lifetime ON craft_votes(expires)');
  }

  async issue(owner: string, brief: string, concept: Concept, links:string[]=[], repair?:string): Promise<string | null> {
    if (!owner || typeof brief !== 'string') return null;
    const parsed = conceptSchema.safeParse(concept);
    if (!parsed.success) return null;
    const projection = abstractMethod(parsed.data, brief);
    if (!projection) return null;
    const ticket = crypto.randomUUID();
    const ref = await digest(canonical([version, projection]));
    const now = Date.now(),
      day = Math.floor(now / 86400000);
    // Both hashes are ephemeral and secret to the Worker. A maker can only
    // reinforce the same anonymous method once per UTC day. Renaming or
    // resizing an input does not grant it extra votes.
    const body = canonical(parsed.data);
    const [check, vote] = await Promise.all([
      digest(canonical([version, ticket, owner, body])),
      digest(canonical([version, 'vote', day, owner, ref])),
    ]);
    return this.store.transactionSync(() => {
      this.purge(now);
      if (this.sql.exec('SELECT id FROM craft_votes WHERE id=?', vote).toArray().length) return null;
      if (Number(this.sql.exec('SELECT count(*) AS n FROM craft_pending').one().n) >= 128) return null;
      this.sql.exec(
        'INSERT INTO craft_pending VALUES (?,?,?,?,?,?,?,?)',
        ticket,
        check,
        ref,
        vote,
        projection.method,
        projection.recipe,
        JSON.stringify(projection.tags),
        now + lifetime,
      );
      const notes=reviewedTopics.filter(t=>links.includes(t.url)).slice(0,2).map(t=>t.title);
      if(repair&&lessonTypes.includes(repair))notes.push(repair);
      if(notes.length)this.sql.exec('INSERT INTO craft_pending_notes VALUES (?,?)',ticket,JSON.stringify(notes));
      return ticket;
    });
  }

  private purge(now: number) {
    this.sql.exec('DELETE FROM craft_pending WHERE expires<=?', now);
    this.sql.exec('DELETE FROM craft_votes WHERE expires<=?', now);
  }

  async confirm(owner: string, ticket: string, current: Concept, consistent: boolean): Promise<boolean> {
    if (!owner || typeof ticket !== 'string' || ticket.length !== 36 || typeof consistent !== 'boolean')
      return false;
    const parsed = conceptSchema.safeParse(current);
    if (!parsed.success) return false;
    const check = await digest(canonical([version, ticket, owner, canonical(parsed.data)]));
    return this.store.transactionSync(() => {
      const now = Date.now();
      this.purge(now);
      const context=this.sql.exec('SELECT notes FROM craft_pending_notes WHERE ticket=?',ticket).toArray()[0];
      const pending = this.sql
        .exec(
          `DELETE FROM craft_pending WHERE id=? AND check_hash=? AND expires>?
        RETURNING ref,vote,method,recipe,tags`,
          ticket,
          check,
          now,
        )
        .toArray()[0];
      if (!pending) return false;
      const vote = this.sql
        .exec('INSERT OR IGNORE INTO craft_votes VALUES (?,?) RETURNING id', pending.vote, now + 86400000)
        .toArray();
      if (!vote.length) return false;
      if (!consistent) {
        // Never create a method from a failed review. A previous strategy
        // with as many failures as successes is automatically quarantined.
        this.sql.exec('UPDATE craft_methods SET failures=failures+1 WHERE id=?', pending.ref);
        return true;
      }
      const row = this.sql
        .exec(
          `INSERT INTO craft_methods VALUES (?,?,?,?,?,1,0,?)
        ON CONFLICT(id) DO UPDATE SET successes=successes+1,touched=excluded.touched
        RETURNING successes`,
          pending.ref,
          version,
          pending.method,
          pending.recipe,
          pending.tags,
          now,
        )
        .one();
      if(context){
        for(const note of JSON.parse(String(context.notes))){
          if(approved.has(note))this.sql.exec('INSERT INTO craft_lessons VALUES (?,?,1) ON CONFLICT(ref,topic) DO UPDATE SET hits=hits+1',pending.ref,note);
        }
      }
      if (row.successes === 1) {
        for (const tag of JSON.parse(String(pending.tags)))
          this.sql.exec('INSERT INTO craft_terms VALUES (?,?)', tag, pending.ref);
        // Expire tickets and votes, never solved methods. find() keeps the
        // shortlist bounded independently of the number of stored methods.
      }
      return true;
    });
  }

  find(brief: string, method?: string): MethodHint[] {
    if (typeof brief !== 'string') return [];
    const terms = requested(brief).slice(0, 14);
    const denied = exclusions(brief);
    this.purge(Date.now());
    if (!terms.length) return [];
    const rows = this.sql
      .exec(
        `SELECT m.id,m.method,m.tags,m.recipe,m.successes,m.failures,
        COUNT(*) AS matches FROM craft_terms t JOIN craft_methods m ON m.id=t.ref
        WHERE t.tag IN (${terms.map(() => '?').join(',')}) AND m.revision=?
        AND m.successes>m.failures AND (? IS NULL OR m.method=?)
        GROUP BY m.id ORDER BY matches DESC, m.successes - m.failures DESC,m.touched DESC,m.id LIMIT 40`,
        ...terms,
        version,
        method ?? null,
        method ?? null,
      )
      .toArray();
    const wanted = new Set(terms);
    const candidates = rows.flatMap((row) => {
      const tags = JSON.parse(String(row.tags)) as string[];
      if (tags.some((t) => denied.has(t))) return [];
      if (
        terms.some((tag) => hosts.has(tag)) &&
        !tags.some((t) => hosts.has(t) && wanted.has(t)) &&
        !(wanted.has('knit') && wanted.has('shirt') && tags.includes('knit'))
      )
        return [];
      const blockedPairs = [
        ['tabs', 'elastic'],
        ['pouch', 'pack'],
        ['pack', 'tote'],
        ['tote', 'pouch'],
        ['zipper', 'drawstring'],
      ];
      if (
        blockedPairs.some(
          ([a, b]) =>
            (wanted.has(a) && !wanted.has(b) && tags.includes(b)) ||
            (wanted.has(b) && !wanted.has(a) && tags.includes(a)),
        )
      )
        return [];
      const hint: MethodHint = {
        id: String(row.id),
        tags,
        method: String(row.method),
        recipe: String(row.recipe),
        successes: Number(row.successes),
        failures: Number(row.failures),
      };
      const overlap = Number(row.matches);
      const specificity = (2 * overlap) / (wanted.size + tags.length);
      const quality = (hint.successes + 1) / (hint.successes + hint.failures + 2);
      // Evidence, relevance and context cost are separate. Even a frequently
      // reused method is advisory and must pass all checks on the new shape.
      const score = overlap + specificity + quality * 0.45 - (hint.recipe.length / maxRecipe) * 0.1;
      return [{ hint, score }];
    });
    let left = maxContext;
    const result: MethodHint[] = [];
    for (const { hint } of candidates.sort((a, b) => b.score - a.score)) {
      const lessons=this.sql.exec('SELECT topic FROM craft_lessons WHERE ref=? ORDER BY hits DESC,topic LIMIT 3',hint.id)
        .toArray().map(row=>String(row.topic)).filter(t=>approved.has(t));
      if(lessons.length&&JSON.stringify({...hint,lessons}).length+2<=left)hint.lessons=lessons;
      const length = JSON.stringify(hint).length + 2;
      if (length > left) continue;
      left -= length;
      result.push(hint);
      if (result.length === maxHints) break;
    }
    return result;
  }
}
