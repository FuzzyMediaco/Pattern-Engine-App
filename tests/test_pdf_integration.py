"""Real renderer integration (opt in; about 2-5 minutes with Poppler installed).

PATTERN_FULL_TESTS=1 python -m unittest discover -s tests -v
Checks fourteen PDF responses across every draft, both page sizes and both unit
systems. The real worker independently raster-measures scale before responding.
"""
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from pypdf import PdfReader
from app import main
from app.catalog import PROJECTS, LEGACY_PROJECTS
try:
    from tests.test_api import sample
except ModuleNotFoundError:
    from test_api import sample


@unittest.skipUnless(os.environ.get('PATTERN_FULL_TESTS') == '1', 'Set PATTERN_FULL_TESTS=1 for real PDF builds')
class VerifiedPDFIntegration(unittest.TestCase):
    def test_all_seven_drafts_both_papers_and_units(self):
        evidence = []
        with TestClient(main.app) as client:
            for project in list(LEGACY_PROJECTS) + [next(p for p in PROJECTS if p['id'] == 'generate')]:
                for paper, units in [('letter', 'in'), ('a4', 'cm')]:
                    with self.subTest(project=project['id'], paper=paper, units=units):
                        req = sample(project['id'], units, paper)
                        # All nested renderer temporary files must stay under
                        # the request directory and vanish once bytes return.
                        with tempfile.TemporaryDirectory(prefix='pe-test-parent-') as parent:
                            with patch.object(tempfile, 'tempdir', parent):
                                response = client.post('/api/pattern', json=req)
                            self.assertEqual(list(Path(parent).iterdir()), [], 'Generation leaked temporary files')
                        self.assertEqual(response.status_code, 200, response.text[:500] if response.status_code != 200 else '')
                        self.assertTrue(response.content.startswith(b'%PDF-'))
                        self.assertIn('application/pdf', response.headers['content-type'])
                        self.assertIn('attachment;', response.headers['content-disposition'])
                        reader = PdfReader(io.BytesIO(response.content))
                        self.assertGreater(len(reader.pages), 0)
                        expected = (612, 792) if paper == 'letter' else (595.2756, 841.8898)
                        for page in reader.pages:
                            self.assertAlmostEqual(float(page.mediabox.width), expected[0], places=2)
                            self.assertAlmostEqual(float(page.mediabox.height), expected[1], places=2)
                        text = '\n'.join(page.extract_text() or '' for page in reader.pages)
                        self.assertIn('Accuracy checks run on this pattern', text)
                        self.assertIn('Cutting list', text)
                        self.assertNotIn('FAIL', text)
                        if project['id'] == 'envelope_pillow':
                            self.assertNotIn('PRINT CHECK + PAGE MAP', text)
                            self.assertIn('no paper piece', text)
                        else:
                            self.assertIn('PRINT CHECK + PAGE MAP', text)
                            self.assertIn('TEST SQUARE', text)
                        evidence.append(f"{project['id']} {paper} {units}: {len(reader.pages)} pages, {len(response.content)} bytes, HTTP 200, real worker checks passed")
        print('\nREAL PDF INTEGRATION\n' + '\n'.join(evidence))


if __name__ == '__main__':
    unittest.main()
