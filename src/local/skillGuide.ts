export const skillLevels = [
  'First stitches · Each sewing term is explained as you go.',
  'New maker · Follow short directions with help matching edges.',
  'Learning basics · Practise handling pieces and keeping seams even.',
  'Confident beginner · Key terms and checkpoints stay beside each step.',
  'Building fluency · Work through the sequence with brief technique notes.',
  'Independent maker · Read standard sewing directions with a final check.',
  'Experienced maker · Follow a concise sequence with fewer reminders.',
  'Advanced maker · Use familiar patternmaking terms and construction notes.',
  'Technical maker · Read compact workroom directions and abbreviations.',
  'Workroom shorthand · Use brief instructions and familiar abbreviations.',
] as const;

const terms: [RegExp, string][] = [
  [/\bright sides together\b/i, 'place the two outer faces against each other'],
  [/\bwrong sides together\b/i, 'place the two inside faces against each other'],
  [/\bseam allowances?\b/i, 'fabric left between the stitching and the cut edge'],
  [/\bgrain(?:line| line)?s?\b/i, 'the direction of the lengthwise threads'],
  [/\b(?:selvage|selvedge)s?\b/i, 'the finished side edge of a roll of cloth'],
  [/\bnotches?\b/i, 'small marks showing which edges line up'],
  [/\bdarts?\b/i, 'tapered folds stitched to shape the fabric'],
  [/\b(?:topstitch|edge[- ]?stitch)(?:ing)?\b/i, 'stitch visibly near the finished edge'],
  [/\bunderstitch(?:ing)?\b/i, 'stitch the inner layer to the seam allowances to keep it inside'],
  [/\b(?:baste|basting)\b/i, 'use long temporary stitches'],
  [/\bbackstitch(?:ing)?\b/i, 'take a few stitches backward to secure the seam'],
  [/\bpress(?:ing)?\b/i, 'lift and lower the iron without sliding it'],
  [/\braw edges?\b/i, 'a cut edge that can fray'],
  [/\bturning (?:gap|opening)\b/i, 'a gap left open to turn the piece right side out'],
  [/\bgussets?\b/i, 'a strip or panel that adds depth'],
  [/\bcasings?\b/i, 'a fabric tunnel for elastic or a cord'],
  [/\b(?:pile|nap)\b/i, 'the direction the fuzzy surface lies'],
  [/\bbias\b/i, 'diagonal to the lengthwise threads'],
  [/\blining\b/i, 'the fabric layer that finishes the inside'],
  [/\binterfac(?:ing|e|ed)\b/i, 'a supporting layer that adds firmness'],
  [/\bfacings?\b/i, 'an inside piece that finishes a shaped edge'],
  [/\bhems?\b/i, 'fabric turned and sewn to finish an edge'],
  [/\bplackets?\b/i, 'finished openings for buttons or other fasteners'],
  [/\bgores?\b/i, 'shaped panels that join into a wider or rounded form'],
  [/\bappliqu[eé]s?\b/i, 'a fabric shape sewn onto another piece'],
  [
    /\bladder[- ]stitch(?:ing)?\b/i,
    'close the opening by alternating tiny hand stitches between the folded edges',
  ],
  [
    /\b(?:wearing ease|seam ease|design ease)\b/i,
    'extra room built into the pattern for movement, shaping or style',
  ],
  [/\bdouble[- ]fold\b/i, 'turn the edge under twice'],
  [/\bstaystitch(?:ing)?\b/i, 'stitch inside the seam line to stop the edge stretching'],
  [/\byoke\b/i, 'a shaped upper panel'],
  [/\bwelt\b/i, 'a narrow folded strip finishing a pocket opening'],
  [/\bgather(?:s|ing)?\b/i, 'draw up long stitches to fit the longer edge to the shorter one'],
  [/\bribbing\b/i, 'a stretchy band used at an opening'],
  [
    /\bunderlin(?:e|ing)\b/i,
    'attach another fabric layer to the back of a piece and sew the two as one',
  ],
  [/\bseam lines?\b/i, 'the line where the pieces are stitched together'],
  [/\bturn right side out\b/i, 'pull the finished face of the fabric to the outside'],
  [/\bselvedges?\b/i, 'the finished lengthwise edge of a roll of cloth'],
  [/\breinforce\b/i, 'add stitching to strengthen this area'],
  [/\bzigzag\b/i, 'a stitch that moves from side to side'],
  [/\boverlock(?:ing)?\b/i, 'bind the cut edge with looped stitches'],
  [/\bboning\b/i, 'a narrow stiff strip that supports a shaped section'],
  [/\bstay tape\b/i, 'a narrow strip that keeps the seam from stretching'],
  [/\bseam ripper\b/i, 'a small tool for unpicking stitches'],
  [/\bhemmed\b/i, 'with the edge turned under and sewn'],
  [/\bbox(?:ed)? corners?\b/i, 'a sewn corner that gives a bag a flat base'],
  [
    /\bclips? the curves?\b/i,
    'make short cuts into the curved seam allowance, stopping before the stitching',
  ],
  [/\bcut on the fold\b/i, 'line up the marked edge with a fabric fold to open out one piece'],
];

// These terms are specific to a construction and can be unfamiliar even to an
// experienced home sewist trying tailoring, shirting or soft toys for the first time.
const specialistTerms: typeof terms = [
  [
    /\bpad[- ]stitch(?:es|ed|ing)?\b/i,
    'use rows of small hand stitches to hold the layers in a curved shape',
  ],
  [/\btailor['’]s ham\b/i, 'a firm curved pressing cushion'],
  [/\bhair canvas\b/i, 'a woven support layer that helps a tailored garment hold its shape'],
  [/\bbalance marks?\b/i, 'paired marks used to align two pieces before sewing'],
  [/\bcollar stand\b/i, 'the narrow band that connects the collar to the neckline'],
  [/\bundercollar\b/i, 'the layer underneath the finished collar'],
  [/\broll lines?\b/i, 'the line where a lapel or collar bends into its finished position'],
  [/\blapels?\b/i, 'the turned-back parts at the front of a jacket'],
  [/\bgorges?\b/i, 'the seam where the collar meets the lapel'],
  [/\bsleeve pitch\b/i, 'the sleeve position that lets the arm hang naturally'],
  [/\bsleeve heads?\b/i, 'a soft support sewn inside the top of a sleeve'],
  [/\bsleeve caps?\b/i, 'the curved top edges of sleeves that fit into the armholes'],
  [/\barmscye\b/i, 'the armhole where the sleeve is attached'],
  [/\bvents?\b/i, 'overlapping openings that allow movement'],
  [
    /\bslip[- ]?stitch(?:ed|ing)?\b/i,
    'join folded edges with small nearly invisible hand stitches',
  ],
  [/\bfell(?:ing)?\b/i, 'secure the folded edge by hand with small stitches'],
  [/\bbar[- ]?tack(?:s|ed|ing)?\b/i, 'make closely spaced short stitches to strengthen the join'],
  [/\bbutton stance\b/i, 'the height at which the jacket closes'],
  [/\bpocket bags?\b/i, 'the inside fabric that holds the contents of a pocket'],
  [/\bfourchettes?\b/i, 'narrow strips sewn between glove fingers'],
  [/\bselvedge to selvedge\b/i, 'across the fabric from one finished side edge to the other'],
  [/\bblind[- ]?hem\b/i, 'finish a folded edge with stitches that barely show on the outside'],
  [/\bprincess seams?\b/i, 'long curved seams that shape a garment over the bust and waist'],
  [/\bkeyhole\b/i, 'a small opening with a fastening at its top'],
  [/\bshank\b/i, 'a stem that holds a button away from the fabric'],
  [/\bmiter(?:ed)?|\bmitre(?:d)?\b/i, 'fold the corners diagonally so the edges meet neatly'],
  [/\bnap direction\b/i, 'the direction the fuzzy surface lies when stroked'],
  [/\bweighted pellets?\b/i, 'small beads used to add weight to a stuffed item'],
];

const checkpoints: [RegExp, string][] = [
  [/mark the two cord exits/i, 'Check the marks on the outside. Keep the fabric between them intact.'],
  [/stitch the drawcord channel/i, 'Pin both edges of flexible tape. Ease the longer edge around a flare and test on a scrap first.'],
  [/thread and test the lock/i, 'Pull each end separately. Release the lock and check the opening returns to full size.'],
  [
    /cut|mark|prepare|layout/i,
    'Check the piece name, quantity and grain direction before cutting.',
  ],
  [/zip|opening|turn|closure/i, 'Check that the opening still works before closing the seam.'],
  [/gather|elastic|waist|cuff/i, 'Spread the fullness evenly between matching marks.'],
  [/stuff|fill/i, 'Add small amounts at a time and check the shape from both sides.'],
  [/strap|handle|pocket/i, 'Check placement on the outside before fastening the ends.'],
  [/hem|finish|press/i, 'Inspect both sides for puckers or caught layers.'],
  [/./, 'Match the marked ends before stitching the line.'],
];

function explainTerms(instruction: string, vocabulary: typeof terms): string {
  const used = new Set<RegExp>();
  // Match the original wording once so terms in an explanation never trigger another explanation.
  const matcher = new RegExp(
    vocabulary.map(([expression]) => '(?:' + expression.source + ')').join('|'),
    'gi',
  );
  return instruction.replace(matcher, (word) => {
    const entry = vocabulary.find(([expression]) => expression.test(word));
    if (!entry || used.has(entry[0])) return word;
    used.add(entry[0]);
    return word + ' (' + entry[1] + ')';
  });
}

export function instructionAtLevel(canonical: string, title: string, level: number): string {
  const rank = Math.max(1, Math.min(10, Math.round(level) || 4));
  const check =
    checkpoints.find(([expression]) => expression.test(title))?.[1] ??
    'Check the pieces before moving on.';

  if (rank <= 5) {
    const vocabularySize = [terms.length, terms.length - 6, 30, 19, 9][rank - 1];
    const vocabulary = [...specialistTerms, ...terms.slice(0, vocabularySize)];
    const expanded = explainTerms(canonical, vocabulary);
    if (rank === 1)
      return expanded + '\n\nBefore moving on, ' + check[0].toLowerCase() + check.slice(1);
    if (rank <= 4) return expanded + '\n\n' + check;
    return expanded;
  }
  if (rank === 6) {
    // Keep an independent maker's checkpoints at preparation and final inspection.
    return /^(?:check|test|cut|lay out|prepare)\b/i.test(title)
      ? canonical + '\n\n' + check
      : canonical;
  }
  if (rank === 7) return canonical;

  const concise = canonical
    .replace(/\bmake sure (?:that )?/gi, 'check ')
    .replace(/\bin order to\b/gi, 'to')
    .replace(/\bthe (?:corresponding|matching)\b/gi, 'matching');
  if (rank === 8) {
    // One operation per line, using full terms for orientation and allowances.
    return concise
      .replace(/\b(topstitch) along\b/gi, '$1')
      .replace(/\bMatch both\b/g, 'Align both')
      .replace(/\. (?=[A-Z])/g, '.\n');
  }
  if (rank === 9) {
    // Keep the orientation verb and shorten the face names. The final level
    // uses the fully contracted RST/WST and the shorter production phrasing.
    return concise
      .replace(/\bright sides together\b/gi, 'RS together')
      .replace(/\bwrong sides together\b/gi, 'WS together')
      .replace(/\bseam allowances?\b/gi, 'SA')
      .replace(/\bcentre back\b/gi, 'CB')
      .replace(/\bcentre front\b/gi, 'CF')
      .replace(/\. (?=[A-Z])/g, '.\n');
  }

  const workshop = concise
    .replace(/\bright sides together\b/gi, 'RST')
    .replace(/\bwrong sides together\b/gi, 'WST')
    .replace(/\bseam allowances?\b/gi, 'SA');
  return workshop
    .replace(/\b(?:then |carefully |gently )(?=sew|press|turn|trim|fold|place|stitch)/gi, '')
    .replace(/\bmillimet(?:er|re)s?\b/gi, 'mm')
    .replace(/\b(?:place|position) the\b/gi, 'Position');
}
