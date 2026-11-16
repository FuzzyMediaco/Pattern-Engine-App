"""Tested parametric drafts. Each returns a dict:
  pieces   - printed pattern pieces (patternkit.Piece)
  rects    - plain rectangles to measure-and-cut: (name, across_the_fabric, along_the_grain, count)
  report   - patternkit.Report with seam-matching / sizing checks
  measurements, finished - rows for the booklet
  warnings - things the sewist must be told
Edge labels switch wording at level <= 5 (plain) vs > 5 (standard terms).
Use these as templates when drafting a new style: build Edges, wrap them in
Pieces, and add a Report check for EVERY pair of edges that get sewn together.
"""
import math
from patternkit import (Edge, Piece, Report, bez, quad, arc, plen, flip_y, frac)

def _L(level, plain, std): return plain if level <= 5 else std

# ------------------------------------------------------------------ tote bag
def tote(width=14, height=15, depth=4, strap_len=24, strap_w=1.0, sa=0.5, top_hem=1.5, level=5):
    c = depth/2; Wp = width+depth; Hp = height+c
    lab = lambda p, s: _L(level, p, s)
    edges = [
        Edge("bottom", [(c, 0), (Wp-c, 0)], "seam", sa, lab("BOTTOM SEAM", "BOTTOM")),
        Edge("box_r", [(Wp-c, 0), (Wp-c, c), (Wp, c)], "seam", sa, None),
        Edge("side_r", [(Wp, c), (Wp, Hp)], "seam", sa, lab("SIDE SEAM", "SIDE")),
        Edge("top", [(Wp, Hp), (0, Hp)], "hem", top_hem, lab(f"TOP EDGE - fold down {frac(top_hem)} total along this dotted line", "TOP FOLD")),
        Edge("side_l", [(0, Hp), (0, c)], "seam", sa, lab("SIDE SEAM", "SIDE")),
        Edge("box_l", [(0, c), (c, c), (c, 0)], "seam", sa, None)]
    body = Piece("Bag Body", edges, cut="Cut 2", count=2, grain=((Wp/2+2.5, c+1.5), (Wp/2+2.5, Hp-1.5)),
                 notches=[("top", Wp/2-3, 1), ("top", Wp/2+3, 1)],
                 notes=[lab("Corner cut-outs make the flat bottom", "Boxed corners"),
                        lab("Notches on top edge = where straps go", "Notches = strap placement")])
    rep = Report()
    rep.match("Finished bag width (bottom seam)", body.edge_len("bottom"), width, 0.01)
    rep.match("Finished bag height (side seam)", body.edge_len("side_r"), height, 0.01)
    rep.match("Box-corner seam = bag depth (both cut-out sides together)", body.edge_len("box_r"), depth, 0.01)
    rep.match("Left and right side seams", body.edge_len("side_l"), body.edge_len("side_r"), 0.01)
    rects = [("Strap", strap_w*4, strap_len+3, 2)]
    return dict(pieces=[body], rects=rects, report=rep, warnings=[],
                measurements=[["Bag width", frac(width)], ["Bag height", frac(height)], ["Bag depth (flat bottom)", frac(depth)]],
                finished=[["Width x height x depth", f"{frac(width)} x {frac(height)} x {frac(depth)}"],
                          ["Strap", f"{frac(strap_w)} wide, {frac(strap_len)} long (visible part)"]],
                facts=dict(width=width, height=height, depth=depth, sa=sa, top_hem=top_hem, strap_w=strap_w,
                           strap_cut_w=strap_w*4, strap_cut_len=strap_len+3, box=depth))

# ------------------------------------------------------- envelope pillow cover
def envelope_pillow(insert=18, overlap=None, sa=0.5, back_hem=1.0, level=5):
    overlap = overlap or (4 if insert < 20 else 5)
    bh = insert/2+overlap/2
    rects = [("Front", insert+2*sa, insert+2*sa, 1), ("Back", insert+2*sa, bh+sa+back_hem, 2)]
    rep = Report()
    rep.match("Front finished size = pillow insert", rects[0][1]-2*sa, insert, 0.01)
    rep.match("Two backs overlap by", 2*(rects[1][2]-sa-back_hem)-insert, overlap, 0.01)
    return dict(pieces=[], rects=rects, report=rep, warnings=[],
                measurements=[["Pillow insert", f"{frac(insert)} square"]],
                finished=[["Cover", f"{frac(insert)} square (snug on a {frac(insert)} insert)"], ["Back overlap", frac(overlap)]],
                facts=dict(insert=insert, overlap=overlap, sa=sa, back_hem=back_hem))

# ---------------------------------------------------------------- circle skirt
def circle_skirt(waist=30, hip=40, length=22, fullness="full", elastic=1.0, sa=0.5, hem=0.5,
                 fabric_width=44, level=5):
    """Pull-on circle skirt with a separate elastic casing waistband.
    fullness 'full' = 2 pieces cut on fold (2 side seams); 'half' = 1 piece on fold (1 back seam)."""
    f = 1.0 if fullness == "full" else 0.5
    C = hip+2.0                         # waist opening must pass over the hips
    r = C/(2*math.pi*f); R = r+length
    lab = lambda p, s: _L(level, p, s)
    waist_pts = arc((0, 0), r, 0, -90); hem_pts = arc((0, 0), R, -90, 0)
    seam_name = "SIDE SEAM" if fullness == "full" else "CENTER BACK SEAM"
    edges = [Edge("waist", waist_pts, "seam", sa, lab("WAIST", "WAIST")),
             Edge("fold", [(0, -r), (0, -R)], "fold", 0, lab("PLACE THIS EDGE ON THE FABRIC FOLD - do not cut", "PLACE ON FOLD")),
             Edge("hem", hem_pts, "seam", hem, lab(f"HEM ({frac(hem)} allowance)", "HEM")),
             Edge("side", [(R, 0), (r, 0)], "seam", sa, seam_name)]
    n = 2 if fullness == "full" else 1
    ang = math.radians(-45)
    skirt = Piece("Skirt", edges, cut=f"Cut {n} on fold", count=n,
                  grain=((1.6, -r-2), (1.6, -R+2)),
                  notches=[("waist", plen(waist_pts)/2, 1)],
                  label_pos=((r+length*0.55)*math.cos(ang), (r+length*0.55)*math.sin(ang)),
                  notes=[lab("Curved top = waist, curved bottom = hem", f"{fullness} circle")])
    band_len = C+2*sa; band_w = 2*(elastic+0.25)+2*sa
    rep = Report()
    total_waist = n*2*skirt.edge_len("waist")
    rep.match("Skirt waist seam (all pieces) vs waistband seam", total_waist, band_len-2*sa, 0.0625)
    rep.at_least("Waist opening is big enough to pull over hips", total_waist, hip+1.0)
    rep.match("Finished length (waist seam to hem fold)", skirt.edge_len("side"), length, 0.01)
    rep.info("Hem circumference", f"{n*2*plen(hem_pts):.1f}\"")
    warn = []
    need = R+hem
    if need > fabric_width/2:
        warn.append(f"The piece is {need:.1f}\" from fold to hem, more than half of {fabric_width}\" fabric. "
                    f"Fold the fabric CROSSWISE (cut edge to cut edge) instead of lengthwise, or use wider fabric.")
    warn.append("Circle hems hang on the bias and stretch: let the skirt hang 24 hours before hemming, then re-level.")
    return dict(pieces=[skirt], rects=[("Waistband / elastic casing", band_w, band_len, 1)], report=rep, warnings=warn,
                measurements=[["Waist", frac(waist)], ["Hip (fullest part)", frac(hip)], ["Skirt length", frac(length)]],
                finished=[["Waist opening before elastic", frac(C)], ["Length", frac(length)],
                          ["Elastic to cut", f"{frac(waist-1)} of {frac(elastic)} elastic (waist minus 2\", plus 1\" overlap)"]],
                facts=dict(n=n, fullness=fullness, band_len=band_len, band_w=band_w, elastic_len=waist-1, elastic=elastic,
                           sa=sa, hem=hem, length=length, crosswise=need > fabric_width/2))

# ----------------------------------------------------------- elastic-waist pants
def elastic_pants(waist=30, hip=40, rise=10.5, outseam=40, hem_circ=20, ease=4.0, rise_ease=1.0,
                  crotch_length=None, elastic=1.0, sa=0.5, hem=1.25, level=5):
    """Pull-on woven pants / pajama pants / (short outseam) shorts.
    rise = body rise measured sitting (waist to chair seat). outseam = waist to hem at the side.
    crotch_length (optional) = body measurement front waist, through legs, to back waist."""
    lab = lambda p, s: _L(level, p, s)
    Hc = hip+ease; D = rise+rise_ease; L = outseam; casing = elastic+0.5
    leg = L-D
    if leg < 2.0:
        raise ValueError(f"Side length {frac(outseam)} is too short for a rise of {frac(rise)}: the leg would be under 2 inches. "
                         f"Use a side length of at least {frac(D+2)}.")
    if hem_circ < 10:
        raise ValueError("Leg opening is too small to get a foot through - use at least 10 inches around.")
    hem = min(hem, max(0.75, leg/2))               # short shorts get a shallower hem
    Wf = Hc/4-0.375; Wb = Hc/4+0.375
    Fx = hip/16+0.25; Bx = hip/8-0.25               # front = 1/16 hip, back = 1/8 hip: the classic proportions
    warn = ["Crotch fit is personal: sew a quick test pair in cheap fabric before cutting good fabric."]
    min_hem = (Wf+Fx+Wb+Bx)-0.8*leg                 # a leg cannot narrow faster than its length allows
    if hem_circ < min_hem:
        warn.append(f"Leg opening widened from {frac(hem_circ)} to {frac(math.ceil(min_hem*2)/2)}: a leg this short cannot taper that much from the thigh.")
        hem_circ = math.ceil(min_hem*2)/2
    # back hem is wider than front. On long legs by 1 in; on short legs by more, so both inseams
    # travel nearly the same distance sideways and can be made exactly equal in length.
    e = max(0.5, ((Wb+Bx)-(Wf+Fx))/2-0.02*leg)
    e = min(e, hem_circ/2-2.0)
    hf = hem_circ/2-e; hb = hem_circ/2+e
    t = max(0.0, min(1.0, (Wf+Fx-hf)/2))          # side taper, identical on front and back
    slant, back_rise = 0.75, 1.25

    def front():
        K = (Wf+Fx, D); hi = (t+hf, L)
        crotch = [(Wf, 0)]+bez((Wf, max(D-1.5*Fx, 0.3*D)), (Wf, D-0.45*Fx), (Wf+0.35*Fx, D), K)
        inseam = quad(K, (hi[0]+0.15*(K[0]-hi[0]), D+0.45*(L-D)), hi)
        return crotch, inseam, hi

    def back(drop, br):
        cbw = (Wb-slant, -br); y0 = max(D-1.1*Bx, 0.3*D); K = (Wb+Bx, D+drop); hi = (t+hb, L)
        dx, dy = Wb-cbw[0], y0-cbw[1]; n = math.hypot(dx, dy); u = (dx/n, dy/n)
        crotch = [cbw]+bez((Wb, y0), (Wb+u[0]*0.5*Bx, y0+u[1]*0.5*Bx), (Wb+0.3*Bx, D+drop), K)
        inseam = quad(K, (hi[0]+0.15*(K[0]-hi[0]), D+drop+0.45*(L-D-drop)), hi)
        return cbw, crotch, inseam, hi

    fc, fi, fhi = front()
    def solve(br):
        lo, hi_ = -2.0, 5.0
        for _ in range(60):
            mid = (lo+hi_)/2
            if plen(back(mid, br)[2]) > plen(fi): lo = mid
            else: hi_ = mid
        return (lo+hi_)/2
    drop = solve(back_rise)
    if crotch_length:                        # make sure the crotch seam is long enough for the body
        for _ in range(4):
            total = plen(fc)+plen(back(drop, back_rise)[1])
            short = crotch_length+1.0-total
            if short <= 0.01: break
            back_rise += short; drop = solve(back_rise)
    cbw, bc, bi, bhi = back(drop, back_rise)
    side = [(t, L), (0, D), (0, 0)]

    def piece(name, waist_pts, crotch, inseam, hem_pts, k, crotch_lab):
        F = flip_y
        edges = [Edge("waist", F(waist_pts), "hem", casing, lab("WAIST - fold down along this dotted line to make the elastic tunnel", "WAIST FOLD (casing)")),
                 Edge("crotch", F(crotch), "seam", sa, crotch_lab),
                 Edge("inseam", F(inseam), "seam", sa, lab("INSEAM (inner leg)", "INSEAM")),
                 Edge("hem", F(hem_pts), "hem", hem, lab("HEM - fold up along this dotted line", "HEM FOLD")),
                 Edge("side", F(side), "seam", sa, lab("SIDE SEAM (outer leg)", "SIDE"))]
        gx = (t+hem_pts[0][0])/2
        return Piece(name, edges, cut="Cut 2 (one pair, mirrored)", count=2,
                     grain=((gx, -(D*0.4)), (gx, -(L-3))),
                     notches=[("crotch", 3.0, k), ("side", plen(side)-0.6*D, 1), ("inseam", plen(inseam)/2, 1)],
                     label_pos=(gx+3.6, -(D+(L-D)*0.25)),
                     notes=[lab("Fold fabric right sides together and cut through", "Cut as a mirrored pair"),
                            lab("both layers to get a left and a right leg", "")])
    fr = piece("Pants Front", [(0, 0), (Wf, 0)], fc, fi, [fhi, (t, L)], 1,
               lab("CENTER FRONT / CROTCH SEAM", "CF / CROTCH"))
    bk = piece("Pants Back", [(0, 0), cbw], bc, bi, [bhi, (t, L)], 2,
               lab("CENTER BACK / CROTCH SEAM", "CB / CROTCH"))
    rep = Report()
    rep.match("Side seam: front vs back", fr.edge_len("side"), bk.edge_len("side"))
    rep.match("Inseam: front vs back", fr.edge_len("inseam"), bk.edge_len("inseam"))
    wopen = 2*(fr.edge_len("waist")+bk.edge_len("waist"))
    rep.at_least("Waist opening pulls over hips", wopen, hip+1.0)
    rep.match("Pattern hip around = hip + ease", 2*(Wf+Wb), hip+ease, 0.01)
    rep.match("Hem around each leg", fr.edge_len("hem")+bk.edge_len("hem"), hem_circ, 0.01)
    tot = fr.edge_len("crotch")+bk.edge_len("crotch")
    if crotch_length: rep.at_least("Crotch seam length vs body crotch length + 1\"", tot, crotch_length+1.0)
    else: rep.info("Total crotch seam length (compare with your body: front waist, between legs, to back waist, + about 1\")", f"{tot:.2f}\"")
    rep.info("Thigh around at crotch level", f"{(Wf+Fx)+(Wb+Bx):.1f}\"")
    rep.info("Finished inseam length", f"{fr.edge_len('inseam'):.2f}\"")
    return dict(pieces=[fr, bk], rects=[], report=rep,
                warnings=warn,
                measurements=[["Waist", frac(waist)], ["Hip (fullest part)", frac(hip)],
                              ["Rise (sitting, waist to chair)", frac(rise)], ["Side length waist to hem", frac(outseam)]],
                finished=[["Hip around", frac(hip+ease)], ["Waist before elastic", frac(wopen)],
                          ["Hem around (each leg)", frac(hem_circ)], ["Side length", frac(outseam)],
                          ["Inseam", frac(fr.edge_len("inseam"))],
                          ["Elastic to cut", f"{frac(waist-1)} of {frac(elastic)} elastic"]],
                facts=dict(elastic_len=waist-1, elastic=elastic, casing=casing, hem=hem, sa=sa, ease=ease))

# ------------------------------------------------- A-line / straight skirt, darts, zip, optional lining
def aline_skirt(waist=30, hip=40, hip_depth=8.0, length=23, waist_ease=1.0, hip_ease=2.0, flare=1.5,
                sa=0.5, cb_sa=0.625, hem=1.25, band=1.25, lined=True, level=5):
    """Fitted-waist skirt: front cut on fold, back with centre-back seam + zip, waist darts, straight
    waistband. flare = extra width added at each side seam hem (0 = straight/pencil skirt).
    hip_depth = distance from waist down to fullest hip, measured at the side.
    Lining (if lined) is cut from the SAME pieces, cut off at the dotted hem fold line."""
    lab = lambda p, s: _L(level, p, s)
    Hq = (hip+hip_ease)/4; Wq = (waist+waist_ease)/4; d = Hq-Wq
    if d < 0.6:
        raise ValueError("Waist and hip are too close for a darted fitted skirt - use an elastic-waist skirt draft instead.")
    raise_side = 0.5; cb_drop = 0.375; L = length
    def half(hipw, target, yc, s):
        wx = hipw-s
        waist_c = quad((0, yc), (wx*0.55, yc), (wx, -raise_side))
        hip_pt = (hipw, hip_depth); n = math.hypot(flare, L-hip_depth); u = (flare/n, (L-hip_depth)/n)
        ctrl = (hip_pt[0]-u[0]*hip_depth*0.6, hip_pt[1]-u[1]*hip_depth*0.6)
        side_hem = (hip_pt[0]+u[0]*(L-hip_depth), hip_pt[1]+u[1]*(L-hip_depth))
        side = quad((wx, -raise_side), ctrl, hip_pt)+[side_hem]
        # hem leaves the side seam at 90 degrees and arrives level at the centre
        t = (L-side_hem[1])/(-u[0]) if abs(u[0]) > 1e-9 else 0
        hc = (side_hem[0]+(-u[1])*(-t) if abs(u[0]) > 1e-9 else side_hem[0]*0.5, L) if abs(u[0]) > 1e-9 else (side_hem[0]*0.5, L)
        hem_c = quad(side_hem, hc, (0, L))
        return waist_c, side, hem_c, plen(waist_c)-target
    s = min(1.75, 0.55*d)
    for _ in range(6):
        wf, sf, hf_, df = half(Hq+0.25, Wq+0.5, 0.0, s)
        wb, sb, hb_, db = half(Hq-0.25, Wq-0.5, cb_drop, s)
        if df < 0.375 and df != 0:      # no tiny front dart: move it into the side shaping
            s += df
            continue
        break
    wf, sf, hf_, df = half(Hq+0.25, Wq+0.5, 0.0, s); wb, sb, hb_, db = half(Hq-0.25, Wq-0.5, cb_drop, s)
    df = 0.0 if abs(df) < 1e-6 else df

    def darts(waist_c, total, dlen):
        if total <= 1e-6: return [], []
        nd = 2 if total > 1.75 else 1; w = total/nd; A = plen(waist_c)
        pos = [0.5] if nd == 1 else [0.36, 0.66]; out = []; legs = []
        from patternkit import point_at
        for i, f in enumerate(pos):
            a, _ = point_at(waist_c, A*f-w/2); b, _ = point_at(waist_c, A*f+w/2)
            mx, my = (a[0]+b[0])/2, (a[1]+b[1])/2; cx, cy = b[0]-a[0], b[1]-a[1]; n = math.hypot(cx, cy)
            ln = min(dlen-(0.75*i), hip_depth-1.5)
            apex = (mx-cy/n*ln, my+cx/n*ln)            # perpendicular to the chord, pointing down (y-down)
            out.append((flip_y([a, apex, b]), None, "dart")); legs.append((math.dist(a, apex), math.dist(b, apex), apex[1]))
        return out, legs
    fd, fl = darts(wf, df, 3.5); bd, bl = darts(wb, db, 5.0)

    def piece(name, waist_c, side, hem_c, y0, center_kind, cut, count, dmarks, k):
        F = flip_y
        center = Edge("center", F([(0, L), (0, y0)]), center_kind, cb_sa,
                      lab("PLACE THIS EDGE ON THE FABRIC FOLD - do not cut", "CF - PLACE ON FOLD") if center_kind == "fold"
                      else lab(f"CENTER BACK SEAM ({frac(cb_sa)} allowance) - zipper goes at the top", f"CB ({frac(cb_sa)} SA) - zip"))
        edges = [Edge("waist", F(waist_c), "seam", sa, "WAIST"),
                 Edge("side", F(side), "seam", sa, lab("SIDE SEAM", "SIDE")),
                 Edge("hem", F(hem_c), "hem", hem, lab("HEM - fold up on this dotted line.  LINING: cut along this dotted line", "HEM FOLD = lining cut line") if lined
                      else lab("HEM - fold up on this dotted line", "HEM FOLD")),
                 center]
        hipw = side[-2][0]
        notches = [("side", plen(side[:-1]), k)]
        if center_kind != "fold": notches.append(("center", L-y0-zip_open, 1))
        notes = [lab("Thin V lines at the waist = darts", "")]
        if lined: notes.append(lab("Cut again in lining, shorter (see hem line)", "Also cut in lining to hem fold line"))
        return Piece(name, edges, cut=cut, count=count, grain=((hipw*0.5+1.2, -(hip_depth+1)), (hipw*0.5+1.2, -(L-2))),
                     notches=notches, notes=[n for n in notes if n], marks=dmarks, label_pos=(hipw*0.5, -(hip_depth+3.5)))
    need_open = (hip+2-waist-waist_ease)/2
    zip_len = next((z for z in (7, 9, 12, 14, 16) if z-0.5 >= need_open and z >= hip_depth-1), 16); zip_open = zip_len-0.5
    fr = piece("Skirt Front", wf, sf, hf_, 0.0, "fold", "Cut 1 on fold" + (" + 1 lining" if lined else ""), 1, fd, 1)
    bk = piece("Skirt Back", wb, sb, hb_, cb_drop, "seam", "Cut 2 (mirrored pair)" + (" + 2 lining" if lined else ""), 2, bd, 2)
    underlap = 1.25; band_len = waist+waist_ease+underlap+2*sa; band_w = 2*band+2*sa
    rep = Report()
    rep.match("Side seam: front vs back", fr.edge_len("side"), bk.edge_len("side"), 0.03)
    wtot = 2*(fr.edge_len("waist")-df)+2*(bk.edge_len("waist")-db)
    rep.match("Waist seam with darts sewn = waist + ease", wtot, waist+waist_ease, 0.03)
    rep.match("Waist seam vs waistband (band minus underlap and allowances)", wtot, band_len-underlap-2*sa, 0.03)
    rep.match("Hip around = hip + ease", 4*Hq, hip+hip_ease, 0.01)
    for nm, legs in (("Front", fl), ("Back", bl)):
        for i, (a, b, ay) in enumerate(legs, 1):
            rep.match(f"{nm} dart {i}: both legs equal", a, b, 0.01)
            rep.at_least(f"{nm} dart {i} ends above the hip line by", hip_depth-ay, 1.0)
    rep.match("Finished length at centre front", fr.edge_len("center"), length, 0.01)
    rep.at_least("Zip opening lets the waist pass over the hips", waist+waist_ease+2*zip_open, hip+2)
    sweep = 2*(fr.edge_len("hem")+bk.edge_len("hem"))
    rep.info("Hem sweep (distance around the hem)", f"{sweep:.1f}\"")
    warn = ["Fitted waists need a test: sew the skirt in cheap fabric (or baste the real one) and check the waist and darts before finishing."]
    if s > 1.8: warn.append("Large waist-to-hip difference: the side seam curves strongly at the hip. Clip the seam allowance there so it lies flat.")
    if length > 24 and sweep < hip+hip_ease+6: warn.append("Long and narrow: add a back vent or slit so you can walk.")
    rects = [("Waistband (also cut 1 in fusible interfacing)", band_w, band_len, 1)]
    dart_txt = lambda tot: "none" if tot <= 1e-6 else (f"1 dart, {frac(tot, 16)} wide" if tot <= 1.75 else f"2 darts, each {frac(tot/2, 16)} wide")
    return dict(pieces=[fr, bk], rects=rects, report=rep, warnings=warn,
                measurements=[["Waist", frac(waist)], ["Hip (fullest part)", frac(hip)],
                              ["Waist-to-hip depth", frac(hip_depth)], ["Skirt length", frac(length)]],
                finished=[["Waist", frac(waist+waist_ease)], ["Hip", frac(hip+hip_ease)], ["Length", frac(length)],
                          ["Hem sweep", frac(sweep, 2)], ["Front darts (each side)", dart_txt(df)], ["Back darts (each side)", dart_txt(db)],
                          ["Zipper", f"{zip_len}\" invisible or regular zipper, centre back"], ["Waistband", f"{frac(band)} finished height"]],
                facts=dict(zip_len=zip_len, band_len=band_len, band_w=band_w, lined=lined, hem=hem, cb_sa=cb_sa, sa=sa, band=band))

# --------------------------------------------------------------- boxy pullover top (woven)
def boxy_top(bust=36, hip=38, top_length=23, head=22.5, bicep=None, ease=6.0, sleeve=4.0, front_neck=4.0,
             back_neck=1.0, sa=0.5, neck_sa=0.375, hem=1.25, sleeve_hem=1.0, facing_w=2.0, level=5):
    """Loose pull-on woven top with short cut-on (kimono) sleeves and a faced scoop neck. No darts, no closures.
    top_length = from where the shoulder meets the neck straight down the front to the hem.
    Front and Back are both cut on the fold; they differ only in neck depth."""
    lab = lambda p, s: _L(level, p, s)
    Bq = (bust+ease)/4; L = top_length
    if L < 14: raise ValueError("Top length is measured from the shoulder at the neck down to the hem - it should be at least 14 inches.")
    slope = 0.21                                           # shoulder drop per inch (about 12 degrees)
    open_half = max((bicep or 0)/2+2.0, 7.0)               # half of the sleeve opening
    flare = max(0.0, (hip+3.0)/4-Bq)                       # widen the hem if hips need it

    a = math.atan(slope); u = (math.cos(a), math.sin(a)); pdn = (-math.sin(a), math.cos(a))
    def neck(nw, depth):
        if depth >= 2.5:                                   # scoop: one smooth curve, square to the shoulder at the top
            return bez((0, depth), (nw*0.62, depth), (nw+pdn[0]*depth*0.5, pdn[1]*depth*0.5), (nw, 0))
        r = min(1.4*depth, nw*0.8)                         # shallow (back) neck: flat, then a rounded corner
        return [(0, depth)]+bez((nw-r, depth), (nw-r*0.45, depth), (nw+pdn[0]*depth*0.55, pdn[1]*depth*0.55), (nw, 0))
    nw = 3.75; fd = front_neck
    for _ in range(40):                                    # widen, then deepen, until it goes over the head
        if 2*(plen(neck(nw, fd))+plen(neck(nw, back_neck))) >= head+1.5: break
        if nw < 5.25: nw += 0.125
        else: fd += 0.125
    straight = sleeve_hem+0.35                              # underarm stays straight this far so the hem folds flat
    sleeve = max(sleeve, 1.25+math.sin(a)*open_half+straight*math.cos(a))
    N = (nw, 0.0); run = (Bq+sleeve-nw)
    S = (N[0]+run, N[1]+run*slope)                          # top of sleeve hem
    U = (S[0]+pdn[0]*open_half, S[1]+pdn[1]*open_half)      # bottom of sleeve hem
    U2 = (U[0]-u[0]*straight, U[1]-u[1]*straight)           # end of the straight underarm
    leg = U2[0]-Bq
    C = (Bq, U2[1]-leg*slope)                               # where the underarm line meets the side-seam line
    A = (Bq, C[1]+leg+0.75)                                 # underarm curve ends here on the side seam
    if A[1] > L-max(3.0, 3.5*flare):
        raise ValueError(f"Top length is too short for this sleeve and hip shape - use at least {frac(math.ceil(A[1]+max(3.0, 3.5*flare)))}.")
    side_hem = (Bq+flare, L)
    under = [U]+quad(U2, C, A)

    def body(name, depth, k):
        nk = neck(nw, depth); F = flip_y
        edges = [Edge("neck", F(nk), "seam", neck_sa, lab(f"NECK ({frac(neck_sa)} seam allowance here)", f"NECK ({frac(neck_sa)} SA)")),
                 Edge("shoulder", F([N, S]), "seam", sa, lab("SHOULDER + TOP OF SLEEVE", "SHOULDER / OVERARM")),
                 Edge("sleeve_hem", F([S, U]), "hem", sleeve_hem, lab("SLEEVE HEM - fold on dotted line", "SLEEVE HEM")),
                 Edge("side", F(under+[side_hem]), "seam", sa, lab("UNDERARM + SIDE SEAM", "SIDE")),
                 Edge("hem", F([side_hem, (0, L)]), "hem", hem, lab("HEM - fold up on dotted line", "HEM FOLD")),
                 Edge("center", F([(0, L), (0, depth)]), "fold", 0, lab("PLACE THIS EDGE ON THE FABRIC FOLD - do not cut", "PLACE ON FOLD"))]
        return Piece(name, edges, cut="Cut 1 on fold", count=1, grain=((Bq*0.45, -(depth+3)), (Bq*0.45, -(L-2))),
                     notches=[("shoulder", plen([N, S])/2, k), ("side", plen(under)+3.0, k)],
                     label_pos=(Bq*0.55, -(L*0.62)), notes=[lab("Front and Back differ only at the neck", "")] if k == 1 else [])

    def facing(name, depth, k):
        nk = neck(nw, depth)
        No = (N[0]+u[0]*facing_w, N[1]+u[1]*facing_w)       # outer end, on the shoulder line
        dd = depth+facing_w
        outer = bez((0, dd), (No[0]*0.62, dd), (No[0]-pdn[0]*dd*0.5, No[1]+pdn[1]*dd*0.5), No)
        F = flip_y
        edges = [Edge("neck", F(nk), "seam", neck_sa, "NECK"),
                 Edge("shoulder", F([N, No]), "seam", sa, None),
                 Edge("outer", F(outer[::-1]), "seam", 0.25, None),
                 Edge("center", F([outer[0], (0, depth)]), "fold", 0, lab("FOLD", "FOLD"))]
        return Piece(name, edges, cut="Cut 1 on fold + 1 interfacing", count=1,
                     grain=((0.9, -(depth+0.3)), (0.9, -(depth+facing_w-0.3))), notches=[("neck", plen(nk)/2, k)],
                     label_pos=(nw*0.55, -(depth*0.6+facing_w*0.75)) if depth > 2 else (nw*0.6, -(depth+facing_w*0.45)))
    fr, bk = body("Top Front", fd, 1), body("Top Back", back_neck, 2)
    ff, bf = facing("Front Neck Facing", fd, 1), facing("Back Neck Facing", back_neck, 2)
    rep = Report()
    rep.match("Shoulder / overarm seam: front vs back", fr.edge_len("shoulder"), bk.edge_len("shoulder"), 0.01)
    rep.match("Underarm + side seam: front vs back", fr.edge_len("side"), bk.edge_len("side"), 0.01)
    rep.match("Front facing neck edge vs front neck", ff.edge_len("neck"), fr.edge_len("neck"), 0.01)
    rep.match("Back facing neck edge vs back neck", bf.edge_len("neck"), bk.edge_len("neck"), 0.01)
    rep.match("Facing shoulder seams: front vs back", ff.edge_len("shoulder"), bf.edge_len("shoulder"), 0.01)
    neck_open = 2*(fr.edge_len("neck")+bk.edge_len("neck"))
    rep.at_least("Neck opening goes over the head", neck_open, head+1.0)
    rep.match("Bust around = bust + ease", 4*Bq, bust+ease, 0.01)
    rep.at_least("Hem around clears the hips", 4*(Bq+flare), hip+2.0)
    rep.at_least("Sleeve opening around", 2*fr.edge_len("sleeve_hem"), (bicep or 11)+3.0)
    rep.match("Finished length (centre front = length minus neck depth)", fr.edge_len("center"), L-fd, 0.01)
    rep.info("Neckline", f"{frac(2*nw)} wide, {frac(fd)} deep in front, {frac(back_neck)} deep in back")
    return dict(pieces=[fr, bk, ff, bf], rects=[], report=rep,
                warnings=["This is a loose, boxy shape. Check the neckline and length on a quick test version before cutting good fabric."],
                measurements=[["Bust (fullest part)", frac(bust)], ["Hip", frac(hip)], ["Length, shoulder at neck to hem", frac(top_length)],
                              ["Head", frac(head)]],
                finished=[["Bust around", frac(bust+ease)], ["Hem around", frac(4*(Bq+flare))], ["Length from shoulder", frac(top_length)],
                          ["Neckline", f"{frac(2*nw)} wide x {frac(fd)} deep"], ["Sleeve opening around", frac(2*open_half)]],
                facts=dict(sa=sa, neck_sa=neck_sa, hem=hem, sleeve_hem=sleeve_hem, ease=ease, facing_w=facing_w))

# ----------------------------------------------------- gathered elastic-waist skirt with pockets
def gathered_skirt(waist=30, hip=40, length=24, fullness=1.5, pockets=True, elastic=1.0, sa=0.5, hem=1.25, level=5):
    """Two rectangles gathered onto elastic in a fold-over casing; optional in-seam pockets.
    fullness = skirt width as a multiple of the hip (1.3 = slim, 1.5 = classic, 2 = very full)."""
    lab = lambda p, s: _L(level, p, s)
    casing = elastic+0.5
    around = max(hip*fullness, hip+4.0); panel_w = around/2+2*sa; panel_h = length+casing+hem
    rects = [("Skirt panel", panel_w, panel_h, 2)]
    rep = Report()
    rep.at_least("Waist opening pulls over hips", 2*(panel_w-2*sa), hip+1.0)
    rep.match("Finished length", panel_h-casing-hem, length, 0.01)
    rep.info("Skirt is this many times the hip measurement", f"{around/hip:.2f}x")
    pieces = []; top = 3.0; edge_len = 8.0; opening = 6.0
    if pockets and length < top+edge_len+3:
        raise ValueError(f"A skirt {frac(length)} long is too short for in-seam pockets - make it at least {frac(top+edge_len+3)} or leave the pockets off.")
    if pockets:
        s1 = [(0, 0), (0, -edge_len)]
        bag = bez((0, -edge_len), (0.6, -edge_len-2.4), (6.6, -edge_len-2.6), (6.6, -edge_len+2.0))+ \
              bez((6.6, -edge_len+2.0), (6.6, -2.0), (3.0, 0.0), (0, 0))[1:]
        pk = Piece("Pocket", [Edge("side", s1, "seam", sa, lab("SEW THIS STRAIGHT EDGE TO THE SKIRT SIDE", "SIDE SEAM EDGE")),
                              Edge("bag", bag, "seam", sa, None)], cut="Cut 4 (2 pairs)", count=4,
                   grain=((3.4, -1.6), (3.4, -edge_len-0.6)), notches=[("side", 1.0, 1), ("side", 1.0+opening, 1)],
                   label_pos=(3.3, -edge_len*0.55), notes=[lab("Notches = top and bottom of the pocket opening", "")])
        pieces = [pk]
        rep.at_least("Pocket opening fits a hand", opening, 5.5)
        rep.at_least("Pocket depth below the opening", 2.6+ (edge_len-1.0-opening), 2.5)
        rep.at_least("Skirt panel is long enough for the pocket", length, top+edge_len+3)
    return dict(pieces=pieces, rects=rects, report=rep, warnings=[],
                measurements=[["Waist", frac(waist)], ["Hip (fullest part)", frac(hip)], ["Skirt length", frac(length)]],
                finished=[["Around the skirt", frac(around)], ["Length", frac(length)],
                          ["Elastic to cut", f"{frac(waist-1)} of {frac(elastic)} elastic"]],
                facts=dict(sa=sa, hem=hem, casing=casing, elastic=elastic, elastic_len=waist-1, pockets=pockets, panel_w=panel_w,
                           panel_h=panel_h, pocket_top=top+casing, opening=opening, length=length))
