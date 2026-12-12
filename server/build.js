import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// The extension and public site use the same artwork, catalog and discovery logic.
const worker = process.argv.includes('--worker');
const output = new URL(worker ? 'public/' : '.wrangler/public/', import.meta.url);
await mkdir(output, { recursive: true });
// On the website each of the four columns is at most 92 CSS pixels wide.
const artwork = new URL('../assets/playlist-art.png', import.meta.url);
await sharp(fileURLToPath(artwork)).resize(800).webp({ quality: 86 })
  .toFile(fileURLToPath(new URL('playlist-art.webp', output)));
const files = ['../src/data/catalog.json', '../src/core/discovery.js'];
if (!worker) files.push('public/index.html', 'public/library.js', 'public/pagination.js', 'public/library.css', 'public/icon-48.png');
for (const file of files) {
  await copyFile(new URL(file, import.meta.url), new URL(file.split('/').pop(), output));
}
