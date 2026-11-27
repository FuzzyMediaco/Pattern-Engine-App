// Several swatches can lead to the same fabric-color name under different lighting.
const swatches: [string, number, number, number][] = [
  ['black', 18, 18, 18],
  ['charcoal', 62, 62, 62],
  ['gray', 128, 128, 128],
  ['gray', 190, 190, 190],
  ['white', 248, 248, 248],
  ['cream', 248, 235, 199],
  ['beige', 216, 198, 171],
  ['tan', 192, 153, 111],
  ['brown', 108, 68, 42],
  ['red', 235, 35, 39],
  ['red', 166, 46, 52],
  ['burgundy', 103, 27, 53],
  ['coral', 238, 124, 108],
  ['orange', 247, 125, 35],
  ['orange', 199, 105, 51],
  ['yellow', 244, 220, 61],
  ['gold', 211, 165, 53],
  ['olive', 122, 128, 57],
  ['green', 28, 162, 65],
  ['green', 64, 119, 73],
  ['sage', 150, 175, 145],
  ['mint', 153, 226, 192],
  ['teal', 29, 151, 155],
  ['teal', 45, 106, 111],
  ['sky blue', 128, 186, 228],
  ['blue', 46, 99, 214],
  ['blue', 72, 112, 163],
  ['navy', 33, 47, 89],
  ['purple', 128, 56, 177],
  ['plum', 112, 57, 108],
  ['lavender', 182, 154, 218],
  ['pink', 228, 140, 181],
  ['pink', 240, 76, 160],
];

export function suggestPhotoColor(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): string | undefined {
  if (width < 1 || height < 1 || data.length !== width * height * 4) return;
  const buckets = new Map<number, { r: number; g: number; b: number; count: number; border: number }>();
  let opaque = 0,
    border = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 160) continue;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { r: 0, g: 0, b: 0, count: 0, border: 0 };
        buckets.set(key, bucket);
      }
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      bucket.count++;
      opaque++;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        bucket.border++;
        border++;
      }
    }
  }
  if (!opaque) return;
  const colors = [...buckets.values()].map((c) => ({
    ...c,
    r: c.r / c.count,
    g: c.g / c.count,
    b: c.b / c.count,
  }));
  // An approximately uniform perimeter commonly corresponds to a wall or tabletop.
  // A transparent perimeter has no background votes and never biases the result.
  const edge = colors.reduce((best, c) => (c.border > best.border ? c : best));
  const distance = (a: typeof edge, b: typeof edge) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
  const consistentBorder =
    border > 0 &&
    colors.filter((c) => distance(c, edge) < 48).reduce((n, c) => n + c.border, 0) >= border * 0.65;
  const foreground = consistentBorder ? colors.filter((c) => distance(c, edge) > 55) : colors;
  const foregroundCount = foreground.reduce((n, c) => n + c.count, 0);
  const candidates = foregroundCount >= Math.max(3, opaque * 0.01) ? foreground : colors;

  const votes = new Map<string, number>();
  for (const color of candidates) {
    let lowest = Infinity,
      name = '';
    for (const [label, r, g, b] of swatches) {
      const d = 2 * (color.r - r) ** 2 + 3 * (color.g - g) ** 2 + 2 * (color.b - b) ** 2;
      if (d < lowest) {
        lowest = d;
        name = label;
      }
    }
    votes.set(name, (votes.get(name) || 0) + color.count);
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
}
