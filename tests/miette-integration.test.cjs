/* Original-Miette integration behavior. Run node FILE APP_ROOT. */
const fs = require("node:fs");
const vm = require("node:vm");
const cp = require("node:child_process");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(process.argv[2] || process.cwd());
const clone = (value) => JSON.parse(JSON.stringify(value));
const catalog = JSON.parse(cp.execFileSync(process.env.PYTHON || "python", ["-c", "import json; from app.catalog import CATALOG; print(json.dumps(CATALOG))"], { cwd: root, encoding: "utf8" }));
const nodes = new Map();
const listeners = new Map();
const storage = new Map();
const revoked = [];
let fetchImpl = async () => { throw Error("Unexpected network request"); };
function node(selector) {
  if (!nodes.has(selector)) {
    const classes = new Set();
    nodes.set(selector, {
      addEventListener() {}, innerHTML: "", textContent: "", value: "", hidden: false,
      disabled: false, dataset: {}, attributes: {}, focus() {}, select() {},
      scrollIntoView() {}, scrollTo() {}, appendChild() {}, click() {}, remove() {},
      close() { this.open = false; }, showModal() { this.open = true; },
      setCustomValidity(value) { this.validationMessage = value; }, reportValidity() {},
      setAttribute(key, value) { this.attributes[key] = value; },
      removeAttribute(key) { delete this.attributes[key]; },
      querySelector: node, querySelectorAll: () => [],
      classList: {
        toggle(key, forced) { const enabled = forced === undefined ? !classes.has(key) : forced; if (enabled) classes.add(key); else classes.delete(key); return enabled; },
        add(key) { classes.add(key); }, remove(key) { classes.delete(key); }, contains(key) { return classes.has(key); },
      },
    });
  }
  return nodes.get(selector);
}
const context = {
  document: { querySelector: node, querySelectorAll: () => [], body: node("body"),
    createElement: (tag) => node("created-" + tag),
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); } },
  window: { addEventListener() {}, scrollTo() {}, matchMedia: () => ({ matches: false }) },
  location: { hash: "#builder" },
  localStorage: { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
  console, Blob, AbortController,
  URL: { createObjectURL: () => "blob:test-output", revokeObjectURL: (url) => revoked.push(url) },
  crypto: require("node:crypto").webcrypto,
  setTimeout: () => 0, clearTimeout() {},
  fetch: (...args) => fetchImpl(...args),
};
vm.runInNewContext(fs.readFileSync(path.join(root, "web/art.js"), "utf8"), context);
let source = fs.readFileSync(path.join(root, "web/app.js"), "utf8");
source = source.replace(/\bboot\(\);\s*\}\)\(\);?\s*$/, "window.testAPI={S,PERSONAS,request,validSaved,parseStudio,storeStudio,promptName,finishName,openProject,changed,setProject,art,workspace,generationResult,previewPattern,actualPieces,actualInstructions,safePieceSVG,render};})();");
assert(source.includes("window.testAPI"), "Test seam must find final boot call");
vm.runInNewContext(source, context);
const A = context.window.testAPI;
A.S.catalog = catalog;
const initial = clone(A.S);
function reset() {
  for (const key of Object.keys(A.S)) delete A.S[key];
  Object.assign(A.S, clone(initial), { project: "tote", measurements: {}, options: { tote: { width: 14, height: 15, depth: 4, strap_len: 24 } }, route: "builder" });
  context.location.hash = "#builder";
  storage.clear(); revoked.length = 0;
  fetchImpl = async () => { throw Error("Unexpected network request"); };
}
function saved(id = "existing", color) {
  const item = { id, title: "A saved tote", updatedAt: "2026-11-16T14:00:00.000Z", notes: "Original notes", sample: false,
    request: { project: "tote", name: "A saved tote", level: 3, units: "in", paper: "letter", fabric_width: 44, measurements: {}, options: { width: 14, height: 15, depth: 4, strap_len: 24 } } };
  if (color) item.ui = { color };
  return item;
}
function click(dataset) {
  const target = { dataset, disabled: false, closest() { return this; } };
  for (const fn of listeners.get("click") || []) fn({ target, preventDefault() {} });
}
let count = 0;
function check(name, fn) { reset(); fn(); count++; console.log("PASS " + name); }
check("browser Back followed by in-app Back keeps moving backward", () => {
  A.S.route = "home";
  A.S.routeHistory = [];
  A.S.navigatingBack = false;
  context.location.hash = "#photo";
  A.render(false);
  context.location.hash = "#workspace";
  A.render(false);
  assert.deepEqual(clone(A.S.routeHistory), ["home", "photo"]);
  // The browser has already changed the hash when its hashchange is rendered.
  context.location.hash = "#photo";
  A.render(false);
  assert.deepEqual(clone(A.S.routeHistory), ["home"]);
  click({ action: "go-back" });
  A.render(false);
  assert.equal(A.S.route, "home");
  assert.equal(context.location.hash.replace("#", ""), "home");
  assert.deepEqual(clone(A.S.routeHistory), []);
});
check("five original Miette experience labels map to engine levels", () => {
  assert.deepEqual(clone(A.PERSONAS.map(({ name, value }) => [name, value])), [
    ["First stitches", 1], ["Beginner", 3], ["Confident", 5], ["Advanced", 7], ["Expert", 9],
  ]);
});
check("color changes the illustration without changing geometry or API settings", () => {
  const request = JSON.stringify(A.request());
  const images = [];
  for (const color of ["Petal", "Mauve", "Oat"]) {
    A.S.color = color;
    images.push(A.art());
    assert.equal(JSON.stringify(A.request()), request);
  }
  assert.equal(new Set(images).size, 3);
  assert.equal(new Set(images.map((svg) => svg.replace(/#[a-f0-9]{3,8}\b/gi, "#COLOR"))).size, 1);
});
check("local UI, reference photos, and notes never enter engine requests", () => {
  A.S.color = "Oat"; A.S.solid = true; A.S.workspaceTab = "pieces";
  A.S.photo = "blob:private-photo"; A.S.notes = "Private reference notes";
  A.S.photoKeep = ["Silhouette", "Sleeves"];
  A.S.preview = { validation: "geometry-preview" };
  const request = A.request();
  const keys = Object.keys(request).sort();
  assert.deepEqual(
    keys.filter((k) => k !== "spec"),
    ["fabric_width", "level", "measurements", "name", "options", "paper", "project", "units"],
  );
  if (request.project === "generate") assert(request.spec && typeof request.spec === "object");
  assert(!JSON.stringify(request).includes("Private reference"));
  assert(!JSON.stringify(request).includes("private-photo"));
});
check("older studio backups without UI fields remain usable", () => {
  const result = A.parseStudio(JSON.stringify({ version: 1, projects: [saved()] }));
  assert.equal(result.length, 1);
  A.S.studio = result; A.S.color = "Mauve";
  A.openProject("existing");
  assert.equal(A.S.color, "Petal");
  assert.equal(A.S.currentStudioId, "existing");
});
check("all three color intentions round-trip through backup parsing and opening", () => {
  for (const color of ["Petal", "Mauve", "Oat"]) {
    const result = A.parseStudio(JSON.stringify({ version: 1, projects: [saved("existing", color)] }));
    assert.equal(result[0].ui.color, color);
    A.S.studio = result;
    A.openProject("existing");
    assert.equal(A.S.color, color);
  }
});
check("malformed or executable UI metadata is rejected rather than spread", () => {
  for (const ui of [null, [], "Mauve", {}, { color: ["Mauve"] }, { color: 1 }, { color: "<script>" }, { color: "url(javascript:x)" }, { color: "Mauve", style: "display:none" }, { color: "constructor" }]) {
    const item = saved(); item.ui = ui;
    assert.throws(() => A.parseStudio(JSON.stringify({ version: 1, projects: [item] })), /color/i);
  }
});
check("saving an opened project updates its identity and current settings", () => {
  A.S.studio = [saved("existing", "Mauve")];
  A.openProject("existing");
  A.S.options.tote.width = 17; A.S.notes = "Updated measurements"; A.S.color = "Oat";
  A.promptName("save"); node("#project-name").value = "Updated tote";
  assert.equal(A.finishName(), true);
  assert.equal(A.S.studio.length, 1);
  assert.equal(A.S.studio[0].id, "existing");
  assert.equal(A.S.studio[0].request.options.width, 17);
  assert.equal(A.S.studio[0].notes, "Updated measurements");
  assert.equal(A.S.studio[0].ui.color, "Oat");
  assert.equal(A.S.studio[0].title, "Updated tote");
  assert.equal(A.S.currentStudioId, "existing");
});
check("Save copy creates a distinct editable project and keeps the original", () => {
  const original = saved("existing", "Mauve");
  A.S.studio = [clone(original)]; A.openProject("existing");
  A.S.options.tote.width = 18; A.S.color = "Petal";
  A.promptName("copy"); node("#project-name").value = "Second tote";
  assert.equal(A.finishName(), true);
  assert.equal(A.S.studio.length, 2);
  assert.deepEqual(clone(A.S.studio[0]), original);
  assert.notEqual(A.S.studio[1].id, "existing");
  assert.equal(A.S.currentStudioId, A.S.studio[1].id);
  assert.equal(A.S.studio[1].request.options.width, 18);
});
check("a full studio permits an update but rejects a copy atomically", () => {
  A.S.studio = Array.from({ length: 50 }, (_, i) => saved("existing-" + i, "Petal"));
  A.openProject("existing-0"); A.S.notes = "Safe update at capacity";
  A.promptName("save"); node("#project-name").value = "Updated at capacity";
  assert.equal(A.finishName(), true);
  assert.equal(A.S.studio.length, 50);
  assert.equal(A.S.studio[0].notes, "Safe update at capacity");
  const before = JSON.stringify(A.S.studio);
  A.promptName("copy"); node("#project-name").value = "Would be fifty one";
  assert.equal(A.finishName(), false);
  assert.equal(JSON.stringify(A.S.studio), before);
  assert.equal(A.S.currentStudioId, "existing-0");
});
check("renaming the active saved project synchronizes workspace title", () => {
  A.S.studio = [saved()]; A.openProject("existing");
  A.promptName("rename", "existing"); node("#project-name").value = "Renamed active tote";
  assert.equal(A.finishName(), true);
  assert.equal(A.S.name, "Renamed active tote");
  assert.equal(A.S.studio[0].request.name, "Renamed active tote");
  assert.equal(A.S.studio[0].id, "existing");
});
check("choosing a new shape detaches the old saved-project identity", () => {
  A.S.studio = [saved()]; A.openProject("existing");
  A.S.workspaceTab = "pieces";
  A.setProject("envelope_pillow");
  assert.equal(A.S.currentStudioId, null);
  assert.equal(A.S.workspaceTab, "design");
  assert.equal(A.S.studio[0].request.project, "tote");
});
check("changing draft inputs invalidates preview and revokes previous PDF", () => {
  const revision = A.S.revision;
  A.S.preview = { validation: "geometry-preview", pieces: ["old"] };
  A.S.previewError = "old failure";
  A.S.result = { url: "blob:old-pdf" };
  A.changed();
  assert.equal(A.S.revision, revision + 1);
  assert.equal(A.S.preview, null);
  assert.equal(A.S.previewError, "");
  assert.equal(A.S.result, null);
  assert.deepEqual(revoked, ["blob:old-pdf"]);
});
check("calmer surfaces toggle locally with accessible pressed state", () => {
  const request = JSON.stringify(A.request());
  click({ action: "toggle-solid" });
  assert.equal(A.S.solid, true);
  assert(node("#app-shell").classList.contains("solid-glass"));
  assert.equal(node("#surface-toggle").attributes["aria-pressed"], "true");
  click({ action: "toggle-solid" });
  assert.equal(A.S.solid, false);
  assert(!node("#app-shell").classList.contains("solid-glass"));
  assert.equal(JSON.stringify(A.request()), request);
});
check("color interaction preserves valid geometry previews and generated PDFs", () => {
  A.S.preview = { validation: "geometry-preview" };
  A.S.result = { url: "blob:keep-pdf" };
  const revision = A.S.revision;
  click({ color: "Mauve" });
  assert.equal(A.S.color, "Mauve");
  assert.equal(A.S.revision, revision);
  assert(A.S.preview);
  assert.equal(A.S.result.url, "blob:keep-pdf");
  assert.equal(revoked.length, 0);
});
check("reference preserve choices stay in the manual brief, never pattern options", () => {
  click({ photoKeep: "Silhouette" }); click({ photoKeep: "Sleeves" });
  assert.deepEqual(clone(A.S.photoKeep), ["Silhouette", "Sleeves"]);
  click({ photoKeep: "Sleeves" });
  A.S.photoPreserve = "The shape"; A.S.photoChange = "Use my own fabric"; A.S.photoDraft = "tote";
  click({ action: "use-reference" });
  assert(A.S.notes.includes("Silhouette"));
  assert(A.S.notes.includes("not image analysis"));
  assert(A.S.notes.includes("Use my own fabric"));
  assert(!JSON.stringify(A.request()).includes("Silhouette"));
});
check("preview SVG rejects untrusted or nonfinite coordinates", () => {
  for (const cutline of [[[0, 0], ["1 onload=alert(1)", 2], [2, 0]], [[0, 0], [Infinity, 2], [2, 0]], [[0, 0], [100000, 2], [2, 0]]]) {
    const markup = A.safePieceSVG({ name: "Bad", cutline });
    assert(!markup.includes("<svg"));
    assert(!markup.includes("onload="));
  }
});
function previewFixture() {
  return {
    validation: "geometry-preview", project: "tote", title: "Calculated tote", level: 3, units: "in",
    notice: "Screen preview is not print scale. Generate the checked PDF before cutting.",
    pieces: [{ name: "Bag Body", cut: "Cut 2", count: 2, notes: [], cutline: [[0, 0], [15, 0], [15, 16], [0, 16]], seamline: [[0.5, 0.5], [14.5, 0.5], [14.5, 15.5], [0.5, 15.5]], grain: [[7, 3], [7, 12]] }],
    rectangles: [{ name: "Strap", count: 2, width: 4, height: 27 }],
    fabric: { yards: 1.5, width: 44, mode: "lengthwise" },
    checks: [{ name: "Seams match", passed: true, result: "PASS" }], warnings: [],
    instructions: { description: "A tote", materials: ["Woven fabric"], before: ["Prewash"], steps: [{ title: "Cut", text: "Cut the pieces.", tip: "Check the grain.", check: "Both pieces match." }], glossary: [["Grainline", "Parallel to selvage"]] },
  };
}
async function checkAsync(name, fn) { reset(); await fn(); count++; console.log("PASS " + name); }
async function asyncChecks() {
  await checkAsync("calculated preview requests keep UI and notes private and never create a PDF download", async () => {
    A.S.name = "My tote"; A.S.notes = "Private note"; A.S.color = "Oat"; A.S.sample = true;
    let sent;
    fetchImpl = async (url, options) => { sent = { url, body: JSON.parse(options.body) }; return { ok: true, json: async () => previewFixture() }; };
    await A.previewPattern();
    assert.equal(sent.url, "/api/preview");
    assert.equal(sent.body.name, "SAMPLE - My tote");
    assert(!JSON.stringify(sent).includes("Private note"));
    assert(!Object.hasOwn(sent.body, "color"));
    assert.equal(A.S.name, "My tote");
    assert.equal(A.S.preview.validation, "geometry-preview");
    assert.equal(A.S.result, null);
    assert.equal(A.S.previewLoading, false);
    const markup = A.actualPieces();
    assert(/not print scale|not print-scale|not a cutting template/i.test(markup));
    assert(!/<a[^>]*download/i.test(markup));
  });
  await checkAsync("draft changes discard an in-flight preview and prevent duplicate work", async () => {
    let resolve, calls = 0;
    fetchImpl = () => { calls++; return new Promise((done) => { resolve = done; }); };
    const pending = A.previewPattern();
    assert.equal(A.S.previewLoading, true);
    await A.previewPattern();
    assert.equal(calls, 1);
    A.S.options.tote.width = 20; A.changed();
    resolve({ ok: true, json: async () => previewFixture() });
    await pending;
    assert.equal(A.S.preview, null);
    assert.equal(A.S.previewLoading, false);
  });
  await checkAsync("preview failure shows its reason without retaining a new result", async () => {
    fetchImpl = async () => ({ ok: false, json: async () => ({ detail: "These dimensions do not fit the selected fabric." }) });
    await A.previewPattern();
    assert.equal(A.S.preview, null);
    assert(A.S.previewError.includes("do not fit"));
    assert.equal(A.S.previewLoading, false);
  });
  await checkAsync("unexpected validation status or malformed nested preview is withheld", async () => {
    for (const fixture of [
      { ...previewFixture(), validation: "unverified-ai-pattern" },
      { validation: "geometry-preview", pieces: [], rectangles: [], instructions: {} },
    ]) {
      A.S.preview = null; A.S.previewError = "";
      fetchImpl = async () => ({ ok: true, json: async () => fixture });
      await A.previewPattern();
      assert.equal(A.S.preview, null);
      assert(/unexpected|invalid/i.test(A.S.previewError));
    }
  });
  await checkAsync("preview text is escaped in both pieces and instruction tabs", async () => {
    const fixture = previewFixture();
    fixture.title = '<img src=x onerror="bad()">';
    fixture.pieces[0].name = '<script>alert(1)</script>';
    fixture.instructions.steps[0].text = '<img src=x onerror="bad()">';
    fetchImpl = async () => ({ ok: true, json: async () => fixture });
    await A.previewPattern();
    for (const markup of [A.actualPieces(), A.actualInstructions()]) {
      assert(!markup.includes("<script>"));
      assert(!markup.includes('<img src=x'));
      assert(markup.includes("&lt;"));
    }
  });
}
asyncChecks().then(() => console.log("TOTAL " + count + " Miette integration checks passed")).catch((error) => { console.error(error); process.exitCode = 1; });
