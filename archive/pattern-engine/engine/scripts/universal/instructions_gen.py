"""Skill-scaled instructions for generative drafts."""
from __future__ import annotations

from patternkit import LEVELS, frac


def _plain(level: int) -> bool:
    return level <= 5


def build_instructions(draft: dict, level: int, name: str) -> dict:
    spec = draft.get('_spec') or {}
    category = (draft.get('facts') or {}).get('category') or spec.get('category') or 'custom'
    sil = spec.get('silhouette') or (draft.get('facts') or {}).get('silhouette') or ''
    pieces = draft.get('pieces') or []
    rects = draft.get('rects') or []
    warnings = list(draft.get('warnings') or [])

    desc = (
        f"A newly generated {category.replace('_', ' ')} pattern"
        + (f" with a {sil.replace('_', ' ')} silhouette" if sil and sil != 'unknown' else '')
        + f", drafted to your measurements at instruction level {level} ({LEVELS.get(level, '')}). "
        + "This is not a commercial template reprint — the geometry was synthesized for this request."
    )

    materials = [
        'Main fabric sized from the cutting layout / rectangle list in this booklet',
        'Matching thread',
        'Pins, shears, and a measuring tape',
    ]
    if any('elastic' in str(r[0]).lower() or 'waistband' in str(r[0]).lower() for r in rects):
        materials.append('Elastic for waist/casing if listed in the finished measurements')
    if any('interfacing' in str(r[0]).lower() for r in rects):
        materials.append('Fusible interfacing for bands or facings')
    if category in ('softie', 'octopus', 'plush_animal'):
        materials.extend(['Polyester fiberfill', 'Optional safety eyes / embroidery thread for features'])
    if category in ('pillow',):
        materials.append('Pillow insert matching the finished size')

    before = [
        'Pre-wash fabric if it will be laundered later.',
        'Compare every critical measurement on the printed pieces to the booklet before cutting fashion fabric.',
        'Sew a quick test in scrap fabric when the design is fitted or will be gifted.',
    ]
    if _plain(level):
        before.append('Read each step once before you sew it. Press as you go.')

    steps = []
    n = 1
    if pieces:
        steps.append(dict(
            title=f'{n}. Cut the shaped pieces',
            text='Cut each named pattern piece from fabric as labeled (on fold or mirrored pairs). Transfer notches and grainlines.',
            tip='Keep leftovers for facings, pockets, or softie scraps.' if _plain(level) else '',
            check='Piece count matches the cutting labels.',
        ))
        n += 1
    if rects:
        steps.append(dict(
            title=f'{n}. Measure and cut rectangles',
            text='For every rectangle in the cutting list, measure directly onto fabric with grain parallel to the listed “along” edge, then cut.',
            tip='Use chalk and a clear ruler — rectangles have no printed outline page when the design is rectangle-only.',
            check='Each rectangle matches the listed width, length, and count.',
        ))
        n += 1
    steps.append(dict(
        title=f'{n}. Stay-stitch and prep',
        text='Stay-stitch curves (neck, waist, softie openings). Interface bands/facings. Finish raw edges if the fabric frays.',
        tip='',
        check='Curves have not stretched out of shape.',
    ))
    n += 1
    steps.append(dict(
        title=f'{n}. Sew major seams',
        text='Join corresponding seams, matching notches. For garments, assemble sides, shoulders, inseams, or waist joins as the piece names imply. For softies, sew pairs leaving a turning gap.',
        tip='Start with ½\" seams unless a piece labels a different allowance.' if _plain(level) else 'SA as marked per edge.',
        check='Seam lengths that should match do match within ⅛\".',
    ))
    n += 1
    if category in ('skirt', 'pants', 'shorts', 'dress', 'robe', 'top'):
        steps.append(dict(
            title=f'{n}. Closures, casings, and hems',
            text='Add elastic casings, waistbands, wrap ties, or zippers as required by the generated finished notes. Hem sleeves and lower edges. Press.',
            tip='Try on before final hemming when length is personal.',
            check='Garment goes on and off comfortably; hems hang evenly.',
        ))
    elif category in ('softie', 'octopus', 'plush_animal'):
        steps.append(dict(
            title=f'{n}. Turn, stuff, and close',
            text='Turn pieces right side out, stuff evenly, ladder-stitch openings, then attach limbs/ears securely.',
            tip='Stuff tentacles and limbs before closing the final body gap.',
            check='No sparse corners; attachments are secure for the intended user.',
        ))
    else:
        steps.append(dict(
            title=f'{n}. Finish edges',
            text='Hem, bind, or enclose raw edges. Add ties, channels, or straps from the rectangle list.',
            tip='',
            check='Finished edges are even; dimensions match the booklet.',
        ))

    terms = [
        ('Grainline', 'Align with the fabric lengthwise grain unless noted.'),
        ('Notch', 'Match points between pieces.'),
        ('SA', 'Seam allowance — fabric beyond the stitch line.'),
    ]
    if not _plain(level):
        terms.append(('On fold', 'Place the fold edge on a fabric fold; do not cut that edge.'))

    return dict(
        title=name,
        level=level,
        level_name=LEVELS.get(level, ''),
        description=desc,
        materials=materials,
        before=before,
        steps=steps,
        glossary=terms,
        warnings=warnings,
    )
