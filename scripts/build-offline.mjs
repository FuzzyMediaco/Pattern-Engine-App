// Build the same studio as a self-contained file for machines without a web server.
import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'vite';
import { bundledNotices } from './bundled-notices.mjs';

const result = await build({ mode: 'portable', logLevel: 'warn' });
const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
const entry = outputs.find((file) => file.type === 'chunk' && file.isEntry);
const styles = outputs.filter((file) => file.type === 'asset' && file.fileName.endsWith('.css'));
const page = outputs.find((file) => file.fileName === 'index.html');
if (
  !entry ||
  !page ||
  !styles.length ||
  outputs.some((file) => file.type === 'chunk' && file !== entry)
) {
  throw new Error('Portable build requires an inline stylesheet and a single JavaScript entry.');
}
let html = String(page.source);
// The downloadable file has no host. Keep its resources local even when the
// device has a connection. The hosted PWA uses its normal asset and SW policy.
const offlinePolicy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' blob:",
  "style-src 'unsafe-inline'",
  'font-src data:',
  'img-src data: blob:',
  'media-src data: blob:',
  'worker-src blob:',
  "connect-src 'none'",
  "base-uri 'none'",
].join('; ');
html = html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + offlinePolicy + '">');
for (const name of ['apple-touch-icon.png', 'icon.svg']) {
  const image = await readFile('public/' + name);
  const type = name.endsWith('.png') ? 'image/png' : 'image/svg+xml';
  html = html.replace(
    'href="./' + name + '"',
    'href="data:' + type + ';base64,' + image.toString('base64') + '"',
  );
}
html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/g, '');
html = html.replace(
  '</head>',
  () => '<style>' + styles.map((file) => file.source).join('\n') + '</style></head>',
);
const notices = await bundledNotices();
await writeFile('dist/THIRD-PARTY-NOTICES.txt', notices);
html = html.replace(
  '</body>',
  () =>
    '<script id="third-party-notices" type="text/plain">' +
    notices.replace(/<\/script/gi, '<\\/script') +
    '</script></body>',
);
// Insert JS last; dependency code contains literal HTML tags of its own.
html = html.replace(
  /<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>/,
  () => '<script type="module">' + entry.code.replace(/<\/script/gi, '<\\/script') + '</script>',
);
await writeFile('dist/Pattern-Engine.html', html);
console.log('Standalone studio: dist/Pattern-Engine.html');
