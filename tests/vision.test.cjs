/* Local multimodal intent interpreter contract tests. Run: node FILE */
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const path = require("node:path");

const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const source = fs.readFileSync(path.join(root, "web/vision.js"), "utf8");

function stubContext() {
  class FakeImage {
    constructor() {
      this.naturalWidth = 0;
      this.naturalHeight = 0;
      this.onload = null;
      this.onerror = null;
      this._src = "";
    }
    set src(v) {
      this._src = v;
      this.naturalWidth = 120;
      this.naturalHeight = 160;
      queueMicrotask(() => this.onload && this.onload());
    }
    get src() {
      return this._src;
    }
  }

  class FakeCanvas {
    constructor() {
      this.width = 0;
      this.height = 0;
    }
    getContext() {
      return {
        fillStyle: "",
        fillRect() {},
        drawImage() {},
        getImageData: (x, y, w, h) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let i = 0; i < data.length; i += 4) {
            data[i] = 247;
            data[i + 1] = 244;
            data[i + 2] = 251;
            data[i + 3] = 255;
          }
          for (let row = 0; row < h; row++) {
            const t = row / Math.max(1, h - 1);
            const half = Math.floor((0.16 + 0.34 * t) * w);
            const mid = Math.floor(w / 2);
            for (let col = mid - half; col <= mid + half; col++) {
              if (col < 0 || col >= w) continue;
              const i = (row * w + col) * 4;
              data[i] = 90;
              data[i + 1] = 70;
              data[i + 2] = 110;
            }
          }
          return { data, width: w, height: h };
        },
      };
    }
  }

  const context = {
    window: {},
    document: {
      createElement: (tag) => {
        if (tag === "canvas") return new FakeCanvas();
        throw new Error("unexpected element " + tag);
      },
    },
    Image: FakeImage,
    console,
  };
  context.globalThis = context;
  vm.runInNewContext(source, context);
  return context;
}

(async () => {
  const ctx = stubContext();
  const vision = ctx.window.PatternVision;
  assert.ok(vision, "PatternVision global");
  assert.ok(typeof vision.interpret === "function");
  assert.ok(typeof vision.classify === "function");
  assert.ok(Array.isArray(vision.categories) && vision.categories.includes("skirt"));

  const intent = await vision.interpret("stub://skirt");
  assert.equal(intent.version, 1);
  assert.ok(intent.category);
  assert.ok(intent.family);
  assert.ok(intent.confidence >= 0 && intent.confidence <= 1);
  assert.ok(
    ["skirt", "dress", "robe", "cape"].includes(intent.category),
    "flared silhouette should prefer a flared clothing category, got " + intent.category,
  );

  const classified = await vision.classify("stub://skirt");
  assert.ok(classified.intent);
  assert.ok(Array.isArray(classified.guesses) && classified.guesses.length >= 1);
  assert.equal(classified.guesses[0].id, intent.category);

  console.log("PASS vision flared silhouette →", intent.category);
  console.log("OK vision tests");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
