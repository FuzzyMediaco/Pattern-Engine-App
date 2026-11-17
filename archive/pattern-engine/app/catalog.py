"""The public drafting contract. All lengths here are inches, including defaults.

Only options whose geometry is already implemented are exposed. Measurements
are bounded adult inputs, not a size chart or a claim that every combination fits.
"""
from pathlib import Path
import sys

ENGINE_DIR = Path(__file__).resolve().parents[1] / 'engine' / 'scripts'
sys.path.insert(0, str(ENGINE_DIR))
import measure

DEFAULTS = dict(waist=30, hip=40, rise=10.5, outseam=40, length=23,
                hip_depth=8, bust=36, top_length=23, crotch_length=27,
                head=22.5, bicep=12)


def number(key, label, default, low, high, length=True):
    return dict(key=key, label=label, type='number', default=default,
                min=low, max=high, length=length)


def select(key, label, default, choices):
    return dict(key=key, label=label, type='select', default=default,
                choices=[dict(value=v, label=label) for v, label in choices])


# Named parametric drafts remain for engine/regression tests; the product UI is generative.
LEGACY_PROJECTS = [
    dict(id='elastic_pants', name='Everyday lounge pants', category='Clothing',
         description='Pull-on woven pants with an elastic casing and adjustable leg opening.',
         options=[number('ease', 'Hip ease', 4, 2.5, 9),
                  number('hem_circ', 'Leg opening circumference', 20, 10, 36)],
         warnings=['Crotch fit is personal. Sew a test pair before cutting good fabric.']),
    dict(id='circle_skirt', name='The circle skirt', category='Clothing',
         description='A full or half-circle skirt with a pull-on elastic waistband.',
         options=[select('fullness', 'Silhouette', 'full', [('full', 'Full circle'), ('half', 'Half circle')])],
         warnings=['Circle hems stretch on the bias. Hang for 24 hours, then re-level before hemming.']),
    dict(id='gathered_skirt', name='Gathered day skirt', category='Clothing',
         description='An elastic-waist skirt with adjustable fullness and optional in-seam pockets.',
         options=[number('fullness', 'Gathering ratio', 1.5, 1.3, 2, False),
                  dict(key='pockets', label='In-seam pockets', type='boolean', default=True)],
         warnings=['Use woven fabric and test the waist elastic for comfort.']),
    dict(id='aline_skirt', name='The A-line skirt', category='Clothing',
         description='A fitted darted skirt with a zipper, waistband and optional lining.',
         options=[number('flare', 'Hem flare per quarter', 1.5, 0, 3),
                  dict(key='lined', label='Include lining', type='boolean', default=False)],
         warnings=['Fit the waist and darts in a test garment first. Longer narrow skirts may need a walking slit.']),
    dict(id='boxy_top', name='The easy boxy top', category='Clothing',
         description='A woven pullover with cut-on short sleeves and a faced scoop neckline.',
         options=[number('ease', 'Bust ease', 6, 4, 9)],
         warnings=['This draft uses a fixed scoop neckline and cut-on sleeves. Set-in sleeves are not supported.']),
    dict(id='tote', name='Everyday tote', category='Accessories',
         description='A boxed-corner tote with real-size body pieces and a strap cutting list.',
         options=[number('width', 'Finished width', 14, 8, 24),
                  number('height', 'Finished height', 15, 8, 24),
                  number('depth', 'Boxed depth', 4, 0.25, 8),
                  number('strap_len', 'Visible strap length', 24, 12, 40)],
         warnings=['Use sturdy woven fabric. Interfacing can help lightweight fabric hold its shape.']),
    dict(id='envelope_pillow', name='Envelope cushion', category='Home/decor',
         description='A square cushion cover with an overlap back, supplied as a measured cutting plan.',
         options=[number('insert', 'Square insert size', 18, 8, 30)],
         warnings=['Rectangle cutting plan only: this project has no tiled pattern pieces or scale-check page.']),
]

GENERATE = dict(
    id='generate',
    name='Generative custom pattern',
    category='Universal',
    description='Synthesize a brand-new sewing pattern from your photo/quiz intent, measurements, and skill level — not a preset template.',
    options=[],
    warnings=['Generative geometry is computationally checked; always sew a test version before cutting final fabric.'],
    measurements=[],  # filled dynamically from body fields; required set depends on DesignIntent
)

# Expose common body fields so the studio can collect them for generative mode.
for key in ['bust', 'waist', 'hip', 'hip_depth', 'rise', 'outseam', 'length', 'top_length',
            'crotch_length', 'head', 'bicep', 'neck', 'height', 'back_waist_length']:
    label, help_text, low, high = measure.FIELDS[key]
    GENERATE['measurements'].append(dict(
        key=key, label=label, help=help_text, min=low, max=high,
        default=DEFAULTS.get(key, low), required=False,
    ))

PROJECTS = [GENERATE] + LEGACY_PROJECTS

for project in LEGACY_PROJECTS:
    required = measure.REQUIRED[project['id']]
    optional = measure.OPTIONAL.get(project['id'], [])
    project['measurements'] = []
    for key in required + optional:
        label, help_text, low, high = measure.FIELDS[key]
        if key == 'length':
            low, high = 12, 36
        project['measurements'].append(dict(key=key, label=label, help=help_text,
            min=low, max=high, default=DEFAULTS[key], required=key in required))

PROJECT_BY_ID = {p['id']: p for p in PROJECTS}
LEVEL_NAMES = ['First stitches', 'Learning the basics', 'Growing confidence', 'Confident beginner',
               'Making progress', 'Intermediate', 'Independent maker', 'Experienced', 'Advanced', 'Professional']
CATALOG = dict(
    version='2.0.0', projects=PROJECTS,
    levels=[dict(value=i+1, label=name) for i, name in enumerate(LEVEL_NAMES)],
    units=['in', 'cm'], papers=['letter', 'a4'],
    fabric_width=dict(min=36, max=72, default=44, units='in'),
    generative=True,
    categories=['skirt', 'pants', 'shorts', 'top', 'dress', 'robe', 'cape', 'apron',
                'blanket', 'pillow', 'runner', 'curtain',
                'softie', 'octopus', 'plush_animal',
                'bag', 'pouch', 'scarf', 'scrunchie', 'bib', 'generic_panel'],
    notice='Generative Pattern Engine: each request synthesizes a new pattern from your intent, measurements, and skill level, with geometry checks. Make a test garment before cutting final fabric. Sample numbers are not your measurements.',
)
