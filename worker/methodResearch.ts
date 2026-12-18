import { searchCorpus, type CorpusIndex } from './corpusSearch';

// A public technical reference, never a pattern, measurement or certificate of fit.
export type MethodReference = { title: string; url: string; note: string };
type AssetReader = { fetch(request: Request): Promise<Response> };
type Topic = {
  match: RegExp;
  avoid?: RegExp;
  title: string;
  url: string;
  // Match facts, not an entire page. Only our own summaries and bounded
  // numbers can cross into the planner. No external snippets, links or HTML.
  extract: (page: string) => string | undefined;
  related?: [id: string, design: string, name: string, pieces: string];
};
const sewing = 'https://freesewing.eu/docs/sewing/';
const instructions = (design: string) => 'https://freesewing.eu/docs/designs/' + design + '/instructions/';
const valhalla = (path: string) => 'https://sewing-patterns.trueelena.org/accessories/' + path + '/index.html';
const fact = (a: string, b: string, summary: string) => (page: string) =>
  page.includes(a) && page.includes(b) ? summary : undefined;

// Order prioritizes a particular operation over a generic host. Related
// piece lists come from the existing corpus. They work in a private Worker
// without an assets binding and during a documentation outage.
const topics: Topic[] = [
  {
    match: /\b(?:welts?|bound (?:slot|opening)|zip(?:per)? window|zip(?:pered|per)? pocket|buttonhole pocket)s?\b/,
    title: 'FreeSewing · Double welt pockets',
    url: sewing + 'double-welt-pockets/',
    extract(page) {
      const example = page.match(/welt height \((0\.5)cm in our example\)/);
      if (!example || !page.includes('cut under 45 degrees') || !page.includes('not cut into your stitches'))
        return;
      return (
        'Offset parallel seams by one welt height (' +
        Number(example[1]) * 10 +
        ' mm in this example). Stitch first, then clip toward the corners at 45° without cutting stitches.'
      );
    },
    related: ['PE266', 'jaeger', 'Jaeger jacket', 'front facing, front lining, pocket lining, chest pocket welt'],
  },
  {
    match: /\b(?:wrap (?:pants|trousers)|tie (?:waist|belt)|waist ties?|waist straps?)\b/,
    title: 'FreeSewing · Waralee waist ties',
    url: instructions('waralee'),
    extract: fact(
      'the straps are just long tubes of fabric',
      'add some additional stitching',
      'Wrap ties can be turned fabric tubes enclosed in the waistband at each side. Reinforce the joins and check tie length at both adjustment limits.',
    ),
    related: ['PE433', 'waralee', 'Waralee wrap pants', 'front facing, back facing, front strap, back strap'],
  },
  {
    match: /\b(?:maternity|adjustable (?:waist|band)|elastic(?:ated)?|waistbands?|side tabs?|flat front)\b/,
    avoid:
      /\b(?:(?:no|without|avoid|remove|omit|exclude) +(?:the |any )?|non[- ]?)elastic|\b(?:fabric|woven) (?:side )?tabs?\b/,
    title: 'FreeSewing · Shale waistband',
    url: instructions('shale'),
    extract: fact(
      'apply fusible interfacing to the wrong side of one of the curved front pieces',
      'the half without the elastic is at the front',
      'For a flat front with rear elastic, support the front band and align the band joins at the side seams. Check elastic tension on the wearer. This alone does not provide mechanical adjustment.',
    ),
    related: ['PE412', 'shale', 'Shale shorts', 'waistband front, waistband back, pocket lining'],
  },
  {
    match: /\b(?:draw(?:string|cord)s?|casings?|tie[- ]on pocket|tie channels?|threaded ties?)\b/,
    title: 'FreeSewing · Lucy ties',
    url: instructions('lucy'),
    extract: fact(
      'leaves the side edges of the top binding open',
      'thread a tie through the binding',
      'One channel method leaves both ends of the top binding open for threading. Check the folded clear width against the tie and its threading tool.',
    ),
    related: ['PE270', 'lucy', 'Lucy tie-on pocket', 'pocket'],
  },
  {
    match: /\b(?:pleats?|pleated|split[- ]side|kilt)\b/,
    title: 'FreeSewing · Sunny pleat binding',
    url: instructions('sunny'),
    extract: fact(
      'refold binding around the top of the pleats',
      'do not cut a fabric waistband on the bias',
      'Secure the pleats before binding their top edge. A separate bias binding can follow the folds while the load-carrying fabric waistband stays on grain.',
    ),
    related: ['PE419', 'sunny', 'Sunny split-side skirt', 'panel, binding'],
  },
  {
    match: /\b(?:laptop|tablet|neoprene|device sleeve)\b/,
    title: 'Valhalla · Neoprene sleeve',
    url: valhalla('cases/neoprene_laptop_sleeve'),
    extract: fact(
      'thickest part of the laptop both horizontally and vertically',
      'half the circumference measurements',
      'For the neoprene sleeve, measure around the thickest part in each direction. The base uses half each circumference. Reconsider ease for a different fabric.',
    ),
  },
  {
    match: /\b(?:roll[- ]?top|roll[- ]down)\b/,
    title: 'Valhalla · Roll top backpack',
    url: valhalla('bags/roll_top_backpack'),
    extract: fact(
      'fold down the fabric at the top towards the lining, twice',
      'sew them over the end of the straps',
      'Reserve material for a double turn at the top and reinforcement pieces over the strap ends. Check usable capacity with the top rolled.',
    ),
  },
  {
    match: /\b(?:insulat\w*|padded (?:pouch|bag|case)|packing cube|camera (?:bag|case)|rigid case|pouch(?:es)?)\b/,
    title: 'Valhalla · Lined box pouch',
    url: valhalla('cases/parallelepipedal_zippered_pouch'),
    extract(page) {
      const example = page.match(/padded lining: (2)-(3) mm thick neoprene/);
      if (
        !example ||
        !page.includes('amount of ease added twice') ||
        !page.includes('width of zipper that will be visible')
      )
        return;
      return (
        'Work from the interior size. Add clearance on both faces for lining thickness (' +
        example[1] +
        '–' +
        example[2] +
        ' mm neoprene in this example). Include exposed zipper tape in the wall height.'
      );
    },
    related: ['PE263', 'hortensia', 'Hortensia handbag', 'bottom panel, zipper panel, side panel reinforcement'],
  },
  {
    match:
      /\b(?:backpacks?|rucksacks?|daypacks?|shoulder straps?|webbing|battery (?:bag|holder|pocket)|cable (?:channel|route|exit))\b/,
    title: 'Valhalla · Modular backpack',
    url: valhalla('bags/modular_backpack_base'),
    extract: fact(
      'attach the padding to the back',
      'open a few centimeters of the zipper',
      'Enclose the back padding under the mesh. Install straps and anchors before closing the shell. Leave the zip partly open for turning.',
    ),
  },
  {
    match: /\b(?:handbags?|totes?|purses?|duffels?|saddlebags?|zip(?:per|ped)? (?:panel|bag)s?|bag straps?)\b/,
    title: 'FreeSewing · Hortensia zipper panel',
    url: instructions('hortensia'),
    extract: fact(
      'a zipper panel to each side of the zipper',
      'short edges of the zipper panel so the tabs face inward',
      'For a separate zip panel, join a strip on each side of the zip and baste the end tabs facing inward before attaching it to the bag. Check the handles with the panel in place.',
    ),
    related: [
      'PE263',
      'hortensia',
      'Hortensia handbag',
      'side panel, zipper panel, strap, side panel reinforcement',
    ],
  },
  {
    match: /\b(?:plackets?|cuff guards?|sleeve (?:slit|opening)s?)\b/,
    title: 'FreeSewing · Simon sleeve placket',
    url: instructions('simon'),
    extract: fact(
      'bring your cuff guard through the slit in your sleeve',
      'edge-stitch the cuff guard in place',
      'Allow for both a sleeve slit and a cuff guard. Bring the guard through the slit, turn in both folds to enclose the raw edge, press and edge-stitch.',
    ),
    related: ['PE415', 'simon', 'Simon shirt', 'cuff, sleeve placket overlap, sleeve placket underlap'],
  },
  {
    match: /\b(?:darts?|bodice|princess seams?)\b/,
    title: 'FreeSewing · Dart shaping',
    url: sewing + 'darts/',
    extract: fact(
      'two lines that form a wedge',
      'meet each other in the dart point',
      'A dart takes up a wedge at a shared tip to shape compound curvature. Walk the joined edge with the dart closed before matching it to the adjoining piece.',
    ),
    related: ['PE243', 'bella', 'Bella body block', 'back, front side dart, sleeve'],
  },
  {
    match: /\b(?:octopus\w*|tentacles?|squid|radial arms?)\b/,
    title: 'FreeSewing · Radial plush limbs',
    url: instructions('octoplushy'),
    extract: fact(
      'four leg parts together',
      'other side stays open for stuffing later',
      'One radial assembly joins limbs in two groups and leaves a side seam open for stuffing. Preserve the registration notches and verify access to the narrow tips.',
    ),
    related: ['PE275', 'octoplushy', 'Octoplushy', 'head, arm'],
  },
  {
    match: /\b(?:plush\w*|stuffed|stuffing|limbs?|paws?|flippers?|soft toy|dolls?)\b/,
    title: 'FreeSewing · Polly plush assembly',
    url: instructions('polly'),
    extract: fact(
      'push material down into the limbs first',
      'ladder stitch the back seam closed',
      'Keep an accessible back opening. Fill narrow limbs first, then the main volumes, and close that opening by ladder stitch. Verify the turning path for the actual fabric.',
    ),
    related: ['PE407', 'polly', 'Polly plush', 'arm top, arm bottom, body back, head back, foot'],
  },
  {
    match: /\b(?:knit binding|knits?|neckbands?|ribbing|stretch neckline|t[- ]?shirts?)\b/,
    title: 'FreeSewing · Knit binding',
    url: sewing + 'knit-binding/',
    extract: fact(
      'depends on the amount it needs to be stretched',
      'close one shoulder seam, attach the binding',
      'Binding length depends on tested stretch. One method attaches binding after joining the first shoulder and before closing the second. Avoid a universal shortening ratio.',
    ),
    related: ['PE239', 'aaron', 'Aaron A-shirt', 'front, back, arm binding, neck binding'],
  },
  {
    match:
      /\b(?:ease|fitted|close[- ]fitting|stretch|mobility|flowy|seated|loose|jacket|shirts?|dress|pants|trousers?)\b/,
    title: 'FreeSewing · Wearing and design ease',
    url: sewing + 'ease/',
    extract: fact(
      'called wearing ease',
      'called design ease',
      'Distinguish room needed for movement from extra volume chosen for the silhouette. Only rely on negative ease with verified stretch and recovery.',
    ),
  },
  {
    match: /\b(?:grain(?:line)?s?|selve?dges?|nap|selvages?|on the bias|fabric layout)\b/,
    title: 'FreeSewing · Woven fabric grain',
    url: sewing + 'fabric-grain/',
    extract: fact(
      'warp threads run along the length of a fabric roll',
      'align the grain line of the pattern',
      'Mark the intended grain for each panel. On straight-grain woven pieces, align the grain arrow parallel to the selvage. Check directional motifs separately.',
    ),
  },
  {
    match: /\b(?:hem(?:ming)?|seam allowances?|french seams?)\b/,
    title: 'FreeSewing · Seam allowance',
    url: sewing + 'seam-allowance/',
    extract: fact(
      'always check the pattern for the default sa',
      'extra sa can be required',
      'Check the base allowance and each edge finish separately. A turned hem or enclosed French seam can require more fabric than a plain seam.',
    ),
  },
];

const maxDocumentBytes = 190_000;
const verified = new Map<string, { until: number; note?: string }>();
const indexByBinding = new WeakMap<AssetReader, CorpusIndex>();

async function readLimited(response: Response, limit: number, signal: AbortSignal) {
  if (
    response.status !== 200 ||
    response.redirected ||
    !response.body ||
    Number(response.headers.get('content-length')) > limit
  ) {
    await response.body?.cancel();
    return;
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit || parts.length >= 4096) {
        await reader.cancel();
        return;
      }
      parts.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of parts) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  } finally {
    reader.releaseLock();
  }
}

// Drop markup in one pass through the bounded document. Avoid unbounded
// backtracking on a page containing many unclosed script or style elements.
function articleText(main: string) {
  const html = main.toLowerCase();
  const visible: string[] = [];
  for (let pos = 0; pos < html.length;) {
    const open = html.indexOf('<', pos);
    if (open < 0) {
      visible.push(html.slice(pos));
      break;
    }
    visible.push(html.slice(pos, open));
    const hidden = ['script', 'style'].find((tag) => html.startsWith('<' + tag, open));
    const start = hidden ? html.indexOf('</' + hidden + '>', open) : open;
    if (start < 0) break;
    const close = html.indexOf('>', start);
    if (close < 0) break;
    pos = close + 1;
  }
  return visible.join(' ').replace(/[\u200b\s]+/gu, ' ');
}

async function readMethod(topic: Topic, signal: AbortSignal): Promise<MethodReference | undefined> {
  const { title, url } = topic;
  const cached = verified.get(url);
  if (cached && cached.until > Date.now()) return cached.note ? { title, url, note: cached.note } : undefined;
  let note: string | undefined;
  try {
    // A new request with a constant URL. No forwarded headers, cookies, identity,
    // search terms or measurements. Both publishers serve these URLs directly.
    const response = await fetch(url, {
      method: 'GET',
      headers: { accept: 'text/html' },
      redirect: 'manual',
      signal,
    });
    if (
      (response.url && response.url !== url) ||
      !/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
    ) {
      await response.body?.cancel();
    } else {
      const bytes = await readLimited(response, maxDocumentBytes, signal);
      if (bytes) {
        const html = new TextDecoder().decode(bytes);
        // Only inspect the document article, excluding navigation, attributes,
        // embedded scripts and page metadata. No HTML is stored or rendered.
        const main = url.startsWith('https://freesewing.eu/')
          ? html.split('<article>')[1]?.split('</article>')[0]
          : html.split('role="main">')[1]?.split('<div class="sphinxsidebar"')[0];
        if (main) note = topic.extract(articleText(main));
      }
    }
  } catch {
    /* The network and publishers are optional. */
  }
  if (signal.aborted) return;
  // At most one entry per reviewed URL. Never share in-flight fetches between
  // Worker requests or store a user's query, computed match or response body.
  verified.set(url, { until: Date.now() + (note ? 21_600_000 : 60_000), note });
  return note ? { title, url, note } : undefined;
}

// Pin the exact public index, including its source strings. Never turn an
// arbitrary asset update or user-supplied URL into text for a provider.
const indexSha256 = '63fc898727390b298f4f4ab6dcd982f31f6e8fbbef1f1158913e661b6adef90d';
async function indexFor(assets: AssetReader, signal: AbortSignal) {
  const cached = indexByBinding.get(assets);
  if (cached) return cached;
  const response = await assets.fetch(
    new Request('https://patternengine.app/_pattern-corpus/index.json', { signal }),
  );
  const bytes = await readLimited(response, 2_500_000, signal);
  if (!bytes) return;
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  if (Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('') !== indexSha256) return;
  const index = JSON.parse(new TextDecoder().decode(bytes)) as CorpusIndex;
  indexByBinding.set(assets, index);
  return index;
}

const publisherHosts = new Set([
  'dr-cos.info',
  'www.pellonprojects.com',
  'tianascloset.com',
  'cholyknight.com',
  'freesewing.eu',
  'www.abcdaires.com',
  'sewing-patterns.trueelena.org',
]);
const hostNames =
  /\b(?:jacket|hoodie|blazer|shirt|pants|dress|skirt|bomber|backpack|tote|pouch|tshirt|apron|gloves?|shorts|plush|shark|octopus|coat|tie|leggings|bra|bear)\b/g;
function catalogue(index: CorpusIndex, description: string, minimum: number): MethodReference | undefined {
  const namedHosts = description
    .replace(/\b(?:waist|strap|fabric|side) ties?\b/g, '')
    .replace(/\bt[- ]?shirts?\b/g, 'tshirt')
    .replace(/\btrousers?\b/g, 'pants')
    .replace(/\bruck[- ]?sack\b/g, 'backpack')
    .match(hostNames);
  const hits = searchCorpus(index, { description, measurements: '' }, {}, 8);
  for (const match of hits) {
    if (match.conflicting.length || match.sizeConflict || !match.source || match.relevance < minimum) continue;
    // For example, a maternity dress can outrank every trouser reference
    // for "maternity pants". Do not present it as a trouser comparison.
    if (namedHosts?.length && !namedHosts.some((host) => match.titleTerms.includes(host))) continue;
    if (minimum >= 45 && !namedHosts && match.titleTerms.length < 2) continue;
    if (
      !namedHosts &&
      match.titleTerms.every((term) =>
        [
          'top',
          'bottom',
          'maternity',
          'fabric',
          'women',
          'men',
          'custom',
          'small',
          'large',
          'mini',
          'child',
          'baby',
          'long',
          'short',
        ].includes(term),
      )
    )
      continue;
    const record = index.records.find((r) => r.id === match.id);
    if (!record || !match.source.startsWith('https://') || !publisherHosts.has(new URL(match.source).hostname))
      continue;
    const parts = match.pieces
      .filter((s) => /^[a-z][a-z _-]{1,28}$/i.test(s))
      .slice(0, 5)
      .map((s) => s.replace(/_/g, ' ').toLowerCase());
    if (parts.length < 2) continue;
    const count = match.pieceCount && !match.approximate ? match.pieceCount + ' templates. ' : '';
    return {
      title: match.id + ' · ' + record.designTitle.slice(0, 74),
      url: match.source,
      note: 'Corpus example only. ' + count + 'Indexed pieces include ' + parts.join(', ') + '.',
    };
  }
}

function related(topics: Topic[]): MethodReference | undefined {
  const row = topics.find((t) => t.related)?.related;
  if (!row) return;
  const [id, slug, name, pieces] = row;
  return {
    title: id + ' · ' + name,
    url: 'https://freesewing.eu/designs/' + slug + '/',
    note: 'Corpus example only. Indexed pieces include ' + pieces + '.',
  };
}

/** Read up to two reviewed method pages and one internal pattern example.
 * A missing reference is never evidence that a feature is valid or absent.
 * Use with the Worker's ASSETS binding to search all 1,000 local entries.
 */
export async function researchMethods(
  brief: string,
  signal?: AbortSignal,
  assets?: AssetReader,
): Promise<MethodReference[]> {
  if (signal?.aborted) return [];
  const original = brief
    .slice(0, 1500)
    .trim()
    .toLowerCase()
    .replace(/https?:\/\/\S+|\S+@\S+/g, ' ');
  const description = original.replace(
    /\b(?:no|without|omit|remove|exclude) (?:a |the )?(?:zip(?:per)?|elastic|lining|drawstring|pleats?|darts?|straps?)\b/g,
    ' ',
  );
  if (!description.trim()) return [];
  const chosen = topics.filter((t) => t.match.test(description) && !t.avoid?.test(original)).slice(0, 2);
  const deadline = new AbortController();
  const cancel = () => deadline.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 1500);
  const stop = new Promise<undefined>((resolve) =>
    deadline.signal.addEventListener('abort', () => resolve(undefined), { once: true }),
  );
  const bounded = (op: Promise<MethodReference | undefined>) => Promise.race([op.catch(() => undefined), stop]);
  try {
    const fallback = related(chosen);
    const [entry, ...web] = await Promise.all([
      assets
        ? bounded(
            indexFor(assets, deadline.signal).then(
              (index) => index && catalogue(index, description, fallback ? 45 : 28),
            ),
          )
        : undefined,
      ...chosen.map((topic) => bounded(readMethod(topic, deadline.signal))),
    ]);
    if (signal?.aborted) return [];
    const results = web.filter((r): r is MethodReference => !!r);
    const sample = entry ?? fallback;
    if (sample) {
      const duplicate = results.find((r) => r.url === sample.url);
      if (!duplicate) results.push(sample);
      else if (duplicate.note.length + sample.note.length < 310)
        duplicate.note += ' ' + sample.title.split(' ')[0] + ' · ' + sample.note;
    }
    return results;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

// Only these published technical pages can be associated with a reusable
// solution. Never index what was typed or the names of a user's uploads.
export const reviewedTopics = topics.map(({title,url})=>({title,url}));
