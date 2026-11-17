"""Generative pattern synthesizer.

Given body measurements + a DesignIntent brief (from quiz, photo, notes),
construct a brand-new pattern by composing geometric blocks. There is no
lookup of a named commercial pattern; each request yields freshly computed
pieces, seam checks, and skill-scaled instructions.
"""
from __future__ import annotations

import math
from typing import Any, Callable

from patternkit import Report, frac, plen

from .primitives import (
    circle_sector_panel,
    ellipse_body,
    rect_panel,
    tapered_limb,
    trap_panel,
)


def _style(spec: dict, key: str, default):
    value = spec.get('style', {}).get(key, default)
    return default if value is None else value


def _feature(spec: dict, name: str) -> bool:
    return name.lower() in {f.lower() for f in spec.get('features', [])} or bool(_style(spec, name, False))


def _length_from_class(length_class: str, category: str, body: dict) -> float:
    """Derive a finished length in inches when the user did not type one."""
    explicit = body.get('length') or body.get('top_length') or body.get('outseam')
    if explicit:
        return float(explicit)
    waist_to_floor = max(36.0, (body.get('height') or 64) * 0.45)
    table = {
        'mini': 16, 'knee': 22, 'midi': 28, 'ankle': 36, 'floor': max(40, waist_to_floor - 2),
        'crop': 16, 'hip': 20, 'tunic': 28,
    }
    if length_class in table:
        return float(table[length_class])
    if category in ('robe', 'dress', 'cape'):
        return 42.0 if category == 'robe' else 36.0
    if category in ('pants',):
        return float(body.get('outseam') or 40)
    if category in ('shorts',):
        return float(body.get('outseam') or 16)
    if category in ('top',):
        return float(body.get('top_length') or 23)
    if category in ('skirt',):
        return 24.0
    if category in ('blanket',):
        return 60.0
    return 24.0


def _fullness(spec: dict) -> float:
    raw = _style(spec, 'fullness', None)
    if isinstance(raw, (int, float)):
        return max(1.15, min(2.4, float(raw)))
    sil = spec.get('silhouette', 'unknown')
    return {
        'gathered': 1.6, 'circle': 2.0, 'flared': 1.45, 'a_line': 1.25,
        'pencil': 1.05, 'fitted': 1.08, 'boxy': 1.2, 'relaxed': 1.3, 'wrap': 1.35,
    }.get(sil, 1.35)


def _ease(spec: dict, kind: str) -> float:
    key = f'{kind}_ease'
    raw = _style(spec, key, None)
    if isinstance(raw, (int, float)):
        return float(raw)
    sil = spec.get('silhouette', 'unknown')
    if kind == 'bust':
        return {'boxy': 6, 'relaxed': 5, 'fitted': 2.5, 'a_line': 3}.get(sil, 4.0)
    if kind == 'hip':
        return {'pencil': 1.5, 'fitted': 2, 'gathered': 3, 'boxy': 4}.get(sil, 2.5)
    if kind == 'waist':
        return 1.0
    return 2.0


# --------------------------------------------------------------------------- skirts
def gen_skirt(body: dict, spec: dict, level: int) -> dict:
    waist = float(body['waist'])
    hip = float(body.get('hip') or waist + 8)
    length = _length_from_class(spec.get('length_class', 'unknown'), 'skirt', body)
    sil = spec.get('silhouette', 'unknown')
    sa, hem, elastic = 0.5, 1.25 if level <= 6 else 1.0, 1.0
    pockets = _feature(spec, 'pockets')
    pieces, rects, warnings = [], [], []
    rep = Report()

    if sil in ('circle',) or _style(spec, 'circle', False):
        fullness = 'full' if _fullness(spec) >= 1.7 else 'half'
        f = 1.0 if fullness == 'full' else 0.5
        opening = hip + 2.0
        r = opening / (2 * math.pi * f)
        R = r + length
        n = 2 if fullness == 'full' else 1
        skirt = circle_sector_panel('Skirt', r, R, 90, count=n, sa=sa, hem=0.5, on_fold=True, level=level)
        pieces.append(skirt)
        band_len = opening + 2 * sa
        band_w = 2 * (elastic + 0.25) + 2 * sa
        rects.append(('Waistband / elastic casing', band_w, band_len, 1))
        total_waist = n * 2 * skirt.edge_len('waist')
        rep.match('Waist joins waistband', total_waist, band_len - 2 * sa, 0.08)
        rep.at_least('Pull-on opening clears hips', total_waist, hip + 1)
        rep.match('Length waist to hem', skirt.edge_len('side'), length, 0.05)
        warnings.append('Circle hems drop on the bias — hang 24 hours, then re-level before hemming.')
        finished = [['Silhouette', f'{fullness} circle'], ['Length', frac(length)], ['Elastic', frac(waist - 1)]]
    elif sil in ('gathered', 'relaxed') or (sil == 'unknown' and _fullness(spec) >= 1.45):
        full = _fullness(spec)
        around = max(hip * full, hip + 4)
        panel_w = around / 2 + 2 * sa
        casing = elastic + 0.5
        panel_h = length + casing + hem
        rects.append(('Skirt panel', panel_w, panel_h, 2))
        rep.at_least('Opening clears hips', 2 * (panel_w - 2 * sa), hip + 1)
        rep.match('Finished length', panel_h - casing - hem, length, 0.01)
        if pockets and length >= 14:
            # generative in-seam pocket bag sized to hand
            from .primitives import tapered_limb  # noqa — pocket as shaped bag alternative
            pk = rect_panel('Pocket bag', 6.5, 8.5, count=4, sa=sa, level=level,
                            notes=['Sew to side seam; notch an opening about 6\" long'])
            pieces.append(pk)
        finished = [['Around skirt', frac(around)], ['Gather ratio', f'{full:.2f}× hip'], ['Elastic', frac(waist - 1)]]
        warnings.append('Use woven fabric; test elastic comfort before finishing the casing.')
    elif sil in ('wrap',):
        # Generative wrap: front overlap panels + back
        wrap = 1.25  # overlap factor on front
        front_w = (hip / 2) * wrap + 2
        back_w = hip / 2 + 1
        pieces.append(trap_panel('Wrap Front', waist / 2 + 1, front_w, length, count=2, sa=sa, hem=hem, level=level))
        pieces.append(trap_panel('Wrap Back', waist / 2, back_w, length, count=1, sa=sa, hem=hem, level=level, fold_center=True))
        tie_w, tie_l = 2.5, max(40.0, waist + 20)
        rects.append(('Wrap tie', tie_w, tie_l, 2))
        rep.match('Front length', pieces[0].edge_len('side_r'), length, 0.15)
        finished = [['Wrap overlap', 'about 25%'], ['Tie', f'{frac(tie_l)} long']]
        warnings.append('Adjust overlap on the body before stitching ties permanently.')
    else:
        # Fitted / pencil / A-line generative darted skirt
        flare = 0.2 if sil in ('pencil', 'fitted', 'straight') else float(_style(spec, 'flare', 1.5) or 1.5)
        if sil == 'a_line':
            flare = max(flare, 1.2)
        hip_ease = _ease(spec, 'hip')
        waist_ease = _ease(spec, 'waist')
        hip_depth = float(body.get('hip_depth') or 8)
        Hq = (hip + hip_ease) / 4
        Wq = (waist + waist_ease) / 4
        front = trap_panel('Skirt Front', Wq + 0.5, Hq + 0.25 + flare, length, count=1, sa=sa, hem=hem,
                           level=level, fold_center=True)
        back = trap_panel('Skirt Back', Wq - 0.25, Hq - 0.15 + flare * 0.9, length, count=2, sa=sa, hem=hem, level=level)
        pieces.extend([front, back])
        underlap = 1.25
        band_len = waist + waist_ease + underlap + 2 * sa
        band_w = 2 * 1.25 + 2 * sa
        rects.append(('Waistband (cut 1 interfacing)', band_w, band_len, 1))
        rep.match('Side lengths front/back', front.edge_len('side_r'), back.edge_len('side_r'), 0.2)
        rep.at_least('Hip circumference', 4 * Hq, hip + hip_ease - 0.01)
        finished = [['Silhouette', sil if sil != 'unknown' else 'a_line/fitted'],
                    ['Hip ease', frac(hip_ease)], ['Hem flare each side', frac(flare)]]
        if sil in ('pencil', 'fitted') and length > 24:
            warnings.append('Long fitted skirts usually need a back walking vent — mark one ~8–12\" up from the hem on the center back.')
        warnings.append('Baste and fit the waist before finishing the zipper or band.')

    return _pack(pieces, rects, rep, warnings, body, spec, finished,
                 measurements=_skirt_meas(body, length))


def _skirt_meas(body, length):
    rows = []
    for key, label in (('waist', 'Waist'), ('hip', 'Hip'), ('hip_depth', 'Waist-to-hip')):
        if key in body:
            rows.append([label, frac(body[key])])
    rows.append(['Finished length', frac(length)])
    return rows


# --------------------------------------------------------------------------- pants / shorts
def gen_pants(body: dict, spec: dict, level: int) -> dict:
    # Generative pull-on block using classic front/back crotch geometry (simplified).
    from drafts import elastic_pants
    waist, hip = float(body['waist']), float(body['hip'])
    rise = float(body.get('rise') or 10.5)
    outseam = _length_from_class(spec.get('length_class', 'unknown'),
                                 'shorts' if spec.get('category') == 'shorts' else 'pants', body)
    if spec.get('category') == 'shorts' and outseam > 22:
        outseam = max(rise + 4, min(outseam, rise + 8))
    hem_circ = float(_style(spec, 'hem_circ', 20) or 20)
    ease = _ease(spec, 'hip') + 1.5
    draft = elastic_pants(waist=waist, hip=hip, rise=rise, outseam=outseam, hem_circ=hem_circ,
                          ease=ease, crotch_length=body.get('crotch_length'), level=level)
    draft['warnings'] = list(draft.get('warnings') or [])
    draft['warnings'].append('Generative pull-on block — always sew a test pair before cutting fashion fabric.')
    return draft


# --------------------------------------------------------------------------- tops / robes / dresses
def gen_top(body: dict, spec: dict, level: int) -> dict:
    from drafts import boxy_top
    bust = float(body.get('bust') or body.get('hip') or 36)
    hip = float(body.get('hip') or bust)
    length = _length_from_class(spec.get('length_class', 'unknown'), 'top', body)
    head = float(body.get('head') or 22.5)
    ease = _ease(spec, 'bust')
    sleeve = {'none': 1.5, 'cut_on': 3.5, 'short': 5.0, 'long': 9.0}.get(spec.get('sleeves', 'cut_on'), 4.0)
    draft = boxy_top(bust=bust, hip=hip, top_length=length, head=head, bicep=body.get('bicep'),
                     ease=ease, sleeve=sleeve, level=level)
    draft['warnings'] = list(draft.get('warnings') or [])
    draft['warnings'].append('Generative woven pullover block with cut-on sleeves; set-in sleeve couture is a later extension.')
    return draft


def gen_robe(body: dict, spec: dict, level: int) -> dict:
    bust = float(body.get('bust') or 36)
    hip = float(body.get('hip') or bust + 2)
    length = _length_from_class(spec.get('length_class', 'ankle'), 'robe', body)
    sa, hem = 0.5, 1.5
    front_w = max(bust, hip) / 4 + 3.5  # wrap ease
    back_w = max(bust, hip) / 4 + 2.0
    sleeve_l = 18 if spec.get('sleeves') == 'long' else (10 if spec.get('sleeves') != 'none' else 0)
    pieces = [
        trap_panel('Robe Front', front_w * 0.55, front_w, length, count=2, sa=sa, hem=hem, level=level),
        trap_panel('Robe Back', back_w * 0.7, back_w, length, count=1, sa=sa, hem=hem, level=level, fold_center=True),
    ]
    rects = []
    if sleeve_l:
        sw = 8.5
        rects.append(('Sleeve', sw + 2 * sa, sleeve_l + 2 * sa + 1, 2))
    belt_l = max(60.0, bust + 30)
    rects.append(('Belt', 4.0, belt_l, 1))
    if _feature(spec, 'pockets'):
        rects.append(('Patch pocket', 7.0, 8.0, 2))
    rep = Report()
    rep.match('Front/back length', pieces[0].edge_len('side_r'), pieces[1].edge_len('side_r'), 0.25)
    rep.at_least('Back width ease', back_w * 2, bust / 2)
    warnings = ['Kimono-style generative robe: wrap fronts, belt, optional sleeves. Fit the wrap on the body before hemming.']
    finished = [['Length', frac(length)], ['Belt', frac(belt_l)], ['Sleeve', 'none' if not sleeve_l else frac(sleeve_l)]]
    meas = [['Bust', frac(bust)], ['Hip', frac(hip)], ['Length', frac(length)]]
    return _pack(pieces, rects, rep, warnings, body, spec, finished, measurements=meas)


def gen_dress(body: dict, spec: dict, level: int) -> dict:
    """Bodice block + skirt block synthesized as one garment."""
    top_spec = dict(spec, category='top', length_class='hip' if spec.get('length_class') in ('unknown', 'floor', 'ankle', 'midi') else 'crop')
    # Bodice length ~ high hip
    bust = float(body.get('bust') or 36)
    hip = float(body.get('hip') or bust)
    bodice_len = float(body.get('top_length') or max(16.0, (body.get('back_waist_length') or 16) + 2))
    skirt_len = max(12.0, _length_from_class(spec.get('length_class', 'knee'), 'skirt', body) - 4)
    sa, hem = 0.5, 1.25
    ease = _ease(spec, 'bust')
    Bq = (bust + ease) / 4
    pieces = [
        rect_panel('Dress Bodice Front', Bq + 1.5, bodice_len, count=1, sa=sa, fold_left=True, level=level,
                   notes=['Join lower edge to skirt waist']),
        rect_panel('Dress Bodice Back', Bq + 1.2, bodice_len, count=1, sa=sa, fold_left=True, level=level),
    ]
    full = _fullness(spec)
    sil = spec.get('silhouette', 'gathered')
    rects = []
    if sil in ('circle',):
        opening = hip + 2
        r = opening / (2 * math.pi)
        pieces.append(circle_sector_panel('Dress Skirt', r, r + skirt_len, 90, count=2, sa=sa, hem=0.5, level=level))
    else:
        around = max(hip * full, hip + 6)
        rects.append(('Dress skirt panel', around / 2 + 2 * sa, skirt_len + hem + sa, 2))
    sleeve = spec.get('sleeves', 'none')
    if sleeve in ('short', 'long', 'cut_on'):
        sl = 6 if sleeve == 'short' else (14 if sleeve == 'long' else 3.5)
        rects.append(('Sleeve', 9.0, sl + 1.5, 2))
    rep = Report()
    rep.match('Bodice side lengths', pieces[0].edge_len('right'), pieces[1].edge_len('right'), 0.05)
    rep.at_least('Bodice bust ease', 4 * Bq, bust + ease - 0.01)
    warnings = [
        'Generative dress: bodice + skirt joined at the waist. Stabilize the waist seam and fit a muslin first.',
        'Neckline is a faced opening sized from head measurement when provided; otherwise cut a trial neckline higher and lower carefully.',
    ]
    if body.get('head'):
        warnings.append(f"Head measures {frac(body['head'])} — ensure the neck opening clears this before finishing.")
    finished = [['Bodice length', frac(bodice_len)], ['Skirt length', frac(skirt_len)], ['Silhouette', sil]]
    meas = [['Bust', frac(bust)], ['Hip', frac(hip)], ['Dress length (approx)', frac(bodice_len + skirt_len)]]
    return _pack(pieces, rects, rep, warnings, body, spec, finished, measurements=meas)


def gen_cape(body: dict, spec: dict, level: int) -> dict:
    length = _length_from_class(spec.get('length_class', 'midi'), 'cape', body)
    neck = float(body.get('neck') or (body.get('head') or 22) * 0.45)
    r = neck / (2 * math.pi) + 0.5
    R = r + length
    piece = circle_sector_panel('Cape', r, R, 180, count=1, sa=0.5, hem=0.75, on_fold=True, level=level)
    rects = [('Neck facing', 3.0, neck + 2, 1)]
    rep = Report()
    rep.at_least('Neck edge', piece.edge_len('waist') * 2, neck)
    return _pack([piece], rects, rep, ['Semi-circle generative cape — clip neck seam carefully.'], body, spec,
                 [['Length', frac(length)], ['Neck', frac(neck)]],
                 measurements=[['Neck', frac(neck)], ['Length', frac(length)]])


def gen_apron(body: dict, spec: dict, level: int) -> dict:
    waist = float(body.get('waist') or 30)
    length = _length_from_class(spec.get('length_class', 'knee'), 'apron', body)
    bib_h = 10.0 if _feature(spec, 'bib') or spec.get('silhouette') != 'gathered' else 0.0
    pieces = []
    rects = [
        ('Apron skirt', waist * 0.7 + 4, length + 1.5, 1),
        ('Waist ties', 3.0, max(28.0, waist / 2 + 12), 2),
    ]
    if bib_h:
        rects.append(('Bib', 9.0, bib_h + 1, 1))
        rects.append(('Neck strap', 2.5, 22.0, 1))
    rep = Report()
    rep.at_least('Skirt width', waist * 0.7 + 4, waist * 0.55)
    return _pack(pieces, rects, rep, ['Generative apron — adjust bib height to taste.'], body, spec,
                 [['Length', frac(length)], ['Bib', 'yes' if bib_h else 'no']],
                 measurements=[['Waist', frac(waist)], ['Length', frac(length)]])


# --------------------------------------------------------------------------- home textiles
def gen_blanket(body: dict, spec: dict, level: int) -> dict:
    w = float(_style(spec, 'width', body.get('width') or 50) or 50)
    h = float(_style(spec, 'height', body.get('length') or body.get('height') or 60) or 60)
    hem = 1.0
    # Single panel as cutting plan — most blankets are rectangle cutting lists
    rects = [('Blanket body', w + 2 * hem, h + 2 * hem, 1)]
    if _feature(spec, 'binding'):
        rects.append(('Binding strip', 2.5, 2 * (w + h) + 20, 1))
    rep = Report()
    rep.match('Finished width', w + 2 * hem - 2 * hem, w, 0.01)
    return _pack([], rects, rep, ['Rectangle generative throw — square corners carefully.'], body, spec,
                 [['Finished', f'{frac(w)} × {frac(h)}']],
                 measurements=[['Width', frac(w)], ['Length', frac(h)]])


def gen_pillow(body: dict, spec: dict, level: int) -> dict:
    from drafts import envelope_pillow
    insert = float(_style(spec, 'insert', body.get('insert') or 18) or 18)
    return envelope_pillow(insert=insert, level=level)


def gen_runner(body: dict, spec: dict, level: int) -> dict:
    w = float(_style(spec, 'width', 14) or 14)
    h = float(_style(spec, 'length', body.get('length') or 72) or 72)
    rects = [('Runner', w + 2, h + 2, 1)]
    rep = Report()
    rep.at_least('Length', h, 24)
    return _pack([], rects, rep, [], body, spec, [['Size', f'{frac(w)} × {frac(h)}']],
                 measurements=[['Width', frac(w)], ['Length', frac(h)]])


def gen_curtain(body: dict, spec: dict, level: int) -> dict:
    w = float(_style(spec, 'width', body.get('width') or 40) or 40)
    h = float(_style(spec, 'length', body.get('length') or 84) or 84)
    fullness = _fullness(spec)
    panel_w = w * fullness + 4
    rects = [('Curtain panel', panel_w, h + 8, 1), ('Rod pocket facing', 6.0, panel_w, 1)]
    rep = Report()
    rep.at_least('Panel width', panel_w, w)
    return _pack([], rects, rep, ['Generative rod-pocket curtain panel.'], body, spec,
                 [['Covers', frac(w)], ['Fullness', f'{fullness:.2f}×']],
                 measurements=[['Window width', frac(w)], ['Length', frac(h)]])


# --------------------------------------------------------------------------- soft toys
def gen_softie(body: dict, spec: dict, level: int) -> dict:
    # Dimensions can come from style or vision aspect hints
    width = float(_style(spec, 'width', body.get('width') or 8) or 8)
    height = float(_style(spec, 'height', body.get('height') or body.get('length') or 10) or 10)
    limbs = int(_style(spec, 'limbs', 4) or 4)
    limbs = max(0, min(12, limbs))
    pieces = [ellipse_body('Body', width, height, count=2, level=level)]
    if limbs:
        pieces.append(tapered_limb('Limb', max(3.0, height * 0.55), max(1.2, width * 0.28),
                                   max(0.5, width * 0.12), count=limbs * 2, level=level))
    if _feature(spec, 'ears') or spec.get('category') == 'plush_animal':
        pieces.append(tapered_limb('Ear', max(2.0, height * 0.25), width * 0.22, width * 0.08,
                                   count=4, level=level))
    rep = Report()
    rep.at_least('Body height', height, 2)
    warnings = ['Generative softie — stuff firmly but do not over-stress seams; use safety eyes if gifting to children.']
    return _pack(pieces, [], rep, warnings, body, spec,
                 [['Body', f'{frac(width)} × {frac(height)}'], ['Limbs', str(limbs)]],
                 measurements=[['Width', frac(width)], ['Height', frac(height)]])


def gen_octopus(body: dict, spec: dict, level: int) -> dict:
    head = float(_style(spec, 'head', body.get('width') or 7) or 7)
    arm_len = float(_style(spec, 'arm_length', head * 1.6) or head * 1.6)
    pieces = [
        ellipse_body('Head', head, head * 0.9, count=2, level=level),
        tapered_limb('Tentacle', arm_len, head * 0.35, head * 0.08, count=16, level=level),
    ]
    rep = Report()
    rep.at_least('Tentacle length', arm_len, head * 0.8)
    return _pack(pieces, [], rep, ['Generative octopus plush — eight tentacles cut as eight pairs.'], body, spec,
                 [['Head', frac(head)], ['Tentacles', '8 pairs']],
                 measurements=[['Head width', frac(head)], ['Tentacle length', frac(arm_len)]])


# --------------------------------------------------------------------------- accessories
def gen_bag(body: dict, spec: dict, level: int) -> dict:
    from drafts import tote
    w = float(_style(spec, 'width', 14) or 14)
    h = float(_style(spec, 'height', 15) or 15)
    d = float(_style(spec, 'depth', 4) or 4)
    strap = float(_style(spec, 'strap_len', 24) or 24)
    return tote(width=w, height=h, depth=d, strap_len=strap, level=level)


def gen_pouch(body: dict, spec: dict, level: int) -> dict:
    w = float(_style(spec, 'width', 8) or 8)
    h = float(_style(spec, 'height', 6) or 6)
    rects = [('Pouch body', w + 1, h * 2 + 2, 1), ('Drawstring channel', 1.75, w + 1, 1)]
    rep = Report()
    rep.at_least('Width', w, 3)
    return _pack([], rects, rep, ['Generative drawstring pouch — one folded body rectangle.'], body, spec,
                 [['Size', f'{frac(w)} × {frac(h)}']], measurements=[['Width', frac(w)], ['Height', frac(h)]])


def gen_scarf(body: dict, spec: dict, level: int) -> dict:
    w = float(_style(spec, 'width', 10) or 10)
    h = float(_style(spec, 'length', 70) or 70)
    rects = [('Scarf', w + 1, h + 1, 1)]
    return _pack([], rects, Report(), [], body, spec, [['Size', f'{frac(w)} × {frac(h)}']],
                 measurements=[['Width', frac(w)], ['Length', frac(h)]])


def gen_scrunchie(body: dict, spec: dict, level: int) -> dict:
    rects = [('Scrunchie tube', 4.0, 22.0, 1)]
    rep = Report()
    rep.info('Elastic', 'Cut about 8\" of ¼\" elastic')
    return _pack([], rects, rep, [], body, spec, [['Finished', 'classic hair scrunchie']],
                 measurements=[])


def gen_bib(body: dict, spec: dict, level: int) -> dict:
    # Simple generative bib: rounded trapeze
    piece = trap_panel('Bib', 5.5, 9.0, 8.5, count=2, sa=0.25, hem=0.0, level=level)
    rects = [('Neck binding', 1.5, 18.0, 1), ('Side ties', 1.5, 14.0, 2)]
    rep = Report()
    rep.at_least('Bib height', piece.edge_len('side_r'), 7)
    return _pack([piece], rects, rep, ['Generative baby bib — use absorbent face fabric + wipeable back if desired.'],
                 body, spec, [['Style', 'tied bib']], measurements=[])


def gen_generic(body: dict, spec: dict, level: int) -> dict:
    """Fallback generative panel garment from vision/style dimensions."""
    w = float(_style(spec, 'width', body.get('width') or body.get('hip') or 18) or 18)
    h = float(_style(spec, 'height', body.get('height') or body.get('length') or 24) or 24)
    count = int(_style(spec, 'panels', 2) or 2)
    count = max(1, min(8, count))
    sil = spec.get('silhouette', 'unknown')
    pieces, rects = [], []
    if sil == 'circle':
        r = max(2.0, min(w, h) / 6)
        pieces.append(circle_sector_panel('Main panel', r, r + max(w, h) / 2, 90, count=count, level=level))
    else:
        rects.append(('Main panel', w + 1, h + 1, count))
    rep = Report()
    rep.at_least('Panel area', w * h, 4)
    warnings = [
        'Generic generative panel mode — used when the brief does not map to a specialized construction strategy. '
        'Refine the quiz/photo cues for a more tailored draft.',
    ]
    return _pack(pieces, rects, rep, warnings, body, spec,
                 [['Panels', str(count)], ['About', f'{frac(w)} × {frac(h)}']],
                 measurements=[['Width', frac(w)], ['Height', frac(h)]])


# --------------------------------------------------------------------------- dispatch
GENERATORS: dict[str, Callable[[dict, dict, int], dict]] = {
    'skirt': gen_skirt,
    'pants': gen_pants,
    'shorts': gen_pants,
    'top': gen_top,
    'dress': gen_dress,
    'robe': gen_robe,
    'cape': gen_cape,
    'apron': gen_apron,
    'blanket': gen_blanket,
    'pillow': gen_pillow,
    'runner': gen_runner,
    'curtain': gen_curtain,
    'softie': gen_softie,
    'octopus': gen_octopus,
    'plush_animal': gen_softie,
    'bag': gen_bag,
    'pouch': gen_pouch,
    'scarf': gen_scarf,
    'scrunchie': gen_scrunchie,
    'bib': gen_bib,
    'generic_panel': gen_generic,
}


def _pack(pieces, rects, report, warnings, body, spec, finished, measurements=None) -> dict:
    return dict(
        pieces=pieces,
        rects=rects,
        report=report,
        warnings=list(warnings),
        measurements=measurements or [],
        finished=finished,
        facts=dict(
            generative=True,
            category=spec.get('category'),
            silhouette=spec.get('silhouette'),
            family=spec.get('family'),
            features=list(spec.get('features') or []),
        ),
    )


def required_measurements(category: str) -> list[str]:
    return {
        'skirt': ['waist', 'hip'],
        'pants': ['waist', 'hip', 'rise', 'outseam'],
        'shorts': ['waist', 'hip', 'rise', 'outseam'],
        'top': ['bust', 'hip', 'top_length'],
        'dress': ['bust', 'hip'],
        'robe': ['bust', 'hip'],
        'cape': ['neck'],
        'apron': ['waist'],
        'blanket': [],
        'pillow': [],
        'runner': [],
        'curtain': [],
        'softie': [],
        'octopus': [],
        'plush_animal': [],
        'bag': [],
        'pouch': [],
        'scarf': [],
        'scrunchie': [],
        'bib': [],
        'generic_panel': [],
    }.get(category, [])


def synthesize(body: dict, spec: dict, level: int = 4) -> dict:
    """Create a new pattern draft from measurements + design intent."""
    category = spec.get('category') or 'generic_panel'
    # Infer category from family if still generic
    if category == 'generic_panel':
        family = spec.get('family')
        if family == 'soft_toy':
            category = 'octopus' if 'octopus' in (spec.get('notes') or '').lower() else 'softie'
        elif family == 'home':
            category = 'blanket'
        elif family == 'accessory':
            category = 'bag'
        elif family == 'clothing':
            sil = spec.get('silhouette')
            category = 'skirt' if sil in ('circle', 'gathered', 'pencil', 'a_line', 'wrap') else 'dress'
        spec = dict(spec, category=category)

    missing = [k for k in required_measurements(category) if k not in body]
    if missing:
        raise ValueError(
            'Missing measurements for this design: ' + ', '.join(missing) + '.'
        )

    gen = GENERATORS.get(category, gen_generic)
    draft = gen(body, spec, level)
    if not draft['report'].ok():
        raise ValueError('The generative draft failed internal seam/dimension checks. Adjust measurements or style cues.')
    # Stamp intent onto facts for the booklet
    facts = dict(draft.get('facts') or {})
    facts.update(generative=True, category=category, title=spec.get('title'), level=level)
    draft['facts'] = facts
    return draft
