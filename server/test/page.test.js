import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext, runInNewContext } from 'node:vm';
import worker from '../src/index.js';

const appPath = new URL('../public/app.js', import.meta.url);
const workerPath = new URL('../src/index.js', import.meta.url);
const metadataPath = new URL('../public/metadata.js', import.meta.url);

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
  const fallback = await readFile(metadataPath, 'utf8');
  assert.match(app, /fetchMetadataJsonp/);
  assert.match(app, /frame\.sandbox = 'allow-scripts'/);
  assert.match(fallback, /jsonp.*callback/s);
});

async function loadEditor({ id, response, video, title = '' }) {
  const fields = {};
  let receive;
  const context = createContext({
    document: {
      querySelector: (selector) => fields[selector] ??= { value: '', addEventListener() {} },
      createElement: () => ({ contentWindow: {}, remove() {} }),
      body: {
        append(frame) {
          assert.equal(frame.sandbox, 'allow-scripts');
          receive({ source: {}, origin: 'null', data: { video: null } });
          receive({ source: frame.contentWindow, origin: 'null', data: { video } });
        }
      }
    },
    window: {
      addEventListener(_type, handler) { receive = handler; },
      removeEventListener() { receive = null; }
    },
    sessionStorage: { getItem() { return null; } },
    fetch: async (path) => path.startsWith('/api/bilibili/') ? response : new Response(null, { status: 503 }),
    AbortController, setTimeout, clearTimeout
  });
  runInContext(await readFile(appPath, 'utf8'), context);
  fields['#bvid'].value = id;
  fields['#title'].value = title;
  await runInContext('loadVideoMetadata()', context);
  return fields;
}

test('editor recovers a 502 through JSONP without conflating source and song credits', async () => {
  const id = 'BV1xx411c7mD';
  const video = { bvid: id, title: '在百万豪装录音棚大声听陶喆《普通朋友》【Hi-res】', owner: { name: 'JLRS-LeoFM' } };
  const form = await loadEditor({ id, response: new Response(null, { status: 502 }), video });
  assert.equal(form['#title'].value, '普通朋友');
  assert.equal(form['#artist'].value, '陶喆');
  assert.equal(form['#uploader'].value, 'JLRS-LeoFM');
  assert.equal(form['#videoTitle'].value, video.title);
  const edited = await loadEditor({
    id: 'av170001', response: new Response('not JSON'), title: '手动歌名',
    video: { ...video, aid: 170001, title: 'JLRS-LeoFM《普通朋友》' }
  });
  assert.equal(edited['#title'].value, '手动歌名');
  assert.equal(edited['#artist'].value, '');
  assert.equal(edited['#bvid'].value, id);
  const wrong = await loadEditor({ id, response: Response.json({}), video: { ...video, bvid: 'BV1Ekub6zEH8' } });
  assert.equal(wrong['#title'].value, '');
  assert.match(wrong['#metadataStatus'].textContent, /可手动填写/);
});

test('editor distinguishes catalog metadata from live results', async () => {
  const id = 'BV1xx411c7mD';
  const video = { bvid: id, source: 'catalog', songTitle: '普通朋友', artist: '陶喆' };
  const form = await loadEditor({ id, response: Response.json({ video }) });
  assert.equal(form['#metadataStatus'].textContent, '已读取曲库记录，请核对歌名和歌手');
  assert.equal(form['#title'].value, '普通朋友');
});

test('isolated JSONP frame ends once even if a script loads without calling back', async () => {
  const code = await readFile(metadataPath, 'utf8');
  for (const video of [null, { bvid: 'BV1xx411c7mD' }]) {
    const messages = [];
    const window = { parent: { postMessage: (data, origin) => messages.push([data.video, origin]) } };
    let script;
    const document = { createElement: () => ({}), head: { append(element) { script = element; } } };
    const location = { hash: '#BV1xx411c7mD', origin: 'https://example.org' };
    runInNewContext(code, { window, document, location, URL });
    if (video) window.onVideo({ code: 0, data: video });
    script.onload();
    assert.deepEqual(messages, [[video, location.origin]]);
  }
});

test('public library displays playlists and search without exposing management controls', async () => {
  const home = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(home, /id="playlists"/);
  assert.match(home, /type="search"/);
  assert.doesNotMatch(home, /adminToken|admin\.html/);
  // Playlist selection stays visible. Only list preferences use a drop-down.
  assert.deepEqual([...home.matchAll(/<select\b([^>]*)>/g)].map(([, attrs]) => attrs.match(/id="([^"]+)"/)?.[1]),
    ['sortBy', 'pageSize']);
  assert.match(home, /id="paginationTop"/);
  assert.match(home, /id="paginationBottom"/);
  assert.match(home, /id="pageJump"/);
  assert.match(home, /id="openArtists"[^>]*href="\?artists=1"/);
  assert.match(home, /id="artistQuery" type="search"/);
  assert.match(home, /id="backToLibrary"/);
  assert.match(home, /id="relatedPlaylists"/);
  assert.match(home, /id="relatedArtists"/);
  assert.match(home, /id="profilePlay"[^>]*rel="noopener noreferrer"/);
  assert.match(home, /class="similar" data-route/);
  assert.match(home, /class="reason" hidden/);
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
