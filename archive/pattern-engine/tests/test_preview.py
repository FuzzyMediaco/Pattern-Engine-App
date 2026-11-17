"""Real geometry-preview behavior, with the same trust boundary as PDF generation."""
import json
import math
import os
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from app import main
from app.catalog import PROJECTS, LEGACY_PROJECTS
from app.worker import plain
try:
    from tests.test_api import sample
except ModuleNotFoundError:
    from test_api import sample

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine/scripts'))
import drafts


def geometry(preview):
    return {
        'pieces': [{key: piece[key] for key in ('count', 'cutline', 'seamline', 'grain')}
                   for piece in preview['pieces']],
        'rectangles': preview['rectangles'],
    }


def expected_geometry(request):
    req = main.validate_request(request)
    if req['project'] == 'generate':
        from universal.compile import compile_spec
        draft = compile_spec(req['measurements'], req['spec'], level=req['level'])
        result = {
            'pieces': [{'count': p.count, 'cutline': p.cutline(), 'seamline': p.seamline(),
                        'grain': p.grain} for p in draft['pieces']],
            'rectangles': [dict(name=n, width=w, height=h, count=c)
                           for n, w, h, c in draft.get('rects', [])],
        }
        return result
    kwargs = dict(req['measurements'], **req['options'])
    if req['project'] == 'circle_skirt':
        kwargs['fabric_width'] = req['fabric_width']
    draft = getattr(drafts, req['project'])(level=req['level'], **kwargs)
    result = {
        'pieces': [dict(count=p.count, cutline=p.cutline(), seamline=p.seamline(), grain=p.grain)
                   for p in draft['pieces']],
        'rectangles': [dict(name=name, width=width, height=height, count=count)
                       for name, width, height, count in draft.get('rects', [])],
    }
    return json.loads(json.dumps(result))


class RealGeometryPreview(unittest.TestCase):
    def test_all_seven_preview_real_geometry_units_and_instruction_levels(self):
        evidence = []
        with TestClient(main.app) as client:
            for project in LEGACY_PROJECTS:
                pid = project['id']
                previews = []
                for units, level in [('in', 1), ('cm', 1), ('in', 9)]:
                    with self.subTest(project=pid, units=units, level=level):
                        request = sample(pid, units=units, level=level)
                        with tempfile.TemporaryDirectory(prefix='pe-preview-test-') as scratch:
                            with patch.object(main, 'TMP_DIR', scratch):
                                response = client.post('/api/preview', json=request)
                            self.assertEqual(list(Path(scratch).iterdir()), [], 'Preview scratch files leaked')
                        self.assertEqual(response.status_code, 200, response.text[:300])
                        self.assertIn('application/json', response.headers['content-type'])
                        self.assertEqual(response.headers['cache-control'], 'no-store')
                        self.assertNotIn('content-disposition', response.headers)
                        preview = response.json()
                        self.assertEqual(preview['project'], pid)
                        self.assertEqual(preview['level'], level)
                        self.assertEqual(preview['units'], 'in')
                        self.assertEqual(preview['validation'], 'geometry-preview')
                        self.assertIn('not to scale', preview['notice'])
                        self.assertNotIn('geometry-and-raster-scale', response.text)
                        self.assertTrue(preview['checks'])
                        self.assertTrue(all(x['passed'] for x in preview['checks']))
                        self.assertGreater(preview['fabric']['yards'], 0)
                        self.assertTrue(math.isfinite(preview['fabric']['yards']))
                        self.assertEqual(preview['fabric']['width'], 44)
                        self.assertTrue(preview['instructions']['steps'])
                        self.assertTrue(all('title' in step and 'text' in step for step in preview['instructions']['steps']))
                        self.assertNotRegex(json.dumps(preview['instructions']), r'<\s*/?\w+[^>]*>')
                        self.assertEqual(geometry(preview), expected_geometry(request))
                        previews.append(preview)
                self.assertEqual(geometry(previews[0]), geometry(previews[1]), f'{pid}: inch/cm geometry differs')
                self.assertEqual(geometry(previews[0]), geometry(previews[2]), f'{pid}: instruction level changes geometry')
                self.assertNotEqual(previews[0]['instructions'], previews[2]['instructions'], f'{pid}: levels did not vary instruction detail')
                evidence.append(f"{pid}: three real previews passed (in/level1, cm/level1, in/level9); {len(previews[0]['pieces'])} actual pieces, {len(previews[0]['rectangles'])} rectangle types")
        print('\nREAL PREVIEW INTEGRATION\n' + '\n'.join(evidence))

    def test_rectangle_only_variants_have_no_invented_pattern_pieces(self):
        with TestClient(main.app) as client:
            for pid in ['envelope_pillow', 'gathered_skirt']:
                request = sample(pid)
                if pid == 'gathered_skirt':
                    request['options']['pockets'] = False
                with self.subTest(project=pid):
                    response = client.post('/api/preview', json=request)
                    self.assertEqual(response.status_code, 200, response.text[:300])
                    preview = response.json()
                    self.assertEqual(preview['pieces'], [])
                    self.assertGreater(len(preview['rectangles']), 0)
                    self.assertTrue(all(r['width'] > 0 and r['height'] > 0 and r['count'] > 0 for r in preview['rectangles']))
                    self.assertEqual(geometry(preview), expected_geometry(request))

    def test_preview_available_without_poppler_and_pdf_still_requires_it(self):
        with TestClient(main.app) as client, patch.dict(os.environ, {'PATH': ''}):
            preview = client.post('/api/preview', json=sample('tote'))
            self.assertEqual(preview.status_code, 200, preview.text[:300])
            pdf = client.post('/api/pattern', json=sample('tote'))
            self.assertEqual(pdf.status_code, 503)
            self.assertNotIn('application/pdf', pdf.headers['content-type'])

    def test_impossible_fabric_layout_is_not_published_as_preview(self):
        request = sample('circle_skirt')
        request['measurements'].update(waist=65, hip=75, length=36)
        request['options']['fullness'] = 'half'
        request['fabric_width'] = 36
        with TestClient(main.app) as client:
            response = client.post('/api/preview', json=request)
            self.assertEqual(response.status_code, 422, response.text[:300])
            self.assertNotIn('pieces', response.json())


class PreviewBoundary(unittest.TestCase):
    def test_same_invalid_input_boundaries_prevent_worker_start(self):
        invalid = [dict(project='custom'), sample('tote'), sample('circle_skirt')]
        invalid[1]['options']['width'] = 100000
        invalid[2]['measurements'].pop('waist')
        invalid.append({**sample('tote'), 'name': '<b>Unsafe</b>'})
        invalid.append({**sample('tote'), 'preview': True})
        with TestClient(main.app) as client, patch.object(main, 'run_preview') as worker:
            for request in invalid:
                self.assertEqual(client.post('/api/preview', json=request).status_code, 422)
            for raw in ['{bad', '{"project":"tote","level":NaN}', '{"project":"tote","project":"tote"}']:
                self.assertEqual(client.post('/api/preview', content=raw, headers={'Content-Type': 'application/json'}).status_code, 422)
            self.assertEqual(client.post('/api/preview', content=' ' * (main.MAX_BODY + 1), headers={'Content-Type': 'application/json'}).status_code, 413)
            worker.assert_not_called()

    def test_origin_and_content_type_restrictions_apply_to_preview(self):
        with TestClient(main.app) as client, patch.object(main, 'run_preview') as worker:
            self.assertEqual(client.post('/api/preview', json=sample(), headers={'Origin': 'https://unrelated.example'}).status_code, 403)
            self.assertEqual(client.post('/api/preview', json=sample(), headers={'Sec-Fetch-Site': 'cross-site'}).status_code, 403)
            self.assertEqual(client.post('/api/preview', content=json.dumps(sample()), headers={'Content-Type': 'text/plain'}).status_code, 415)
            worker.assert_not_called()

    def test_preview_uses_shared_capacity_gate(self):
        gate = threading.BoundedSemaphore(1)
        gate.acquire()
        with TestClient(main.app) as client, patch.object(main, 'GATE', gate), patch.object(main, 'run_preview') as worker:
            response = client.post('/api/preview', json=sample())
            self.assertEqual(response.status_code, 429)
            self.assertIn('retry-after', response.headers)
            worker.assert_not_called()
        gate.release()

    def test_preview_failure_releases_capacity_and_never_claims_validation(self):
        for status in [422, 504]:
            gate = threading.BoundedSemaphore(1)
            with self.subTest(status=status), TestClient(main.app) as client, patch.object(main, 'GATE', gate), patch.object(main, 'run_preview', side_effect=main.GenerationError(status, 'Preview failed')):
                response = client.post('/api/preview', json=sample())
                self.assertEqual(response.status_code, status)
                self.assertNotIn('validation', response.json())
                self.assertTrue(gate.acquire(blocking=False))
                gate.release()

    def test_booklet_markup_converted_to_plain_text_recursively(self):
        self.assertEqual(plain({'steps': [{'title': '<b>Cut &amp; mark</b>', 'text': 'Fold<br/>then stitch.'}]}),
                         {'steps': [{'title': 'Cut & mark', 'text': 'Fold then stitch.'}]})


if __name__ == '__main__':
    unittest.main()
