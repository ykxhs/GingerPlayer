import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../src/index.js';

const appPath = new URL('../public/app.js', import.meta.url);
const workerPath = new URL('../src/index.js', import.meta.url);

test('public and management pages only run first-party scripts, JSONP is isolated', async () => {
  const ASSETS = { fetch: (request) => new Response(new URL(request.url).pathname) };
  const page = (path) => worker.fetch(new Request('https://example.org' + path), { ASSETS });
  const home = await page('/');
  assert.equal(await home.text(), '/index.html');
  for (const response of [home, await page('/admin.html')]) {
    assert.match(response.headers.get('content-security-policy'), /script-src 'self';/);
    assert.doesNotMatch(response.headers.get('content-security-policy'), /api\.bilibili\.com/);
  }
  const frame = await page('/metadata.html');
  assert.match(frame.headers.get('content-security-policy'), /script-src 'self' https:\/\/api\.bilibili\.com/);
  const app = await readFile(appPath, 'utf8');
  const fallback = await readFile(new URL('../public/metadata.js', import.meta.url), 'utf8');
  assert.match(app, /fetchMetadataJsonp/);
  assert.match(app, /frame\.sandbox = 'allow-scripts'/);
  assert.match(fallback, /jsonp.*callback/s);
});

test('public library displays playlists and search without exposing management controls', async () => {
  const home = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(home, /id="playlists"/);
  assert.match(home, /type="search"/);
  assert.doesNotMatch(home, /<select|adminToken|admin\.html/);
});

test('single-song videos render as compact cards', async () => {
  const app = await readFile(appPath, 'utf8');
  assert.match(app, /video\.songs\.length === 1/);
  assert.match(app, /classList\.toggle\('is-single'/);
  assert.match(app, /if \(singleSong\) return card/);
});

test('management page can create and edit cloud playlists', async () => {
  const app = await readFile(appPath, 'utf8');
  assert.match(app, /createCloudPlaylist/);
  assert.match(app, /saveCloudPlaylist/);
  assert.match(app, /\/api\/playlists/);
});

test('management catalog paginates videos and resets after filtering', async () => {
  const app = await readFile(appPath, 'utf8');
  assert.match(app, /CATALOG_PAGE_SIZE = 20/);
  assert.match(app, /visible\.slice\(pageStart, pageStart \+ CATALOG_PAGE_SIZE\)/);
  assert.match(app, /elements\.filter\.addEventListener[\s\S]*?catalogPage = 1/);
  assert.match(app, /changeCatalogPage/);
});

test('management assets revalidate so deployed UI updates reach browsers', async () => {
  const worker = await readFile(workerPath, 'utf8');
  assert.match(worker, /Cache-Control', 'no-cache'/);
});
