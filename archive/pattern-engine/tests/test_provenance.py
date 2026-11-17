"""Source provenance and deployable-asset checks; originals must stay untouched."""
import hashlib
from html.parser import HTMLParser
from pathlib import Path
import re
import unittest
from urllib.parse import unquote, urlsplit
import zipfile

ROOT = Path(__file__).resolve().parents[1]
ORIGINALS = {
    'archive/pattern-engine-original.zip': (
        709563, 'a606203f80df172760f533dccdde3cd114b590a798d642e15af0d27e53937591'),
    'archive/Miette_Mobile_Preview.html': (
        96885, 'e18744188553d3c8501645d43c8e0c0c94fb5752070ca7920fab6a3069868829'),
}
REQUIRED_SOURCE = {
    'README.md', 'requirements.txt', 'requirements-dev.txt', 'Dockerfile',
    'compose.yaml', '.dockerignore', '.gitignore',
    'app/__init__.py', 'app/main.py', 'app/worker.py', 'app/catalog.py',
    'engine/scripts/drafts.py', 'engine/scripts/instructions.py',
    'engine/scripts/measure.py', 'engine/scripts/patternkit.py',
    'web/index.html', 'web/app.js', 'web/art.js', 'web/vision.js', 'web/styles.css',
    'archive/README.md', 'docs/DEPLOYMENT.md', 'docs/PROVENANCE.md',
    'scripts/package.py', *ORIGINALS,
}


class AssetReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.references = []

    def handle_starttag(self, tag, attributes):
        values = dict(attributes)
        if tag == 'script' and values.get('src'):
            self.references.append(values['src'])
        elif tag == 'link' and values.get('rel') in (
            'stylesheet', 'icon', 'manifest', 'apple-touch-icon',
        ):
            self.references.append(values.get('href', ''))
        elif tag in ('img', 'source') and values.get('src'):
            self.references.append(values['src'])


def local_asset_references(html):
    parser = AssetReferences()
    parser.feed(html)
    for reference in parser.references:
        parsed = urlsplit(reference)
        if parsed.scheme in ('data', 'blob') or not parsed.path:
            continue
        if parsed.scheme or parsed.netloc:
            raise AssertionError(f'Runtime asset unexpectedly needs a third-party host: {reference}')
        path = Path(unquote(parsed.path).lstrip('/'))
        if '..' in path.parts:
            raise AssertionError(f'Runtime asset leaves the web root: {reference}')
        yield 'web/' + path.as_posix()


class SourceProvenance(unittest.TestCase):
    def test_supplied_originals_retain_exact_byte_identity(self):
        for relative, (size, digest) in ORIGINALS.items():
            with self.subTest(original=relative):
                path = ROOT / relative
                self.assertFalse(path.is_symlink())
                data = path.read_bytes()
                self.assertEqual(len(data), size)
                self.assertEqual(hashlib.sha256(data).hexdigest(), digest)

    def test_original_engine_zip_is_complete_and_not_corrupt(self):
        with zipfile.ZipFile(ROOT / 'archive/pattern-engine-original.zip') as archive:
            self.assertIsNone(archive.testzip())
            files = [i.filename for i in archive.infolist() if not i.is_dir()]
            self.assertEqual(len(files), 41)
            for suffix in ['engine/scripts/drafts.py', 'ui/pattern-studio.html',
                           'skills/sewing-pattern-maker/SKILL.md']:
                self.assertTrue(any(name.endswith(suffix) for name in files), suffix)

    def test_deployment_sources_and_referenced_runtime_assets_are_present(self):
        from scripts.package import source_files
        packaged = {p.relative_to(ROOT).as_posix() for p in source_files()}
        required = REQUIRED_SOURCE | set(local_asset_references((ROOT / 'web/index.html').read_text()))
        self.assertFalse(required - packaged, f'Omitted package sources: {sorted(required - packaged)}')
        for relative in required:
            self.assertTrue((ROOT / relative).is_file(), relative)

    def test_stylesheets_reference_only_present_self_contained_assets(self):
        for path in (ROOT / 'web').rglob('*.css'):
            for raw in re.findall(r'url\(\s*[\"\']?([^\)\"\']+)', path.read_text()):
                parsed = urlsplit(raw.strip())
                if parsed.scheme in ('data', 'blob') or not parsed.path:
                    continue
                self.assertFalse(parsed.scheme or parsed.netloc, f'External CSS asset: {raw}')
                target = ROOT / 'web' / parsed.path.lstrip('/') if parsed.path.startswith('/') else path.parent / parsed.path
                self.assertTrue(target.is_file(), f'Missing CSS asset: {raw}')


if __name__ == '__main__':
    unittest.main()
