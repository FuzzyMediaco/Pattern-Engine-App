"""Independent checks of the downloaded print QA reader using small generated PDFs."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

import pymupdf as fitz

spec = importlib.util.spec_from_file_location('pdfqa', Path(__file__).parents[1] / 'scripts/measure-pattern-pdf.py')
pdfqa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pdfqa)
PT = 72 / 25.4
PAPER = (215.9, 279.4)
PATH = 'M 0 0 L 200 0 L 200 80 L 0 80 Z'
CUT_PEN = tuple(value / 255 for value in (89, 50, 78))


def rect(*mm):
    return fitz.Rect(*mm) * PT


def fixture(folder, missing_tile=False, obscure_cut=False, obscure_square=False,
            nearby_ink=False, height_error_mm=0, recolor_cut=False):
    project = folder / 'project.json'
    project.write_text(json.dumps({'pieces': [{'pieceKey':'panel','name':'Panel','pathD':PATH,'seamAllowancePathD':PATH}]}))
    svg = folder / 'sheet.svg'
    svg.write_text(f'<svg width="370mm" height="256mm" viewBox="0 0 370 256"><g data-piece-key="panel" '
                   f'transform="translate(20 45)"><path stroke="#59324E" d="{PATH}"/></g></svg>')
    sheet = fitz.open()
    source = sheet.new_page(width=400*PT,height=260*PT)
    source.draw_rect(rect(20,45,220,125+height_error_mm),color=CUT_PEN,width=0.5*PT)
    if nearby_ink:
        # These are the observed RGB values of antialiased transfer text and
        # leader ink beside C16’s welt. The rectangles prolong only those colors,
        # leaving the cut-pen dimensions unchanged.
        for area, ink in [
            ((60,44.2,61,44.7), (156,146,151)),
            ((95,125.3,96,125.8), (182,150,164)),
        ]:
            source.draw_rect(rect(*area), color=None, fill=tuple(c / 255 for c in ink))
    printed = fitz.open()

    def page():
        return printed.new_page(width=PAPER[0]*PT, height=PAPER[1]*PT)

    cover = page()
    cover.draw_rect(rect(16,50,116,150), color=(0,0,0),width=.4*PT)
    cover.draw_rect(rect(24,58,125.6,159.6), color=CUT_PEN,width=.4*PT)
    if obscure_square:
        cover.draw_rect(rect(15,63,17,145),color=None,fill=(1,1,1))
    frame = rect(12,12,PAPER[0]-12,PAPER[1]-12)
    for i in range(1 if missing_tile else 2):
        p = page()
        x = i * (PAPER[0]-24-5)
        p.show_pdf_page(frame,sheet,0,clip=rect(x,0,x+PAPER[0]-24,PAPER[1]-24),keep_proportion=False)
        if (obscure_cut or recolor_cut) and i == 1:
            # White out the whole east extremity after the vector outline was painted.
            p.draw_rect(rect(43,52,53,142),color=None,fill=(1,1,1))
            if recolor_cut:
                # Draw the erased end at the correct physical position, but with
                # the light transfer-letter color sampled in the actual PDF.
                east = 12 + 220 - x
                p.draw_line((east*PT,57*PT),(east*PT,137*PT),
                            color=tuple(c/255 for c in (182,150,164)),width=.5*PT)
        p.draw_rect(frame,color=(.5,.5,.5),width=.2*PT,dashes='[3 2]')
        p.insert_text((12*PT,8*PT),f'US Letter A{i+1} | Metrology fixture',fontsize=8)
    pdf = folder / 'printed.pdf'
    printed.save(pdf)
    printed.close()
    sheet.close()
    return pdfqa.measure_project(project,svg,pdf)


class PrintMeasurements(unittest.TestCase):
    def measure(self, **options):
        with tempfile.TemporaryDirectory() as directory:
            return fixture(Path(directory),**options)

    def test_two_overlap_tiles_have_full_printed_panel_and_both_calibrations(self):
        report = self.measure()
        self.assertTrue(report['passed'],report)
        piece = report['pieces'][0]
        self.assertEqual(piece['tiles'],['A1','A2'])
        self.assertTrue(piece['vectorPassed'])
        self.assertTrue(piece['rasterPassed'])
        self.assertLessEqual(piece['rasterMaxErrorMm'],0.15)
        self.assertTrue(all(c['passed'] for c in report['calibration']))

    def test_missing_tile_fails_assembled_bounds_and_range(self):
        report = self.measure(missing_tile=True)
        self.assertFalse(report['passed'])
        self.assertFalse(report['pieces'][0]['vectorPassed'])
        self.assertFalse(report['pieces'][0]['rasterPassed'])

    def test_antialiased_label_and_leader_colors_do_not_extend_a_cut(self):
        report = self.measure(nearby_ink=True)
        self.assertTrue(report['passed'],report)
        self.assertLessEqual(report['pieces'][0]['rasterMaxErrorMm'],0.15)

    def test_submillimetre_cut_error_still_fails_even_with_nearby_annotation(self):
        report = self.measure(nearby_ink=True,height_error_mm=0.8)
        piece = report['pieces'][0]
        self.assertFalse(report['passed'])
        self.assertFalse(piece['vectorPassed'])
        self.assertFalse(piece['rasterPassed'])
        self.assertGreater(piece['rasterMaxErrorMm'],0.5)

    def test_covered_cut_stroke_is_detected_even_if_its_pdf_vector_survives(self):
        report = self.measure(obscure_cut=True,nearby_ink=True)
        self.assertTrue(report['pieces'][0]['vectorPassed'])
        self.assertFalse(report['pieces'][0]['rasterPassed'])
        self.assertFalse(report['passed'])

    def test_transfer_tint_cannot_stand_in_for_an_erased_cut_stroke(self):
        report = self.measure(recolor_cut=True)
        self.assertTrue(report['pieces'][0]['vectorPassed'])
        self.assertFalse(report['pieces'][0]['rasterPassed'])
        self.assertFalse(report['passed'])

    def test_covered_calibration_is_detected_even_if_its_pdf_vector_survives(self):
        report = self.measure(obscure_square=True)
        self.assertFalse(report['calibration'][0]['passed'])
        self.assertFalse(report['passed'])
