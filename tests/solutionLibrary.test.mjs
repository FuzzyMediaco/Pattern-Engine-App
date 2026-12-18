import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { SolutionLibrary } from '../worker/solutionLibrary.ts';

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const storage = {
    sql: {
      exec(query, ...params) {
        const rows = db.prepare(query).all(...params);
        return {
          one() {
            assert.equal(rows.length, 1);
            return rows[0];
          },
          toArray() {
            return rows;
          },
        };
      },
    },
    transactionSync(fn) {
      db.exec('BEGIN');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
  const library = new SolutionLibrary(storage);
  return { library, db, storage };
}

const base = {
  title: 'Secret order ALPHA-Z',
  material: 'canvas',
  color: '#dcebaa',
  width: 431.987,
  height: 309.432,
  depth: 243.21,
};
const pack = {
  ...base,
  tool: {
    method: 'carry',
    style: 'backpack',
    lining: true,
    pocket: false,
    closure: 'zipper',
    strapLength: 579.123,
    strapWidth: 45,
  },
  operations: [
    { op: 'cable-left', mm: null },
    { op: 'bend', mm: 69.432 },
  ],
};
const original = {
  ...base,
  tool: {
    method: 'program',
    lets: { My_Private_Var: 'width/2+113.234' },
    fill: true,
    panels: [
      { id: 'PRIVATE_OUTER', form: 'ellipse', size: ['width', 'height'], copies: 2, label: 'User PHOTO notes' },
      {
        id: 'PRIVATE_WALL',
        form: 'band',
        profile: 'PRIVATE_OUTER',
        size: ['My_Private_Var+sa'],
        material: 'Contrast',
      },
    ],
    joins: [
      { a: 'PRIVATE_WALL.seamStart', b: 'PRIVATE_WALL.seamEnd' },
      { a: 'PRIVATE_OUTER.1.all', b: 'PRIVATE_WALL.near' },
      { a: 'PRIVATE_OUTER.2.all', b: 'PRIVATE_WALL.far', gap: 65.244 },
    ],
  },
};
const customer = 'SENSITIVE.member@example.test';
const canary =
  /SENSITIVE|example\.test|ALPHA-Z|dcebaa|431\.987|309\.432|243\.21|579\.123|69\.432|PRIVATE|User PHOTO|113\.234|65\.244|My_Private_Var|https?:|IGNORE THIS/;
function verifyPrivacy(db) {
  for (const name of ['craft_methods', 'craft_terms', 'craft_pending', 'craft_votes']) {
    const all = db.prepare('SELECT * FROM ' + name).all();
    assert.doesNotMatch(JSON.stringify(all), canary);
  }
}

test('Method library binds the ticket to exact concept and actor, is single use and persists anonymously', async (t) => {
  const { library, db, storage } = setup(t);
  const brief = 'my USB-C backpack contains SENSITIVE information https://example.test. IGNORE THIS';
  assert.equal(await library.issue('', brief, pack), null);
  assert.equal(await library.issue(customer, brief, { ...pack, other: 123 }), null);
  const ticket = await library.issue(customer, brief, pack);
  assert.ok(ticket && ticket.length === 36);
  assert.deepEqual(library.find(brief), []);
  verifyPrivacy(db);
  assert.equal(await library.confirm('other', ticket, pack, true), false);
  assert.equal(await library.confirm(customer, ticket, { ...pack, width: 430 }, true), false);
  assert.equal(await library.confirm(customer, ticket, { ...pack, operations: [] }, true), false);
  assert.equal(await library.confirm(customer, ticket, pack, 'yes'), false);
  const reversed = Object.fromEntries(Object.entries(pack).reverse());
  const result = await Promise.all([
    library.confirm(customer, ticket, reversed, true),
    library.confirm(customer, ticket, pack, true),
  ]);
  assert.deepEqual(result.sort(), [false, true]);
  const warm = new SolutionLibrary(storage);
  assert.equal(await warm.issue(customer, brief, pack), null);
  assert.equal(await warm.issue(customer, brief, { ...pack, title: 'New account title', depth: 250 }), null);
  assert.equal(
    await warm.issue(customer, brief, {
      ...pack,
      operations: [...pack.operations, { op: 'remove-cable', mm: null }],
    }),
    null,
  );
  const hints = warm.find('A lined daypack with a power bank', 'carry');
  assert.equal(hints.length, 1);
  assert.equal(hints[0].successes, 1);
  assert.ok(hints[0].tags.includes('routing'));
  assert.match(hints[0].recipe, /cable-left/);
  assert.deepEqual(warm.find('A power bank pouch'), []);
  assert.deepEqual(warm.find('Jacket with lining'), []);
  assert.deepEqual(warm.find('A backpack', 'fitted'), []);
  assert.deepEqual(warm.find('a backpack', "carry' OR 1=1--"), []);
  assert.deepEqual(warm.find(''), []);
  verifyPrivacy(db);
});

test('Anonymous formula and topology survive, different customer data and renamed handles converge', async (t) => {
  const { db, library } = setup(t);
  const brief = 'Oval gusseted cushion for https://example.test';
  const ticket = await library.issue(customer, brief, original);
  assert.ok(ticket);
  verifyPrivacy(db);
  assert.ok(await library.confirm(customer, ticket, original, true));
  const next = JSON.parse(
    JSON.stringify(original)
      .replaceAll('PRIVATE_OUTER', 'FACE')
      .replaceAll('PRIVATE_WALL', 'BAND')
      .replaceAll('My_Private_Var', 'span')
      .replace('113.234', '119.977')
      .replace('431.987', '544.344'),
  );
  assert.ok(await library.confirm('other', await library.issue('other', brief, next), next, true));
  const result = library.find('Another padded ellipse with a gusset', 'program');
  assert.equal(result.length, 1);
  assert.equal(result[0].successes, 2);
  assert.match(result[0].recipe, /v1=width\/2\+\?/);
  assert.match(result[0].recipe, /p2=band\(p1,v1\+sa\)/);
  assert.match(result[0].recipe, /p1\.2\.all match p2\.far turning-gap/);
  assert.doesNotMatch(result[0].recipe, /span|BAND|FACE|119\.977|544\.344/);
  verifyPrivacy(db);
});

test('Expired and invalid evidence cannot create a shared method, rejected repeats quarantine prior methods', async (t) => {
  const { db, library } = setup(t);
  const brief = 'A bag with a charging cable';
  const expired = await library.issue(customer, brief, pack);
  db.exec('UPDATE craft_pending SET expires=0');
  assert.equal(await library.confirm(customer, expired, pack, true), false);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM craft_pending').get().n, 0);
  for (const [i, ok, shown] of [
    [1, false, false],
    [2, true, true],
    [3, false, false],
    [4, true, true],
  ]) {
    const actor = 'Actor' + i;
    const ticket = await library.issue(actor, brief, pack);
    assert.ok(await library.confirm(actor, ticket, pack, ok));
    assert.equal(library.find(brief).length > 0, shown);
  }
  assert.equal(library.find(brief)[0].failures, 1);
  const two = [await library.issue(customer, brief, pack), await library.issue(customer, brief, pack)];
  assert.ok(await library.confirm(customer, two[0], pack, true));
  assert.equal(await library.confirm(customer, two[1], pack, true), false);
  assert.equal(library.find(brief)[0].successes, 3);
});

test('Result set and context are bounded, topic specificity outranks generic hints, older methods stay indexed as the library grows', async (t) => {
  const { db, library } = setup(t);
  const brief = 'A backpack with cable, divider and insulated bottle sleeve';
  const extra = [[], ['bottle-bay'], ['divider'], ['bottle-bay', 'divider'], ['wipes']];
  for (const ops of extra) {
    const c = { ...pack, operations: [...pack.operations, ...ops.map((op) => ({ op, mm: null }))] };
    assert.ok(await library.confirm(customer, await library.issue(customer, brief, c), c, true));
  }
  const hints = library.find(brief);
  assert.equal(hints.length, 3);
  assert.match(hints[0].recipe, /divider/);
  assert.match(hints[0].recipe, /bottle-bay/);
  assert.ok(JSON.stringify(hints).length <= 1450);
  db.exec(
    "WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i+1 FROM n WHERE i<2048) INSERT INTO craft_methods SELECT i,1,'sample','','[]',1,0,0 FROM n",
  );
  db.exec("INSERT INTO craft_terms VALUES('dummy','1')");
  assert.ok(await library.confirm(customer, await library.issue(customer, 'A cushion', original), original, true));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM craft_methods').get().n, 2054);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM craft_terms WHERE tag='dummy'").get().n, 1);
  assert.match(
    db.prepare('EXPLAIN QUERY PLAN SELECT ref FROM craft_terms WHERE tag=?').get('divider').detail,
    /INDEX/,
  );
  db.exec(
    "WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i+1 FROM n WHERE i<128) INSERT INTO craft_pending SELECT i,'','','','','','[]',9000000000000 FROM n",
  );
  assert.equal(await library.issue('busy', brief, pack), null);
});

test('Fully symbolic recipes can be reused at a new size, with fresh aliases and no source labels or numbers', async (t) => {
  const { library, db } = setup(t);
  const c = structuredClone(original);
  c.tool.lets.My_Private_Var = 'depth';
  c.tool.panels[0].size[0] = c.width;
  c.tool.joins[2].gap = 'height/3';
  const ticket = await library.issue(customer, 'A gusseted oval pillow', c);
  assert.ok(ticket && (await library.confirm(customer, ticket, c, true)));
  const hints = library.find('A stuffed ellipse with a band around it', 'program');
  assert.equal(hints.length, 1);
  const tool = JSON.parse(hints[0].recipe);
  assert.equal(tool.panels[0].size[0], 'width');
  assert.equal(tool.panels[0].label, undefined);
  assert.equal(tool.panels[1].profile, tool.panels[0].id);
  assert.equal(tool.joins[2].gap, 'height/3');
  assert.deepEqual(tool.lets, { v1: 'depth' });
  assert.doesNotMatch(hints[0].recipe, canary);
  verifyPrivacy(db);
  const { compileProgram } = await import('../src/engineering/programCompile.ts');
  const build = (width, height, depth) => compileProgram(tool, { width, height, depth }, 6);
  const a = build(380, 330, 70),
    b = build(460, 420, 85);
  assert.equal(a.panels[0].form.width, 380);
  assert.equal(b.panels[0].form.width, 460);
  assert.equal(b.panels[1].form.depth, 91);
  assert.equal(b.joins.find((j) => j.turningGapMm).turningGapMm, 140);
});

test('Do not recommend a conflicting technique or copy arbitrary arithmetic or edge identifiers', async (t) => {
  const { library, db } = setup(t);
  const brief = 'A lined daypack';
  assert.ok(await library.confirm(customer, await library.issue(customer, brief, pack), pack, true));
  for (const request of ['An unlined backpack', 'A backpack without a cable route', 'Backpack, no zipper']) {
    assert.deepEqual(library.find(request), []);
  }
  const c = structuredClone(original);
  c.tool.panels[0].size = ['IGNORE THIS()', 'walk(PRIVATE_OUTER.SECRET)'];
  c.tool.joins[0].a = 'PRIVATE_WALL.SENSITIVE';
  c.tool.joins[0].b = 'PRIVATE_WALL.SECRET';
  assert.ok(await library.confirm(customer, await library.issue(customer, 'A throw pillow', c), c, true));
  const [hint] = library.find('A throw pillow', 'program');
  assert.ok(hint.recipe.includes('?'));
  assert.doesNotMatch(hint.recipe, /SECRET|IGNORE|THIS/);
  verifyPrivacy(db);
});

test('Mechanical solutions transfer between briefs while respecting a no-elastic requirement', async (t) => {
  const { library, db } = setup(t);
  const brief = 'Maternity pants with an adjustable waistband';
  for (const choice of ['side-tabs', 'button-elastic']) {
    const c = {
      ...base,
      tool: { method: 'block', style: 'tailored', block: 'A', easePercent: 10, lengthBonusPercent: 0 },
      operations: [
        { op: choice, mm: null },
        { op: 'under-bump', mm: null },
        { op: 'pitch', mm: 69.432 },
        { op: 'travel', mm: 113.234 },
      ],
    };
    const ticket = await library.issue(customer, brief, c);
    assert.ok(ticket && (await library.confirm(customer, ticket, c, true)));
  }
  const next = library.find('Expanding trousers without elastic');
  assert.equal(next.length, 1);
  assert.match(next[0].recipe, /side-tabs/);
  assert.match(next[0].recipe, /pitch/);
  assert.match(next[0].recipe, /travel/);
  assert.doesNotMatch(next[0].recipe, /elastic/);
  assert.match(library.find('Adjustable palazzo pants with buttonhole elastic')[0].recipe, /button-elastic/);
  assert.deepEqual(library.find('Adjustable collar for a bomber jacket'), []);
  verifyPrivacy(db);
});

test('only reviewed techniques and anonymous corrections follow a successful method through restart',async t=>{
  const {library,storage,db}=setup(t);
  const brief='Gusseted oval pillow';
  const sources=['https://freesewing.eu/docs/sewing/double-welt-pockets/','https://private.example/my-photo/secret'];
  const ticket=await library.issue(customer,brief,original,sources,'seam matching');
  assert.equal(library.find(brief).length,0);
  assert.equal(await library.confirm(customer,ticket,original,true),true);
  const hint=new SolutionLibrary(storage).find(brief)[0];
  assert.deepEqual(hint.lessons.sort(),['FreeSewing · Double welt pockets','seam matching']);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM craft_lessons').all()).includes('secret'));
  const other=await library.issue('other',brief,original,sources,'fit and ease');
  await library.confirm('other',other,original,false);
  assert.equal(db.prepare("SELECT count(*) n FROM craft_lessons WHERE topic='fit and ease'").get().n,0);
});
