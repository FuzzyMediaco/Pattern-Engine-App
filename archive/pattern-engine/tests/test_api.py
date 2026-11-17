"""Web input boundary and process lifecycle tests, without slow real renders."""
import copy
import json
from pathlib import Path
import threading
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from app import main
from app.catalog import CATALOG, PROJECTS, LEGACY_PROJECTS


LEGACY_IDS = {x['id'] for x in LEGACY_PROJECTS}


def sample(project='tote', units='in', paper='letter', level=4):
    p = next(p for p in PROJECTS if p['id'] == project)
    factor = 2.54 if units == 'cm' else 1
    payload = dict(project=project, name='Test pattern', level=level, units=units,
                paper=paper, fabric_width=44,
                measurements={x['key']: x['default'] * factor for x in p['measurements']
                              if project != 'generate' or x['key'] in ('waist', 'hip', 'bust', 'length')},
                options={x['key']: x['default'] * factor if x.get('length') else x['default']
                         for x in p['options']})
    if project == 'generate':
        payload['spec'] = dict(
            version=1, family='clothing', category='skirt', silhouette='gathered',
            sleeves='none', closure='elastic', length_class='knee', title='Test pattern',
            notes='', quiz={}, vision={}, style={}, features=['pockets'], confidence=0.8,
        )
        # keep a lean measurement set for generative requests
        payload['measurements'] = {
            'waist': 30 * factor, 'hip': 40 * factor, 'length': 24 * factor,
        }
    return payload


class RequestValidation(unittest.TestCase):
    def test_catalog_covers_exactly_available_drafts(self):
        self.assertEqual({x['id'] for x in PROJECTS}, LEGACY_IDS | {'generate'})
        self.assertTrue(CATALOG.get('generative'))
        self.assertEqual(len(CATALOG['levels']), 10)

    def test_generate_accepts_design_intent(self):
        canonical = main.validate_request(sample('generate'))
        self.assertEqual(canonical['project'], 'generate')
        self.assertEqual(canonical['spec']['category'], 'skirt')
        self.assertIn('waist', canonical['measurements'])

    def test_cm_and_inches_canonicalize_to_identical_dimensions(self):
        for p in PROJECTS:
            with self.subTest(project=p['id']):
                inches = main.validate_request(sample(p['id']))
                cm = main.validate_request(sample(p['id'], units='cm'))
                for field in ['measurements', 'options']:
                    self.assertEqual(set(inches[field]), set(cm[field]))
                    for key, value in inches[field].items():
                        if isinstance(value, (int, float)) and not isinstance(value, bool):
                            self.assertAlmostEqual(cm[field][key], value, places=8)
                        else:
                            self.assertEqual(cm[field][key], value)
                self.assertEqual(cm['fabric_width'], 44)
                self.assertEqual(cm['units'], 'in')

    def test_omitted_options_follow_catalog_defaults_without_sample_measurements(self):
        for project in PROJECTS:
            if project['id'] == 'generate':
                continue
            with self.subTest(project=project['id']):
                req = sample(project['id'])
                req.pop('options')
                canonical = main.validate_request(req)
                self.assertEqual(canonical['options'], {x['key']: x['default'] for x in project['options']})
                if any(x['required'] for x in project['measurements']):
                    req.pop('measurements')
                    with self.assertRaises(main.ValidationError):
                        main.validate_request(req)

    def test_all_ten_instruction_levels_are_accepted(self):
        for level in range(1, 11):
            self.assertEqual(main.validate_request(sample(level=level))['level'], level)

    def test_all_required_measurements_are_enforced(self):
        for p in PROJECTS:
            for field in p['measurements']:
                if field['required']:
                    req = sample(p['id'])
                    del req['measurements'][field['key']]
                    with self.subTest(project=p['id'], missing=field['key']):
                        with self.assertRaises(main.ValidationError):
                            main.validate_request(req)

    def test_every_numeric_input_has_finite_strict_bounds(self):
        for p in PROJECTS:
            for group in ['measurements', 'options']:
                for field in p[group]:
                    if group == 'options' and field['type'] != 'number':
                        continue
                    for bad in [field['min'] - 1, field['max'] + 1, float('nan'),
                                float('inf'), -float('inf'), True, '23', [], None]:
                        with self.subTest(project=p['id'], field=field['key'], bad=repr(bad)):
                            req = sample(p['id'])
                            req[group][field['key']] = bad
                            with self.assertRaises(main.ValidationError):
                                main.validate_request(req)

    def test_unknown_fields_and_unimplemented_options_rejected(self):
        cases = []
        for key, value in [('project', 'dress'), ('units', 'mm'), ('paper', 'a0'),
                           ('level', 0), ('level', 11), ('level', 4.5), ('level', True),
                           ('fabric_width', 100000), ('fabric_width', '44')]:
            req = sample(); req[key] = value; cases.append(req)
        for key in ['out_dir', '__proto__', 'worker_path']:
            req = sample(); req[key] = '/tmp/bypass'; cases.append(req)
        req = sample(); req['measurements']['waist'] = 30; cases.append(req)
        req = sample(); req['options']['sa'] = -100; cases.append(req)
        req = sample('gathered_skirt'); req['options']['pockets'] = 'yes'; cases.append(req)
        req = sample('circle_skirt'); req['options']['fullness'] = 'anything'; cases.append(req)
        for req in cases:
            with self.subTest(request=req):
                with self.assertRaises(main.ValidationError):
                    main.validate_request(req)

    def test_title_injection_control_characters_and_oversize_rejected(self):
        for value in ['<img src="file:///etc/passwd"/>', '<b>Title</b>', 'Bad\nTitle',
                      'Bad\x00Title', 'A' * 1000, 7, {'title': 'bad'}]:
            with self.subTest(value=repr(value)):
                req = sample(); req['name'] = value
                with self.assertRaises(main.ValidationError):
                    main.validate_request(req)


class HTTPBoundary(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)

    def tearDown(self):
        self.client.close()

    def test_catalog_and_health_routes(self):
        self.assertEqual(self.client.get('/api/catalog').status_code, 200)
        catalog = self.client.get('/api/catalog').json()
        self.assertEqual(len(catalog['projects']), 8)
        self.assertTrue(catalog.get('generative'))
        self.assertEqual(catalog['projects'][0]['id'], 'generate')
        self.assertEqual(self.client.get('/api/health').status_code, 200)

    def test_invalid_payload_never_starts_worker(self):
        with patch.object(main, 'run_pattern') as worker:
            for payload in [[], None, 'invalid', {'project': 'custom'}, {'project': 'tote', 'level': False}]:
                response = self.client.post('/api/pattern', content=json.dumps(payload),
                                            headers={'Content-Type': 'application/json'})
                self.assertIn(response.status_code, (400, 422))
            worker.assert_not_called()

    def test_invalid_json_and_oversized_payload_blocked(self):
        with patch.object(main, 'run_pattern') as worker:
            response = self.client.post('/api/pattern', content='{broken',
                                        headers={'Content-Type': 'application/json'})
            self.assertEqual(response.status_code, 422)
            response = self.client.post('/api/pattern', content=' ' * (main.MAX_BODY + 1),
                                        headers={'Content-Type': 'application/json'})
            self.assertEqual(response.status_code, 413)
            worker.assert_not_called()

    def test_busy_generation_returns_retryable_response_without_worker(self):
        gate = threading.BoundedSemaphore(1)
        gate.acquire()
        with patch.object(main, 'GATE', gate), patch.object(main, 'run_pattern') as worker:
            response = self.client.post('/api/pattern', json=sample())
            self.assertEqual(response.status_code, 429)
            worker.assert_not_called()
        gate.release()

    def test_failed_geometry_and_timeout_never_return_pdf_and_release_gate(self):
        for status, message in [(422, 'Geometry checks failed'), (504, 'Generation timed out')]:
            gate = threading.BoundedSemaphore(1)
            with self.subTest(status=status), patch.object(main, 'GATE', gate), \
                 patch.object(main, 'run_pattern', side_effect=main.GenerationError(status, message)):
                response = self.client.post('/api/pattern', json=sample())
                self.assertEqual(response.status_code, status)
                self.assertNotIn('application/pdf', response.headers.get('content-type', ''))
                self.assertTrue(gate.acquire(blocking=False), 'Slot leaked after failed job')
                gate.release()


if __name__ == '__main__':
    unittest.main()

class CoupledMeasurements(unittest.TestCase):
    def test_waist_must_fit_implemented_hip_based_openings(self):
        # Each number is independently allowed, but the resulting hip-based
        # opening could be smaller than the wearer's waist without this check.
        for project in ['elastic_pants', 'circle_skirt', 'gathered_skirt', 'aline_skirt']:
            with self.subTest(project=project):
                req = sample(project)
                req['measurements'].update(waist=65, hip=28)
                with self.assertRaises(main.ValidationError):
                    main.validate_request(req)

    def test_aline_length_must_extend_below_hip_depth(self):
        req = sample('aline_skirt')
        req['measurements'].update(length=12, hip_depth=12)
        req['options']['flare'] = 0
        with self.assertRaises(main.ValidationError):
            main.validate_request(req)

class TransportSecurity(unittest.TestCase):
    def test_json_constants_duplicates_and_deep_nesting_rejected(self):
        with TestClient(main.app) as client, patch.object(main, 'run_pattern') as worker:
            for body in ['{"project":"tote","project":"tote"}',
                         '{"project":"tote","fabric_width":NaN}',
                         '{"project":"tote","fabric_width":Infinity}',
                         '[' * 1500 + ']' * 1500]:
                with self.subTest(body=body[:80]):
                    response = client.post('/api/pattern', content=body, headers={'Content-Type': 'application/json'})
                    self.assertEqual(response.status_code, 422)
            worker.assert_not_called()

    def test_cross_site_and_wrong_content_type_do_not_start_worker(self):
        with TestClient(main.app) as client, patch.object(main, 'run_pattern') as worker:
            response = client.post('/api/pattern', json=sample(), headers={'Origin': 'https://unrelated.example'})
            self.assertEqual(response.status_code, 403)
            response = client.post('/api/pattern', json=sample(), headers={'Sec-Fetch-Site': 'cross-site'})
            self.assertEqual(response.status_code, 403)
            response = client.post('/api/pattern', content=json.dumps(sample()), headers={'Content-Type': 'text/plain'})
            self.assertEqual(response.status_code, 415)
            worker.assert_not_called()

    def test_proxied_public_origin_is_accepted(self):
        """Published hosts sit behind a proxy; Origin must match the public host, not the inner URL."""
        with TestClient(main.app) as client, patch.object(main, 'run_pattern', return_value=main.PatternResult(
            b'%PDF-1.4', 'test.pdf', 1, 'geometry-and-raster-scale',
        )) as worker:
            response = client.post(
                '/api/pattern',
                json=sample(),
                headers={
                    'Origin': 'https://pattern-studio.apps.grok.bot',
                    'Host': 'pattern-studio.apps.grok.bot',
                    'X-Forwarded-Proto': 'https',
                    'X-Forwarded-Host': 'pattern-studio.apps.grok.bot',
                },
            )
            self.assertEqual(response.status_code, 200, response.text[:300])
            worker.assert_called_once()

    def test_security_and_private_cache_headers(self):
        with TestClient(main.app) as client:
            response = client.get('/api/catalog')
            self.assertEqual(response.headers['cache-control'], 'no-store')
            self.assertEqual(response.headers['x-content-type-options'], 'nosniff')
            self.assertEqual(response.headers['x-frame-options'], 'DENY')
            self.assertIn("connect-src 'self'", response.headers['content-security-policy'])


class WorkerLifecycle(unittest.TestCase):
    def run_fake_worker(self, mode):
        import tempfile
        import subprocess
        from types import SimpleNamespace
        calls = []
        processes = []

        def factory(command, **kwargs):
            scratch = Path(kwargs['cwd'])
            self.assertEqual(kwargs['env']['TMPDIR'], str(scratch))
            self.assertEqual(kwargs['env']['TEMP'], str(scratch))
            self.assertEqual(kwargs['env']['TMP'], str(scratch))
            self.assertTrue(kwargs['start_new_session'])
            (scratch / 'nested-renderer').mkdir()
            (scratch / 'nested-renderer' / 'page.png').write_bytes(b'renderer output')
            (scratch / 'pattern.pdf').write_bytes(b'%PDF-1.4\nmock worker bytes')
            proc = SimpleNamespace(pid=987654321, returncode=0 if mode != 'failed' else 2)
            count = 0

            def communicate(payload=None, timeout=None):
                nonlocal count
                count += 1
                calls.append((payload, timeout))
                if mode == 'timeout' and count == 1:
                    raise subprocess.TimeoutExpired(command, timeout)
                if mode == 'failed':
                    return json.dumps(dict(ok=False, status=422, detail='Geometry checks failed')), ''
                if mode == 'malformed':
                    return 'unexpected output', ''
                return json.dumps(dict(ok=True, pages=2, validation='geometry-and-raster-scale')), ''
            proc.communicate = communicate
            processes.append(proc)
            return proc

        with tempfile.TemporaryDirectory(prefix='pe-lifecycle-test-') as parent:
            with patch.object(main, 'TMP_DIR', parent), \
                 patch.object(main.subprocess, 'Popen', side_effect=factory), \
                 patch.object(main.shutil, 'which', return_value='/bin/pdftoppm'), \
                 patch.object(main.os, 'killpg') as kill:
                if mode == 'success':
                    result = main.run_pattern(main.validate_request(sample()))
                    self.assertEqual(result.pages, 2)
                    self.assertTrue(result.data.startswith(b'%PDF-'))
                    self.assertEqual(result.filename, 'test-pattern_level-4.pdf')
                else:
                    with self.assertRaises(main.GenerationError) as caught:
                        main.run_pattern(main.validate_request(sample()))
                    expected = {'timeout': 504, 'failed': 422, 'malformed': 500}[mode]
                    self.assertEqual(caught.exception.status, expected)
                self.assertTrue(kill.called, 'Worker process group was not terminated')
                self.assertEqual(list(Path(parent).iterdir()), [], 'Request scratch directory leaked')
        if mode == 'timeout':
            self.assertEqual(len(calls), 2, 'Timed out process was not reaped')
        self.assertEqual(calls[0][1], main.JOB_TIMEOUT)
        self.assertEqual(json.loads(calls[0][0])['project'], 'tote')

    def test_success_reads_bytes_then_cleans_nested_renderer_files(self):
        self.run_fake_worker('success')

    def test_geometry_failure_withholds_pdf_and_cleans_scratch(self):
        self.run_fake_worker('failed')

    def test_timeout_kills_process_group_reaps_child_and_cleans_scratch(self):
        self.run_fake_worker('timeout')

    def test_malformed_worker_output_withholds_pdf_and_cleans_scratch(self):
        self.run_fake_worker('malformed')

    def test_missing_poppler_fails_before_spawning(self):
        with patch.object(main.shutil, 'which', return_value=None), patch.object(main.subprocess, 'Popen') as spawn:
            with self.assertRaises(main.GenerationError) as caught:
                main.run_pattern(main.validate_request(sample()))
            self.assertEqual(caught.exception.status, 503)
            spawn.assert_not_called()


if __name__ == '__main__':
    unittest.main()
