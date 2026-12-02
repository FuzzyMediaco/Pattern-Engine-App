interface PhotoAnalysis {
  description: string;
  readable?: boolean;
  suggestions: string[];
  color?: string;
}

/** Keep a reference on the device and ask for design information that the
 * offline intake cannot infer reliably from pixels. */
export async function describeReferencePhoto(base64: string, mimeType: string): Promise<PhotoAnalysis> {
  if (!/^image\/(?:jpeg|png|webp|gif|avif|bmp)$/i.test(mimeType))
    return {
      description: 'This photo format could not be read. Choose a JPEG, PNG or WebP.',
      suggestions: [],
    };
  try {
    const image = new Image();
    image.src = `data:${mimeType};base64,${base64}`;
    await image.decode();
    return {
      description: 'Photo added. Describe the object and the features you want to use, then enter its real-world measurements.',
      suggestions: [],
      readable: true,
    };
  } catch {
    return {
      description: 'The photo could not be read on this device. Choose another image or describe the object.',
      suggestions: [],
    };
  }
}
