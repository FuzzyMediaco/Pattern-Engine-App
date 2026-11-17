#!/usr/bin/env python3
"""Create the source distribution without dependencies, credentials or runtime files."""
from pathlib import Path
import hashlib
import json
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT.parent / 'Pattern-Engine-source.zip'
ROOT_FILES = {'README.md', 'requirements.txt', 'requirements-dev.txt', 'Dockerfile',
              'compose.yaml', '.dockerignore', '.gitignore', 'package.json', 'package-lock.json', 'DESIGN.md', 'THIRD-PARTY-NOTICES.txt'}
SOURCE_DIRS = {'app', 'web', 'engine', 'tests', 'docs', 'archive', 'qa', 'scripts', 'studio'}
SOURCE_SUFFIXES = {
    '.py', '.md', '.html', '.css', '.js', '.txt', '.json', '.yaml', '.yml',
    '.svg', '.cjs', '.mjs', '.png', '.webmanifest',
}
EXCLUDED_PARTS = {'__pycache__', '.pytest_cache', 'node_modules', '.venv', 'venv', '.git', 'tmp', 'dist'}


def source_files():
    for path in sorted(ROOT.rglob('*')):
        relative = path.relative_to(ROOT)
        if not path.is_file() or path.is_symlink() or EXCLUDED_PARTS.intersection(relative.parts):
            continue
        if relative.as_posix() in ROOT_FILES:
            yield path
        elif relative.parts[0] in SOURCE_DIRS and (
            path.suffix in SOURCE_SUFFIXES or relative.as_posix() == 'archive/pattern-engine-original.zip'
        ) and not path.name.startswith('.env'):
            yield path


def build():
    manifest = {}
    with zipfile.ZipFile(OUTPUT, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in source_files():
            relative = path.relative_to(ROOT).as_posix()
            payload = path.read_bytes()
            manifest[relative] = hashlib.sha256(payload).hexdigest()
            entry = zipfile.ZipInfo('Pattern-Engine/' + relative, date_time=(2026, 11, 16, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, payload)
        entry = zipfile.ZipInfo('Pattern-Engine/SOURCE-MANIFEST.json', date_time=(2026, 11, 16, 0, 0, 0))
        entry.compress_type = zipfile.ZIP_DEFLATED
        archive.writestr(entry, json.dumps(manifest, indent=2, sort_keys=True) + '\n')
    with zipfile.ZipFile(OUTPUT) as archive:
        if archive.testzip() is not None:
            raise RuntimeError('Archive integrity check failed')
    print(json.dumps({'path': str(OUTPUT), 'source_files': len(manifest),
                      'size_bytes': OUTPUT.stat().st_size,
                      'sha256': hashlib.sha256(OUTPUT.read_bytes()).hexdigest()}, indent=2))


if __name__ == '__main__':
    build()
