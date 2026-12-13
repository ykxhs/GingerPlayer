import test from 'node:test';
import assert from 'node:assert/strict';
import { findSource, searchLibrary } from '../src/core/library-search.js';
import { addToQueue, createInitialState, createPlaylistWithTrack, exportLibrary, markRecentlyPlayed, mergeLibrary,
  normalizeTrack, setSearchResults, toggleFavorite, updateTrackMetadata } from '../src/core/player-state.js';

const song = (id, overrides = {}) => normalizeTrack({ id, title: '夜色', artist: '乐团', ...overrides });

test('search includes favorites, saved playlists and local edits after a backup round trip', () => {
  const favorite = song('av101');
  const saved = song('av102');
  let state = toggleFavorite(addToQueue(createInitialState(), favorite), favorite.id);
  state = createPlaylistWithTrack(state, '晚风 FM', 'mine', saved);
  state = updateTrackMetadata(state, song('av103'), { title: '夜色变奏', artist: '星光' });
  state = mergeLibrary(createInitialState(), exportLibrary(state));
  const search = (term) => searchLibrary({ state, term, tracks: [] });
  assert.deepEqual(search('夜色').personal.map((track) => track.id), ['av101', 'av102', 'av103']);
  assert.equal(search('乐团').personal.length, 2);
  assert.equal(search('星光').personal[0].title, '夜色变奏');
  assert.deepEqual(search('晚风ｆｍ').playlists, state.playlists);
  assert.deepEqual(search('FM 晚风').playlists, state.playlists);
  assert.equal(search('晚风 FM').personal.length, 0);
  assert.equal(search('星光').catalog.length, 0);
});

test('temporary network search, playback and queue entries do not appear under personal music', () => {
  let state = setSearchResults(createInitialState(), [song('av101')]);
  state = markRecentlyPlayed(state, song('av102'));
  state = addToQueue(state, song('av103'));
  const result = searchLibrary({ state, term: '乐团', tracks: [] });
  assert.deepEqual(result, { catalog: [], personal: [], featured: [], playlists: [], online: [] });
});

test('featured playlists and their saved copies keep separate identities and playback order in search', () => {
  const list = { id: '1', name: '华语 KTV 经典', tracks: [song('av102'), song('av101')] };
  const state = createPlaylistWithTrack(createInitialState(), list.name, 'catalog-playlist-1', list.tracks[1]);
  const result = searchLibrary({
    tracks: list.tracks, featured: [list, { id: '2', name: '华语慢歌', tracks: [] }],
    state, term: 'ｋｔｖ 华语'
  });
  assert.deepEqual(result.featured, [list]);
  assert.equal(result.featured[0], list);
  assert.deepEqual(result.playlists, state.playlists);
  assert.deepEqual(result.catalog, []);
  assert.deepEqual(result.personal, []);
});

test('grouping favors curated matches, then saved tracks, without repeating the same source', () => {
  const curated = song('av110', { songId: 11 });
  const direct = song('av110');
  const saved = song('av111');
  let state = createPlaylistWithTrack(createInitialState(), '歌单', 'mine', direct);
  state = toggleFavorite(addToQueue(state, saved), saved.id);
  const fresh = song('av112');
  const result = searchLibrary({
    state, term: '夜色', tracks: [curated], artist: { tracks: [curated] }, online: [fresh, direct, saved, fresh]
  });
  assert.deepEqual(result.catalog, [curated]);
  assert.deepEqual(result.personal, [saved]);
  assert.deepEqual(result.online, [fresh]);
});

test('full links and explicit clip links find the exact saved part without hiding other recordings', () => {
  const url = 'https://www.bilibili.com/video/BV1xx411c7mD?p=2';
  const id = 'BV1xx411c7mD';
  const full = song(id, { songId: 11 });
  const part = song(id, { url });
  const clip = song(id, { url, startTime: 15, endTime: 105 });
  let state = createPlaylistWithTrack(createInitialState(), '分段', 'parts', part);
  state = toggleFavorite(addToQueue(state, clip), clip.id);
  const search = (term) => searchLibrary({ state, term, tracks: [full] });
  assert.equal(findSource([full], url), null);
  assert.equal(findSource([full], url.replace('2', '1')), full);
  assert.deepEqual(search(url).personal, [part]);
  assert.deepEqual(search(url + '#00:15-01:45').personal, [clip]);
  assert.deepEqual(search(url + '#01:45-00:15').personal, []);
  assert.deepEqual(search('乐团').personal, [clip, part]);
  assert.deepEqual(search('乐团').catalog, [full]);
});

test('artist aliases still contribute curated tracks to an otherwise empty text search', () => {
  const track = song('av100', { artist: 'S.H.E', songId: 10 });
  const result = searchLibrary({ state: createInitialState(), term: 'she', tracks: [track], artist: { tracks: [track] } });
  assert.deepEqual(result.catalog, [track]);
});
