"""patternkit - draft sewing pattern pieces in real inches and export a
true-scale, tiled, print-at-home PDF with an instruction booklet.

All geometry is in INCHES, y pointing up. 1 inch = 72 PDF points exactly, so
anything drawn here prints at true size when printed at 100% / Actual Size.

Typical use (see drafts.py for complete examples):

    p = Piece("Front", edges=[Edge("side", pts, "seam", 0.5), ...],
              cut="Cut 2", grain=((x1,y1),(x2,y2)))
    report = Report(); report.match("Side seam", front.edge_len("side"), back.edge_len("side"))
    build_pdf("out.pdf", pieces, meta, report)
    verify_pdf("out.pdf", pieces_layout)   # re-measures the rendered PDF
"""
import math, os, re, shutil, subprocess, tempfile, glob
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter, A4
from reportlab.lib import colors
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, Table,
                                TableStyle, PageBreak, KeepTogether)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle

IN = 72.0
TILE_W, TILE_H = 7.25, 10.0     # printable tile; fits BOTH US Letter and A4 at 100%

LEVELS = {1: "Never sewn before", 2: "First few projects", 3: "Beginner", 4: "Confident beginner",
          5: "Early intermediate", 6: "Intermediate", 7: "Upper intermediate", 8: "Advanced",
          9: "Expert home sewist", 10: "Professional / industry shorthand"}

# ----------------------------------------------------------------- geometry
def dist(a, b): return math.hypot(b[0]-a[0], b[1]-a[1])

def plen(pts): return sum(dist(a, b) for a, b in zip(pts, pts[1:]))

def bez(p0, p1, p2, p3, n=48):
    out = []
    for i in range(n+1):
        t = i/n; u = 1-t
        out.append((u**3*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t**3*p3[0],
                    u**3*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t**3*p3[1]))
    return out

def quad(p0, c, p2, n=48):
    return [((1-i/n)**2*p0[0]+2*(1-i/n)*(i/n)*c[0]+(i/n)**2*p2[0],
             (1-i/n)**2*p0[1]+2*(1-i/n)*(i/n)*c[1]+(i/n)**2*p2[1]) for i in range(n+1)]

def arc(center, r, a0, a1, n=90):
    """Arc from angle a0 to a1 (degrees)."""
    return [(center[0]+r*math.cos(math.radians(a0+(a1-a0)*i/n)),
             center[1]+r*math.sin(math.radians(a0+(a1-a0)*i/n))) for i in range(n+1)]

def point_at(pts, d):
    """Point and unit tangent at distance d along a polyline."""
    for a, b in zip(pts, pts[1:]):
        L = dist(a, b)
        if L < 1e-12: continue
        if d <= L:
            t = d/L
            return (a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t), ((b[0]-a[0])/L, (b[1]-a[1])/L)
        d -= L
    a, b = pts[-2], pts[-1]; L = dist(a, b)
    return b, ((b[0]-a[0])/L, (b[1]-a[1])/L)

def _inter(l1, l2):
    (x1, y1), (x2, y2) = l1; (x3, y3), (x4, y4) = l2
    d = (x1-x2)*(y3-y4)-(y1-y2)*(x3-x4)
    if abs(d) < 1e-9: return None
    a = x1*y2-y1*x2; b = x3*y4-y3*x4
    return ((a*(x3-x4)-(x1-x2)*b)/d, (a*(y3-y4)-(y1-y2)*b)/d)

def _reflect(p, line):
    (ax, ay), (bx, by) = line
    dx, dy = bx-ax, by-ay; L2 = dx*dx+dy*dy
    t = ((p[0]-ax)*dx+(p[1]-ay)*dy)/L2
    fx, fy = ax+t*dx, ay+t*dy
    return (2*fx-p[0], 2*fy-p[1])

def signed_area(pts):
    return 0.5*sum(a[0]*b[1]-b[0]*a[1] for a, b in zip(pts, pts[1:]+pts[:1]))

def flip_y(pts): return [(x, -y) for x, y in pts]
def mirror_x(pts): return [(-x, y) for x, y in pts]

def frac(x, den=8):
    """Format inches as a sewing fraction: 12.375 -> 12 3/8\"."""
    n = round(x*den); w, r = divmod(abs(n), den)
    g = math.gcd(r, den) if r else 1
    s = (f"{w} {r//g}/{den//g}" if w and r else f"{r//g}/{den//g}" if r else f"{w}")
    return ("-" if n < 0 else "") + s + '"'

# ------------------------------------------------------------------- pieces
class Edge:
    """One named side of a piece.
    kind: 'seam' (allow = seam allowance), 'hem' (allow = total fold-up depth;
    the allowance is MIRRORED so it lies flat when folded), 'fold' (place on
    fabric fold, no allowance)."""
    def __init__(self, name, pts, kind="seam", allow=0.5, label=None):
        self.name, self.pts, self.kind, self.label = name, list(pts), kind, label
        self.allow = 0.0 if kind == "fold" else allow

class Piece:
    def __init__(self, name, edges, cut="Cut 1", count=1, grain=None, notches=(),
                 notes=(), label_pos=None, letter=None, marks=()):
        self.name, self.edges, self.cut, self.count = name, edges, cut, count
        self.grain, self.notches, self.notes = grain, list(notches), list(notes)
        self.label_pos, self.letter = label_pos, letter
        self.marks = list(marks)      # internal lines: (pts, label or None, "dart" | "line")
        for e, f in zip(edges, edges[1:]+edges[:1]):
            assert dist(e.pts[-1], f.pts[0]) < 1e-6, f"{name}: edge {e.name}->{f.name} not connected"
        self.sgn = 1 if signed_area(self.seamline()) > 0 else -1

    def edge(self, name): return next(e for e in self.edges if e.name == name)
    def edge_len(self, name): return plen(self.edge(name).pts)
    def on_fold(self): return any(e.kind == "fold" for e in self.edges)

    def seamline(self):
        out = []
        for e in self.edges:
            for p in e.pts[:-1]:
                if not out or dist(out[-1], p) > 1e-9: out.append(p)
        return out

    def normal(self, tan):  # outward unit normal for a tangent in edge direction
        return (self.sgn*tan[1], -self.sgn*tan[0])

    def cutline(self):
        segs = []
        for e in self.edges:
            for a, b in zip(e.pts, e.pts[1:]):
                if dist(a, b) > 1e-9: segs.append((a, b, e.allow, e.kind))
        def off(s):
            a, b, al, _ = s; L = dist(a, b)
            nx, ny = self.normal(((b[0]-a[0])/L, (b[1]-a[1])/L))
            return ((a[0]+nx*al, a[1]+ny*al), (b[0]+nx*al, b[1]+ny*al))
        out, n = [], len(segs)
        for i in range(n):
            s1, s2 = segs[i], segs[(i+1) % n]; q = s1[1]
            o1, o2 = off(s1), off(s2)
            h1, h2 = s1[3] == "hem", s2[3] == "hem"
            if h1 != h2:   # mirrored hem corner
                hem, oth, hemo = (s1, o2, o1) if h1 else (s2, o1, o2)
                hl = (hem[0], hem[1])
                X = _inter(oth, hl) or q
                Y = _inter((_reflect(oth[0], hl), _reflect(oth[1], hl)), hemo) or hemo[1 if h1 else 0]
                out += [Y, X] if h1 else [X, Y]
            else:
                P = _inter(o1, o2)
                if P is None or dist(P, q) > 3*max(s1[2], s2[2])+1e-6: out += [o1[1], o2[0]]
                else: out.append(P)
        res = []
        for p in out:
            if not res or dist(res[-1], p) > 1e-7: res.append(p)
        return res

    def bbox(self):
        c = self.cutline(); xs = [p[0] for p in c]; ys = [p[1] for p in c]
        return min(xs), min(ys), max(xs), max(ys)

    def unfolded_size(self):
        """Width/height of the full fabric shape (doubled across a fold edge)."""
        x0, y0, x1, y1 = self.bbox(); w, h = x1-x0, y1-y0
        for e in self.edges:
            if e.kind == "fold":
                dx = abs(e.pts[-1][0]-e.pts[0][0]); dy = abs(e.pts[-1][1]-e.pts[0][1])
                if dy >= dx: w *= 2
                else: h *= 2
        return w, h

# ------------------------------------------------------------ verification
class Report:
    """Collects pass/fail checks; printed into the PDF and to stdout."""
    def __init__(self): self.rows = []
    def match(self, what, a, b, tol=0.0625, note=""):
        ok = abs(a-b) <= tol
        self.rows.append((what, f"{a:.3f}\" vs {b:.3f}\" (diff {abs(a-b):.3f}\")", ok, note)); return ok
    def at_least(self, what, a, minimum, note=""):
        ok = a >= minimum-1e-6
        self.rows.append((what, f"{a:.3f}\" (needs >= {minimum:.3f}\")", ok, note)); return ok
    def info(self, what, value): self.rows.append((what, value, True, ""))
    def ok(self): return all(r[2] for r in self.rows)
    def text(self):
        return "\n".join(f"[{'PASS' if r[2] else 'FAIL'}] {r[0]}: {r[1]} {r[3]}" for r in self.rows)

def crossings(poly):
    """Number of places a closed outline crosses itself (must be 0 for a real pattern piece)."""
    n = len(poly); cnt = 0
    def ccw(a, b, c): return (c[1]-a[1])*(b[0]-a[0])-(b[1]-a[1])*(c[0]-a[0])
    for i in range(n):
        a, b = poly[i], poly[(i+1) % n]
        for j in range(i+2, n):
            if i == 0 and j == n-1: continue
            c, d = poly[j], poly[(j+1) % n]
            if ccw(a, b, c)*ccw(a, b, d) < -1e-12 and ccw(c, d, a)*ccw(c, d, b) < -1e-12: cnt += 1
    return cnt

def cutting_layout(pieces, rects=(), width=44.0, gap=0.5):
    """Plan how the pieces sit on the fabric, the way a pattern's cutting diagram does.
    Fabric is folded in half so every outline is cut through two layers:
      mode "lengthwise": fold parallel to the selvages (the normal way); grain runs along the fold.
      mode "crosswise":  used when a piece is wider than half the fabric; fabric is folded across,
                         one fold per on-fold piece.
    Returns dict(mode, items=[{name, letter, X, Y, w, h, poly, fold, n}], length (of folded fabric),
    fabric_len (unfolded, inches), yards). Raises ValueError if something cannot fit at all."""
    def build(mode):
        items = []
        for p in pieces:
            c = p.cutline(); xs = [q[0] for q in c]; ys = [q[1] for q in c]
            fe = next((e for e in p.edges if e.kind == "fold"), None)
            if fe is not None:
                fx = fe.pts[0][0]
                if abs(fe.pts[-1][0]-fx) > 1e-6: raise ValueError(f"{p.name}: fold edge must be vertical")
                if max(xs)-fx < fx-min(xs): c = [(2*fx-x, y) for x, y in c]; xs = [q[0] for q in c]
            x0, y0, y1 = (fx if fe is not None else min(xs)), min(ys), max(ys)
            if mode == "lengthwise" or fe is None:   # along-fabric X = down the piece, across Y = out from the fold
                poly = [(y1-y, x-x0) for x, y in c]
            else:                                    # crosswise fold: on-fold pieces turn a quarter turn
                poly = [(x-x0, y-y0) for x, y in c]
            w = max(q[0] for q in poly); h = max(q[1] for q in poly)
            n = p.count if fe is not None else math.ceil(p.count/2)
            for _ in range(n):
                items.append(dict(name=p.name, letter=p.letter or "", w=w, h=h, poly=poly, fold=fe is not None))
        for name, across, along, cnt in rects:       # rects = (name, across the fabric, along the grain, count)
            w, h = along, across
            for _ in range(math.ceil(cnt/2)):
                items.append(dict(name=name.split(" (")[0], letter="", w=w, h=h, poly=[(0, 0), (w, 0), (w, h), (0, h)], fold=False))
        return items
    def pack(items, H, lift):
        """Skyline packing: on-fold pieces sit on the fold line; everything else drops into the
        lowest free spot, and may sit above several pieces at once."""
        if any(it["h"]+(0 if it["fold"] else lift) > H+1e-6 for it in items): return None
        placed = []; end = gap
        for it in sorted(items, key=lambda it: (not it["fold"], -it["w"]*it["h"])):
            if it["fold"]:
                it["X"], it["Y"] = end, 0.0
            else:
                best = None
                for X in sorted({gap}|{p["X"]+p["w"]+gap for p in placed}):
                    over = [p["Y"]+p["h"] for p in placed if p["X"] < X+it["w"]+gap-1e-6 and X < p["X"]+p["w"]+gap-1e-6]
                    Y = max(over)+gap if over else lift
                    if Y+it["h"] > H+1e-6: continue
                    key = (max(end, X+it["w"]+gap), Y, X)
                    if best is None or key < best[0]: best = (key, X, Y)
                if best is None: return None
                it["X"], it["Y"] = best[1], best[2]
            placed.append(it); end = max(end, it["X"]+it["w"]+gap)
        return end
    half = width/2-0.5
    items = build("lengthwise"); L = pack(items, half, gap); mode = "lengthwise"; H = half
    if L is None:
        items = build("crosswise"); H = width-1.0; L = pack(items, H, 0.0); mode = "crosswise"
        if L is None: raise ValueError(f"A piece is too large for {width}\" wide fabric - use wider fabric or add a seam.")
    fabric_len = 2*L if mode == "crosswise" else L
    yards = math.ceil((fabric_len*1.08+4)/36*8)/8        # 8% + 4 in for shrinkage and straightening
    for it in items:                                     # self-check: inside the fabric, no overlaps
        assert it["X"] >= 0 and it["Y"] >= -1e-6 and it["Y"]+it["h"] <= H+1e-6, "layout out of bounds"
    for i, a in enumerate(items):
        for b in items[i+1:]:
            assert (a["X"]+a["w"] <= b["X"]+1e-6 or b["X"]+b["w"] <= a["X"]+1e-6 or
                    a["Y"]+a["h"] <= b["Y"]+1e-6 or b["Y"]+b["h"] <= a["Y"]+1e-6), "layout overlap"
    return dict(mode=mode, items=items, length=L, H=H, fabric_len=fabric_len, yards=yards, width=width)

def yardage(pieces, rects=(), width=44.0, extra=0.10):
    """Yards of fabric needed, from the cutting layout. None if it cannot fit."""
    try: return cutting_layout(pieces, rects, width)["yards"]
    except ValueError: return None

# ------------------------------------------------------------------ layout
def _inside(pt, poly):
    x, y = pt; c = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:]+poly[:1]):
        if (y1 > y) != (y2 > y) and x < (x2-x1)*(y-y1)/(y2-y1)+x1: c = not c
    return c

def _used_tiles(pieces, place, cols, rows):
    """A tile is printed if a cut line passes through it or it lies inside a piece."""
    used = set(); m = 0.06
    for p in pieces:
        dx, dy = place[p.name]; poly = [(x+dx, y+dy) for x, y in p.cutline()]
        for a, b in zip(poly, poly[1:]+poly[:1]):
            n = max(1, int(dist(a, b)/0.05))
            for i in range(n+1):
                x = a[0]+(b[0]-a[0])*i/n; y = a[1]+(b[1]-a[1])*i/n
                for ox in (-m, m):
                    for oy in (-m, m):
                        col = int((x+ox)//TILE_W); r = rows-1-int((y+oy)//TILE_H)
                        if 0 <= col < cols and 0 <= r < rows: used.add((r, col))
        for r in range(rows):
            for col in range(cols):
                if _inside(((col+.5)*TILE_W, (rows-1-r+.5)*TILE_H), poly): used.add((r, col))
    return sorted(used)

def layout(pieces, gap=0.5):
    """Try several sheet widths, keep the one that prints the fewest tiles."""
    widest = max(p.bbox()[2]-p.bbox()[0] for p in pieces)+2*gap
    c0 = max(2, math.ceil(widest/TILE_W)); best = None
    for cols in range(c0, c0+5):
        place, cols, rows = _layout(pieces, gap, cols)
        n = len(_used_tiles(pieces, place, cols, rows))
        if best is None or n < best[0]: best = (n, place, cols, rows)
    return best[1:]

def _layout(pieces, gap=0.5, min_cols=2):
    """Shelf-pack pieces onto a sheet that is a whole number of tiles wide.
    Returns (placements {name: (dx, dy)}, cols, rows, sheet_h)."""
    boxes = [(p, p.bbox()) for p in pieces]
    widest = max(b[2]-b[0] for _, b in boxes)+2*gap
    cols = max(min_cols, math.ceil(widest/TILE_W)); W = cols*TILE_W
    boxes.sort(key=lambda t: -(t[1][3]-t[1][1]))
    x = gap; y = gap; rowh = 0; shelf = {}
    for p, (x0, y0, x1, y1) in boxes:
        w, h = x1-x0, y1-y0
        if x+w+gap > W and x > gap: y += rowh+gap; x = gap; rowh = 0
        shelf[p.name] = (x-x0, y, y1); x += w+gap; rowh = max(rowh, h)
    rows = math.ceil((y+rowh+gap)/TILE_H); Htot = rows*TILE_H
    # shelf y is measured DOWN from the top of the sheet; convert to y-up offsets
    place = {k: (dx, Htot-ys-y1) for k, (dx, ys, y1) in shelf.items()}
    return place, cols, rows

# ----------------------------------------------------------------- drawing
PLAIN = dict(
    cut="Solid thick line = CUT here.",
    stitch="Dashed line = where your stitches go (the seam line). The space between the two lines is the seam allowance.",
    grain="Long arrow = grainline. Lay the piece so this arrow runs parallel to the selvage (the tightly woven, finished side edge of the fabric). Measure from each end of the arrow to the selvage - both should be equal.",
    fold="Bracket arrow + 'FOLD' = put this edge exactly on the folded edge of your fabric. Do NOT cut along it. You get one piece twice as wide.",
    dart="V of thin solid lines inside a piece = dart. Fold the fabric so the two lines lie on top of each other and stitch along them from the wide end to the point.",
    notch="Short bar at the edge = notch. Snip 1/8\" into the edge here (or mark with chalk). Notches on two pieces are matched when you pin them. Two bars = back of the garment.",
    hem="Dotted line = fold line for a hem or casing.")
TERSE = dict(cut="Solid = cutting line (SA included).", stitch="Dashed = stitching line.",
             grain="Arrow = straight grain, parallel to selvage.", fold="Bracket = place on fold.",
             notch="Bar = notch (double = back).", hem="Dotted = fold line.", dart="V = dart legs.")

def _path(c, pts, close=True):
    p = c.beginPath(); p.moveTo(pts[0][0]*IN, pts[0][1]*IN)
    for q in pts[1:]: p.lineTo(q[0]*IN, q[1]*IN)
    if close: p.close()
    return p

def _arrow(c, a, b, head=0.22):
    ang = math.atan2(b[1]-a[1], b[0]-a[0])
    for s in (2.6, -2.6):
        c.line(b[0]*IN, b[1]*IN, (b[0]+head*math.cos(ang+s))*IN, (b[1]+head*math.sin(ang+s))*IN)

def draw_piece(c, p, dx, dy, level=5, seamlines=True):
    c.saveState(); c.translate(dx*IN, dy*IN)
    cut = p.cutline()
    c.setStrokeColor(colors.black); c.setLineWidth(1.6); c.setDash()
    c.drawPath(_path(c, cut), stroke=1, fill=0)
    for e in p.edges:
        if e.kind == "fold":
            c.setLineWidth(1.2); c.setDash([14, 3, 2, 3]); c.drawPath(_path(c, e.pts, False)); c.setDash()
            a, t = point_at(e.pts, plen(e.pts)*0.2); b, _ = point_at(e.pts, plen(e.pts)*0.8)
            n = p.normal(t); i = (-n[0]*0.6, -n[1]*0.6)
            ai, bi = (a[0]+i[0], a[1]+i[1]), (b[0]+i[0], b[1]+i[1])
            c.setLineWidth(1); c.line(ai[0]*IN, ai[1]*IN, bi[0]*IN, bi[1]*IN)
            for s, si in ((a, ai), (b, bi)):
                c.line(si[0]*IN, si[1]*IN, s[0]*IN, s[1]*IN); _arrow(c, si, s, 0.15)
        elif seamlines and e.allow > 0:
            c.setLineWidth(0.6)
            c.setDash([1.5, 2.5] if e.kind == "hem" else [5, 3])
            c.drawPath(_path(c, e.pts, False)); c.setDash()
        txt = e.label
        if txt:
            L = plen(e.pts); m, t = point_at(e.pts, L/2); n = p.normal(t)
            ang = math.degrees(math.atan2(t[1], t[0]))
            if ang > 90 or ang <= -90: ang += 180
            off = 0.32 if e.kind != "fold" else 0.95
            c.saveState(); c.translate((m[0]-n[0]*off)*IN, (m[1]-n[1]*off)*IN); c.rotate(ang)
            c.setFont("Helvetica", 8); c.drawCentredString(0, -3, txt); c.restoreState()
    for (ename, d, k) in p.notches:
        e = p.edge(ename)
        for j in range(k):
            pt, t = point_at(e.pts, d+j*0.25); n = p.normal(t)
            a0 = e.allow; inner = max(a0-0.3, 0.0)
            c.setLineWidth(2.2)
            c.line((pt[0]+n[0]*a0)*IN, (pt[1]+n[1]*a0)*IN, (pt[0]+n[0]*inner)*IN, (pt[1]+n[1]*inner)*IN)
    for pts, mlabel, style in p.marks:
        c.setLineWidth(0.8); c.setDash([] if style == "dart" else [8, 3, 2, 3])
        c.drawPath(_path(c, pts, False)); c.setDash()
        if mlabel:
            m = pts[len(pts)//2]; c.setFont("Helvetica", 8); c.drawCentredString(m[0]*IN, m[1]*IN-11, mlabel)
    if p.grain:
        a, b = p.grain; c.setLineWidth(1.1)
        c.line(a[0]*IN, a[1]*IN, b[0]*IN, b[1]*IN); _arrow(c, a, b); _arrow(c, b, a)
        m = ((a[0]+b[0])/2, (a[1]+b[1])/2); ang = math.degrees(math.atan2(b[1]-a[1], b[0]-a[0]))
        if ang > 90 or ang <= -90: ang += 180
        c.saveState(); c.translate(m[0]*IN, m[1]*IN); c.rotate(ang); c.setFont("Helvetica", 8)
        c.drawCentredString(0, 4, "GRAINLINE - keep parallel to selvage" if level <= 5 and dist(a, b) > 3.4 else ("GRAIN" if dist(a, b) > 0.9 else ""))
        c.restoreState()
    x0, y0, x1, y1 = p.bbox()
    lx, ly = p.label_pos or ((x0+x1)/2, (y0+y1)/2)
    lines = [(f"{p.letter+'  ' if p.letter else ''}{p.name}", "Helvetica-Bold", 13), (p.cut, "Helvetica-Bold", 10)]
    lines += [(n, "Helvetica", 8.5) for n in p.notes]
    from reportlab.pdfbase.pdfmetrics import stringWidth
    widest = max(stringWidth(t, f, sz) for t, f, sz in lines)
    k = min(1.0, max(0.5, (x1-x0)*IN*0.86/widest))        # shrink labels on small pieces
    half_w = widest*k/2/IN
    lx = min(max(lx, x0+half_w+0.05), x1-half_w-0.05)
    y = ly*IN+len(lines)*6*k
    for t, f, sz in lines:
        c.setFont(f, sz*k); c.drawCentredString(lx*IN, y, t); y -= (sz+3)*k
    c.restoreState()

def _tile_name(r, col): return f"{chr(65+r)}{col+1}"

def _draw_tiles(c, pieces, place, cols, rows, meta, pagesize, first_pdf_page):
    PW, PH = pagesize; mx = (PW-TILE_W*IN)/2; my = (PH-TILE_H*IN)/2
    level = meta.get("level", 5)
    used = _used_tiles(pieces, place, cols, rows)
    for idx, (r, col) in enumerate(used):
        tx0 = col*TILE_W; ty0 = (rows-1-r)*TILE_H
        c.saveState()
        cp = c.beginPath(); cp.rect(mx, my, TILE_W*IN, TILE_H*IN); c.clipPath(cp, stroke=0)
        c.translate(mx-tx0*IN, my-ty0*IN)
        c.setStrokeColor(colors.Color(.88, .88, .88)); c.setLineWidth(0.3)   # faint 1" grid
        for i in range(int(cols*TILE_W)+1): c.line(i*IN, ty0*IN, i*IN, (ty0+TILE_H)*IN)
        for j in range(int(rows*TILE_H)+1): c.line(tx0*IN, j*IN, (tx0+TILE_W)*IN, j*IN)
        for p in pieces: draw_piece(c, p, *place[p.name], level=level)
        c.restoreState()
        g = colors.Color(.45, .45, .45); c.setStrokeColor(g); c.setFillColor(g); c.setLineWidth(0.8)
        c.rect(mx, my, TILE_W*IN, TILE_H*IN)
        d = 9
        def diamond(x, y, lab, dxl, dyl):
            pth = c.beginPath(); pth.moveTo(x-d, y); pth.lineTo(x, y+d); pth.lineTo(x+d, y); pth.lineTo(x, y-d); pth.close()
            c.drawPath(pth, stroke=1, fill=0); c.setFont("Helvetica", 7); c.drawCentredString(x+dxl, y+dyl, lab)
        if col+1 < cols and (r, col+1) in used:
            for f in (1/3, 2/3): diamond(mx+TILE_W*IN, my+TILE_H*IN*f, _tile_name(r, col+1), 0, 12)
        if col > 0 and (r, col-1) in used:
            for f in (1/3, 2/3): diamond(mx, my+TILE_H*IN*f, _tile_name(r, col-1), 0, 12)
        if r+1 < rows and (r+1, col) in used:
            for f in (1/3, 2/3): diamond(mx+TILE_W*IN*f, my, _tile_name(r+1, col), 18, -3)
        if r > 0 and (r-1, col) in used:
            for f in (1/3, 2/3): diamond(mx+TILE_W*IN*f, my+TILE_H*IN, _tile_name(r-1, col), 18, -3)
        c.setFillColor(colors.black); c.setFont("Helvetica-Bold", 11)
        c.drawString(mx, my+TILE_H*IN+8, f"Tile {_tile_name(r, col)}")
        c.setFont("Helvetica", 8)
        c.drawRightString(mx+TILE_W*IN, my+TILE_H*IN+8,
                          f"{meta['title']}  -  row {chr(65+r)}, column {col+1}  -  PDF page {first_pdf_page+idx}")
        c.setStrokeColor(colors.black); c.setLineWidth(1)          # 1" scale bar in the margin
        bx = mx+TILE_W*IN/2-36; by = my-14
        c.line(bx, by, bx+72, by); c.line(bx, by-3, bx, by+3); c.line(bx+72, by-3, bx+72, by+3)
        c.setFont("Helvetica", 7); c.drawString(bx+78, by-2.5, "this bar = exactly 1 inch")
        c.showPage()
    return used

def _check_page(c, pieces, place, cols, rows, used, meta, pagesize, n_tiles_first):
    PW, PH = pagesize; level = meta.get("level", 5); K = PLAIN if level <= 5 else TERSE
    c.setFont("Helvetica-Bold", 16); c.drawString(40, PH-50, "PRINT CHECK + PAGE MAP")
    c.setFont("Helvetica", 9.5)
    msg = ["1. Print THIS page first. In the print window choose 'Actual size' or '100%'. Never 'Fit to page'.",
           "2. Measure the square with a ruler. It must be exactly 4 inches (10.16 cm) on every side.",
           "3. Only if it is right: print the tile pages. Cut along the grey border on each tile (or fold it back),",
           "    then tape tiles edge to edge so the half-diamonds meet to make full diamonds. Follow the map below."]
    for i, m in enumerate(msg): c.drawString(40, PH-70-i*12.5, m)
    sx, sy = 40, PH-130-4*IN       # test square position (fixed; verify_pdf relies on it)
    c.setLineWidth(1.5); c.rect(sx, sy, 4*IN, 4*IN)
    c.setLineWidth(0.5); c.rect(sx+1.5*IN, sy+1.5*IN, IN, IN)
    c.setFont("Helvetica", 9); c.drawCentredString(sx+2*IN, sy+2*IN+40, "inner square = 1 in x 1 in")
    c.setFont("Helvetica-Bold", 11); c.drawCentredString(sx+2*IN, sy+3.5*IN, "TEST SQUARE  4 in x 4 in")
    # symbol key
    kx = sx+4*IN+18; ky = sy+4*IN-4; c.setFont("Helvetica-Bold", 10); c.drawString(kx, ky, "What the marks mean"); ky -= 12
    st = ParagraphStyle("k", fontName="Helvetica", fontSize=7.8, leading=9.3)
    for key in ("cut", "stitch", "grain", "fold", "notch", "hem", "dart"):
        para = Paragraph(K[key], st); w, h = para.wrap(PW-kx-36, 400); para.drawOn(c, kx, ky-h); ky -= h+5
    # map
    top = sy-30; c.setFont("Helvetica-Bold", 10); c.drawString(40, top, "Page map (how the tiles go together; grey = printed)")
    availw, availh = PW-80, top-70
    s = min(availw/(cols*TILE_W), availh/(rows*TILE_H)); ox, oy = 40, top-12-rows*TILE_H*s
    for r in range(rows):
        for col in range(cols):
            x = ox+col*TILE_W*s; y = oy+(rows-1-r)*TILE_H*s
            if (r, col) in used:
                c.setFillColor(colors.Color(.92, .92, .92)); c.rect(x, y, TILE_W*s, TILE_H*s, fill=1, stroke=0)
            c.setStrokeColor(colors.grey); c.setLineWidth(0.4); c.rect(x, y, TILE_W*s, TILE_H*s)
            if (r, col) in used:
                c.setFillColor(colors.grey); c.setFont("Helvetica", 7); c.drawString(x+2, y+TILE_H*s-8, _tile_name(r, col))
    c.setStrokeColor(colors.black); c.setFillColor(colors.black); c.setLineWidth(0.9)
    for p in pieces:
        dx, dy = place[p.name]
        c.saveState(); c.translate(ox, oy); c.scale(s/IN, s/IN); c.setLineWidth(0.9*IN/s)
        c.drawPath(_path(c, [(x+dx, y+dy) for x, y in p.cutline()])); c.restoreState()
        x0, y0, x1, y1 = p.bbox(); c.setFont("Helvetica", 7)
        c.drawCentredString(ox+((x0+x1)/2+dx)*s, oy+((y0+y1)/2+dy)*s, (p.letter or "")+" "+p.name)
    c.setFont("Helvetica", 8)
    c.drawString(40, 40, f"{len(used)} tile pages to print. Each tile is {TILE_W} x {TILE_H} in and fits US Letter and A4 paper.")
    c.showPage()

# ------------------------------------------------------------------ booklet
from reportlab.platypus.flowables import Flowable
class LayoutDiagram(Flowable):
    def __init__(self, lay, avail=495):
        Flowable.__init__(self); self.lay = lay
        self.s = min(avail/lay["length"], 190/lay["H"]); self.width = lay["length"]*self.s; self.height = lay["H"]*self.s+30
    def draw(self):
        c = self.canv; lay = self.lay; s = self.s; oy = 14
        c.setFillColor(colors.Color(.96, .96, .96)); c.setStrokeColor(colors.grey); c.setLineWidth(0.6)
        c.rect(0, oy, lay["length"]*s, lay["H"]*s, fill=1)
        c.setFillColor(colors.black); c.setFont("Helvetica", 7.5)
        if lay["mode"] == "lengthwise":
            c.setLineWidth(1.4); c.setDash([6, 2]); c.line(0, oy, lay["length"]*s, oy); c.setDash()
            c.drawString(0, 3, "FOLD (fabric folded in half lengthwise, right sides together)")
            c.drawString(0, oy+lay["H"]*s+4, "SELVAGES (both finished edges together)        grain runs left-right in this picture")
        else:
            c.drawString(0, 3, "SELVAGE          Fabric folded CROSSWISE: put each piece marked 'fold' on its own fold (left edge of the piece)")
            c.drawString(0, oy+lay["H"]*s+4, "SELVAGE")
        for it in lay["items"]:
            pts = [(it["X"]+x, it["Y"]+y) for x, y in it["poly"]]
            p = c.beginPath(); p.moveTo(pts[0][0]*s, oy+pts[0][1]*s)
            for q in pts[1:]: p.lineTo(q[0]*s, oy+q[1]*s)
            p.close(); c.setLineWidth(0.9); c.setFillColor(colors.white); c.drawPath(p, fill=1, stroke=1)
            c.setFillColor(colors.black); cx = (it["X"]+it["w"]/2)*s; cy = oy+(it["Y"]+it["h"]/2)*s
            lab = (it["letter"]+" " if it["letter"] else "")+it["name"]
            c.setFont("Helvetica", 7 if it["w"]*s > 60 else 5.5); c.drawCentredString(cx, cy-2, lab)

def _rl_escape(text):
    """Escape text for ReportLab Paragraph so visitor strings cannot inject markup."""
    from xml.sax.saxutils import escape
    return escape("" if text is None else str(text))


def _booklet(path, meta, pieces, report, pagesize):
    ss = getSampleStyleSheet()
    B = ParagraphStyle("B", parent=ss["Normal"], fontSize=10.5, leading=14.5)
    H = ParagraphStyle("H", parent=ss["Heading2"], spaceBefore=10, spaceAfter=4, keepWithNext=1)
    S = ParagraphStyle("S", parent=B, fontName="Helvetica-Bold", fontSize=11.5, spaceBefore=8)
    T = ParagraphStyle("T", parent=B, leftIndent=14, textColor=colors.Color(.25, .25, .25), fontSize=9.5, leading=12.5)
    safe_title = _rl_escape(meta.get("title", "Pattern"))
    safe_level_name = _rl_escape(meta.get("level_name", ""))
    safe_desc = _rl_escape(meta.get("description", ""))
    doc = SimpleDocTemplate(path, pagesize=pagesize, leftMargin=50, rightMargin=50, topMargin=50, bottomMargin=50,
                            title=safe_title)
    st = [Paragraph(safe_title, ss["Title"]),
          Paragraph(f"Instruction level {_rl_escape(meta.get('level', 5))} of 10 - {safe_level_name}", ss["Italic"]),
          Spacer(1, 8), Paragraph(safe_desc, B)]
    def table(title, rows, widths=None):
        if not rows: return
        t = Table([[Paragraph(str(x), B) for x in r] for r in rows], colWidths=widths, hAlign="LEFT")
        t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.grey), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("BACKGROUND", (0, 0), (-1, 0), colors.Color(.9, .9, .9))]))
        st.extend([Paragraph(title, H), t])
    table("Measurements this pattern was drafted for", [["Measurement", "Value"]]+meta.get("measurements", []), [230, 150])
    table("Finished size", [["What", "Finished"]]+meta.get("finished", []), [230, 150])
    if meta.get("materials"):
        st.append(Paragraph("What you need", H)); st += [Paragraph("&bull; "+m, B) for m in meta["materials"]]
    cut = [["Piece", "How many", "Notes"]]+[[f"{p.letter or ''} {p.name} (printed pattern piece)", p.cut, "; ".join(p.notes)] for p in pieces]
    cut += meta.get("cut_chart", [])
    table("Cutting list", cut, [200, 110, 180])
    lay = meta.get("_layout")
    if lay:
        st.append(Paragraph("Cutting layout", H))
        st.append(Paragraph(f"How the pieces fit on {lay['width']:g}\" wide fabric, about {lay['fabric_len']/36:.2f} yards long before the safety margin. "
                            "Every outline is cut through two layers" + (" unless the list says cut 1." if True else ""), T))
        st.append(Spacer(1, 4)); st.append(LayoutDiagram(lay))
    if meta.get("before"):
        st.append(Paragraph("Before you start", H)); st += [Paragraph("&bull; "+m, B) for m in meta["before"]]
    st.append(Paragraph("Sewing steps", H))
    for i, step in enumerate(meta.get("steps", []), 1):
        blk = [Paragraph(f"{i}. {step['title']}", S), Paragraph(step["text"], B)]
        if step.get("tip"): blk.append(Paragraph("<i>Tip:</i> "+step["tip"], T))
        if step.get("check"): blk.append(Paragraph("<i>Check:</i> "+step["check"], T))
        st.append(KeepTogether(blk))
    if meta.get("glossary"):
        st.append(Paragraph("Words used in this pattern", H))
        st += [Paragraph(f"<b>{a}</b> - {b}", B) for a, b in meta["glossary"]]
    if report:
        st.append(Paragraph("Accuracy checks run on this pattern", H))
        st.append(Paragraph("These were calculated from the pattern geometry before the PDF was made. "
                            "They confirm the pieces fit each other; they cannot confirm fit on a body - "
                            "sew a test version in cheap fabric (a 'muslin') before cutting good fabric.", T))
        table("", [["Check", "Result", ""]]+[[r[0], r[1], "PASS" if r[2] else "FAIL"] for r in report.rows], [190, 240, 50])
    doc.build(st)

def build_pdf(out, pieces, meta, report=None, paper="letter"):
    """Write booklet + print-check page + tiles. Returns dict with layout info."""
    from pypdf import PdfReader, PdfWriter
    pagesize = letter if paper == "letter" else A4
    for i, p in enumerate(pieces):
        if not p.letter: p.letter = chr(65+i)
    tmp = tempfile.mkdtemp()
    try:
        b = os.path.join(tmp, "b.pdf"); t = os.path.join(tmp, "t.pdf")
        _booklet(b, meta, pieces, report, pagesize)
        nb = len(PdfReader(b).pages)
        if not pieces:                      # rectangles-only project: booklet is the whole pattern
            shutil.copy(b, out)
            return dict(place={}, cols=0, rows=0, used=[], booklet_pages=nb, pagesize=pagesize)
        place, cols, rows = layout(pieces)
        c = canvas.Canvas(t, pagesize=pagesize)
        # dry run to learn which tiles are used
        dry = canvas.Canvas(os.path.join(tmp, "d.pdf"), pagesize=pagesize)
        used = _draw_tiles(dry, pieces, place, cols, rows, meta, pagesize, 0)
        _check_page(c, pieces, place, cols, rows, used, meta, pagesize, nb+2)
        _draw_tiles(c, pieces, place, cols, rows, meta, pagesize, nb+2)
        c.save()
        w = PdfWriter()
        for f in (b, t):
            for pg in PdfReader(f).pages: w.add_page(pg)
        with open(out, "wb") as fh: w.write(fh)
        return dict(place=place, cols=cols, rows=rows, used=used, booklet_pages=nb, pagesize=pagesize)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

# ------------------------------------------------- end-to-end PDF re-measure
def make(draft, meta, out, paper="letter", fabric_width=44):
    """One call: merge a draft (from drafts.py or your own) with instruction
    meta, build the PDF, re-measure it, print every check. Returns True if all pass."""
    m = dict(meta)
    m.setdefault("level_name", LEVELS.get(m.get("level", 5), ""))
    m.setdefault("measurements", draft.get("measurements", []))
    m.setdefault("finished", draft.get("finished", []))
    rects = draft.get("rects", [])
    m["cut_chart"] = [[f"{n} (no paper piece - measure and mark a rectangle)", f"Cut {c}",
                       f"{frac(w)} across the fabric x {frac(h)} along the selvage"] for n, w, h, c in rects] + m.get("cut_chart", [])
    for i, p in enumerate(draft["pieces"]):
        if not p.letter: p.letter = chr(65+i)
    try: lay = cutting_layout(draft["pieces"], rects, fabric_width)
    except ValueError as e: lay = None; print("LAYOUT:", e)
    mats = list(m.get("materials", []))
    if lay:
        m["_layout"] = lay
        mats.insert(0, f"Fabric: {frac(lay['yards'])[:-1]} yards of {fabric_width}\" wide fabric (from the cutting layout below, with a small margin). Buy more for one-way prints, plaids or fabric that shrinks a lot.")
        if lay["mode"] == "crosswise": m.setdefault("before", [])
    else:
        mats.insert(0, f"Fabric: a piece is too large for {fabric_width}\" wide fabric - choose wider fabric.")
    m["materials"] = mats
    m["before"] = list(draft.get("warnings", [])) + list(m.get("before", []))
    rep = draft["report"]
    for p in draft["pieces"]:                       # every outline must be a clean, non-crossing shape
        bad = crossings(p.seamline())+crossings(p.cutline())
        rep.rows.append((f"Outline of '{p.name}' is a clean shape", "no crossings" if not bad else f"{bad} crossings", bad == 0, ""))
    info = build_pdf(out, draft["pieces"], m, rep, paper)
    print(rep.text()); ok = rep.ok()
    if draft["pieces"]:
        v = verify_pdf(out, draft["pieces"], info); print(v.text()); ok = ok and v.ok()
    print(f"{out}: {info['booklet_pages']} instruction pages + {len(info['used'])} tiles. ALL CHECKS {'PASSED' if ok else 'FAILED - do not deliver'}")
    return ok

def _rasterize_pdf_pages(pdf, dpi, first_page_1based):
    """Render PDF pages to grayscale PNGs. Prefer pdftoppm; fall back to pypdfium2."""
    tmp = tempfile.mkdtemp()
    prefix = os.path.join(tmp, "p")
    if shutil.which("pdftoppm"):
        subprocess.run(
            ["pdftoppm", "-r", str(dpi), "-gray", "-f", str(first_page_1based), "-png", pdf, prefix],
            check=True,
        )
        files = sorted(glob.glob(prefix + "*.png"), key=lambda f: int(re.search(r"(\d+)\.png$", f).group(1)))
        return tmp, files

    import pypdfium2 as pdfium
    from PIL import Image
    doc = pdfium.PdfDocument(pdf)
    scale = dpi / 72.0
    files = []
    for i in range(first_page_1based - 1, len(doc)):
        page = doc[i]
        bitmap = page.render(scale=scale, grayscale=True)
        pil = bitmap.to_pil().convert("L")
        path = f"{prefix}-{i + 1:02d}.png"
        pil.save(path)
        files.append(path)
    return tmp, files


def verify_pdf(pdf, pieces, info, dpi=144):
    """Rasterise the finished PDF, stitch the tiles back together and measure
    (a) the test square and (b) the overall extent of the cut lines, comparing
    with the drafted geometry. Returns a Report."""
    import numpy as np
    from PIL import Image
    rep = Report()
    first = info["booklet_pages"] + 1
    tmp, files = _rasterize_pdf_pages(pdf, dpi, first)
    try:
        PW, PH = info["pagesize"]; s = dpi / 72.0
        chk = np.array(Image.open(files[0]).convert("L")) < 100
        sx, sy = 40, PH - 130 - 4 * IN
        reg = chk[int((PH - sy - 4 * IN) * s) - 12:int((PH - sy) * s) + 12, int(sx * s) - 12:int((sx + 4 * IN) * s) + 12]
        ys, xs = np.where(reg)
        # outer square = extreme dark pixels; subtract the 1.5pt line width (centre to centre)
        lw = 1.5 * s
        rep.match("Test square width in rendered PDF", (xs.max() - xs.min() + 1 - lw) / dpi, 4.0, tol=0.02)
        rep.match("Test square height in rendered PDF", (ys.max() - ys.min() + 1 - lw) / dpi, 4.0, tol=0.02)
        cols, rows = info["cols"], info["rows"]
        tw, th = int(round(TILE_W * dpi)), int(round(TILE_H * dpi))
        sheet = np.zeros((rows * th, cols * tw), bool)
        mx = (PW - TILE_W * IN) / 2 * s; my = (PH - TILE_H * IN) / 2 * s
        for f, (r, col) in zip(files[1:], info["used"]):
            im = np.array(Image.open(f).convert("L")) < 60
            x0, y0 = int(round(mx)), int(round(my))
            tile = im[y0 + 3:y0 + th - 3, x0 + 3:x0 + tw - 3]
            sheet[r * th + 3:r * th + 3 + tile.shape[0], col * tw + 3:col * tw + 3 + tile.shape[1]] = tile
        rep.info("Tile pages re-assembled", f"{len(info['used'])} tiles into a {cols * TILE_W:.2f}\" x {rows * TILE_H:.2f}\" sheet")
        lw = 1.6 * s / dpi
        for p in pieces:        # measure each piece inside its own region of the stitched sheet
            dx, dy = info["place"][p.name]; x0, y0, x1, y1 = p.bbox()
            H = rows * TILE_H; pad = 0.2
            ra, rb = int((H - (y1 + dy) - pad) * dpi), int((H - (y0 + dy) + pad) * dpi)
            ca, cb = int((x0 + dx - pad) * dpi), int((x1 + dx + pad) * dpi)
            ys, xs = np.where(sheet[max(ra, 0):rb, max(ca, 0):cb])
            rep.match(f"Printed width of '{p.name}' vs drafted", (xs.max() - xs.min() + 1) / dpi - lw, x1 - x0, tol=0.03)
            rep.match(f"Printed height of '{p.name}' vs drafted", (ys.max() - ys.min() + 1) / dpi - lw, y1 - y0, tol=0.03)
        return rep
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
