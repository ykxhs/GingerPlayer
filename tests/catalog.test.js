import assert from 'node:assert/strict';
import test from 'node:test';
import { artIds, buildCatalog, cacheKey, fromLegacyApi, refreshCatalog, searchCatalog } from '../src/core/catalog.js';
import bundled from '../src/data/catalog.json' with { type: 'json' };

const recording = {
  bvid: 'BV1xx411c7mD', videoTitle: '录音棚合集', uploader: 'JLRS-LeoFM', duration: 480
};
const seed = {
  tracks: [
    { ...recording, songId: 1, title: '普通朋友', artist: '陶喆', startTime: 0, endTime: 200 },
    { ...recording, songId: 2, title: '爱，很简单', artist: '陶喆', startTime: 200, endTime: 480 },
    { songId: 3, bvid: 'BV2xx411c7mD', title: '江南', artist: '林俊杰', videoTitle: '林俊杰《江南》', uploader: '录音室' }
  ],
  playlists: [
    { id: 1, name: '  精选  ', songIds: [3, 1, 2, 1, '2'] },
    { id: 'evening', name: '晚间', songIds: [2, 3] }
  ]
};

test('catalog keeps distinct segments of one video and resolves songs in playlist order', () => {
  const { tracks, playlists } = buildCatalog(seed);
  assert.deepEqual(tracks.map((track) => track.id), ['catalog-song-1', 'catalog-song-2', 'catalog-song-3']);
  assert.equal(tracks[0].duration, '03:20');
  assert.equal(tracks[1].duration, '04:40');
  assert.equal(tracks[1].videoTitle, recording.videoTitle);
  assert.equal(tracks[1].uploader, recording.uploader);
  assert.equal(playlists[0].id, '1');
  assert.equal(playlists[0].name, '精选');
  assert.deepEqual(playlists[0].tracks, [tracks[2], tracks[0], tracks[1]]);
  assert.deepEqual(playlists[1].tracks, [tracks[1], tracks[2]]);
});

test('the cloud and bundled libraries keep the same song, cover and playlist order after refresh and reopen', async (t) => {
  const storage = mockCache(t);
  const cloud = { tracks: [...bundled.tracks].reverse(), playlists: [...bundled.playlists].reverse() };
  const expected = buildCatalog(bundled);
  assert.deepEqual(expected.playlists.map(({ id }) => id), artIds);
  assert.deepEqual(buildCatalog(cloud), expected);
  const updated = await refreshCatalog(bundled, async () => Response.json(cloud));
  assert.deepEqual(updated, expected);
  assert.deepEqual(buildCatalog(storage[cacheKey]), expected);
  assert.equal(cloud.tracks[0], bundled.tracks.at(-1));
  assert.equal(cloud.playlists[0], bundled.playlists.at(-1));
});

test('new playlists follow the built-in covers in natural ID order, preserving the editor song sequence', () => {
  const playlists = ['new-10', 12, 'cinema', 'new-2', 5, '1', 'youth-pop']
    .map((id) => ({ id, name: String(id), songIds: [3, 1, 2] }));
  const catalog = buildCatalog({ ...seed, playlists });
  assert.deepEqual(catalog.playlists.map(({ id }) => id), ['1', 'youth-pop', 'cinema', '5', '12', 'new-2', 'new-10']);
  assert.deepEqual(catalog.playlists[0].tracks.map(({ songId }) => songId), [3, 1, 2]);
  assert.deepEqual(buildCatalog({ ...seed, playlists: [...playlists].reverse() }), catalog);
});

test('catalog search matches normalized terms, either order of artist and title, uploader and BVID', () => {
  const { tracks } = buildCatalog(seed);
  const search = (query) => searchCatalog(tracks, query).map((track) => track.songId);
  assert.deepEqual(search('  陶喆   普通  '), [1]);
  assert.deepEqual(search('爱,很简单陶喆'), [2]);
  assert.deepEqual(search('林俊杰江南'), [3]);
  assert.deepEqual(search('ＪＬＲＳ-leofm'), [1, 2]);
  assert.deepEqual(search('bv1XX411C7MD'), [1, 2]);
  assert.deepEqual(search('陶喆 江南'), []);
  assert.deepEqual(search(' '), [1, 2, 3]);
});

test('catalog search ranks exact titles and artists above partial matches without reordering the library', () => {
  const tracks = [
    { ...recording, title: '夜空', artist: '星辰' },
    { ...recording, title: '深夜', artist: '乐队' },
    { ...recording, title: '清晨', artist: '夜' },
    { ...recording, title: '夜', artist: '星辰' }
  ];
  const matches = searchCatalog(tracks, '夜');
  assert.deepEqual(matches.map((track) => track.title), ['夜', '清晨', '夜空', '深夜']);
  assert.equal(tracks[0].title, '夜空');
});

test('catalog rejects invalid song records, stale playlist references and empty libraries', () => {
  for (const changes of [{ songId: 0 }, { songId: 1.5 }, { songId: 2 }, { bvid: 'BV!' }, { title: ' ' }]) {
    const tracks = [{ ...seed.tracks[0], ...changes }, ...seed.tracks.slice(1)];
    assert.throws(() => buildCatalog({ ...seed, tracks }), /曲库/);
  }
  assert.throws(() => buildCatalog({ tracks: [], playlists: [] }), /歌单|曲库/);
  assert.throws(() => buildCatalog({ ...seed, playlists: [{ id: 1, name: '失效', songIds: [99] }] }), /歌单/);
});

test('catalog rejects missing, blank or ambiguous playlist identifiers', () => {
  for (const id of [undefined, null, ' ', '1']) {
    const playlists = [seed.playlists[0], { ...seed.playlists[1], id }];
    assert.throws(() => buildCatalog({ ...seed, playlists }), /歌单|曲库/);
  }
});

const legacyCatalog = {
  videos: [
    { bvid: recording.bvid, title: '旧版视频标题', songs: [{ id: 2, title: '旧版歌名' }] },
    {
      bvid: 'BV3xx411c7mD', videoTitle: '更新的视频', uploader: '新的 UP 主', duration: 360,
      songs: [{ id: 3, title: '新曲', artist: '歌手', start_time: 15, end_time: 220 }]
    }
  ]
};
const legacyCollections = {
  playlists: [{ id: 9, name: '新歌单', tracks: [{ songId: 3 }, { songId: 2 }] }]
};

test('legacy merge reuses verified credits and excludes removed or reassigned songs from bundled lists', () => {
  const merged = fromLegacyApi(seed, legacyCatalog, legacyCollections);
  assert.deepEqual(merged.playlists, [
    { id: 9, name: '新歌单', songIds: [3, 2] },
    { id: 'evening', name: '晚间', songIds: [2] }
  ]);
  const { tracks } = buildCatalog(merged);
  assert.deepEqual(tracks.map((track) => track.title), ['爱，很简单', '新曲']);
  assert.equal(tracks[1].videoTitle, '更新的视频');
  assert.equal(tracks[1].uploader, '新的 UP 主');
  assert.equal(tracks[1].duration, '03:25');
});

test('verified legacy videos with separate song fields retain updates from the service', () => {
  const [first, other] = legacyCatalog.videos;
  const updated = { ...first, videoTitle: '调整后的视频名', songs: [{ id: 2, title: '新歌名', artist: '新歌手' }] };
  const merged = fromLegacyApi(seed, { videos: [updated, other] }, legacyCollections);
  const [song] = buildCatalog(merged).tracks;
  assert.equal(song.title, '新歌名');
  assert.equal(song.artist, '新歌手');
  assert.equal(song.videoTitle, updated.videoTitle);
});

test('refresh caches only the validated library payload and leaves player storage alone', async (t) => {
  const storage = mockCache(t);
  const requests = [];
  const updated = await refreshCatalog(seed, async (url, options) => {
    requests.push(new URL(url).pathname);
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json(seed);
  });
  assert.deepEqual(requests, ['/api/library']);
  assert.deepEqual(storage, { [cacheKey]: seed });
  assert.deepEqual(buildCatalog(storage[cacheKey]), updated);
});

test('an old editor’s truncated video ID does not block a refresh or leave unplayable playlist entries in cache', async (t) => {
  const storage = mockCache(t);
  const cloud = structuredClone(seed);
  cloud.tracks.push({ songId: 9, title: '无效视频', bvid: 'BV1' }, { songId: 10, title: '有效视频', bvid: 'av123' });
  cloud.playlists[0].songIds.unshift('9', 10);
  const updated = await refreshCatalog(seed, async () => Response.json(cloud));
  assert.deepEqual(updated.tracks.map(({ songId }) => songId), [1, 2, 3, 10]);
  assert.deepEqual(updated.playlists[0].tracks.map(({ songId }) => songId), [10, 3, 1, 2]);
  assert.deepEqual(buildCatalog(storage[cacheKey]), updated);
  assert.ok(!storage[cacheKey].playlists[0].songIds.includes('9'));
});

test('bad video rows cannot mask duplicate IDs, dangling playlist references or a wholly broken update', async (t) => {
  const storage = mockCache(t, seed);
  const bad = { songId: 1, title: '无效视频', bvid: 'BV1' };
  for (const data of [
    { ...seed, tracks: [bad, ...seed.tracks] },
    { ...seed, tracks: [bad, seed.tracks[1]] },
    { ...seed, tracks: seed.tracks.map((track) => ({ ...track, bvid: 'BV1' })) }
  ]) {
    await assert.rejects(refreshCatalog(seed, async () => Response.json(data)), /歌单|曲库/);
    assert.deepEqual(storage[cacheKey], seed);
  }
});

test('refresh uses the two legacy endpoints when the library endpoint is absent or serves HTML', async (t) => {
  const storage = mockCache(t);
  for (const fallback of [new Response(null, { status: 404 }), new Response('<html>', { headers: { 'Content-Type': 'text/html' } })]) {
    const requests = [];
    const updated = await refreshCatalog(seed, async (url) => {
      const path = new URL(url).pathname;
      requests.push(path);
      if (path === '/api/library') return fallback;
      return Response.json(path === '/api/catalog' ? legacyCatalog : legacyCollections);
    });
    assert.deepEqual(requests.sort(), ['/api/catalog', '/api/library', '/api/playlists']);
    assert.deepEqual(updated.playlists.map((list) => list.id), ['9', 'evening']);
    assert.deepEqual(buildCatalog(storage[cacheKey]), updated);
  }
});

test('failed requests and malformed remote data leave the previous cache intact', async (t) => {
  const storage = mockCache(t, seed);
  for (const response of [
    new Response(null, { status: 503 }),
    new Response('invalid JSON'),
    Response.json({ ...seed, tracks: seed.tracks.slice(1) }),
    Response.json({ tracks: [], playlists: [] })
  ]) {
    await assert.rejects(refreshCatalog(seed, async () => response));
    assert.deepEqual(storage[cacheKey], seed);
  }
});

test('a storage quota failure still allows use of the refreshed library', async (t) => {
  mockCache(t);
  globalThis.chrome.storage.local.set = async () => { throw new Error('QUOTA_BYTES'); };
  const refreshed = await refreshCatalog(seed, async () => Response.json(seed));
  assert.deepEqual(refreshed, { ...buildCatalog(seed), cacheFailed: true });
});

function mockCache(t, initial) {
  const original = globalThis.chrome;
  const storage = initial ? { [cacheKey]: structuredClone(initial) } : {};
  globalThis.chrome = { storage: { local: { async set(value) { Object.assign(storage, structuredClone(value)); } } } };
  t.after(() => {
    if (original === undefined) delete globalThis.chrome;
    else globalThis.chrome = original;
  });
  return storage;
}
