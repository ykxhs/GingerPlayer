import { copyFile, mkdir } from 'node:fs/promises';

// The extension and public site use the same artwork, catalog and discovery logic.
const worker = process.argv.includes('--worker');
const output = new URL(worker ? 'public/' : '.wrangler/public/', import.meta.url);
await mkdir(output, { recursive: true });
const files = ['../assets/playlist-art.png', '../src/data/catalog.json', '../src/core/discovery.js'];
if (!worker) files.push('public/index.html', 'public/library.js', 'public/pagination.js', 'public/library.css', 'public/icon-48.png');
for (const file of files) {
  await copyFile(new URL(file, import.meta.url), new URL(file.split('/').pop(), output));
}
