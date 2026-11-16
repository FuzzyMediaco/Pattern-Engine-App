#!/usr/bin/env python3
"""Verify a produced source ZIP, including manifest, originals and runtime assets.

python tests/verify_bundle.py /absolute/path/Pattern-Engine-Miette-source.zip
The ZIP must match current source_files(), so run after the final package build.
"""
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.package import source_files
from test_provenance import ORIGINALS, REQUIRED_SOURCE, local_asset_references


def verify(path):
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None, 'Corrupt ZIP member'
        names = archive.namelist()
        assert len(names) == len(set(names)), 'Duplicate ZIP paths'
        prefix = 'Pattern-Engine/'
        for item in archive.infolist():
            parts = PurePosixPath(item.filename).parts
            assert item.filename.startswith(prefix) and '..' not in parts, f'Unsafe ZIP path: {item.filename}'
            assert not {'node_modules', '.venv', 'venv', '__pycache__', '.git', '.pytest_cache'}.intersection(parts), f'Installed dependency/cache included: {item.filename}'
            leaf = parts[-1]
            assert not leaf.endswith(('.pyc', '.pyo', '.pem', '.key', '.p12')), f'Excluded runtime/credential file: {item.filename}'
            assert not leaf.startswith('.env') or leaf == '.env.example', f'Environment credential file: {item.filename}'
            assert ((item.external_attr >> 16) & 0o170000) != 0o120000, f'Symlink included: {item.filename}'
        manifest = json.loads(archive.read(prefix + 'SOURCE-MANIFEST.json'))
        actual_paths = {name[len(prefix):] for name in names if not name.endswith('/')}
        assert actual_paths == set(manifest) | {'SOURCE-MANIFEST.json'}, 'Manifest and archive members differ'
        for relative, digest in manifest.items():
            assert hashlib.sha256(archive.read(prefix + relative)).hexdigest() == digest, f'Manifest checksum mismatch: {relative}'
        expected = {p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in source_files()}
        assert manifest == expected, 'Source ZIP is stale or omits current source files'
        required = REQUIRED_SOURCE | set(local_asset_references(archive.read(prefix + 'web/index.html').decode()))
        assert required <= actual_paths, f'Missing runtime/source files: {sorted(required - actual_paths)}'
        for relative, (size, digest) in ORIGINALS.items():
            data = archive.read(prefix + relative)
            assert len(data) == size and hashlib.sha256(data).hexdigest() == digest, f'Original changed: {relative}'
        return {'status': 'PASS', 'source_files': len(manifest), 'originals_verified': len(ORIGINALS),
                'zip_sha256': hashlib.sha256(Path(path).read_bytes()).hexdigest(),
                'zip_bytes': Path(path).stat().st_size}


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    print(json.dumps(verify(sys.argv[1]), indent=2))
