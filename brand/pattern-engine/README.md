# Pattern Engine — approved octopus brand assets

This folder contains the approved **abstract, looping octopus** symbol for Pattern Engine and derived application-ready assets. The signature oversized head loop, two side curls and left-leaning lower loop are retained from the selected design (not a redraw).

## Source of truth

- `icon-primary.svg`: **master mark**, mauve `#994665`, transparent background. The source mark was traced from the approved 1254 × 1254 reference image with ~1 px precision. SVG is scalable; the original remains the visual reference for approval.
- `icon-on-white.svg`: primary white-background application icon.
- `icon-on-cream.svg`: warm off-white option for editorial surfaces.
- `icon-on-plum.svg`: reversed icon for dark surfaces.
- `icon-plum.svg`, `icon-white.svg`: one-color transparent variants.
- `wordmark-horizontal.svg`, `wordmark-horizontal-on-white.svg`, `wordmark-horizontal-reversed.svg`, `wordmark-stacked.svg`: icon + outlined **Pattern Engine** wordmark. Text outlines are derived from Inter Display Bold to remain portable. The actual app currently uses Outfit; a future refined typography pass can harmonize the two.
- `favicon.svg` and `favicon-32.png`, `favicon-48.png`: small format.
- `pwa-192.png`, `pwa-512.png`: opaque-white conventional PWA icons.
- `pwa-maskable-512.png`: white safe-area icon for platform masking (reduced mark footprint).
- `apple-touch-icon-180.png`: iOS home screen image.
- `icon-primary-1024.png`: transparent PNG; `icon-on-white-1024.png`, `icon-on-cream-1024.png`, `icon-on-plum-1024.png`: large raster exports.
- `wordmark-horizontal-1600.png`, `wordmark-reversed-1600.png`: ready-made horizontal logo exports.

## Brand colors

| Role | Hex |
| --- | --- |
| Approved octopus mauve | `#994665` |
| Deep ink | `#271C24` |
| White | `#FFFFFF` |
| Soft cream | `#FBF7F4` |
| In-app mauve reference | `#9D5C7A` |

## PWA usage

When ready to adopt these assets in the application manifest, copy/rename them to the web app's desired `public/` paths and update the manifest and `index.html`. These are **brand assets only** and do not replace existing production icons or modify app behavior as part of this commit.

```json
{
  "icons": [
    { "src": "/pwa-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/pwa-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/pwa-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

## Notes

- Vector traces retain the approved graphic's silhouette without fabric icons, gradients, or facial features.
- Use `icon-on-white.svg` for white backgrounds; use `icon-primary.svg` on transparent backgrounds; use `icon-on-plum.svg` for dark fields.
- The 512px maskable image has added safe space to prevent tentacles getting cropped by Android platform masks.
- The original PNG has minor baked-in anti-alias/color variation; all production outputs use a single brand color for consistency.
