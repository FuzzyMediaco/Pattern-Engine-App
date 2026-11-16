/*! Pattern Engine local garment classifier.
 * Runs entirely in the browser from a canvas sample of the user's photo.
 * No network calls, no LLM, no CDN model download — silhouette geometry only.
 * Scores the seven supported drafts so the photo route can suggest a starting shape.
 */
(function (global) {
  "use strict";

  const SIZE = 96;
  const LABELS = {
    elastic_pants: "Everyday lounge pants",
    circle_skirt: "The circle skirt",
    gathered_skirt: "Gathered day skirt",
    aline_skirt: "A-line skirt",
    boxy_top: "Boxy woven top",
    tote: "Everyday tote",
    envelope_pillow: "Envelope pillow cover",
  };

  function clamp(n, a, b) {
    return Math.max(a, Math.min(b, n));
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not read the image for classification."));
      img.src = src;
    });
  }

  function sampleGray(img) {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#f4e9ed";
    ctx.fillRect(0, 0, SIZE, SIZE);
    const scale = Math.min(SIZE / img.naturalWidth, SIZE / img.naturalHeight);
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const ox = Math.floor((SIZE - w) / 2);
    const oy = Math.floor((SIZE - h) / 2);
    ctx.drawImage(img, ox, oy, w, h);
    const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
    const gray = new Float32Array(SIZE * SIZE);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    return gray;
  }

  function cornerMedian(gray) {
    const samples = [];
    const edge = 8;
    for (let y = 0; y < edge; y++) {
      for (let x = 0; x < edge; x++) {
        samples.push(gray[y * SIZE + x]);
        samples.push(gray[y * SIZE + (SIZE - 1 - x)]);
        samples.push(gray[(SIZE - 1 - y) * SIZE + x]);
        samples.push(gray[(SIZE - 1 - y) * SIZE + (SIZE - 1 - x)]);
      }
    }
    samples.sort((a, b) => a - b);
    return samples[Math.floor(samples.length / 2)];
  }

  function maskForeground(gray) {
    const bg = cornerMedian(gray);
    const mask = new Uint8Array(SIZE * SIZE);
    let count = 0;
    for (let i = 0; i < gray.length; i++) {
      const on = Math.abs(gray[i] - bg) > 28 ? 1 : 0;
      mask[i] = on;
      count += on;
    }
    if (count < SIZE * SIZE * 0.02) {
      // Low contrast: fall back to darker-than-median pixels.
      const copy = Array.from(gray).sort((a, b) => a - b);
      const mid = copy[Math.floor(copy.length * 0.45)];
      count = 0;
      for (let i = 0; i < gray.length; i++) {
        mask[i] = gray[i] < mid ? 1 : 0;
        count += mask[i];
      }
    }
    return { mask, count, bg };
  }

  function bounds(mask) {
    let minX = SIZE,
      minY = SIZE,
      maxX = -1,
      maxY = -1;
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

  function rowWidth(mask, b, t) {
    const y = clamp(Math.round(b.minY + t * (b.h - 1)), b.minY, b.maxY);
    let left = -1,
      right = -1,
      filled = 0;
    for (let x = b.minX; x <= b.maxX; x++) {
      if (!mask[y * SIZE + x]) continue;
      if (left < 0) left = x;
      right = x;
      filled++;
    }
    const span = left < 0 ? 0 : right - left + 1;
    return { span: span / b.w, filled: filled / b.w, y };
  }

  function bottomGap(mask, b) {
    // Pants cue: empty channel near the hem between two filled legs.
    const y0 = clamp(Math.round(b.minY + 0.72 * (b.h - 1)), b.minY, b.maxY);
    const y1 = b.maxY;
    let gaps = 0,
      samples = 0;
    for (let y = y0; y <= y1; y++) {
      const row = [];
      for (let x = b.minX; x <= b.maxX; x++) row.push(mask[y * SIZE + x]);
      const first = row.indexOf(1);
      const last = row.lastIndexOf(1);
      if (first < 0 || last - first < b.w * 0.25) continue;
      samples++;
      let empty = 0,
        best = 0;
      for (let i = first; i <= last; i++) {
        if (!row[i]) {
          empty++;
          best = Math.max(best, empty);
        } else empty = 0;
      }
      if (best >= Math.max(2, Math.floor(b.w * 0.08))) gaps++;
    }
    return samples ? gaps / samples : 0;
  }

  function topHandles(mask, b) {
    // Tote cue: thin filled bands near the top with a hollow center.
    const y0 = b.minY;
    const y1 = clamp(Math.round(b.minY + 0.18 * (b.h - 1)), b.minY, b.maxY);
    let handleish = 0,
      rows = 0;
    for (let y = y0; y <= y1; y++) {
      rows++;
      let runs = 0,
        on = false,
        filled = 0;
      for (let x = b.minX; x <= b.maxX; x++) {
        const v = mask[y * SIZE + x];
        filled += v;
        if (v && !on) {
          runs++;
          on = true;
        } else if (!v) on = false;
      }
      if (runs >= 2 && filled / b.w < 0.55) handleish++;
    }
    return rows ? handleish / rows : 0;
  }

  function featuresFrom(mask, count) {
    const b = bounds(mask);
    const aspect = b.h / Math.max(1, b.w);
    const fill = count / (b.w * b.h);
    const top = rowWidth(mask, b, 0.18);
    const mid = rowWidth(mask, b, 0.48);
    const bot = rowWidth(mask, b, 0.88);
    const waistiness = top.span / Math.max(0.05, bot.span);
    const flare = bot.span / Math.max(0.05, mid.span);
    const square = 1 - Math.min(1, Math.abs(aspect - 1));
    return {
      aspect,
      fill,
      topSpan: top.span,
      midSpan: mid.span,
      botSpan: bot.span,
      waistiness,
      flare,
      square,
      legGap: bottomGap(mask, b),
      handles: topHandles(mask, b),
      box: b,
    };
  }

  function scoreDrafts(f) {
    const scores = {
      elastic_pants:
        0.55 * f.legGap +
        0.25 * clamp((f.aspect - 1.15) / 0.8, 0, 1) +
        0.2 * (1 - Math.abs(f.waistiness - 0.75)),
      circle_skirt:
        0.4 * clamp((f.flare - 1.15) / 0.7, 0, 1) +
        0.3 * clamp((f.botSpan - 0.7) / 0.3, 0, 1) +
        0.2 * (1 - clamp(f.aspect - 1.05, 0, 1)) +
        0.1 * (1 - f.legGap),
      gathered_skirt:
        0.35 * clamp((f.botSpan - 0.55) / 0.35, 0, 1) +
        0.25 * (1 - Math.abs(f.flare - 1.1)) +
        0.2 * clamp((f.aspect - 0.95) / 0.7, 0, 1) +
        0.2 * (1 - f.legGap),
      aline_skirt:
        0.4 * (1 - Math.abs(f.flare - 1.05)) +
        0.25 * clamp((f.botSpan - 0.45) / 0.35, 0, 1) +
        0.2 * clamp((f.aspect - 1.05) / 0.6, 0, 1) +
        0.15 * (1 - f.legGap),
      boxy_top:
        0.35 * (1 - Math.abs(f.aspect - 1.05)) +
        0.25 * (1 - Math.abs(f.midSpan - f.botSpan)) +
        0.2 * clamp((f.topSpan - 0.55) / 0.35, 0, 1) +
        0.2 * (1 - f.legGap) *
          (1 - clamp((f.botSpan - f.topSpan) / 0.4, 0, 1)),
      tote:
        0.45 * f.handles +
        0.25 * clamp((f.aspect - 1.05) / 0.5, 0, 1) +
        0.2 * (1 - Math.abs(f.midSpan - f.botSpan)) +
        0.1 * (1 - f.legGap),
      envelope_pillow:
        0.5 * f.square +
        0.25 * clamp(f.fill, 0, 1) +
        0.15 * (1 - Math.abs(f.topSpan - f.botSpan)) +
        0.1 * (1 - f.handles) * (1 - f.legGap),
    };

    // Soft prior: most inspiration photos are skirts or tops, not pillows.
    scores.envelope_pillow *= 0.85;
    scores.tote *= 0.95;

    return Object.entries(scores)
      .map(([id, raw]) => ({
        id,
        name: LABELS[id],
        score: clamp(raw, 0, 1),
      }))
      .sort((a, b) => b.score - a.score);
  }

  async function classify(imageSource) {
    const img =
      typeof imageSource === "string" ? await loadImage(imageSource) : imageSource;
    if (!img || !img.naturalWidth) {
      throw new Error("The image was empty.");
    }
    const gray = sampleGray(img);
    const { mask, count } = maskForeground(gray);
    if (count < 40) {
      return {
        guesses: [
          { id: "gathered_skirt", name: LABELS.gathered_skirt, score: 0.34 },
          { id: "boxy_top", name: LABELS.boxy_top, score: 0.3 },
        ],
        features: null,
        note: "The photo was too low-contrast to read clearly. Confirm the closest supported shape.",
      };
    }
    const features = featuresFrom(mask, count);
    const ranked = scoreDrafts(features);
    const top = ranked.slice(0, 3);
    const best = top[0];
    const gap = best.score - (top[1]?.score || 0);
    const note =
      best.score >= 0.55 && gap >= 0.06
        ? "Local silhouette match — confirm before drafting."
        : "Close call between a few shapes — pick the one you want to sew.";
    return { guesses: top, features, note };
  }

  global.PatternVision = { classify, labels: LABELS };
})(typeof window !== "undefined" ? window : globalThis);
