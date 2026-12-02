import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

async function bundledNotices() {
  const lock = JSON.parse(await readFile('package-lock.json', 'utf8'));
  const sections = [await readFile('archive/pattern-engine/THIRD-PARTY-NOTICES.txt', 'utf8')];
  for (const [path, pkg] of Object.entries(lock.packages)) {
    if (!path || pkg.dev || (pkg.optional && !pkg.license)) continue;
    const files = await readdir(path).catch(() => []);
    const licenseFiles = files.filter((name) =>
      /^(?:licen[sc]e|copying|notice|ofl)(\..*)?$/i.test(name),
    );
    const texts = await Promise.all(
      licenseFiles.map((name) => readFile(join(path, name), 'utf8').catch(() => '')),
    );
    const title = path.split('node_modules/').at(-1) + ' ' + pkg.version;
    sections.push(
      [
        title,
        ...texts.filter(Boolean),
        texts.length ? '' : 'License: ' + (pkg.license || 'See the package distribution.'),
      ]
        .join('\n')
        .trim(),
    );
  }
  return sections.join('\n\n' + '-'.repeat(60) + '\n\n');
}

await writeFile('dist/THIRD-PARTY-NOTICES.txt', await bundledNotices());
