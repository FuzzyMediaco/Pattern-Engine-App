"""Package generated projects and derived campaign evidence with a SHA-256 manifest."""

import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path, required=True, help='Parent directory of before/ and after/')
parser.add_argument('--reports', type=Path, default=Path('docs/qa'))
parser.add_argument('--archive', type=Path, required=True)
parser.add_argument('--phase', choices=('before', 'after'), help='Include one phase for size-limited uploads')
args = parser.parse_args()

files = {}
for phase in ((args.phase,) if args.phase else ('before', 'after')):
    runs = list((args.output / phase).rglob('metrics.json'))
    if len(runs) != 68:
        parser.error(f'{phase}: expected 68 case results, found {len(runs)}')
    for run in runs:
        case = json.loads(run.read_text())
        names = ['brief.json', 'metrics.json', *case['files'].values()]
        if 'print' in case['files'] and 'svg' in case['files']:
            names.append('pdf-measurements.json')
        for name in names:
            source = run.parent / name
            if not source.is_file():
                parser.error(f'{phase}: missing {source}')
            files[source.relative_to(args.output).as_posix()] = source

for source in args.reports.glob('campaign-*.json'):
    files['qa/' + source.name] = source
for name in ('CAMPAIGN-METHOD.md', 'CAMPAIGN-REPORT.md', 'SEW-TEST-SHORTLIST.md',
             'reference-scores.json', 'reference-observations.json', 'corpus-verification.json'):
    source = args.reports / name
    if source.exists():
        files['qa/' + name] = source
for source in (args.reports / 'screenshots').glob('*'):
    if source.is_file() and source.suffix in ('.webp', '.md'):
        files['qa/screenshots/' + source.name] = source

args.archive.parent.mkdir(parents=True, exist_ok=True)
manifest = []
with ZipFile(args.archive, 'w', ZIP_DEFLATED, compresslevel=6) as archive:
    for name, source in sorted(files.items()):
        data = source.read_bytes()
        manifest.append(hashlib.sha256(data).hexdigest() + '  ' + name)
        archive.writestr(name, data)
    archive.writestr('SHA256SUMS', '\n'.join(manifest) + '\n')
with ZipFile(args.archive) as archive:
    if archive.testzip():
        raise ValueError('Campaign archive failed CRC verification.')
with args.archive.open('rb') as saved:
    digest = hashlib.file_digest(saved, 'sha256').hexdigest()
print(args.archive, args.archive.stat().st_size, 'bytes,', len(files), 'data files, SHA-256', digest)
