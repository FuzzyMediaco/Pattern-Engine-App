"""Base instruction text for the tested drafts, with every number pulled from the draft.
Each step = (title, core text, extra explanation for beginners, tip).
  level 1-3 : core + beginner explanation + tip, full glossary and 'before you start'
  level 4-6 : core + tip, short glossary
  level 7-10: core only
This gives a correct, complete booklet with no writing effort. For levels 1-2 and 9-10 polish the
wording by hand following references/levels.md (see examples/make_examples.py for the two extremes).
"""
from patternkit import frac

BEGIN = [
    "Wash, dry and iron the fabric before cutting - it can shrink the first time it is washed.",
    "'Right side' = the side of the fabric that will show. 'Wrong side' = the back. 'Right sides together' means the two pretty sides face each other.",
    "The 'selvage' is the tightly woven finished edge along both long sides of the fabric. The grainline arrow on each piece must be parallel to it.",
    "Use a straight stitch, length 2.5, and sew backwards for 3 stitches at the start and end of every seam ('backstitch') so it cannot unravel.",
    "'Press' means iron. Pressing each seam as you go is what makes home sewing look professional."]
GLOSS = {
    "Seam allowance": "the strip between the stitching line and the cut edge. It is already included in this pattern.",
    "Finish (a seam)": "neaten the raw edges so they do not fray: zigzag stitch, serger/overlocker, or pinking shears.",
    "Grainline": "the direction of the lengthwise threads, parallel to the selvage.",
    "Notch": "a small mark on the edge of a piece. Matching notches on two pieces are pinned together.",
    "Casing": "a folded fabric tunnel that elastic is threaded through.",
    "Edgestitch": "a straight stitch about 1/8 inch from a fold or seam.",
    "Staystitch": "a row of ordinary stitching through ONE layer, just inside the seam allowance, that stops a curved edge stretching.",
    "Dart": "a stitched fold that tapers to a point; it shapes flat fabric over a curve of the body.",
    "Interfacing": "a supporting material ironed (fusible) or sewn to the wrong side to stiffen areas like waistbands and collars.",
    "Lining": "a separate inner layer of smooth fabric that hides the insides and helps the garment slide on.",
    "Baste": "sew with the longest stitch so it can be pulled out later; used to hold layers temporarily.",
    "Stitch in the ditch": "sew exactly in the groove of an existing seam so the stitches disappear.",
    "Understitch": "a row of stitching on the facing, close to the seam, through the facing and seam allowances, that keeps the facing from rolling out.",
    "Ease": "extra room beyond the body measurement so you can move.",
    "Clip": "small snips into a seam allowance (not through the stitching) so a curve can spread flat.",
    "Bias": "the diagonal direction of woven fabric; it stretches.",
}

def _build(title, level, desc, materials, steps, terms, before=()):
    out = []
    for s in steps:
        t, core, extra, tip = (list(s)+[None, None])[:4]
        text = core+((" "+extra) if extra and level <= 3 else "")
        st = dict(title=t, text=text)
        if tip and level <= 6: st["tip"] = tip
        out.append(st)
    meta = dict(title=title, level=level, description=desc, materials=materials, steps=out,
                before=(BEGIN if level <= 3 else [])+list(before))
    if level <= 6: meta["glossary"] = [(k, GLOSS[k]) for k in terms if level <= 3 or k not in ("Seam allowance", "Grainline", "Notch")]
    return meta

def pants(d, level, name="Pull-On Pants"):
    f = d["facts"]; sa = frac(f["sa"]); h = f["hem"]; c = f["casing"]
    steps = [
        ("Cut", "Fold the fabric lengthwise, right sides together, selvages even. Place Front and Back with grainlines parallel to the selvage, pin, and cut through both layers: 2 Fronts and 2 Backs, in mirrored pairs.",
         "Measure from each end of the grainline arrow to the selvage; the two numbers must be equal.", "One-way prints or velvet-like fabrics: point the tops of both pieces the same way."),
        ("Mark", "Snip 1/8 inch into the edge at every notch. One notch on the crotch curve = front, two = back.", "Chalk a B on the wrong side of each Back."),
        ("Inseams", f"Pin one Front to one Back along the inseam, right sides together, matching the notch. Stitch {sa} from the edge. Repeat for the second leg, making a left and a right.",
         "The inseam is the inner-leg edge.", "The two edges were drafted to the same length; if one seems longer, re-pin from both ends towards the middle."),
        ("Side seams", f"Pin and stitch each side seam at {sa}, matching the hip notches. Finish all four leg seams and press them towards the back."),
        ("Crotch seam", f"Turn one leg right side out and slide it inside the other, right sides together. Match inseams and notches around the U-shaped crotch edge. Stitch at {sa}, then stitch again 1/8 inch inside the allowance on the curve. Trim the curved part to 1/4 inch and finish.",
         "This is the seam that runs from the front waist, between the legs, to the back waist.", None),
        ("Waist casing", f"Press the top edge 1/4 inch to the wrong side, then fold down on the dotted waist line ({frac(c-0.25)}) and press. Edgestitch along the lower fold, leaving a 2 inch gap at centre back."),
        ("Elastic", f"Cut {frac(f['elastic_len'])} of {frac(f['elastic'])} elastic. Thread it through with a safety pin, overlap the ends 1 inch, try on, adjust, then zigzag the overlap and stitch the gap closed."),
        ("Hem", f"Try on and check length. Press the leg edge up 1/4 inch, then up on the dotted hem line ({frac(h-0.25)}); edgestitch along the upper fold.",
         None, "The hem allowance is shaped as a mirror image of the leg so it lies flat when folded."),
        ("Press", "Give everything a final press.")]
    return _build(name, level, f"Relaxed pull-on woven pants with a fold-over elastic waist, drafted to the measurements below with {frac(f['ease'])} of ease at the hip. Seam allowance {sa} included.",
                  ["Fabric type: light to medium woven - poplin, lawn, flannel, chambray, linen, double gauze. Not for stretch knits.",
                   f"{frac(f['elastic'])} wide elastic, {frac(f['elastic_len'])} long.", "All-purpose polyester thread, universal needle 80/12, safety pin."],
                  steps, ["Seam allowance", "Grainline", "Notch", "Finish (a seam)", "Casing", "Edgestitch", "Ease"])

def circle_skirt(d, level, name="Circle Skirt"):
    f = d["facts"]; sa = frac(f["sa"])
    seams = "the two side seams" if f["n"] == 2 else "the centre back seam"
    steps = [
        ("Cut", f"Cut the Skirt piece {f['n']} time{'s' if f['n'] > 1 else ''} with its straight marked edge on a fabric fold" + (" (fold the fabric CROSSWISE, cut end to cut end, because the piece is wider than half the fabric)" if f["crosswise"] else "") +
         f". Cut one waistband strip {frac(f['band_w'])} x {frac(f['band_len'])}.", "Do not cut along the fold edge - when you unfold it you have one big piece."),
        ("Staystitch the waist", "Stitch 3/8 inch from the curved waist edge of each skirt piece, through one layer.", "The waist curve is cut on the bias and stretches easily; this row of stitching holds it to size."),
        ("Seams", f"Right sides together, stitch {seams} at {sa}. Finish and press open."),
        ("Waistband", f"Stitch the short ends of the band right sides together at {sa}, leaving a 1 1/4 inch gap in one half of the seam. Press open. Fold the band in half lengthwise, wrong sides together, and baste the raw edges together."),
        ("Attach", f"Mark the band and the skirt waist in quarters. Pin the band to the right side of the skirt waist, raw edges even, quarter marks matching, gap facing the inside. Stitch at {sa}, finish the seam, press it down.",
         None, "The skirt waist and the band were drafted to the same length - if one seems longer, it has stretched; ease it back in."),
        ("Elastic", f"Thread {frac(f['elastic_len'])} of {frac(f['elastic'])} elastic through the gap, overlap 1 inch, try on, zigzag the overlap, close the gap."),
        ("Hem", f"Hang the skirt for 24 hours, then trim the hem level. Press up 1/4 inch twice ({frac(f['hem'])} allowance) and stitch.", "Parts of a circle hem are on the bias and drop; hanging lets that happen before you hem.", "Sew slowly and do not pull the fabric; pulling makes a wavy hem.")]
    return _build(name, level, f"Pull-on {f['fullness']} circle skirt, {frac(f['length'])} long, with an elastic casing waistband. Seam allowance {sa} included.",
                  ["Fabric type: light to medium woven with drape - lawn, challis, crepe, poplin, chambray.", f"{frac(f['elastic'])} elastic, {frac(f['elastic_len'])}.", "Thread, universal needle 70/10-80/12."],
                  steps, ["Seam allowance", "Grainline", "Notch", "Staystitch", "Finish (a seam)", "Baste", "Casing", "Bias"])

def aline_skirt(d, level, name="A-Line Skirt"):
    f = d["facts"]; sa = frac(f["sa"]); cb = frac(f["cb_sa"]); z = f["zip_len"]; L = f["lined"]
    steps = [
        ("Cut", "Main fabric: Front x1 with the centre edge on a fold; Back x2 (fold fabric right sides together and cut both layers). "
                f"Waistband x1, {frac(f['band_w'])} x {frac(f['band_len'])}, plus the same in fusible interfacing." +
         (" Lining: Front x1 on fold and Back x2, but cut the bottom along the DOTTED hem line so the lining is shorter." if L else "")),
        ("Mark", "Snip the notches. Mark each dart: snip 1/8 inch at the two ends of the V on the waist edge and push a pin through the point; chalk the lines on the wrong side.",
         None, "Mark darts on both layers before unpinning the paper."),
        ("Staystitch", "Stitch 3/8 inch from the waist edge of each main-fabric piece, through one layer.", "This stops the curved waist stretching while you work."),
        ("Darts", "Fold each dart right sides together so its two lines match. Stitch from the waist edge to the point, sewing the last few stitches right on the fold. Tie the thread ends at the point. Press darts towards the centre.",
         "A dart is a tapered fold that makes flat fabric curve over the hip.", "Do not backstitch at the point - it makes a dimple."),
        ("Centre back seam and zip", f"Finish the two centre back edges separately. Right sides together, stitch the centre back seam at {cb} from the hem up to the notch; baste (longest stitch) from the notch to the waist. Press open. "
                                     f"Centre the closed {z} inch zipper face down over the basted part, top stop 3/4 inch below the waist edge; pin, and with a zipper foot stitch down one side, across below the bottom stop, and up the other. Remove the basting.",
         None, "An invisible zipper is the alternative: insert it before sewing the seam below it, using an invisible-zipper foot."),
        ("Side seams", f"Right sides together, match hip notches, stitch at {sa}. Finish and press open." , None, "Clip the seam allowance at the hip curve if it will not lie flat.")]
    if L:
        steps += [
            ("Sew the lining", f"Fold the lining darts as pleats (do not stitch them to a point) and baste across them at the waist, folded the opposite way to the skirt darts. Stitch the lining centre back seam from the notch to the hem and the side seams at {sa}; finish.",
             "Pleats instead of darts give the lining a little extra room so it never pulls on the skirt."),
            ("Join lining to skirt", "Slip the lining inside the skirt, wrong sides together, seams matching. Baste together around the waist at 3/8 inch. Fold under the lining edges beside the zipper and hand-stitch them to the zipper tape.")]
    steps += [
        ("Waistband", f"Fuse interfacing to the wrong side of the band. Press one long edge {sa} to the wrong side. Pin the other long edge to the skirt waist, right sides together: the band extends {sa} past one back edge and {frac(1.25+f['sa'])} past the other (the underlap). Stitch at {sa}. "
                      "Fold the band in half right sides together and stitch across both short ends; trim, turn right side out. The pressed edge now covers the waist seam inside: pin, and stitch in the ditch from the outside. Sew on a hook and bar or a button.",
         None, "Check the fit before stitching the band: pin the skirt closed and try it on."),
        ("Hem", f"Press the skirt hem up 1/4 inch, then up on the dotted line ({frac(f['hem']-0.25)}). Stitch by machine close to the upper fold, or by hand with a blind hem." +
         (" Hem the lining separately: turn up 1/2 inch twice and stitch. It finishes 1 inch shorter than the skirt." if L else ""))]
    mats = ["Fabric type: medium-weight woven with some body - cotton twill, denim, linen, corduroy, wool or poly suiting, sateen.",
            f"{z} inch zipper, 1/4 yard lightweight fusible interfacing, hook and bar or button, all-purpose thread, universal needle 80/12."]
    if L: mats.insert(1, "Lining: the same amount as the main fabric, slightly less - Bemberg/cupro rayon or polyester lining for wool and suiting; cotton lawn or batiste under cotton and linen. Use a fine 70/10 needle for lining.")
    return _build(name, level, f"Fitted-waist skirt with waist darts, centre back zipper and a straight waistband{', fully lined' if L else ''}. Drafted to the measurements below. Seam allowance {sa} ({cb} at centre back) included.",
                  mats, steps, ["Seam allowance", "Grainline", "Notch", "Staystitch", "Dart", "Baste", "Finish (a seam)", "Interfacing", "Lining", "Stitch in the ditch", "Clip", "Ease"])

def tote(d, level, name="Tote Bag"):
    f = d["facts"]; sa = frac(f["sa"]); th = f["top_hem"]
    steps = [
        ("Cut", f"Cut 2 Bag Body pieces, grainline parallel to the selvage. Cut 2 straps {frac(f['strap_cut_w'])} x {frac(f['strap_cut_len'])}. Snip the two strap notches on each top edge."),
        ("Straps", f"Press each strap in half lengthwise, open, press both long edges in to the crease, fold again: {frac(f['strap_w'])} wide, four layers. Edgestitch both long edges."),
        ("Sides and bottom", f"Finish the side, bottom and cut-out edges. Right sides together, stitch both sides and the bottom at {sa}, leaving the corner cut-outs open. Press seams open."),
        ("Box the corners", f"Flatten each corner so the side seam sits on the bottom seam and the cut-out edges form one straight line. Stitch across at {sa}, twice.", None, f"The stitched line should measure {frac(f['box'])} between the folds."),
        ("Top hem and straps", f"Press the top edge 1/2 inch to the wrong side, then down again on the dotted line ({frac(th-0.5)}). Tuck each strap end 1 1/2 inches under the hem at a notch, strap hanging down. Stitch around close to the lower fold. Flip the straps up and stitch around again 1/8 inch from the top edge."),
        ("Finish", "Turn right side out and press.")]
    return _build(name, level, f"Flat-bottomed tote, {frac(f['width'])} wide x {frac(f['height'])} tall x {frac(f['depth'])} deep. Seam allowance {sa} included.",
                  ["Fabric type: medium to heavy woven - canvas, duck, denim, home-decor cotton.", "All-purpose or heavy-duty polyester thread, needle 90/14 (jeans needle for denim)."],
                  steps, ["Seam allowance", "Grainline", "Notch", "Finish (a seam)", "Edgestitch"])

def envelope_pillow(d, level, name="Envelope Pillow Cover"):
    f = d["facts"]; sa = frac(f["sa"])
    steps = [
        ("Cut", "Measure, mark and cut the three rectangles in the cutting list. There are no paper pieces."),
        ("Hem the backs", f"On one long edge of each Back, press {frac(f['back_hem']/2)} to the wrong side twice and stitch close to the inner fold."),
        ("Layer", "Lay the Front right side up. Place both Backs on top right side down, raw edges matching the Front's edges, hemmed edges overlapping across the middle. Pin all round.",
         f"The two hemmed edges overlap each other by {frac(f['overlap'])}; that overlap is the opening."),
        ("Stitch", f"Stitch all the way round at {sa}, pivoting at the corners. Trim the corners diagonally, close to but not through the stitching. Finish the edges.", None, "Stitch twice over the points where the backs overlap - they take the strain."),
        ("Turn", "Turn right side out through the opening, push the corners out, press, and insert the pillow form.")]
    return _build(name, level, f"Removable cover for a {frac(f['insert'])} square pillow insert with an overlapping (envelope) back - no zipper. Seam allowance {sa} included.",
                  ["Fabric type: medium woven - quilting cotton, canvas, linen, home-decor fabric. About 5/8 yard for an 18 inch pillow.",
                   f"{frac(f['insert'])} pillow insert (or make one: two squares of muslin stuffed with polyester fiberfill).", "Thread, universal needle 80/12."],
                  steps, ["Seam allowance", "Finish (a seam)"])

def boxy_top(d, level, name="Boxy Top"):
    f = d["facts"]; sa = frac(f["sa"]); ns = frac(f["neck_sa"])
    steps = [
        ("Cut", "Cut Front, Back and both Neck Facings, each once with its marked edge on a fabric fold. Cut both facings again in lightweight fusible interfacing. Snip the notches: one = front, two = back.",
         "Refold the fabric for each piece so only as much is folded as the piece needs."),
        ("Staystitch the necklines", "Stitch 1/4 inch from the neck edge of the Front and Back, through one layer, from the shoulder to the centre on each side.",
         "The neckline is curved and stretches out of shape easily; this row of stitching holds it."),
        ("Interface the facings", "Fuse the interfacing to the wrong side of each facing, following the interfacing instructions.", None, "Press down and lift; do not slide the iron."),
        ("Shoulder seams", f"Right sides together, stitch Front to Back along each shoulder and top-of-sleeve edge at {sa}, matching notches. Finish the seams and press them towards the back."),
        ("Join the facings", f"Right sides together, stitch the Front Facing to the Back Facing at the two short shoulder ends at {sa}. Press open. Finish the long outer edge with a zigzag or serger."),
        ("Face the neck", f"Pin the facing ring to the neckline, right sides together, shoulder seams and notches matching. Stitch at {ns}. Clip the seam allowance every 1/2 inch around the curve, stopping just short of the stitching.",
         "Clipping lets the curved seam spread so the neckline lies flat when turned.", f"The neck seam is {ns}, narrower than the other seams, so the curve turns smoothly."),
        ("Understitch and turn", "Press the facing and both seam allowances away from the top. Stitch on the facing 1/8 inch from the seam, through the facing and the seam allowances only. Turn the facing to the inside, press, and stitch it to the shoulder seam allowances to hold it down.",
         "Understitching stops the facing rolling to the outside."),
        ("Side seams", f"Right sides together, stitch each underarm and side seam in one pass at {sa}, matching notches. Clip the underarm curve, finish, press towards the back."),
        ("Sleeve hems", f"Press each sleeve edge 1/4 inch to the wrong side, then up on the dotted line ({frac(f['sleeve_hem']-0.25)}). Stitch close to the inner fold."),
        ("Hem", f"Try on and check length. Press the bottom edge up 1/4 inch, then up on the dotted line ({frac(f['hem']-0.25)}), and stitch.")]
    return _build(name, level, f"Loose pull-on woven top with short cut-on sleeves and a faced scoop neck. No darts, zips or buttons. Drafted to the measurements below with {frac(f['ease'])} of ease at the bust. Seam allowance {sa} ({ns} at the neck) included.",
                  ["Fabric type: light to medium woven with some drape - lawn, voile, double gauze, poplin, chambray, linen, rayon challis, crepe. Not for stretch knits.",
                   "1/4 yard lightweight fusible interfacing. All-purpose thread, universal needle 70/10 or 80/12."],
                  steps, ["Seam allowance", "Grainline", "Notch", "Staystitch", "Interfacing", "Finish (a seam)", "Clip", "Understitch", "Ease"])

def gathered_skirt(d, level, name="Gathered Skirt"):
    f = d["facts"]; sa = frac(f["sa"]); P = f["pockets"]
    steps = [("Cut", f"Measure, mark and cut two skirt panels {frac(f['panel_w'])} across the fabric x {frac(f['panel_h'])} along the selvage." + (" Cut 4 Pockets from the paper piece: two pairs, each pair cut with the fabric folded right sides together." if P else ""))]
    if P:
        steps += [
            ("Mark the pockets", f"On both side edges of each panel, chalk a mark {frac(f['pocket_top'])} down from the top edge. Snip the two notches on each pocket's straight edge."),
            ("Attach the pockets", f"Pin one pocket to each panel side edge, right sides together, straight edges even, top of the pocket at your chalk mark. Stitch at 3/8 inch. Finish the seam and press each pocket outward, away from the panel.",
             "You now have two panels, each with a pocket 'ear' on both sides.", "3/8 inch here (less than the side seam) hides this seam inside the pocket."),
            ("Side seams", f"Pin the two panels right sides together, pockets matching. Stitch each side at {sa}: from the top down to the first pocket notch, pivot with the needle down, stitch around the curved pocket edge, pivot at the second notch, and continue down to the hem. Finish the seams; press the pockets towards the front.",
             "Pivot means: stop with the needle down in the fabric, lift the presser foot, turn the fabric, lower the foot.", "Backstitch at both notches - they take the strain of hands going in and out.")]
    else:
        steps += [("Side seams", f"Pin the two panels right sides together and stitch both side seams at {sa}. Finish and press.")]
    steps += [
        ("Waist casing", f"Press the top edge 1/4 inch to the wrong side, then down {frac(f['casing']-0.25)} and press. Edgestitch along the lower fold, leaving a 2 inch gap at one side seam." + (" Keep the pocket tops out of the way; they sit below the casing." if P else "")),
        ("Elastic", f"Thread {frac(f['elastic_len'])} of {frac(f['elastic'])} elastic through with a safety pin, overlap 1 inch, try on, zigzag the overlap, close the gap. Spread the gathers evenly and stitch through the casing at each side seam to stop the elastic twisting."),
        ("Hem", f"Press the bottom edge up 1/4 inch, then {frac(f['hem']-0.25)}, and stitch close to the inner fold.")]
    return _build(name, level, f"Pull-on gathered skirt, {frac(f['length'])} long, made from two rectangles with a fold-over elastic waist{' and in-seam pockets' if P else ''}. Seam allowance {sa} included.",
                  ["Fabric type: light to medium woven - lawn, voile, poplin, double gauze, chambray, rayon challis, lightweight linen.",
                   f"{frac(f['elastic'])} elastic, {frac(f['elastic_len'])}. All-purpose thread, universal needle 80/12, safety pin."],
                  steps, ["Seam allowance", "Grainline", "Notch", "Finish (a seam)", "Casing", "Edgestitch"])

BUILDERS = dict(boxy_top=boxy_top, gathered_skirt=gathered_skirt, elastic_pants=pants, circle_skirt=circle_skirt, aline_skirt=aline_skirt, tote=tote, envelope_pillow=envelope_pillow)
