/*! Pattern Engine — local multimodal image interpreter.
 * Produces a DesignIntent brief (family/category/silhouette/features) from a
 * photo. No network, no LLM. Downstream synthesis builds a brand-new pattern.
 */
(function (global) {
  "use strict";

  const SIZE = 128;

  const CATEGORY_PROMPTS = [
    { id: "skirt", family: "clothing", cues: ["flared bottom", "waistband", "hem sweep"] },
    { id: "dress", family: "clothing", cues: ["bodice+skirt", "one piece", "full length"] },
    { id: "top", family: "clothing", cues: ["torso", "sleeves", "neckline"] },
    { id: "pants", family: "clothing", cues: ["two legs", "crotch", "waist"] },
    { id: "shorts", family: "clothing", cues: ["short legs", "crotch"] },
    { id: "robe", family: "clothing", cues: ["wrap front", "long", "belt"] },
    { id: "cape", family: "clothing", cues: ["open front", "drape", "no sleeves"] },
    { id: "apron", family: "clothing", cues: ["bib", "ties"] },
    { id: "bag", family: "accessory", cues: ["handles", "tote", "box"] },
    { id: "pouch", family: "accessory", cues: ["small bag", "clutch"] },
    { id: "scarf", family: "accessory", cues: ["long strip"] },
    { id: "pillow", family: "home", cues: ["square cushion"] },
    { id: "blanket", family: "home", cues: ["large rectangle", "throw"] },
    { id: "curtain", family: "home", cues: ["drape panel"] },
    { id: "octopus", family: "soft_toy", cues: ["round head", "many tentacles"] },
    { id: "softie", family: "soft_toy", cues: ["plush", "stuffed"] },
    { id: "plush_animal", family: "soft_toy", cues: ["ears", "animal"] },
  ];

  function clamp(n, a, b) {
    return Math.max(a, Math.min(b, n));
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not read the image."));
      img.src = src;
    });
  }

  function sample(img) {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#f7f4fb";
    ctx.fillRect(0, 0, SIZE, SIZE);
    const scale = Math.min(SIZE / img.naturalWidth, SIZE / img.naturalHeight);
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    ctx.drawImage(img, Math.floor((SIZE - w) / 2), Math.floor((SIZE - h) / 2), w, h);
    return ctx.getImageData(0, 0, SIZE, SIZE);
  }

  function grayOf(data) {
    const g = new Float32Array(SIZE * SIZE);
    for (let i = 0, p = 0; i < data.data.length; i += 4, p++) {
      g[p] = 0.299 * data.data[i] + 0.587 * data.data[i + 1] + 0.114 * data.data[i + 2];
    }
    return g;
  }

  function maskFrom(gray) {
    const edge = 10;
    const samples = [];
    for (let y = 0; y < edge; y++) {
      for (let x = 0; x < edge; x++) {
        samples.push(gray[y * SIZE + x], gray[y * SIZE + SIZE - 1 - x]);
        samples.push(gray[(SIZE - 1 - y) * SIZE + x], gray[(SIZE - 1 - y) * SIZE + SIZE - 1 - x]);
      }
    }
    samples.sort((a, b) => a - b);
    const bg = samples[Math.floor(samples.length / 2)];
    const mask = new Uint8Array(SIZE * SIZE);
    let count = 0;
    for (let i = 0; i < gray.length; i++) {
      mask[i] = Math.abs(gray[i] - bg) > 26 ? 1 : 0;
      count += mask[i];
    }
    if (count < SIZE * SIZE * 0.02) {
      const sorted = Array.from(gray).sort((a, b) => a - b);
      const mid = sorted[Math.floor(sorted.length * 0.42)];
      count = 0;
      for (let i = 0; i < gray.length; i++) {
        mask[i] = gray[i] < mid ? 1 : 0;
        count += mask[i];
      }
    }
    return { mask, count };
  }

  function bounds(mask) {
    let minX = SIZE, minY = SIZE, maxX = -1, maxY = -1;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (!mask[y * SIZE + x]) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return { minX: 0, minY: 0, maxX: SIZE - 1, maxY: SIZE - 1, w: SIZE, h: SIZE };
    return { minX, minY, maxX, maxY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  function rowSpan(mask, b, t) {
    const y = Math.round(b.minY + t * (b.h - 1));
    let left = -1, right = -1;
    for (let x = b.minX; x <= b.maxX; x++) {
      if (!mask[y * SIZE + x]) continue;
      if (left < 0) left = x;
      right = x;
    }
    return left < 0 ? 0 : (right - left + 1) / b.w;
  }

  function legGap(mask, b) {
    const y0 = Math.round(b.minY + 0.7 * (b.h - 1));
    let hits = 0, n = 0;
    for (let y = y0; y <= b.maxY; y++) {
      const row = [];
      for (let x = b.minX; x <= b.maxX; x++) row.push(mask[y * SIZE + x]);
      const first = row.indexOf(1), last = row.lastIndexOf(1);
      if (first < 0 || last - first < b.w * 0.2) continue;
      n++;
      let empty = 0, best = 0;
      for (let i = first; i <= last; i++) {
        if (!row[i]) { empty++; best = Math.max(best, empty); }
        else empty = 0;
      }
      if (best >= Math.max(2, b.w * 0.08)) hits++;
    }
    return n ? hits / n : 0;
  }

  function handleScore(mask, b) {
    const y1 = Math.round(b.minY + 0.16 * (b.h - 1));
    let score = 0, rows = 0;
    for (let y = b.minY; y <= y1; y++) {
      rows++;
      let runs = 0, on = false, filled = 0;
      for (let x = b.minX; x <= b.maxX; x++) {
        const v = mask[y * SIZE + x];
        filled += v;
        if (v && !on) { runs++; on = true; }
        else if (!v) on = false;
      }
      if (runs >= 2 && filled / b.w < 0.5) score++;
    }
    return rows ? score / rows : 0;
  }

  function radialArms(mask, b) {
    // Octopus / softie cue: protrusions around a round body.
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    const rays = 16;
    let long = 0;
    for (let i = 0; i < rays; i++) {
      const ang = (Math.PI * 2 * i) / rays;
      let last = 0;
      for (let r = 1; r < Math.max(b.w, b.h); r++) {
        const x = Math.round(cx + Math.cos(ang) * r);
        const y = Math.round(cy + Math.sin(ang) * r);
        if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) break;
        if (mask[y * SIZE + x]) last = r;
      }
      if (last > Math.min(b.w, b.h) * 0.42) long++;
    }
    return long / rays;
  }

  function features(mask, count) {
    const b = bounds(mask);
    const aspect = b.h / Math.max(1, b.w);
    const top = rowSpan(mask, b, 0.18);
    const mid = rowSpan(mask, b, 0.5);
    const bot = rowSpan(mask, b, 0.88);
    return {
      aspect,
      fill: count / (b.w * b.h),
      top, mid, bot,
      flare: bot / Math.max(0.05, mid),
      waistiness: top / Math.max(0.05, bot),
      square: 1 - Math.min(1, Math.abs(aspect - 1)),
      legs: legGap(mask, b),
      handles: handleScore(mask, b),
      arms: radialArms(mask, b),
      box: b,
    };
  }

  function scoreCategories(f) {
    const scores = {
      skirt: 0.4 * clamp((f.flare - 1.05) / 0.55, 0, 1) + 0.25 * clamp((f.bot - 0.5) / 0.4, 0, 1) + 0.2 * (1 - f.legs) + 0.15 * clamp((f.aspect - 0.9) / 0.7, 0, 1),
      dress: 0.3 * clamp((f.aspect - 1.2) / 0.8, 0, 1) + 0.25 * clamp((f.bot - 0.45) / 0.4, 0, 1) + 0.2 * (1 - f.legs) + 0.25 * (1 - Math.abs(f.mid - f.top)),
      top: 0.35 * (1 - Math.abs(f.aspect - 1.05)) + 0.25 * (1 - Math.abs(f.mid - f.bot)) + 0.2 * clamp((f.top - 0.5) / 0.4, 0, 1) + 0.2 * (1 - f.legs),
      pants: 0.55 * f.legs + 0.25 * clamp((f.aspect - 1.2) / 0.7, 0, 1) + 0.2 * (1 - Math.abs(f.waistiness - 0.75)),
      shorts: 0.5 * f.legs + 0.3 * (1 - clamp((f.aspect - 1.05) / 0.5, 0, 1)) + 0.2 * clamp(f.aspect, 0.7, 1.2),
      robe: 0.3 * clamp((f.aspect - 1.3) / 0.8, 0, 1) + 0.3 * clamp((f.bot - 0.55) / 0.35, 0, 1) + 0.2 * (1 - f.legs) + 0.2 * (1 - f.handles),
      cape: 0.35 * clamp((f.flare - 1.25) / 0.6, 0, 1) + 0.25 * (1 - f.legs) + 0.2 * clamp((f.bot - 0.75) / 0.25, 0, 1) + 0.2 * clamp((f.aspect - 1.35) / 0.6, 0, 1),
      apron: 0.3 * (1 - f.legs) + 0.25 * clamp((f.bot - 0.5) / 0.4, 0, 1) + 0.25 * (1 - Math.abs(f.aspect - 1.15)) + 0.2 * (1 - clamp((f.flare - 1.1) / 0.5, 0, 1)),
      bag: 0.5 * f.handles + 0.25 * clamp((f.aspect - 1.0) / 0.5, 0, 1) + 0.25 * (1 - f.legs),
      pouch: 0.4 * f.square + 0.3 * (1 - f.handles) + 0.3 * (1 - f.legs) * clamp(1.2 - f.aspect, 0, 1),
      scarf: 0.55 * clamp((f.aspect - 2.0) / 1.5, 0, 1) + 0.25 * (1 - f.legs) + 0.2 * (1 - f.flare + 1) / 2,
      pillow: 0.55 * f.square + 0.25 * f.fill + 0.2 * (1 - f.legs) * (1 - f.handles),
      blanket: 0.4 * f.square + 0.3 * f.fill + 0.3 * (1 - f.legs) * (1 - f.handles),
      curtain: 0.4 * clamp((f.aspect - 1.4) / 0.8, 0, 1) + 0.3 * (1 - f.legs) + 0.3 * clamp(f.bot, 0, 1),
      octopus: 0.55 * f.arms + 0.25 * f.square + 0.2 * (1 - f.legs),
      softie: 0.35 * f.arms + 0.3 * f.square + 0.2 * (1 - f.handles) + 0.15 * f.fill,
      plush_animal: 0.4 * f.arms + 0.3 * f.square + 0.3 * clamp((f.top - 0.4) / 0.4, 0, 1),
    };
    // Flared, single-body silhouettes strongly prefer skirt/dress over home textiles.
    if (f.flare > 1.12 && f.legs < 0.25) {
      scores.skirt += 0.28;
      scores.dress += 0.12;
      scores.pillow *= 0.35;
      scores.blanket *= 0.35;
      scores.pouch *= 0.4;
      scores.apron *= 0.55;
    }
    return Object.entries(scores)
      .map(([id, score]) => ({ id, score: clamp(score, 0, 1), family: (CATEGORY_PROMPTS.find((c) => c.id === id) || {}).family || "unknown" }))
      .sort((a, b) => b.score - a.score);
  }

  function silhouetteFrom(f, category) {
    if (category === "skirt" || category === "dress") {
      if (f.flare > 1.35) return "circle";
      if (f.flare > 1.15) return "gathered";
      if (f.flare < 1.05) return "pencil";
      return "a_line";
    }
    if (category === "top") return f.aspect < 1.05 ? "boxy" : "relaxed";
    if (category === "robe") return "wrap";
    if (category === "pants" || category === "shorts") return "relaxed";
    return "unknown";
  }

  function lengthClassFrom(f, category) {
    if (["blanket", "curtain", "runner", "scarf"].includes(category)) return "unknown";
    if (f.aspect > 1.7) return "ankle";
    if (f.aspect > 1.35) return "midi";
    if (f.aspect > 1.1) return "knee";
    if (category === "top") return "hip";
    return "mini";
  }

  function sleevesFrom(f, category) {
    if (!["top", "dress", "robe"].includes(category)) return "none";
    if (f.top > 0.75) return "cut_on";
    if (f.aspect > 1.4) return "long";
    return "short";
  }

  function intentFromFeatures(f, ranked) {
    const top = ranked[0];
    const second = ranked[1];
    const category = top.id;
    const family = top.family;
    const silhouette = silhouetteFrom(f, category);
    const features = [];
    if (f.handles > 0.35) features.push("handles");
    if (category === "skirt" && f.mid > 0.55) features.push("pockets");
    if (category === "plush_animal") features.push("ears");
    if (category === "robe") features.push("pockets");
    const confidence = top.score;
    const style = {};
    if (["softie", "octopus", "plush_animal", "blanket", "pillow", "bag", "pouch"].includes(category)) {
      // Approximate real-world inches from aspect only as relative style seeds;
      // user measurements still override fit-critical dimensions.
      style.width = Math.round(8 + f.box.w / SIZE * 20);
      style.height = Math.round(8 + f.box.h / SIZE * 24);
    }
    if (category === "octopus") style.head = style.width || 7;
    if (category === "softie" || category === "plush_animal") style.limbs = f.arms > 0.35 ? 4 : 2;

    return {
      version: 1,
      family,
      category,
      silhouette,
      sleeves: sleevesFrom(f, category),
      closure: category === "robe" ? "wrap" : category === "skirt" && silhouette !== "pencil" ? "elastic" : "unknown",
      length_class: lengthClassFrom(f, category),
      title: "From your photo",
      notes: "",
      quiz: {},
      vision: {
        topSpan: +f.top.toFixed(3),
        flare: +f.flare.toFixed(3),
        aspect: +f.aspect.toFixed(3),
        runners_up: ranked.slice(0, 3).map((r) => ({ id: r.id, score: +r.score.toFixed(3) })),
      },
      style,
      features,
      confidence: +confidence.toFixed(3),
      alternatives: ranked.slice(0, 3).map((r) => ({
        category: r.id,
        family: r.family,
        score: +r.score.toFixed(3),
      })),
      note:
        confidence >= 0.55 && top.score - (second?.score || 0) >= 0.06
          ? "Local vision brief ready — confirm before generating your custom pattern."
          : "Close call — pick the construction that matches what you want to sew.",
    };
  }

  async function interpret(imageSource) {
    const img = typeof imageSource === "string" ? await loadImage(imageSource) : imageSource;
    if (!img?.naturalWidth) throw new Error("Empty image");
    const { mask, count } = maskFrom(grayOf(sample(img)));
    if (count < 50) {
      return {
        version: 1,
        family: "unknown",
        category: "generic_panel",
        silhouette: "unknown",
        sleeves: "none",
        closure: "unknown",
        length_class: "unknown",
        title: "From your photo",
        notes: "",
        quiz: {},
        vision: {},
        style: {},
        features: [],
        confidence: 0.2,
        alternatives: [],
        note: "Low-contrast photo — tell us what you’re making, or retake on a plain background.",
      };
    }
    const f = features(mask, count);
    const ranked = scoreCategories(f);
    return intentFromFeatures(f, ranked);
  }

  // Back-compat alias used by earlier photo UI
  async function classify(imageSource) {
    const intent = await interpret(imageSource);
    return {
      intent,
      guesses: (intent.alternatives || []).map((a) => ({
        id: a.category,
        name: a.category.replace(/_/g, " "),
        score: a.score,
      })),
      note: intent.note,
      features: intent.vision,
    };
  }

  global.PatternVision = { interpret, classify, categories: CATEGORY_PROMPTS.map((c) => c.id) };
})(typeof window !== "undefined" ? window : globalThis);
