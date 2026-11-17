/* Browser-independent contract tests for the vanilla UI. Run node FILE APP_ROOT. */
const fs = require("node:fs");
const vm = require("node:vm");
const cp = require("node:child_process");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(process.argv[2] || process.cwd());
const catalog = JSON.parse(
  cp.execFileSync(
    process.env.PYTHON || "python",
    [
      "-c",
      "import json; from app.catalog import CATALOG; print(json.dumps(CATALOG))",
    ],
    { cwd: root, encoding: "utf8" },
  ),
);
const node = {
  addEventListener() {},
  innerHTML: "",
  focus() {},
  scrollIntoView() {},
};
const context = {
  document: {
    querySelector: () => node,
    querySelectorAll: () => [],
    addEventListener() {},
  },
  window: { addEventListener() {}, scrollTo() {} },
  location: { hash: "#builder" },
  console,
  URL,
  Blob,
  crypto: require("node:crypto").webcrypto,
  setTimeout,
  clearTimeout,
};
vm.runInNewContext(
  fs.readFileSync(path.join(root, "web/art.js"), "utf8"),
  context,
);
vm.runInNewContext(
  fs.readFileSync(path.join(root, "web/vision.js"), "utf8"),
  context,
);
assert(
  context.window.PatternVision &&
    typeof context.window.PatternVision.classify === "function",
  "Local vision classifier must load",
);
const source = fs
  .readFileSync(path.join(root, "web/app.js"), "utf8")
  .replace(
    /\bboot\(\);\s*\}\)\(\);?\s*$/,
    "window.testAPI = {S,request,validateRequest,validSaved,parseStudio,defaultOptions,switchUnits,recommendations,quizQuestions,art};})();",
  );
assert(
  source.includes("window.testAPI"),
  "Test seam must find the final boot call",
);
vm.runInNewContext(source, context);
const A = context.window.testAPI;
A.S.catalog = catalog;
let count = 0;
function check(name, fn) {
  fn();
  count++;
  console.log("PASS " + name);
}
function req(id = "tote") {
  const p = catalog.projects.find((p) => p.id === id);
  const payload = {
    project: id,
    level: 3,
    units: "in",
    paper: "letter",
    fabric_width: 44,
    name: "A safe project",
    measurements: Object.fromEntries(
      (id === "generate"
        ? p.measurements.filter((f) =>
            ["waist", "hip", "bust", "length"].includes(f.key),
          )
        : p.measurements
      ).map((f) => [f.key, f.default]),
    ),
    options: Object.fromEntries(p.options.map((o) => [o.key, o.default])),
  };
  if (id === "generate") {
    payload.spec = {
      version: 1,
      family: "clothing",
      category: "skirt",
      silhouette: "gathered",
      sleeves: "none",
      closure: "elastic",
      length_class: "knee",
      title: "A safe project",
      notes: "",
      quiz: {},
      vision: {},
      style: {},
      features: [],
      confidence: 0.8,
    };
    // Generative skirt profile: waist / hip / length only (no outseam).
    payload.measurements = { waist: 30, hip: 40, length: 24 };
  }
  return payload;
}
check("catalog defaults accepted including generate", () =>
  catalog.projects.forEach((p) =>
    assert.equal(A.validateRequest(req(p.id)).length, 0),
  ),
);
check("cm conversions accepted including generate", () =>
  catalog.projects.forEach((p) => {
    const r = req(p.id);
    r.units = "cm";
    Object.keys(r.measurements).forEach((k) => (r.measurements[k] *= 2.54));
    p.options
      .filter((o) => o.length)
      .forEach((o) => (r.options[o.key] *= 2.54));
    assert.equal(A.validateRequest(r).length, 0);
  }),
);
check("ASCII title rejects markup, paths, Unicode and control characters", () =>
  ["<script>", "a/b", "a&b", "♥", "a\nb", ""].forEach((name) => {
    const r = req();
    r.name = name;
    assert(A.validateRequest(r).length);
  }),
);
check("nonfinite and nonnumeric options rejected", () =>
  [NaN, Infinity, true, "14"].forEach((value) => {
    const r = req();
    r.options.width = value;
    assert(A.validateRequest(r).length);
  }),
);
check(
  "missing required dimensions rejected for generation but allowed in saved drafts",
  () => {
    const r = req("gathered_skirt");
    r.measurements = {};
    assert(A.validateRequest(r).length >= 3);
    assert.equal(A.validateRequest(r, false).length, 0);
  },
);
check("unknown measurements and options rejected", () => {
  let r = req();
  r.options.constructor = 42;
  assert(A.validateRequest(r).length);
  r = req();
  r.measurements.intrusion = 1;
  assert(A.validateRequest(r).length);
});
check("missing project ID cannot default to current workspace", () => {
  const r = req();
  delete r.project;
  assert(A.validateRequest(r, false).length);
});
check("cleared numeric option cannot silently become zero", () => {
  A.S.project = "aline_skirt";
  A.S.options.aline_skirt = { flare: "", lined: false };
  assert(Number.isNaN(A.request().options.flare));
  assert(A.validateRequest(A.request(), false).length);
});
check(
  "unit toggles preserve dimensions, flags, ratios and fabric width",
  () => {
    A.S.project = "gathered_skirt";
    A.S.measurements = { waist: 30, hip: 40, length: 23 };
    A.S.options = {
      gathered_skirt: { fullness: 1.5, pockets: true },
      tote: { width: 14, height: 15, depth: 4, strap_len: 24 },
    };
    A.switchUnits("cm");
    assert.equal(A.S.measurements.waist, 76.2);
    assert.equal(A.S.options.tote.width, 35.56);
    assert.equal(A.S.options.gathered_skirt.fullness, 1.5);
    assert.equal(A.S.options.gathered_skirt.pockets, true);
    assert.equal(A.S.fabric_width, 44);
    A.switchUnits("in");
    assert.equal(A.S.measurements.waist, 30);
    assert.equal(A.S.options.tote.width, 14);
  },
);
check("ratio input strings change conceptual illustration", () => {
  A.S.project = "gathered_skirt";
  A.S.options.gathered_skirt = { fullness: "1.3", pockets: true };
  const first = A.art();
  A.S.options.gathered_skirt.fullness = "2";
  assert.notEqual(A.art(), first);
});
const item = {
  id: "test-id",
  title: "Project",
  updatedAt: new Date().toISOString(),
  notes: "<script>plain text only</script>",
  sample: false,
  request: req(),
};
check("valid studio backup accepted", () =>
  assert.equal(
    A.parseStudio(JSON.stringify({ version: 1, projects: [item] })).length,
    1,
  ),
);
check("malformed backups rejected atomically", () =>
  [
    "{}",
    "null",
    "{bad",
    JSON.stringify({ version: 1, projects: [item, item] }),
    JSON.stringify({ version: 1, projects: Array(51).fill(item) }),
    JSON.stringify({
      version: 1,
      projects: [{ ...item, request: { ...req(), project: "custom" } }],
    }),
    JSON.stringify({
      version: 1,
      projects: [{ ...item, notes: "a".repeat(4001) }],
    }),
  ].forEach((value) => assert.throws(() => A.parseStudio(value))),
);
check("oversized backup rejected before parsing", () =>
  assert.throws(() => A.parseStudio(" ".repeat(512001))),
);
check("quiz branches by make and asks relevant measurements", () => {
  // Clothing skirt: body measurements, no soft-toy size step alone
  A.S.quiz = { step: 0, answers: { category: "clothing", kind: "Skirts", shape: "gathered", scale: "knee", detail: "pockets", fabric: "cotton", experience: "3" } };
  A.S.measurements = {};
  let qs = A.quizQuestions();
  assert(qs.length >= 6);
  assert(qs.some((q) => q.key === "shape"));
  const skirtMeasure = qs.find((q) => q.type === "measurements");
  assert(skirtMeasure);
  assert(skirtMeasure.fields.some((f) => f.key === "waist"));
  assert(!skirtMeasure.fields.some((f) => f.key === "outseam" || f.key === "rise"));

  // Top / shirt: no leg measurements
  A.S.quiz.answers = { category: "clothing", kind: "Tops", shape: "boxy", sleeves: "cut_on", detail: "easy", fabric: "cotton", experience: "3" };
  qs = A.quizQuestions();
  const topMeasure = qs.find((q) => q.type === "measurements");
  assert(topMeasure.fields.some((f) => f.key === "bust" || f.key === "top_length"));
  assert(!topMeasure.fields.some((f) => f.key === "outseam" || f.key === "rise"));

  // Soft toy: finished sizes, animal branch
  A.S.quiz.answers = { category: "gifts", kind: "Stuffed animals", animal: "octopus", scale: "everyday", fabric: "cotton", experience: "1" };
  qs = A.quizQuestions();
  assert(qs.some((q) => q.key === "animal"));
  const toyMeasure = qs.find((q) => q.type === "measurements");
  assert(toyMeasure);
  assert(toyMeasure.fields.some((f) => f.key === "head" || f.key === "width"));
  assert(!toyMeasure.fields.some((f) => f.key === "waist" || f.key === "outseam"));

  const recs = A.recommendations();
  assert.equal(recs.length, 1);
  assert.equal(recs[0].id, "generate");
  assert.equal(recs[0].spec.category, "octopus");
});
check("illustrations reject arbitrary markup values and unknown IDs", () => {
  assert.equal(context.window.PatternArt("custom"), "");
  for (const p of catalog.projects) {
    const svg = context.window.PatternArt(p.id, {
      width: "<script>",
      fullness: "<img onerror=x>",
      ease: Infinity,
    });
    assert(svg.startsWith("<svg"));
    assert(!svg.includes("<script"));
    assert(!svg.includes("onerror"));
    assert(!svg.includes("Infinity"));
  }
});
console.log("TOTAL " + count + " frontend logic checks passed");
