/* Paste/file-import shared-path tests. Run node FILE APP_ROOT. */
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
const nodes = new Map();
let closeCount = 0;
let saved;
function get(selector) {
  if (!nodes.has(selector))
    nodes.set(selector, {
      addEventListener() {},
      innerHTML: "",
      value: "",
      textContent: "",
      hidden: true,
      focus() {},
      close() {
        closeCount++;
      },
      showModal() {},
    });
  return nodes.get(selector);
}
const context = {
  document: {
    querySelector: get,
    querySelectorAll: () => [],
    addEventListener() {},
  },
  window: { addEventListener() {}, scrollTo() {} },
  location: { hash: "#studio" },
  localStorage: {
    setItem(key, value) {
      saved = value;
    },
  },
  console,
  URL,
  Blob,
  crypto: require("node:crypto").webcrypto,
  setTimeout: () => 0,
  clearTimeout() {},
};
vm.runInNewContext(
  fs.readFileSync(path.join(root, "web/art.js"), "utf8"),
  context,
);
const code = fs
  .readFileSync(path.join(root, "web/app.js"), "utf8")
  .replace(
    /\bboot\(\);\s*\}\)\(\);?\s*$/,
    "window.testAPI={S,importPastedBackup,parseStudio,storeStudio};})();",
  );
assert(
  code.includes("window.testAPI"),
  "Test seam must find the final boot call",
);
vm.runInNewContext(code, context);
const A = context.window.testAPI;
A.S.catalog = catalog;
A.S.route = "studio";
let count = 0;
function check(name, fn) {
  fn();
  count++;
  console.log("PASS " + name);
}
function project(id, title) {
  return {
    id,
    title,
    updatedAt: "2026-11-16T18:00:00.000Z",
    notes: "",
    sample: false,
    request: {
      project: "tote",
      name: title,
      units: "in",
      paper: "letter",
      level: 3,
      fabric_width: 44,
      measurements: {},
      options: { width: 14, height: 15, depth: 4, strap_len: 24 },
    },
  };
}
A.S.studio = [project("existing", "Existing project")];
check("pasted backup persists alongside existing project", () => {
  get("#backup-json").value = JSON.stringify({
    version: 1,
    projects: [project("new", "Pasted project")],
  });
  A.importPastedBackup();
  assert.equal(A.S.studio.length, 2);
  assert.equal(JSON.parse(saved).projects.length, 2);
  assert.equal(closeCount, 1);
});
check("exact pasted duplicates do not add a project", () => {
  get("#backup-json").value = JSON.stringify({
    version: 1,
    projects: [project("new", "Pasted project")],
  });
  A.importPastedBackup();
  assert.equal(A.S.studio.length, 2);
});
check("malformed pasted JSON reports inline error without mutation", () => {
  const before = saved;
  get("#backup-json").value = "{invalid";
  A.importPastedBackup();
  assert.equal(A.S.studio.length, 2);
  assert.equal(saved, before);
  assert.equal(get("#paste-error").hidden, false);
  assert(get("#paste-error").textContent.startsWith("Import not applied:"));
});
check("unsupported pasted project fails atomically", () => {
  const before = saved;
  get("#backup-json").value = JSON.stringify({
    version: 1,
    projects: [
      {
        ...project("unsafe", "Unsafe"),
        request: { ...project("unsafe", "Unsafe").request, project: "custom" },
      },
    ],
  });
  A.importPastedBackup();
  assert.equal(saved, before);
});
check("multibyte pasted text limit counts UTF-8 bytes", () => {
  assert.throws(() => A.parseStudio("é".repeat(256001)), /too large/);
});
check(
  "saving large multilingual notes rejects storage and state mutation",
  () => {
    const before = saved;
    const stateBefore = JSON.stringify(A.S.studio);
    const projects = Array.from({ length: 50 }, (_, i) => ({
      ...project("large-" + i, "Large " + i),
      notes: "縫".repeat(4000),
    }));
    assert.throws(() => A.storeStudio(projects), /500 KB backup/);
    assert.equal(saved, before);
    assert.equal(JSON.stringify(A.S.studio), stateBefore);
  },
);
check("save guard includes readable formatting and exportedAt overhead", () => {
  let projects;
  let compactSize;
  let exportSize;
  for (let length = 3000; length <= 4000; length++) {
    const candidate = Array.from({ length: 50 }, (_, i) => ({
      ...project("overhead-" + i, "Overhead " + i),
      notes: "縫".repeat(length),
    }));
    compactSize = new Blob([
      JSON.stringify({ version: 1, projects: candidate }),
    ]).size;
    exportSize = new Blob([
      JSON.stringify(
        {
          version: 1,
          exportedAt: "2026-11-16T18:00:00.000Z",
          projects: candidate,
        },
        null,
        2,
      ),
    ]).size;
    if (compactSize <= 512000 && exportSize > 512000) {
      projects = candidate;
      break;
    }
  }
  assert(
    projects,
    "Fixture must fit compact storage but exceed formatted export limit",
  );
  const before = saved;
  assert.throws(() => A.storeStudio(projects), /500 KB backup/);
  assert.equal(saved, before);
});
check("ordinary saved collection exports within import cap", () => {
  A.storeStudio(A.S.studio);
  const exported = JSON.stringify(
    { version: 1, exportedAt: new Date().toISOString(), projects: A.S.studio },
    null,
    2,
  );
  assert(new Blob([exported]).size <= 512000);
  assert.equal(A.parseStudio(exported).length, 2);
});
console.log("TOTAL " + count + " paste-backup checks passed");
