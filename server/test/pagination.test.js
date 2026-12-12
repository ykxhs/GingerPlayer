import test from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../../src/data/catalog.json' with { type: 'json' };
import { catalogTracks, pageNumbers, readView, songPage, viewUrl } from '../public/pagination.js';

const base = 'https://example.com/';
const defaults = readView(base);
const page = (options, tracks = catalog.tracks) => songPage(tracks, { ...defaults, ...options });

test('the same page survives a change between the live feed and the static catalog', () => {
  const snapshot = catalogTracks(catalog.tracks);
  const feed = catalogTracks(catalog.tracks.slice().reverse());
  assert.deepEqual(feed, snapshot);
  assert.deepEqual(page({ page: 2 }, feed), page({ page: 2 }, snapshot));
  assert.deepEqual(page({ sort: 'latest' }, feed).items, snapshot.slice(-20).reverse());
  const ordered = catalog.playlists[0].songIds.map((id) => feed.find((track) => track.songId === id));
  assert.deepEqual(page({}, ordered).items, ordered);
});

test('default pagination returns every song in source order, including the last partial page', () => {
  for (const size of [10, 20, 50]) {
    const pages = Math.ceil(catalog.tracks.length / size);
    const all = [];
    for (let number = 1; number <= pages; number++) {
      const result = page({ page: number, size });
      assert.equal(result.pages, pages);
      assert.equal(result.current, number);
      assert.equal(result.offset, all.length);
      assert.ok(result.items.length <= size);
      all.push(...result.items);
    }
    assert.deepEqual(all, catalog.tracks);
  }
});

test('filtering works across pages and clamps the current page after the result set shrinks', () => {
  const tracks = Array.from({ length: 40 }, (_, i) => ({
    title: '歌曲 ' + i, artist: i > 29 ? '歌手' : '其他', uploader: 'UP', bvid: 'BV' + (100 + i)
  }));
  const result = page({ query: '歌手  ＵＰ', page: 2 }, tracks);
  assert.equal(result.current, 1);
  assert.equal(result.pages, 1);
  assert.equal(result.total, 10);
  assert.deepEqual(result.items, tracks.slice(-10));
  assert.deepEqual(page({ query: 'bv139' }, tracks).items, [tracks.at(-1)]);
  assert.deepEqual(page({ query: '无结果', page: 5 }, tracks), {
    current: 1, pages: 1, offset: 0, total: 0, items: []
  });
  assert.equal(page({ page: 8 }, tracks).current, 2);
});

test('sorts across the whole list and keeps playlist order intact when restoring defaults', () => {
  const tracks = Array.from({ length: 12 }, (_, i) => ({
    title: '歌曲 ' + (12 - i), artist: '歌手 ' + (12 - i), duration: 100 + i
  }));
  const order = tracks.slice();
  for (const sort of ['title', 'artist']) {
    const result = page({ sort, page: 2, size: 10 }, tracks);
    assert.deepEqual(result.items, [order[1], order[0]]);
  }
  const clips = [{}, { duration: 120 }, { duration: 230, startTime: 120 }, { startTime: 40, endTime: 60 }];
  assert.deepEqual(page({ sort: 'duration' }, clips).items, clips.slice().reverse());
  assert.deepEqual(page({}, tracks).items, order);
});

test('view URLs retain the selected playlist, page, size and sort with search terms kept local', () => {
  const state = { page: 2, sort: 'artist', size: 10, query: '歌曲 #1 & R+B', playlist: 'cinema' };
  const url = viewUrl(base, state);
  assert.equal(new URL(url).searchParams.has('q'), false);
  assert.deepEqual(readView(url), state);
  assert.equal(viewUrl(url, defaults), base);
  assert.equal(viewUrl(base + '?keep=1', defaults), base + '?keep=1');
  for (const value of ['-42', '3.5', 'NaN', 'Infinity', '0', '']) {
    const options = readView(base + '?page=' + value + '&size=43&sort=unknown');
    assert.equal(options.size, 20);
    assert.equal(options.sort, 'default');
    assert.equal(page(options).current, 1);
  }
});

test('the compact page selector stays bounded and exposes the active and boundary pages', () => {
  for (const pages of [1, 2, 3, 6, 7, 8, 25, 1000]) {
    for (let current = 1; current <= pages; current++) {
      const numbers = pageNumbers(current, pages);
      assert.ok(numbers.length <= 7);
      assert.equal(numbers[0], 1);
      assert.equal(numbers.at(-1), pages);
      const visible = numbers.filter(Boolean);
      assert.ok(visible.includes(current));
      assert.deepEqual(visible, [...new Set(visible)].sort((a, b) => a - b));
    }
  }
});
