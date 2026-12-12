import { copyFile, mkdir } from 'node:fs/promises';

// Reuse the extension's artwork and catalog. A static export excludes all admin tools.
const worker = process.argv.includes('--worker');
const output = new URL(worker ? 'public/' : '.wrangler/public/', import.meta.url);
await mkdir(output, { recursive: true });
const files = ['../assets/playlist-art.png', '../src/data/catalog.json'];
if (!worker) files.push('public/index.html', 'public/library.js', 'public/pagination.js', 'public/library.css', 'public/icon-48.png');
for (const file of files) {
  await copyFile(new URL(file, import.meta.url), new URL(file.split('/').pop(), output));
}
