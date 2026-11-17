/* Original conceptual garment illustrations for Pattern Engine.
 * Preview artwork only: never use these paths for cutting or measurement.
 * Numeric option values passed here are in inches; strings never enter markup.
 */
(function () {
  "use strict";
  const projects = new Set([
    "generate",
    "elastic_pants",
    "circle_skirt",
    "gathered_skirt",
    "aline_skirt",
    "boxy_top",
    "tote",
    "envelope_pillow",
  ]);
  const color = {
    ink: "#5d4f73",
    seam: "#8b7aa8",
    cloth: "#e4dcf0",
    shade: "#cfc3e0",
    light: "#f4f1f8",
  };
  const bounded = (value, fallback, min, max) => {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, value));
  };
  const n = (value) => Number(value.toFixed(2));
  const path = (
    d,
    fill = color.cloth,
    stroke = color.ink,
    width = 1.6,
    extra = "",
  ) =>
    `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
  const stitch = (d) =>
    path(d, "none", color.seam, 1, 'stroke-dasharray="3 4"');
  const line = (d) => path(d, "none", color.seam, 1.25);
  const circle = (x, y, r, fill = color.light) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;

  function skirt(options, type) {
    const isCircle = type === "circle_skirt";
    const gathered = type === "gathered_skirt";
    const half = options.fullness === "half";
    const fullness = bounded(options.fullness, 1.5, 1.3, 2);
    const flare = bounded(options.flare, 1.5, 0, 4);
    const hem = isCircle
      ? half
        ? 93
        : 119
      : gathered
        ? 87 + (fullness - 1.3) * 30
        : 63 + flare * 12;
    const waist = gathered ? 55 : 51;
    const L = n(150 - hem),
      R = n(150 + hem),
      WL = 150 - waist,
      WR = 150 + waist;
    const top = 81,
      bottom = isCircle ? 244 : 257;
    let s = path(
      `M${WL} ${top} Q150 91 ${WR} ${top} C${n(WR + hem * 0.12)} 130 ${n(R - 15)} 203 ${R} ${bottom} Q150 ${bottom + 35} ${L} ${bottom} C${n(L + 15)} 203 ${n(WL - hem * 0.12)} 130 ${WL} ${top}Z`,
    );
    if (isCircle) {
      s += path(
        `M150 88 Q${n(150 - hem * 0.1)} 177 ${n(150 - hem * 0.25)} ${bottom + 16} Q150 ${bottom + 20} ${n(150 + hem * 0.25)} ${bottom + 16} Q${n(150 + hem * 0.1)} 177 150 88Z`,
        color.light,
        "none",
      );
      s += line(
        `M${WL + 18} 95 Q${n(150 - hem * 0.48)} 172 ${n(L + 24)} ${bottom - 4} M${WR - 18} 95 Q${n(150 + hem * 0.48)} 172 ${n(R - 24)} ${bottom - 4}`,
      );
      s += stitch(
        `M${L + 6} ${bottom - 8} Q150 ${bottom + 24} ${R - 6} ${bottom - 8}`,
      );
    } else if (gathered) {
      for (let i = 0; i < 7; i++) {
        const x = WL + 9 + (i * (waist * 2 - 18)) / 6;
        const xb = 150 + (x - 150) * (hem / waist) * 0.82;
        s += line(
          `M${n(x)} 97 Q${n(x + (xb - x) * 0.2)} 141 ${n(xb)} ${bottom - 7}`,
        );
        s += stitch(`M${n(x + 4)} 92 L${n(x + 3)} 112`);
      }
      if (options.pockets !== false) {
        s += path(
          `M${WL - 10} 139 Q${WL + 19} 151 ${WL + 16} 181`,
          "none",
          color.ink,
          1.4,
        );
        s += path(
          `M${WR + 10} 139 Q${WR - 19} 151 ${WR - 16} 181`,
          "none",
          color.ink,
          1.4,
        );
      }
      s += stitch(
        `M${L + 5} ${bottom - 7} Q150 ${bottom + 23} ${R - 5} ${bottom - 7}`,
      );
    } else {
      s += line(
        `M${WL + 17} 94 L${WL + 25} 131 L${WL + 29} 96 M${WR - 17} 94 L${WR - 25} 131 L${WR - 29} 96`,
      );
      s += stitch(
        `M150 97 L150 ${bottom + 8} M${L + 5} ${bottom - 7} Q150 ${bottom + 23} ${R - 5} ${bottom - 7}`,
      );
      if (options.lined)
        s += path(
          `M${L + 12} ${bottom - 24} Q150 ${bottom + 3} ${R - 12} ${bottom - 24}`,
          "none",
          color.seam,
          1,
          'stroke-dasharray="5 3"',
        );
    }
    s += path(
      `M${WL} 81 Q150 91 ${WR} 81 L${WR + 2} 97 Q150 108 ${WL - 2} 97Z`,
      color.shade,
    );
    s += stitch(`M${WL + 5} 87 Q150 96 ${WR - 5} 87`);
    if (isCircle || gathered)
      s += line(`M146 96 Q134 116 146 124 M153 96 Q166 112 159 128`);
    return s;
  }

  function pants(options) {
    const ease = bounded(options.ease, 4, 2.5, 10);
    const hem = bounded(options.hem_circ, 20, 10, 40);
    const outer = 77 + (ease - 4) * 1.3;
    const leg = 42 + (hem - 20) * 0.8;
    const xl = n(150 - outer),
      xr = n(150 + outer);
    let s = path(
      `M${xl} 57 Q150 64 ${xr} 57 L${n(xr - 2)} 136 L${n(177 + leg)} 275 Q192 282 ${n(177 - leg / 2)} 275 L150 163 L${n(123 + leg / 2)} 275 Q108 282 ${n(123 - leg)} 275 L${n(xl + 2)} 136Z`,
    );
    s += path(
      `M${xl} 57 Q150 64 ${xr} 57 L${xr} 73 Q150 80 ${xl} 73Z`,
      color.shade,
    );
    s += stitch(`M${n(Number(xl) + 4)} 63 Q150 69 ${n(Number(xr) - 4)} 63`);
    s += line(
      "M150 78 L150 163 M146 74 Q137 92 143 108 M154 74 Q164 92 157 110",
    );
    s += line(
      `M${n(Number(xl) + 7)} 85 Q104 109 101 128 M${n(Number(xr) - 7)} 85 Q196 109 199 128`,
    );
    s += stitch(
      `M${n(123 - leg + 3)} 266 Q108 273 ${n(123 + leg / 2 - 2)} 266 M${n(177 - leg / 2 + 2)} 266 Q192 273 ${n(177 + leg - 3)} 266`,
    );
    s += line("M109 141 Q111 190 108 251 M191 141 Q189 190 192 251");
    return s;
  }

  function top(options) {
    const ease = bounded(options.ease, 6, 4, 12);
    const width = 70 + (ease - 6) * 2;
    const left = n(150 - width),
      right = n(150 + width);
    let s = path(
      `M112 76 Q150 105 188 76 L237 96 L266 155 L231 174 L${right} 148 L${right} 260 Q150 272 ${left} 260 L${left} 148 L69 174 L34 155 L63 96Z`,
    );
    s += path("M112 76 Q150 110 188 76 L183 88 Q150 119 117 88Z", color.shade);
    s += stitch(
      `M${n(Number(left) + 5)} 253 Q150 264 ${n(Number(right) - 5)} 253 M40 153 L68 168 M260 153 L232 168`,
    );
    s += line(
      `M63 96 L${left} 148 M237 96 L${right} 148 M112 76 L105 110 M188 76 L195 110`,
    );
    s += line(
      `M${n(Number(left) + 17)} 170 Q${n(Number(left) + 21)} 215 ${n(Number(left) + 16)} 243 M${n(Number(right) - 17)} 170 Q${n(Number(right) - 21)} 215 ${n(Number(right) - 16)} 243`,
    );
    return s;
  }

  function tote(options) {
    const width = bounded(options.width, 14, 8, 24),
      height = bounded(options.height, 15, 8, 24);
    const depth = bounded(options.depth, 4, 1, 8),
      strap = bounded(options.strap_len, 24, 10, 40);
    const w = n(67 + (width - 14) * 2.3),
      h = n(126 + (height - 15) * 3.1);
    const x = n(150 - w),
      r = n(150 + w),
      topY = n(267 - h),
      bend = n(depth * 3);
    const strapPeak = n(Math.max(28, topY - 53 - (strap - 24) * 1.3));
    let s = path(
      `M${n(150 - w * 0.49)} ${topY + 18} L${n(150 - w * 0.49)} ${strapPeak + 36} C${n(150 - w * 0.49)} ${strapPeak - 3} ${n(150 + w * 0.49)} ${strapPeak - 3} ${n(150 + w * 0.49)} ${strapPeak + 36} L${n(150 + w * 0.49)} ${topY + 18}`,
      "none",
      color.shade,
      13,
    );
    s += path(
      `M${n(150 - w * 0.49)} ${topY + 18} L${n(150 - w * 0.49)} ${strapPeak + 36} C${n(150 - w * 0.49)} ${strapPeak - 3} ${n(150 + w * 0.49)} ${strapPeak - 3} ${n(150 + w * 0.49)} ${strapPeak + 36} L${n(150 + w * 0.49)} ${topY + 18}`,
      "none",
      color.ink,
      1.3,
    );
    s += path(
      `M${x} ${topY} Q150 ${topY + 7} ${r} ${topY} L${r - 5} ${267 - bend} L${r - bend} 272 Q150 281 ${x + bend} 272 L${x + 5} ${267 - bend}Z`,
    );
    s += path(
      `M${x} ${topY} Q150 ${topY + 7} ${r} ${topY} L${r - 1} ${topY + 16} Q150 ${topY + 23} ${x + 1} ${topY + 16}Z`,
      color.light,
    );
    s += stitch(
      `M${x + 5} ${topY + 11} Q150 ${topY + 18} ${r - 5} ${topY + 11}`,
    );
    s += line(
      `M${x + 5} ${267 - bend} L${x + bend} ${267 - bend * 2} L${x + bend} 272 M${r - 5} ${267 - bend} L${r - bend} ${267 - bend * 2} L${r - bend} 272`,
    );
    s += path(
      `M${n(150 - w * 0.42)} ${topY + 15} L${n(150 - w * 0.42)} ${topY + 35} M${n(150 + w * 0.42)} ${topY + 15} L${n(150 + w * 0.42)} ${topY + 35}`,
      "none",
      color.ink,
      4,
    );
    s += stitch(
      `M${x + 13} ${topY + 28} L${x + 15} ${253 - bend} M${r - 13} ${topY + 28} L${r - 15} ${253 - bend}`,
    );
    return s;
  }

  function pillow(options) {
    const size = bounded(options.insert, 18, 10, 30),
      w = n(84 + (size - 18) * 1.15);
    const l = n(150 - w),
      r = n(150 + w),
      t = n(166 - w),
      b = n(166 + w);
    let s = path(
      `M${l} ${t} Q150 ${t + 14} ${r} ${t} Q${r - 12} 166 ${r} ${b} Q150 ${b - 12} ${l} ${b} Q${l + 12} 166 ${l} ${t}Z`,
    );
    s += path(
      `M${l + 8} ${t + 9} Q150 ${t + 21} ${r - 8} ${t + 9} Q${r - 20} 166 ${r - 8} ${b - 9} Q150 ${b - 20} ${l + 8} ${b - 9} Q${l + 19} 166 ${l + 8} ${t + 9}Z`,
      "none",
      color.seam,
      1,
      'stroke-dasharray="3 4"',
    );
    s += path(
      `M${l + 7} 158 Q150 174 ${r - 7} 158 L${r - 8} 178 Q150 190 ${l + 8} 178Z`,
      color.shade,
      "none",
    );
    s += path(`M${l + 7} 158 Q150 174 ${r - 7} 158`, "none", color.ink, 1.4);
    s += line(
      `M${l + 19} ${t + 22} L${l + 32} ${t + 36} M${r - 19} ${t + 22} L${r - 32} ${t + 36} M${l + 19} ${b - 22} L${l + 32} ${b - 36} M${r - 19} ${b - 22} L${r - 32} ${b - 36}`,
    );
    return s;
  }

  window.PatternArt = function (project, options = {}, compact = false) {
    if (!projects.has(project)) return "";
    if (!options || typeof options !== "object" || Array.isArray(options))
      options = {};
    let drawing;
    if (project === "generate" || project.endsWith("_skirt"))
      drawing = skirt(options, project === "generate" ? "gathered_skirt" : project);
    else if (project === "elastic_pants") drawing = pants(options);
    else if (project === "boxy_top") drawing = top(options);
    else if (project === "tote") drawing = tote(options);
    else drawing = pillow(options);
    const decor = compact
      ? ""
      : `${circle(239, 68, 3, "#cfc3e0")}${circle(54, 229, 2, "#b7a8cc")}${path("M251 214 v10 M246 219 h10", "none", "#a994bc", 1)}${path("M48 79 v6 M45 82 h6", "none", "#a994bc", 1)}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" class="garment-art" viewBox="0 0 300 320" aria-hidden="true" focusable="false"><ellipse cx="150" cy="286" rx="83" ry="8" fill="#5d4f73" opacity=".07"/>${decor}${drawing}</svg>`;
  };
})();
