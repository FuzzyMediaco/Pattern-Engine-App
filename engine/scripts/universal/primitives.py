"""Low-level panel constructors used by the generative synthesizer."""
from __future__ import annotations

import math

from patternkit import Edge, Piece, Report, arc, bez, flip_y, frac, plen, quad


def _lab(level: int, plain: str, std: str) -> str:
    return plain if level <= 5 else std


def rect_panel(name: str, width: float, height: float, *, count: int = 1,
               cut: str | None = None, sa: float = 0.5, hem: float = 0.0,
               fold_left: bool = False, level: int = 5, grain_along: str = 'height',
               notes: list[str] | None = None) -> Piece:
    """Axis-aligned rectangle. Origin bottom-left, y up before flip for PDF."""
    lab = lambda p, s: _lab(level, p, s)
    w, h = width, height
    top_kind, top_allow, top_label = ('hem', hem, lab('TOP / HEM FOLD', 'TOP HEM')) if hem else ('seam', sa, lab('TOP', 'TOP'))
    bot_kind, bot_allow, bot_label = ('hem', hem, lab('BOTTOM / HEM FOLD', 'BOTTOM HEM')) if hem and not fold_left else ('seam', sa, lab('BOTTOM', 'BOTTOM'))
    left = Edge('left', [(0, 0), (0, h)], 'fold' if fold_left else 'seam', 0 if fold_left else sa,
                lab('PLACE ON FOLD', 'FOLD') if fold_left else lab('LEFT SEAM', 'LEFT'))
    bottom = Edge('bottom', [(0, 0), (w, 0)][::-1] if False else [(w, 0), (0, 0)], bot_kind, bot_allow, bot_label)
    # Build clockwise with y-up then flip_y for patternkit convention (y down in pieces often via flip)
    # Match existing drafts: use flip_y so positive y in construction becomes down on paper.
    pts_bottom = [(0, 0), (w, 0)]
    pts_right = [(w, 0), (w, h)]
    pts_top = [(w, h), (0, h)]
    pts_left = [(0, h), (0, 0)]
    edges = [
        Edge('bottom', flip_y(pts_bottom), bot_kind, bot_allow, bot_label),
        Edge('right', flip_y(pts_right), 'seam', sa, lab('SIDE SEAM', 'SIDE')),
        Edge('top', flip_y(pts_top), top_kind, top_allow, top_label),
        Edge('left', flip_y(pts_left), 'fold' if fold_left else 'seam', 0 if fold_left else sa,
             lab('PLACE ON FOLD - do not cut', 'PLACE ON FOLD') if fold_left else lab('SIDE SEAM', 'SIDE')),
    ]
    gx = w * 0.45
    if grain_along == 'width':
        grain = ((1, -h * 0.5), (w - 1, -h * 0.5))
    else:
        grain = ((gx, -1.2), (gx, -(h - 1.2)))
    return Piece(
        name, edges,
        cut=cut or (f'Cut {count}' + (' on fold' if fold_left else '')),
        count=count,
        grain=grain,
        label_pos=(w * 0.5, -h * 0.55),
        notes=notes or [],
    )


def circle_sector_panel(name: str, inner_r: float, outer_r: float, sweep_deg: float = 90,
                        *, count: int = 1, sa: float = 0.5, hem: float = 0.5,
                        on_fold: bool = True, level: int = 5) -> Piece:
    """Quarter/half circle panel for circle skirts, cape flares, round softies."""
    lab = lambda p, s: _lab(level, p, s)
    sweep = max(30.0, min(180.0, sweep_deg))
    waist = arc((0, 0), inner_r, 0, -sweep)
    hem_pts = arc((0, 0), outer_r, -sweep, 0)
    edges = [
        Edge('waist', waist, 'seam', sa, lab('WAIST / NECK EDGE', 'INNER EDGE')),
        Edge('fold', [(0, -inner_r), (0, -outer_r)], 'fold' if on_fold else 'seam', 0 if on_fold else sa,
             lab('PLACE ON FOLD', 'FOLD') if on_fold else lab('CENTER SEAM', 'CENTER')),
        Edge('hem', hem_pts, 'seam', hem, lab(f'HEM ({frac(hem)})', 'HEM')),
        Edge('side', [(outer_r, 0), (inner_r, 0)], 'seam', sa, lab('SIDE / BACK SEAM', 'SIDE')),
    ]
    ang = math.radians(-sweep / 2)
    return Piece(
        name, edges,
        cut=f'Cut {count}' + (' on fold' if on_fold else ''),
        count=count,
        grain=((1.5, -inner_r - 2), (1.5, -outer_r + 2)),
        notches=[('waist', plen(waist) / 2, 1)],
        label_pos=((inner_r + (outer_r - inner_r) * 0.55) * math.cos(ang),
                   (inner_r + (outer_r - inner_r) * 0.55) * math.sin(ang)),
        notes=[lab('Inner curve joins a waistband or facing', 'Inner curve = join edge')],
    )


def tapered_limb(name: str, length: float, base_w: float, tip_w: float, *,
                 count: int = 2, sa: float = 0.25, level: int = 5) -> Piece:
    """Tapered soft-toy limb / tentacle / sleeve cut-on strip."""
    lab = lambda p, s: _lab(level, p, s)
    hb, ht = base_w / 2, tip_w / 2
    # Walk clockwise in y-up space: base → right side → tip → left side.
    base = [(-hb, 0), (hb, 0)]
    right = quad((hb, 0), ((hb + ht) / 2, length * 0.55), (ht, length))
    tip = [(ht, length), (-ht, length)]
    left = quad((-ht, length), (-(hb + ht) / 2, length * 0.55), (-hb, 0))
    edges = [
        Edge('base', flip_y(base), 'seam', sa, lab('JOIN TO BODY', 'BODY JOIN')),
        Edge('right', flip_y(right), 'seam', sa, None),
        Edge('tip', flip_y(tip), 'seam', sa, lab('TIP', 'TIP')),
        Edge('left', flip_y(left), 'seam', sa, None),
    ]
    return Piece(
        name, edges, cut=f'Cut {count}', count=count,
        grain=((0, -1), (0, -(length - 1))),
        label_pos=(0, -length * 0.45),
        notes=[lab('Sew in pairs, stuff lightly, then join at the base', 'Pair, stuff, join at base')],
    )


def ellipse_body(name: str, width: float, height: float, *, count: int = 2,
                 sa: float = 0.25, level: int = 5) -> Piece:
    """Softie body — approximate ellipse as bezier lobes."""
    lab = lambda p, s: _lab(level, p, s)
    a, b = width / 2, height / 2
    # Four cubic approximations of an ellipse
    k = 0.5523
    top = bez((0, b), (a * k, b), (a, b * k), (a, 0))
    right = bez((a, 0), (a, -b * k), (a * k, -b), (0, -b))
    bottom = bez((0, -b), (-a * k, -b), (-a, -b * k), (-a, 0))
    left = bez((-a, 0), (-a, b * k), (-a * k, b), (0, b))
    ring = top + right[1:] + bottom[1:] + left[1:]
    edges = [Edge('outline', flip_y(ring), 'seam', sa, lab('OUTER SEAM - leave a turning gap', 'SEAM (leave gap)'))]
    return Piece(
        name, edges, cut=f'Cut {count}', count=count,
        grain=((0, b * 0.4), (0, -b * 0.4)),
        label_pos=(0, 0),
        notes=[lab('Leave a 2\" opening to turn and stuff', 'Leave turning gap')],
    )


def trap_panel(name: str, top_w: float, bottom_w: float, height: float, *,
               count: int = 1, sa: float = 0.5, hem: float = 1.0, level: int = 5,
               fold_center: bool = False) -> Piece:
    """Trapezoid — A-line / flared skirt half, robe front, cape side."""
    lab = lambda p, s: _lab(level, p, s)
    tw, bw = top_w, bottom_w
    # Centered on x=0 if fold, else x from 0
    if fold_center:
        tl, tr = 0.0, tw
        bl, br = 0.0, bw
        left_kind = 'fold'
        left_allow = 0.0
        left_label = lab('PLACE ON FOLD', 'FOLD')
    else:
        tl, tr = 0.0, tw
        bl, br = (bw - tw) / 2, (bw + tw) / 2
        if bl < 0:
            # top wider than bottom
            bl, br = 0.0, bw
            tl, tr = (tw - bw) / 2, (tw + bw) / 2
        left_kind = 'seam'
        left_allow = sa
        left_label = lab('SIDE / CENTER', 'SIDE')
    top = [(tl, height), (tr, height)]
    right = [(tr, height), (br, 0)]
    bottom = [(br, 0), (bl, 0)]
    left = [(bl, 0), (tl, height)]
    edges = [
        Edge('waist', flip_y(top), 'seam', sa, lab('WAIST / JOIN EDGE', 'WAIST')),
        Edge('side_r', flip_y(right), 'seam', sa, lab('SIDE SEAM', 'SIDE')),
        Edge('hem', flip_y(bottom), 'hem', hem, lab('HEM FOLD', 'HEM')),
        Edge('side_l', flip_y(left), left_kind, left_allow, left_label),
    ]
    cx = (tr + br) / 4 + tl / 2
    return Piece(
        name, edges,
        cut=f'Cut {count}' + (' on fold' if fold_center else ''),
        count=count,
        grain=((max(tr, br) * 0.45, -1.5), (max(tr, br) * 0.45, -(height - 1.5))),
        label_pos=(max(tr, br) * 0.4, -height * 0.5),
        notes=[],
    )


def matching_report(*pairs: tuple[str, float, float, float]) -> Report:
    rep = Report()
    for name, a, b, tol in pairs:
        rep.match(name, a, b, tol)
    return rep
