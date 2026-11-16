# Functionality and limits

| Experience | Implemented behavior | Limit |
| --- | --- | --- |
| Miette studio interface | Original-source blush/mauve palette, 440 px mobile studio frame, floating navigation, glass/solid surface option, and Petal/Mauve/Oat concept colors | This is an adapted app, not a byte-identical clone; color is local visual intent and never changes drafting geometry |
| Find my idea | Category-led questions recommend supported projects | Recommendations are selected from deterministic rules; they are not newly invented sewing geometry |
| Reference photo | Local image selection/drag-and-drop; in-browser silhouette classification suggests the closest of the seven drafts; preserve-detail chips and notes help refine the brief | Classification is local geometry scoring (not an LLM or cloud vision API). No measurement extraction from photos, no garment reconstruction, and the image is never uploaded |
| Component builder | Tap/drag supported starting-shape tiles, then change real design options and the illustrative preview | Decorative preview is not the pattern itself; unsupported collars, sleeves, closures, and other features do not silently alter engine output |
| Sewing chat | Offline rule-based sewing guidance and draft suggestions | Not an LLM; no external AI API integration and no promise to understand arbitrary requests |
| Measurement workspace | Required and optional fields come from the design catalog; inches/centimeters supported | Adult garment measurement ranges are bounded; no custom-fit guarantee or pediatric drafting system |
| Experience levels | Five presets and exact engine levels 1–10 alter instruction detail | Higher levels do not unlock extra garment types or change geometry |
| Computed draft preview | Workspace tabs request and show measured outlines, rectangle cutting list, level-specific instruction text, geometry-check results and main-fabric estimate | Geometry-only schematic, not to scale; omits notches/darts/fold marks; not a raster-verified PDF or cutting template; coordinates are inches |
| PDF printing | Checked Letter/A4 PDF, instructions, cutting plan, scale test, page map and tiled pieces where needed | No A0/large-format export or general SVG export; printer settings must still be physically checked; rectangle-only projects have no tiles/check page |
| My Studio | Browser-local saved projects, update/open/rename/delete/copy, JSON export/import and paste import and paste-backup restoration | No accounts, database, encryption, cross-device synchronization, or cloud backups |

## Draft library

| Draft | Useful choices | Construction limits |
| --- | --- | --- |
| Elastic-waist pants | Ease, leg opening, measurements including optional crotch length | Woven pull-on pants; no fly, fitted waistband, or tailoring |
| Circle skirt | Full or half circle, measured length | Elastic pull-on construction; fabric-width limits apply; bias hem needs hanging and leveling |
| Gathered skirt | Fullness ratio, optional in-seam pockets | Elastic waist; no arbitrary pocket shapes or closures |
| A-line skirt | Flare, optional lining | Fitted skirt construction has measurement and geometry constraints |
| Boxy top | Ease and body measurements | Woven pullover with cut-on sleeves and faced neckline; no set-in sleeve or collar system |
| Tote | Width, height, depth, strap length | Boxed-bottom tote; no arbitrary zip, lining, or hardware system |
| Envelope pillow | Square insert size | Rectangle cutting list with overlapping back; no stuffing or toy construction |

The quiz includes Clothing, Accessories, Gifts, and Home/decor as requested in the later Miette direction. The attached original HTML used a shorter four-step garment/vibe/color/experience quiz; the category-first expansion came later in the source conversation. See [the comparison](MIETTE-COMPARISON.md). Many items within those categories are outside this engine's seven drafts: dresses, jackets, hats, scrunchies, zip pouches, stuffed animals, baby garments, quilts, curtains, baskets, and table linens are not implemented as new patterns. The app should say so and offer supported alternatives where useful.

## What “checked” means

The engine evaluates its encoded seam, dimension, self-intersection, and layout assertions. For tiled PDFs, raster verification checks a 4-inch test square and the overall width and height of each printed piece after tile reassembly. It does not re-measure every internal curve point or seam from the rendered PDF, and it cannot calibrate a physical printer. Those checks detect specific mathematical errors. They do not establish comfort, real-world body fit, drape, fabric behavior, construction clarity, or the suitability of every material. All original designs were unsewn at handoff. Use a test garment and, for tiled patterns, a measured printed test square.

Envelope pillows and gathered skirts without pockets consist entirely of rectangles. Their PDFs contain measured cutting plans and instructions, with no tiled outlines or scale-check page. Measure the specified rectangles onto the fabric. Fabric layout/yardage planning covers the main fabric; lining and interfacing quantities remain additional requirements described in the booklet.

The supplied source's confidence claims are preserved inside its untouched archive. The combined app and documentation use narrower language: computational checks passed for a requested output, with physical sewing validation still outstanding.

## Deliberately absent integrations

There are no live LLM, cloud vision API, image generation, account, payment, analytics, email, or cloud project-database integrations in this build. Local silhouette classification for the photo route runs entirely in the browser against the seven allowlisted drafts. There are no hidden demo downloads presented as the user's generated pattern. Requests that cannot be checked should stop with an explanation rather than return an illustrative pattern for cutting.
