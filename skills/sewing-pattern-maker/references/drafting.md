# How good patterns are actually made (and how to do it here)

## The professional pipeline
1. **Measurements** - body measurements (or a size chart). A body measurement is NOT a pattern dimension.
2. **Block / sloper** - a plain net shape (no seam allowance, minimal ease) drafted from measurements with
   geometric rules: bodice, sleeve, skirt, trouser. Software like Seamly2D/Valentina and FreeSewing do exactly
   this parametrically: every point is a formula of measurements, so changing a measurement redrafts the pattern.
3. **Style development** - add design ease, move/convert darts, slash-and-spread for fullness, add style lines,
   facings, pockets, closures.
4. **Truing + walking** - every pair of edges that will be sewn together is measured ALONG THE SEAM LINE (not the
   cut edge) and must match (or differ by a deliberate, stated amount of ease/gathering). Corners are trued so
   folded hems lie flat. Notches are placed at matching distances.
5. **Seam + hem allowances, grainlines, notches, labels, cut counts.**
6. **Test garment (muslin/toile)** - sewn in cheap fabric and fitted. No pattern is proven until this happens.
7. **Output** - tiled print-at-home PDF with a test square, page map and alignment marks, plus instructions.

patternkit covers 4, 5 and 7 mechanically. Steps 1-3 are your job; step 6 is the sewist's - always tell her.

## Rules that keep a draft honest
- Work in real inches. Draft the SEAM LINE; let `Piece.cutline()` add allowances.
- One `Report` check per sewn pair of edges, plus body checks: garment circumference = body + ease at bust /
  waist / hip; openings (neck, waist, hem, cuff) large enough to get into; pull-on waists >= hip + 1";
  woven neck opening without closure >= head circumference + 1".
- Never deliver a PDF if any check fails. Fix the draft.
- Curves: use `bez`/`quad`/`arc`; curve ends should meet seams at ~90 degrees at CF/CB/folds so the mirrored
  half joins smoothly (no points or dips at centre front/back).
- Hems and fold-over casings use kind="hem": the allowance is mirrored so it folds flat on tapered shapes.
- Curved hems: keep allowance <= 5/8". Straight hems 1-2".
- Pieces cut on the fold: the fold edge must be dead straight and on grain.
- Plain rectangles (straps, waistbands, ruffles, pillow panels, bias strips) go in `rects` as measurements,
  not printed pages - that is what careful indie pattern makers do to save paper.

## Ease (woven fabrics; add to BODY measurement)
| Area | Minimum wearing ease | Fitted | Semi-fitted | Loose | Oversized |
|---|---|---|---|---|---|
| Bust/chest | 2" | 2-3" | 3-5" | 5-8" | 8"+ |
| Waist (fitted waistline) | 1" | 1-1.5" | 2-4" | 4"+ | - |
| Hip | 2" | 2-3" | 3-4" | 4-6" | 6"+ |
| Upper arm | 2" | 2" | 3" | 4"+ | 5"+ |
| Crotch depth (rise) | 0.5" | 0.5-0.75" | 1" | 1-1.5" | 1.5"+ |
Knits: 0 to negative ease (pattern = body x 0.85-1.0 depending on stretch %); always ask stretch % and use
1/4"-3/8" seam allowances. This kit's tested drafts are for WOVENS.

## Seam allowance conventions
5/8" = big commercial patterns; 1/2" or 3/8" = most indie patterns (use 1/2" for beginners); 1/4" = knits,
serged seams, tight curves (necklines, armholes with facings/bindings), bag linings, quilting cottons crafts.

## Standard measurements to request (take over light clothing, tape snug not tight)
Tops/dresses: bust, high bust, waist, hip, shoulder width, back waist length (nape to waist), bicep, arm length,
neck. Bottoms: waist, hip, rise (sitting on a hard chair: waist to seat), crotch length (front waist through legs
to back waist), outseam or inseam, thigh. Always ask where she wants the garment to end (finished length).
Home items: the object's own dimensions (pillow insert size, table size, window size, laptop size).

## Working from a picture
A photo tells you the STYLE, not the SIZE. Procedure:
1. Describe what you see back to her: garment type, silhouette, where seams/darts/gathers are, closures, neckline,
   sleeve type, length relative to the body (hip / knee / mid-calf), likely fabric type (woven/knit, drape).
2. State plainly what the photo cannot show (back view, inside construction, exact ease, closure hidden side).
   Ask or state assumptions.
3. Estimate proportions against body landmarks (shoulder width, waist position, knee) and convert to numbers
   using HER measurements - e.g. "hem hits mid-knee" -> skirt length = waist-to-knee measurement.
4. Pick the nearest tested draft, or draft new pieces from a block with the rules above.
5. Say honestly how close a match to expect: silhouette and proportions - yes; identical drape - depends on
   fabric; complex tailoring (jackets, corsetry, bias-cut gowns) - beyond what can be promised unverified.
Never claim the pattern "perfectly matches" a photo. Say what was matched and what was assumed.

## Complexity ladder (be honest about confidence)
- High confidence (geometry is simple, checks are complete): bags, pouches, pillow covers, aprons, napkins,
  scrunchies, elastic-waist skirts (gathered, tiered, circle), pull-on pants/shorts, simple wrap skirts, boxy
  kimono-sleeve tops, ponchos, simple curtains.
- Medium (draft from blocks; needs a muslin): darted skirts, A-line/shift dresses, set-in sleeves, shirts,
  zipped trousers. Extra checks: sleeve cap length vs armhole (cap ease 0-1.25" woven), dart legs equal length,
  neckline/armhole facings match their garment edges, collar length = neckline length.
- Low (do not promise fit): tailored jackets, bras/corsetry, swimwear, bias evening wear, fitted knit
  activewear. Offer a starting draft labelled experimental, or recommend a tested commercial pattern.
