import { cp, mkdir, rm, stat } from 'node:fs/promises';

const source = new URL('../web/', import.meta.url);
const dist = new URL('../../dist/', import.meta.url);
const assets = [
  '.nojekyll', 'index.html', 'manifest.webmanifest', 'sw.js',
  'css', 'data', 'fonts', 'icons', 'img', 'js', 'models', 'vendor',
];

const entry = await stat(new URL('index.html', source));
if (!entry.isFile()) throw new Error('Brakuje source/web/index.html.');

await rm(dist, { recursive: true, force: true });
await mkdir(dist);
await Promise.all(assets.map(name => cp(new URL(name, source), new URL(name, dist), { recursive: true })));
console.log('Gotowe: dist/ (GitHub Pages i Capacitor).');
