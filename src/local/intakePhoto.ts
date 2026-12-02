import { suggestPhotoColor } from './photoColor';
interface SilhouetteHint {
  alternatives?: Array<{ category: string; score: number }>;
}

type VisionWindow = Window & {
  PatternVision?: { interpret: (src: HTMLImageElement) => Promise<SilhouetteHint> };
};
const hintNames: Record<string, string[]> = {
  skirt: ['Gathered skirt', 'Circle skirt'],
  bag: ['Boxed tote bag', 'Backpack'],
  pouch: ['Zipper pouch', 'Tool roll'],
  pillow: ['Envelope cushion'],
  octopus: ['Octopus plush'],
  plush_animal: ['Flat animal plush', 'Shark plush'],
  softie: ['Flat animal plush', 'Octopus plush'],
  top: ['T-shirt', 'Sweatshirt'],
  pants: ['Joggers'],
  robe: ['Kimono robe'],
};

interface PhotoAnalysis {
  description: string;
  readable?: boolean;
  suggestions: string[];
  color?: string;
}

function sampleColor(img: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 64 / Math.max(img.naturalWidth, img.naturalHeight));
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return;
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return suggestPhotoColor(data, canvas.width, canvas.height);
}

export async function describeReferencePhoto(base64: string, mimeType: string): Promise<PhotoAnalysis> {
  if (!/^image\/(?:jpeg|png|webp|gif|avif|bmp)$/i.test(mimeType))
    return {
      description:
        'This photo format could not be sampled. Use a JPEG, PNG or WebP, or name the construction to continue.',
      suggestions: [],
    };
  try {
    // Reuse the earlier studio's local silhouette analysis. Its approximate physical size is intentionally unused.
    await import('../../archive/pattern-engine/web/vision.js');
    const img = new Image();
    img.src = `data:${mimeType};base64,${base64}`;
    await img.decode();
    const color = sampleColor(img);
    const result = await (window as VisionWindow).PatternVision!.interpret(img);
    const suggestions = [
      ...new Set((result.alternatives || []).flatMap((a) => hintNames[a.category] || [])),
    ].slice(0, 3);
    return {
      description:
        (color ? `Suggested fabric color: ${color}. ` : '') +
        (suggestions.length
          ? `The photo’s outline suggests ${suggestions.map((s) => s.toLowerCase()).join(' or ')}. Confirm the construction and enter real-world measurements.`
          : 'The photo has no clear matching outline. Name the construction and enter real-world measurements.'),
      color,
      suggestions,
      readable:true,
    };
  } catch {
    return {
      description:
        'The photo could not be sampled on this device. Name the construction or choose another image.',
      suggestions: [],
    };
  }
}
