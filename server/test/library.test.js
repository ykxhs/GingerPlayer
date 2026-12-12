import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import catalog from '../../src/data/catalog.json' with { type: 'json' };
import worker from '../src/index.js';

// Exercise actual queries and foreign keys with a temporary SQLite database.
function fixture(t) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  t.after(() => sqlite.close());
  const DB = {
    migrations: 0,
    prepare(sql) {
      if (/CREATE TABLE/i.test(sql)) this.migrations++;
      const statement = sqlite.prepare(sql);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        first() { return statement.get(...args); },
        all() { return { results: statement.all(...args) }; },
        async run() { return { meta: statement.run(...args) }; },
        async execute() { return statement.columns().length ? this.all() : this.run(); }
      };
    },
    batch(statements) { return Promise.all(statements.map((statement) => statement.execute())); }
  };
  const env = { DB, ADMIN_TOKEN: crypto.randomUUID() };
  async function request(path, method = 'GET', input, status = 200) {
    const headers = method === 'GET' ? {} : { Authorization: 'Bearer ' + env.ADMIN_TOKEN };
    const result = await worker.fetch(new Request('https://example.org/api/' + path, {
      method, headers, body: JSON.stringify(input)
    }), env);
    const body = await result.json();
    assert.equal(result.status, status, body.error);
    return body;
  }
  return { sqlite, request, DB };
}

test('public HTML includes current D1 records as inert text and never embeds a management secret', async (t) => {
  const { DB, sqlite } = fixture(t);
  const song = catalog.tracks[0];
  const title = 'R&B <盛夏> / $&';
  sqlite.prepare('INSERT INTO videos (bvid, title) VALUES (?, ?)').run(song.bvid, song.videoTitle);
  sqlite.prepare('INSERT INTO songs (id, bvid, title, artist) VALUES (?, ?, ?, ?)')
    .run(song.songId, song.bvid, title, song.artist);
  const ASSETS = {
    async fetch(request) {
      assert.equal(request.headers.has('if-none-match'), false);
      assert.equal(new URL(request.url).pathname, '/index.html');
      return new Response(readFileSync(new URL('../public/index.html', import.meta.url)), {
        headers: { 'Content-Type': 'text/html; charset=utf-8', ETag: 'shell' }
      });
    }
  };
  const ADMIN_TOKEN = crypto.randomUUID();
  const response = await worker.fetch(new Request('https://example.org/?page=2', {
    headers: { 'If-None-Match': 'shell' }
  }), { ASSETS, DB, ADMIN_TOKEN });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.has('ETag'), false);
  const html = await response.text();
  assert.ok(!html.includes(ADMIN_TOKEN));
  const [, payload] = html.match(/<template id="libraryData">(.+?)<\/template>/);
  assert.doesNotMatch(payload, /[<&]/);
  const { tracks } = JSON.parse(payload);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].title, title);
  const fallback = await worker.fetch(new Request('https://example.org/'), {
    ASSETS, DB: { prepare() { throw new Error('offline'); } }
  });
  const [, snapshot] = (await fallback.text()).match(/<template id="libraryData" data-fallback>(.+?)<\/template>/);
  assert.deepEqual(JSON.parse(snapshot), catalog);
});

test('old databases retain songs, backfill verified source fields and initialize once', async (t) => {
  const { sqlite, request, DB } = fixture(t);
  sqlite.exec('DROP TABLE video_sources');
  const item = catalog.tracks[0];
  sqlite.prepare('INSERT INTO videos (bvid, title) VALUES (?, ?)').run(item.bvid, item.videoTitle);
  sqlite.prepare('INSERT INTO songs (id, bvid, title, artist) VALUES (?, ?, ?, ?)')
    .run(item.songId, item.bvid, '自定义曲名', '原唱');
  const { tracks } = await request('library');
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].title, '自定义曲名');
  assert.equal(tracks[0].artist, '原唱');
  assert.equal(tracks[0].uploader, item.uploader);
  assert.equal(tracks[0].duration, item.duration);
  const { videos } = await request('catalog');
  assert.equal(videos[0].title, item.videoTitle);
  assert.equal(videos[0].videoTitle, item.videoTitle);
  assert.equal(videos[0].songs[0].id, item.songId);
  assert.equal(DB.migrations, 1);
});

test('multi-song videos share source edits while preserving playlist order and track timing', async (t) => {
  const { request, DB } = fixture(t);
  const path = 'videos/BV1xx411c7mD/songs';
  const first = { title: '第一首', artist: '歌手甲', endTime: 75 };
  const second = { title: '第二首', artist: '歌手乙', startTime: 75, endTime: 151 };
  await request(path, 'POST', { ...first, uploader: '电台', videoTitle: '合辑', duration: 163 }, 201);
  await request(path, 'POST', second, 201);
  const { songs } = await request(path);
  const ids = [songs[1].id, songs[0].id];
  const { id } = await request('playlists', 'POST', { name: '歌单' }, 201);
  await request('playlists/' + id, 'PUT', { name: '歌单', songIds: [...ids, ids[1]] });
  const legacy = await request('playlists');
  assert.deepEqual(legacy.playlists[0].tracks.map((track) => track.songId), ids);
  assert.equal(legacy.playlists[0].tracks[0].uploader, '电台');
  assert.equal(legacy.playlists[0].tracks[0].videoTitle, '合辑');

  await request('songs/' + ids[0], 'PUT', { ...second, uploader: '录音室', videoTitle: '现场版' });
  await request('songs/' + ids[1], 'PUT', first);
  const view = await request('library');
  assert.deepEqual(view.playlists, [{ id, name: '歌单', songIds: ids }]);
  assert.deepEqual(view.tracks.map((song) => song.uploader), ['录音室', '录音室']);
  assert.deepEqual(view.tracks.map((song) => song.videoTitle), ['现场版', '现场版']);
  assert.deepEqual(view.tracks.map((song) => song.artist), ['歌手甲', '歌手乙']);
  assert.equal(view.tracks[1].startTime, 75);
  assert.equal(view.tracks[1].endTime, 151);
  assert.equal(view.tracks[1].duration, 163);
  await request('songs/' + ids[1], 'PUT', { ...first, uploader: '' });
  assert.equal((await request('videos')).videos[0].uploader, '');
  assert.equal((await request('videos')).videos[0].duration, 163);
  await request('songs/' + ids[1], 'DELETE');
  assert.deepEqual((await request('library')).playlists[0].songIds, [ids[0]]);
  assert.equal(DB.migrations, 0);
});

test('public corrections apply only to the original credits and never overwrite edits', async (t) => {
  const { sqlite, request } = fixture(t);
  const known = catalog.tracks.find((track) => track.songId === 22);
  const original = '白首相依（《锦绣未央》插曲）';
  sqlite.prepare('INSERT INTO videos (bvid) VALUES (?)').run(known.bvid);
  sqlite.prepare('INSERT INTO songs (id, bvid, title, artist) VALUES (?, ?, ?, ?)')
    .run(known.songId, known.bvid, original, '金池&孙伯纶');
  assert.equal((await request('library')).tracks[0].title, known.title);
  assert.equal((await request('catalog')).videos[0].songs[0].title, original);
  await request('songs/22', 'PUT', { title: '特别版', artist: '金池&孙伯纶' });
  const { tracks } = await request('library');
  assert.equal(tracks[0].title, '特别版');
  assert.equal(tracks[0].artist, known.artist);
});

test('read-only fallback works without a DB and mutations require a management token', async () => {
  const api = 'https://example.org/api/';
  const response = await worker.fetch(new Request(api + 'library'), {});
  assert.deepEqual(await response.json(), catalog);
  const write = new Request(api + 'playlists', { method: 'POST' });
  assert.equal((await worker.fetch(write, {})).status, 503);
  assert.equal((await worker.fetch(write, { ADMIN_TOKEN: crypto.randomUUID() })).status, 401);
});

test('upstream failure preserves known video credits and uses the original verified cover', async (t) => {
  const { request, sqlite } = fixture(t);
  const song = catalog.tracks[0];
  const resized = song.cover.replace(/i\d+\.hdslb/, 'i1.hdslb') + '@672w_378h_1c.webp';
  sqlite.prepare('INSERT INTO videos (bvid, title, cover) VALUES (?, ?, ?)').run(song.bvid, song.videoTitle, resized);
  sqlite.prepare('INSERT INTO songs (id, bvid, title, artist) VALUES (?, ?, ?, ?)')
    .run(song.songId, song.bvid, '我的歌名', song.artist);
  t.mock.method(globalThis, 'fetch', async () => new Response('unavailable', { status: 502 }));
  const { video } = await request('bilibili/' + song.bvid);
  assert.equal(video.source, 'catalog');
  assert.equal(video.songTitle, '我的歌名');
  assert.equal(video.uploader, song.uploader);
  assert.equal(video.artist, song.artist);
  assert.equal(video.cover, song.cover);
  assert.equal((await request('library')).tracks[0].cover, song.cover);
  assert.equal((await request('catalog')).videos[0].cover, resized);
  const custom = 'https://i2.hdslb.com/bfs/archive/abcdef.jpg';
  sqlite.prepare('UPDATE videos SET cover = ?').run(custom);
  assert.equal((await request('library')).tracks[0].cover, custom);
  await request('bilibili/av170001', 'GET', undefined, 502);
});

test('a cover denied at the edge falls back only to a verified archive URL', async (t) => {
  const get = (url) => worker.fetch(new Request('https://example.org/api/cover?url=' + encodeURIComponent(url)), {});
  t.mock.method(globalThis, 'fetch', async () => new Response('unavailable', { status: 502 }));
  const original = catalog.tracks[0].cover;
  const response = await get(original);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('Location'), original);
  assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
  for (const value of [original + '?next=abc', 'https://i0.hdslb.com/other', 'https://example.org/image.jpg']) {
    const rejected = await get(value);
    assert.ok(rejected.status >= 400);
    assert.equal(rejected.headers.has('Location'), false);
  }
});
