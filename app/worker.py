"""Private one-shot worker. Never expose directly as an HTTP endpoint.

The parent sends a strictly validated inches-only request on stdin and chooses
our cwd/TMPDIR. Output is always pattern.pdf there; user input never names paths.
"""
from contextlib import redirect_stdout
from html.parser import HTMLParser
import io
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'engine' / 'scripts'))

MAX_TILES = 64


class PlainText(HTMLParser):
    """Convert the engine's trusted booklet markup to UI-safe plain text."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)

    def handle_starttag(self, tag, _attrs):
        if tag == 'br':
            self.parts.append(' ')


def plain(value):
    if isinstance(value, str):
        parser = PlainText()
        parser.feed(value)
        return ''.join(parser.parts)
    if isinstance(value, (list, tuple)):
        return [plain(item) for item in value]
    if isinstance(value, dict):
        return {key: plain(item) for key, item in value.items()}
    return value


def draft_preview(req, draft, meta, fabric):
    from patternkit import crossings
    checks = [dict(name=plain(name), result=plain(result), passed=bool(passed))
              for name, result, passed, _note in draft['report'].rows]
    pieces = []
    for piece in draft['pieces']:
        cutline, seamline = piece.cutline(), piece.seamline()
        count = crossings(cutline) + crossings(seamline)
        if count:
            raise ValueError('The selected dimensions produced an intersecting outline. Adjust measurements or options.')
        checks.append(dict(name=plain(piece.name) + ' outline', result='No self intersections', passed=True))
        pieces.append(dict(name=plain(piece.name), cut=plain(piece.cut), count=piece.count,
                           cutline=cutline, seamline=seamline, grain=piece.grain,
                           notes=plain(piece.notes)))
    rects = [dict(name=plain(name), width=width, height=height, count=count)
             for name, width, height, count in draft.get('rects', [])]
    guide = plain({key: meta.get(key, [] if key != 'description' else '')
                   for key in ('description', 'materials', 'before', 'steps', 'glossary')})
    guide['materials'].insert(0, f"Fabric: {fabric['yards']:g} yards at {req['fabric_width']:g} inches wide; includes the engine's cutting allowance.")
    return dict(project=req['project'], title=req['name'], level=req['level'], units='in',
                pieces=pieces, rectangles=rects, instructions=guide,
                measurements=plain(draft.get('measurements', [])), finished=plain(draft.get('finished', [])),
                fabric=dict(width=req['fabric_width'], yards=fabric['yards'], mode=fabric['mode']),
                checks=checks, warnings=plain(draft.get('warnings', [])), validation='geometry-preview',
                notice='Geometry and fabric layout checked. Screen preview is not to scale. Download the verified PDF to print at 100%; make a test garment before cutting final fabric.')


def main():
    import drafts
    import instructions
    from patternkit import cutting_layout, layout, make
    from pypdf import PdfReader
    from app.main import validate_request

    req = validate_request(json.load(sys.stdin))
    if req['project'] == 'generate':
        from universal.compile import compile_spec
        from universal.instructions_gen import build_instructions
        draft = compile_spec(req['measurements'], req['spec'], level=req['level'])
        meta = build_instructions(draft, req['level'], req['name'])
    else:
        kw = dict(req['measurements'], **req['options'])
        if req['project'] == 'circle_skirt':
            kw['fabric_width'] = req['fabric_width']
        draft = getattr(drafts, req['project'])(level=req['level'], **kw)
        meta = instructions.BUILDERS[req['project']](draft, req['level'], req['name'])
    if not draft['report'].ok():
        raise ValueError('The selected dimensions did not pass the draft geometry checks. Adjust measurements or options.')
    # make() alone tolerates an impossible fabric layout. The web app does not.
    try:
        fabric = cutting_layout(draft['pieces'], draft.get('rects', []), req['fabric_width'])
    except ValueError:
        raise ValueError('These pieces do not fit the selected fabric width. Choose wider fabric or reduce the project dimensions.') from None
    if draft['pieces']:
        _place, cols, rows = layout(draft['pieces'])
        if cols * rows > MAX_TILES:
            raise ValueError('This draft exceeds the 64-tile print workspace limit. Reduce the dimensions or use a specialist large-format drafting workflow.')
    if sys.argv[1:] == ['--preview']:
        return dict(ok=True, preview=draft_preview(req, draft, meta, fabric))
    captured = io.StringIO()
    with redirect_stdout(captured):
        ok = make(draft, meta, 'pattern.pdf', paper=req['paper'], fabric_width=req['fabric_width'])
    if not ok:
        raise ValueError('The generated pattern did not pass every geometry and print-scale check. No PDF was delivered. Try different supported dimensions.')
    pages = len(PdfReader('pattern.pdf').pages)
    return dict(ok=True, pages=pages, validation='geometry-and-raster-scale' if draft['pieces'] else 'rectangle-cutting-plan')


if __name__ == '__main__':
    try:
        result = main()
    except ValueError as exc:
        print(json.dumps(dict(ok=False, status=422, detail=str(exc))))
        sys.exit(2)
    except FileNotFoundError:
        print(json.dumps(dict(ok=False, status=503, detail='A required PDF rendering component is unavailable on the server.')))
        sys.exit(3)
    except Exception:
        # Do not send raw traces, measurements, paths or dependency messages to clients.
        print(json.dumps(dict(ok=False, status=500, detail='The drafting worker could not complete this pattern. No PDF was delivered.')))
        sys.exit(1)
    print(json.dumps(result))
