/* Local silhouette classifier contract tests. Run: node FILE */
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
      // Synthetic garment-like pixel field drawn via our fake canvas path.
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
      const size = () => this.width * this.height;
      return {
        fillStyle: "",
        fillRect() {},
        drawImage() {},
        getImageData: (x, y, w, h) => {
          const data = new Uint8ClampedArray(w * h * 4);
          // Blush background everywhere, then a flared skirt silhouette.
          for (let i = 0; i < data.length; i += 4) {
            data[i] = 244;
            data[i + 1] = 233;
            data[i + 2] = 237;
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
              data[i + 2] = 80;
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
  assert.equal(Object.keys(vision.labels).length, 7);
  const result = await vision.classify("stub://skirt");
  assert.ok(Array.isArray(result.guesses) && result.guesses.length >= 2);
  assert.ok(result.guesses[0].id);
  assert.ok(result.guesses[0].score >= 0 && result.guesses[0].score <= 1);
  const skirtish = ["circle_skirt", "gathered_skirt", "aline_skirt"];
  assert.ok(
    skirtish.includes(result.guesses[0].id),
    "flared silhouette should prefer a skirt draft, got " + result.guesses[0].id,
  );
  console.log("PASS vision flared silhouette →", result.guesses[0].id);
  console.log("OK vision tests");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
