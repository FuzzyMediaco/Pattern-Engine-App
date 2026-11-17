# Pattern Engine 3 architecture

The browser and Cloudflare Worker import the same drafting and PDF modules. Browser generation never calls the server. The standalone HTML embeds the compiled browser bundle and CSS and starts after its application DOM exists. It requires no external assets, server, API key or AI model.

The construction registry defines required measurements and bounded style options. Body measurements start blank. All internal lengths are millimetres; angle measurements use degrees. UI unit changes convert display values without changing internal measurements. Style percentages are converted to FreeSewing ratios at the adapter boundary.

FreeSewing supplies measured jacket, shirt, sweatshirt, hoodie, trouser, skirt, top and several toy algorithms. Custom code supplies the wrap robe, knit glove, flat-sewn animal, tote, cushion and geometric-piece editor. Closed contours use Clipper offsets for seam allowances. Fold edges omit their allowance. Resolved FreeSewing cutlists refresh inherited block annotations before rendering. Cutting outlines are solid; stitching and construction lines are dashed.

PDFKit and svg-to-pdfkit create vector PDFs. The exporter strips unsupported descendant CSS selectors and stylesheet comments inside its isolated SVG rendering; failing to normalize these creates filled black shapes. Every pattern millimetre maps to 72/25.4 PDF points. Tiles are calculated per piece, with 5 mm overlap and an inner trim line. The first sheet carries an exact 100 mm square and four-inch line. Guides and sheet maps precede pattern sheets. Generation yields between sheets, and cancellation never offers an unfinished PDF.

Browser-local state preserves partially entered measurements. Saves and project JSON exports are explicit. Photo references remain local blob URLs and do not infer unmeasured geometry. The generation workflow has no origin allowlist, iframe-origin rejection or preview-only server mode. Invalid measurements get actionable field errors; infrastructure errors are not suppressed as success.

The Worker serves the app, standalone download, health and catalog endpoints, geometry JSON and server-generated PDFs. Requests are bounded to 96 KB, generation inputs are allowlisted by construction, and raw measurements are not logged. There are no production secrets or storage bindings. The health endpoint reports a build source revision when supplied by the release process.

Historical Python and v2 browser files remain available for reference and are not part of the production runtime.
