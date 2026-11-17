"""Deterministic drafting invariants independent of the web wrapper.

The original broad geometry sweep is also retained under engine/tests/sweep.py.
Run this suite: python -m unittest discover -s tests -v
"""
import io
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4, letter

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine' / 'scripts'))
import drafts
import patternkit
from app.catalog import PROJECTS, LEGACY_PROJECTS


def shape(draft):
    """Compare actual coordinates, cut quantities and rectangles, not labels."""
    return ([dict(name=p.name, count=p.count, seam=p.seamline(), cut=p.cutline(),
                  notches=p.notches, grain=p.grain) for p in draft['pieces']], draft['rects'])


class EngineInvariants(unittest.TestCase):
    def test_all_seven_defaults_have_valid_seams_and_clean_outlines(self):
        self.assertEqual(len(LEGACY_PROJECTS), 7)
        self.assertEqual(len(PROJECTS), 8)
        for project in LEGACY_PROJECTS:
            with self.subTest(project=project['id']):
                draft = getattr(drafts, project['id'])()
                self.assertTrue(draft['report'].ok(), draft['report'].text())
                for piece in draft['pieces']:
                    self.assertEqual(patternkit.crossings(piece.seamline()), 0)
                    self.assertEqual(patternkit.crossings(piece.cutline()), 0)

    def test_instruction_depth_never_changes_cut_geometry(self):
        for project in LEGACY_PROJECTS:
            expected = shape(getattr(drafts, project['id'])(level=1))
            for level in range(2, 11):
                with self.subTest(project=project['id'], level=level):
                    self.assertEqual(shape(getattr(drafts, project['id'])(level=level)), expected)

    def test_generative_skirt_compiles_clean_outlines(self):
        from universal.compile import compile_spec
        from universal.schema import validate_spec
        spec = validate_spec(dict(
            family='clothing', category='skirt', silhouette='gathered',
            sleeves='none', closure='elastic', length_class='knee',
            title='Generated skirt', features=['pockets'],
        ))
        draft = compile_spec(dict(waist=30, hip=40, length=24), spec, level=3)
        self.assertTrue(draft['report'].ok(), draft['report'].text())
        for piece in draft['pieces']:
            self.assertEqual(patternkit.crossings(piece.seamline()), 0)
            self.assertEqual(patternkit.crossings(piece.cutline()), 0)

    def test_supported_tote_options_change_real_dimensions(self):
        draft = drafts.tote(width=20, height=18, depth=6, strap_len=30)
        body = draft['pieces'][0]
        self.assertAlmostEqual(body.edge_len('bottom'), 20)
        self.assertAlmostEqual(body.edge_len('side_r'), 18)
        self.assertAlmostEqual(body.edge_len('box_r'), 6)
        self.assertEqual(draft['rects'][0][2], 33)
        self.assertTrue(draft['report'].ok())

    def test_pillow_plan_has_three_rectangles_and_expected_overlap(self):
        draft = drafts.envelope_pillow(insert=20)
        self.assertEqual(draft['pieces'], [])
        self.assertEqual(sum(row[3] for row in draft['rects']), 3)
        self.assertEqual(draft['rects'][0][1:3], (21, 21))
        self.assertTrue(draft['report'].ok())

    def test_long_titles_keep_tile_labels_readable_and_preserve_full_title(self):
        # Inspect the coordinates/text actually passed to the PDF canvas, not
        # just the helper's arithmetic. Test both supported page formats.
        for paper in [letter, A4]:
            with self.subTest(paper=paper):
                draft = drafts.tote()
                pieces = draft['pieces']
                place, cols, rows = patternkit.layout(pieces)
                original_title = 'W' * 80
                meta = {'title': original_title, 'level': 4}
                c = canvas.Canvas(io.BytesIO(), pagesize=paper)
                left_headers, right_headers = [], []
                draw_left, draw_right = c.drawString, c.drawRightString

                def capture_left(x, y, text, *args, **kwargs):
                    if text.startswith('Tile '):
                        left_headers.append((x, y, text, c._fontname, c._fontsize))
                    return draw_left(x, y, text, *args, **kwargs)

                def capture_right(x, y, text, *args, **kwargs):
                    if 'PDF page' in text:
                        right_headers.append((x, y, text, c._fontname, c._fontsize))
                    return draw_right(x, y, text, *args, **kwargs)

                with patch.object(c, 'drawString', side_effect=capture_left), \
                     patch.object(c, 'drawRightString', side_effect=capture_right):
                    used = patternkit._draw_tiles(c, pieces, place, cols, rows, meta, paper, 5)
                self.assertGreater(len(used), 0)
                self.assertEqual(len(left_headers), len(used))
                self.assertEqual(len(right_headers), len(used))
                for left, right in zip(left_headers, right_headers):
                    lx, ly, label, font, size = left
                    rx, ry, header, header_font, header_size = right
                    label_end = lx + stringWidth(label, font, size)
                    header_start = rx - stringWidth(header, header_font, header_size)
                    self.assertAlmostEqual(ly, ry)
                    self.assertGreaterEqual(header_start - label_end, 16 - 1e-6)
                    self.assertIn('...', header)
                    self.assertNotIn(original_title, header)
                self.assertEqual(meta['title'], original_title)

    def test_short_repeated_titles_are_not_truncated(self):
        self.assertEqual(patternkit._fit_text('Everyday tote', 'Helvetica', 8, 300), 'Everyday tote')
        self.assertEqual(patternkit._fit_text('Oversize title', 'Helvetica', 8, 0), '')

    def test_short_pants_cannot_generate_impossible_legs(self):
        with self.assertRaises(ValueError):
            drafts.elastic_pants(rise=15, outseam=16)


if __name__ == '__main__':
    unittest.main()
