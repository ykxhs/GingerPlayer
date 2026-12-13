import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addToQueue,
  addTrackToPlaylist,
  clearFavoriteTracks,
  clearQueue,
  clearRecentTracks,
  compactState,
  createInitialState,
  createPlaylist,
  exportLibrary,
  finishSelectedTrack,
  getFavoriteTracks,
  getRecentTracks,
  getPlaylistTracks,
  hydrateState,
  importPlaylist,
  markRecentlyPlayed,
  mergeLibrary,
  moveQueueItem,
  nextTrack,
  normalizeTrack,
  parseSongMetadata,
  previousTrack,
  queueTrackNext,
  removeFromQueue,
  removePlaylist,
  removeTrackFromPlaylist,
  renamePlaylist,
  replaceQueue,
  selectTrack,
  selectPlaylist,
  setPlaying,
  setPlayMode,
  setRepeatOne,
  setRepeatQueue,
  setSearchResults,
  shuffleQueue,
  setVolume,
  toggleFavorite,
  updateTrackMetadata
} from '../src/core/player-state.js';

const rawTrack = {
  bvid: 'BV1xx411c7mD',
  title: '<em class="keyword">Song</em> Title',
  author: 'Singer',
  pic: '//i0.hdslb.com/bfs/archive/cover.jpg',
  duration: '03:12'
};

test('normalizes Bilibili search results into stable tracks', () => {
  assert.deepEqual(normalizeTrack(rawTrack), {
    id: 'BV1xx411c7mD',
    title: 'Song Title',
    artist: '',
    videoTitle: 'Song Title',
    uploader: 'Singer',
    cover: 'https://i0.hdslb.com/bfs/archive/cover.jpg',
    duration: '03:12',
    url: 'https://www.bilibili.com/video/BV1xx411c7mD'
  });
});


test('normalizes optional Bilibili segment times', () => {
  const track = normalizeTrack({
    bvid: 'BV1xx411c7mD',
    title: 'Segment Song',
    startTime: '00:15',
    endTime: '01:45'
  });

  assert.equal(track.startTime, 15);
  assert.equal(track.endTime, 105);
  assert.equal(track.duration, '01:30');
});
test('normalizes lowercase bvid prefixes from raw tracks', () => {
  const track = normalizeTrack({
    bvid: 'bv9zz411c7mD',
    title: 'Lowercase Prefix',
    author: 'Singer'
  });

  assert.equal(track.id, 'BV9zz411c7mD');
  assert.equal(track.url, 'https://www.bilibili.com/video/BV9zz411c7mD');
});

test('imports cloud playlists with distinct tracks from the same video', () => {
  const state = importPlaylist(createInitialState(), {
    id: 7,
    name: '云端精选',
    tracks: [
      { songId: 21, bvid: 'BV1xx411c7mD', title: '第一首', startTime: 0, endTime: 60 },
      { songId: 22, bvid: 'BV1xx411c7mD', title: '第二首', startTime: 60, endTime: 120 }
    ]
  });

  assert.deepEqual(state.playlists[0], {
    id: 'catalog-playlist-7',
    name: '云端精选',
    trackIds: ['catalog-song-21', 'catalog-song-22']
  });
  assert.equal(getPlaylistTracks(state).length, 2);
  assert.equal(getPlaylistTracks(state)[1].bvid, 'BV1xx411c7mD');
  assert.deepEqual(hydrateState(state).playlists[0].trackIds, ['catalog-song-21', 'catalog-song-22']);
});

test('rejects empty imports and preserves a saved playlist after local additions and renames', () => {
  const cloud = { id: 7, name: '云端精选', tracks: [{ songId: 1, bvid: 'BV1xx411c7mD', title: '一首歌' }] };
  const initial = createInitialState();
  assert.equal(importPlaylist(initial, { ...cloud, tracks: [] }), initial);
  assert.equal(importPlaylist(initial, { ...cloud, tracks: [{ songId: 1 }] }), initial);
  const saved = importPlaylist(initial, cloud);
  const renamed = renamePlaylist(saved, saved.selectedPlaylistId, '本地歌单');
  const edited = addTrackToPlaylist(renamed, saved.selectedPlaylistId, { id: 'av123', title: '新增歌曲' });
  assert.equal(importPlaylist(edited, cloud), edited);
  assert.equal(edited.playlists[0].name, '本地歌单');
  assert.deepEqual(edited.playlists[0].trackIds, ['catalog-song-1', 'av123']);
});

test('compaction drops stale search results but keeps every referenced song and all local edits', () => {
  const songs = Array.from({ length: 7 }, (_, i) => normalizeTrack({ id: 'av' + (i + 1), title: '歌' + (i + 1) }));
  let state = setSearchResults(createInitialState(), songs);
  state = setSearchResults(state, [songs[0]]);
  state = addToQueue(state, songs[1]);
  state = toggleFavorite(state, songs[2].id);
  state = addTrackToPlaylist(createPlaylist(state, '歌单', 'mix'), 'mix', songs[3]);
  state = updateTrackMetadata(state, songs[4], { title: '本地编辑', artist: '歌手' });
  state = { ...state, recentTrackIds: [songs[5].id] };
  const compacted = compactState(state);
  assert.deepEqual(Object.keys(compacted.tracksById), songs.slice(0, 6).map((song) => song.id));
  assert.equal(compacted.tracksById.av5.title, '本地编辑');
  assert.equal(state.tracksById.av7.title, '歌7');
  assert.equal(compactState(compacted), compacted);
});

function libraryFixture() {
  const source = { id: 'av123', title: '单曲', artist: '歌手', videoTitle: '视频名', uploader: '录音室' };
  const segment = {
    bvid: rawTrack.bvid, title: '片段', artist: '演唱者', url: 'https://www.bilibili.com/video/' + rawTrack.bvid + '?p=3',
    startTime: 30, endTime: 150
  };
  let state = importPlaylist(createInitialState(), {
    id: 'daily', name: '精选', tracks: [{ songId: 8, bvid: rawTrack.bvid, title: '精选曲' }]
  });
  state = addTrackToPlaylist(createPlaylist(state, '片段集', 'clips'), 'clips', segment);
  state = createPlaylist(state, '空歌单', 'empty');
  state = toggleFavorite(addToQueue(state, source), source.id);
  state = updateTrackMetadata(state, source, { title: '修订歌名', artist: '' });
  state = updateTrackMetadata(state, { id: 'av456', title: '曲名' }, { title: '仅改名', artist: '歌手' });
  state = markRecentlyPlayed(state, { id: 'av789', title: '播放历史' });
  state = setSearchResults(state, [{ id: 'av888', title: '搜索历史' }]);
  return { ...state, selectedTrackId: 'av789', playbackId: 'session', isPlaying: true, playbackPosition: 15, volume: 0.3 };
}

test('a JSON backup restores favorites, edited names, playlists and clip sources without playback or search history', () => {
  const source = libraryFixture();
  const backup = JSON.parse(JSON.stringify(exportLibrary(source)));
  assert.deepEqual(Object.keys(backup).sort(), ['favoriteIds', 'format', 'playlists', 'tracks', 'version']);
  assert.equal(backup.format, 'GingerPlayer');
  assert.equal(backup.version, 1);
  assert.equal(backup.tracks.length, 4);
  assert.equal(JSON.stringify(backup).includes('历史'), false);
  const restored = mergeLibrary(createInitialState(), backup);
  assert.deepEqual(restored.playlists, source.playlists);
  assert.deepEqual(restored.favoriteIds, ['av123']);
  assert.equal(restored.tracksById.av123.title, '修订歌名');
  assert.equal(restored.tracksById.av123.artist, '');
  assert.equal(restored.tracksById.av456.title, '仅改名');
  const [clip] = getPlaylistTracks(restored, 'clips');
  assert.equal(clip.startTime, 30);
  assert.equal(clip.endTime, 150);
  assert.equal(clip.duration, '02:00');
  assert.equal(clip.url, 'https://www.bilibili.com/video/' + rawTrack.bvid + '?p=3');
  assert.equal(restored.tracksById['catalog-song-8'].bvid, rawTrack.bvid);
  assert.deepEqual(restored.queue, []);
  assert.deepEqual(restored.searchResults, []);
  assert.deepEqual(restored.recentTrackIds, []);
  assert.equal(restored.playbackId, null);
  assert.equal(restored.isPlaying, false);
  assert.deepEqual(mergeLibrary(restored, backup), restored);
});

test('backup merge retains the current queue, favorite order, playlist changes and local corrections', () => {
  const backup = exportLibrary(libraryFixture());
  const existing = normalizeTrack({ id: 'av456', title: '未编辑', videoTitle: '原视频' });
  let destination = addToQueue(createInitialState(), existing);
  destination = toggleFavorite(destination, existing.id);
  destination = updateTrackMetadata(destination, { id: 'av123', title: '原名' }, { title: '保留歌名', artist: '保留歌手' });
  destination = addTrackToPlaylist(createPlaylist(destination, '原歌单', 'clips'), 'clips', existing);
  destination = { ...destination, isPlaying: true, playbackId: 'active', playbackPosition: 47 };
  const restored = mergeLibrary(destination, backup);
  assert.deepEqual(restored.favoriteIds, ['av456', 'av123']);
  assert.deepEqual(restored.playlists[0], destination.playlists[0]);
  assert.equal(restored.playlists.length, 3);
  assert.equal(restored.selectedPlaylistId, 'clips');
  assert.equal(restored.tracksById.av123.title, '保留歌名');
  assert.equal(restored.tracksById.av123.artist, '保留歌手');
  assert.equal(restored.queue[0].title, '仅改名');
  assert.equal(restored.queue[0].videoTitle, '原视频');
  assert.deepEqual(restored.queue.map((item) => item.id), ['av456']);
  assert.equal(restored.selectedTrackId, existing.id);
  assert.equal(restored.isPlaying, true);
  assert.equal(restored.playbackId, 'active');
  assert.equal(restored.playbackPosition, 47);
  assert.equal(destination.tracksById.av456.title, '未编辑');
});

test('malformed or tampered backups are rejected atomically', () => {
  const original = libraryFixture();
  const snapshot = structuredClone(original);
  const mutations = [
    (b) => { b.version = '1'; },
    (b) => { b.format = 'unknown'; },
    (b) => { b.queue = []; },
    (b) => { b.favoriteIds = ['missing']; },
    (b) => { b.playlists.push(b.playlists[0]); },
    (b) => { b.playlists[0].trackIds = ['constructor']; },
    (b) => { b.playlists[0].id = '__proto__'; },
    (b) => { b.playlists[0].name = ' '; },
    (b) => { b.tracks.push(b.tracks[0]); },
    (b) => { b.tracks[0].id = '__proto__'; },
    (b) => { b.tracks[0].url = 'javascript:alert(1)'; },
    (b) => { b.tracks[0].cover = 'https://i0.hdslb.com.invalid/cover'; },
    (b) => { b.tracks[0].title = {}; },
    (b) => { b.tracks[0].endTime = -1; },
    (b) => { b.tracks[0].metadataEdited = 'true'; },
    (b) => { b.tracks[0].audioUrl = 'https://example.com/audio'; },
    (b) => { b.tracks.find((track) => track.startTime).startTime = 15; }
  ];
  for (const change of mutations) {
    const backup = exportLibrary(original);
    change(backup);
    assert.throws(() => mergeLibrary(original, backup), /备份/, String(change));
  }
  assert.deepEqual(original, snapshot);
});

test('formats numeric track durations as mm:ss', () => {
  const track = normalizeTrack({
    bvid: 'BV6ff411c7mD',
    title: 'Duration Song',
    author: 'Singer',
    duration: 245
  });

  assert.equal(track.duration, '04:05');
});
test('normalizes Bilibili http cover URLs to https', () => {
  const track = normalizeTrack({
    bvid: 'BV7gg411c7mD',
    title: 'Cover Song',
    author: 'Singer',
    pic: ' http://i0.hdslb.com/bfs/archive/cover.jpg '
  });

  assert.equal(track.cover, 'https://i0.hdslb.com/bfs/archive/cover.jpg');
});
test('decodes common HTML entities in track metadata', () => {
  const track = normalizeTrack({
    bvid: 'BV8hh411c7mD',
    title: '<em>Rock &amp; Roll</em> &#39;Live&#39;',
    author: 'Singer &quot;A&quot;'
  });

  assert.equal(track.title, "Rock & Roll 'Live'");
  assert.equal(track.uploader, 'Singer "A"');
  assert.equal(track.artist, '');
});

test('separates high-quality recording titles from song and artist fields', () => {
  const cases = [
    ['在百万豪装录音棚大声听 陶喆《普通朋友》【Hi-res】', '普通朋友', '陶喆'],
    ['《东风破》周杰伦丨百万级录音棚试听丨【Hi-Res无损】', '东风破', '周杰伦'],
    ['【无损音质】《富士山下》-陈奕迅-“歌词”', '富士山下', '陈奕迅'],
    ['【宝藏音乐】A-Lin《P.S.我爱你》', 'P.S.我爱你', 'A-Lin'],
    ['【高音质】林俊杰 - 江南 (Official MV)', '江南', '林俊杰'],
    ['毛华锋《奇迹再现（《迪迦奥特曼》中文版片头曲）》百万豪装录音棚大声听', '奇迹再现', '毛华锋'],
    ['《流年》歌词版', '流年', ''],
    ['你听过这首《晴天》吗', '晴天', '']
  ];
  for (const [videoTitle, title, artist] of cases) {
    assert.deepEqual(parseSongMetadata(videoTitle, 'JLRS-LeoFM'), { title, artist });
  }
  assert.equal(parseSongMetadata('合集《晴天》《江南》').artist, '');
});

test('hydrates legacy segment references and keeps the original video and uploader', () => {
  const id = 'BV1xx411c7mD';
  const old = { id, title: '林俊杰《江南》【Hi-res】', artist: 'JLRS-LeoFM', url: 'https://www.bilibili.com/video/' + id + '?p=2', startTime: 1, endTime: 40 };
  const state = hydrateState({
    queue: [old], selectedTrackId: id, tracksById: { [id]: old },
    favoriteIds: [id], recentTrackIds: [id], playlists: [{ id: 'old', name: '旧歌单', trackIds: [id] }]
  });
  const saved = state.queue[0];
  assert.equal(saved.title, '江南');
  assert.equal(saved.artist, '林俊杰');
  assert.equal(saved.videoTitle, old.title);
  assert.equal(saved.uploader, old.artist);
  assert.equal(saved.bvid, id);
  assert.notEqual(saved.id, id);
  assert.equal(state.selectedTrackId, saved.id);
  assert.deepEqual(state.favoriteIds, [saved.id]);
  assert.deepEqual(state.recentTrackIds, [saved.id]);
  assert.deepEqual(state.playlists[0].trackIds, [saved.id]);
  assert.deepEqual(hydrateState(state), state);
});

test('bare video IDs select the uncut first part even when later legacy rows share its ID', () => {
  const id = rawTrack.bvid;
  const url = 'https://www.bilibili.com/video/' + id;
  const first = { id, url, title: '第一首', videoTitle: '合辑' };
  const second = { ...first, url: url + '?p=2', title: '第二首' };
  const clip = { ...first, title: '片段', startTime: 15, endTime: 35 };
  for (const queue of [[first, second, clip], [clip, second, first]]) {
    const state = hydrateState({
      queue, selectedTrackId: id, isPlaying: true, playbackId: 'session', playbackPosition: 12,
      favoriteIds: [id], recentTrackIds: [id], playlists: [{ id: 'old', name: '旧歌单', trackIds: [id] }]
    });
    assert.deepEqual(state.queue.map(item => item.id), queue.map(item => normalizeTrack(item).id));
    assert.equal(state.selectedTrackId, id);
    assert.equal(state.playbackId, 'session');
    assert.equal(state.playbackPosition, 12);
    assert.deepEqual(state.favoriteIds, [id]);
    assert.deepEqual(state.recentTrackIds, [id]);
    assert.deepEqual(getPlaylistTracks(state), [normalizeTrack(first)]);
    assert.deepEqual(hydrateState(state), state);
  }
});

test('legacy selection follows the queued part while saved references follow their own recording', () => {
  const id = 'av170001';
  const url = 'https://www.bilibili.com/video/' + id;
  const first = { id, url, title: '原曲', videoTitle: '视频' };
  const second = { id, url: url + '?p=2', title: '本地歌名', artist: '本地歌手', metadataEdited: true };
  for (const [playing, saved] of [[first, second], [second, first]]) {
    const state = hydrateState({
      queue: [playing], selectedTrackId: id, isPlaying: true, playbackId: 'session',
      searchResults: [{ ...first, url: url + '?p=3' }], tracksById: { [id]: saved },
      favoriteIds: [id], recentTrackIds: [id], playlists: [{ id: 'old', name: '旧歌单', trackIds: [id] }]
    });
    assert.equal(state.selectedTrackId, normalizeTrack(playing).id);
    assert.equal(state.queue[0].url, playing.url);
    assert.equal(state.isPlaying, true);
    assert.deepEqual(getFavoriteTracks(state), [normalizeTrack(saved)]);
    assert.deepEqual(getPlaylistTracks(state), [normalizeTrack(saved)]);
    assert.deepEqual(getRecentTracks(state), [normalizeTrack(saved)]);
    assert.equal(state.tracksById[id + ':p2'].title, '本地歌名');
    assert.equal(state.tracksById[id + ':p2'].artist, '本地歌手');
    assert.deepEqual(hydrateState(state), state);
  }
});

test('merging bare-ID legacy backups restores each part or clip without editing the active first part', () => {
  const first = normalizeTrack(rawTrack);
  const active = toggleFavorite(addToQueue(createInitialState(), first), first.id);
  const destination = { ...active, playbackId: 'playing', playbackPosition: 31, isPlaying: true };
  for (const fields of [{ url: first.url + '?p=2' }, { startTime: 30, endTime: 60 }]) {
    const saved = normalizeTrack({ ...first, ...fields, title: '本地修订', artist: '歌手', metadataEdited: true });
    const legacy = {
      format: 'GingerPlayer', version: 1, tracks: [{ ...saved, id: first.id }],
      favoriteIds: [first.id], playlists: [{ id: 'old', name: '旧歌单', trackIds: [first.id] }]
    };
    const restored = mergeLibrary(destination, legacy);
    assert.deepEqual(restored.queue, [first]);
    assert.equal(restored.selectedTrackId, first.id);
    assert.equal(restored.playbackId, 'playing');
    assert.equal(restored.playbackPosition, 31);
    assert.deepEqual(getFavoriteTracks(restored), [first, saved]);
    assert.deepEqual(getPlaylistTracks(restored), [saved]);
    assert.deepEqual(mergeLibrary(restored, legacy), restored);
    assert.deepEqual(getFavoriteTracks(mergeLibrary(createInitialState(), exportLibrary(restored))), [first, saved]);
    assert.throws(() => mergeLibrary(destination, { ...legacy, tracks: [{ ...legacy.tracks[0], id: 'av9' }] }), /备份/);
    assert.throws(() => mergeLibrary(destination, { ...legacy, tracks: [{ ...legacy.tracks[0], url: 'https://www.bilibili.com/video/av9' }] }), /备份/);
    const ambiguous = { ...legacy, tracks: [...legacy.tracks, { ...legacy.tracks[0], url: first.url + '?p=3' }] };
    assert.throws(() => mergeLibrary(destination, ambiguous), /备份/);
  }
});

test('local edits survive replay, search refresh, import and queue replacement', () => {
  const original = { songId: 12, bvid: 'BV1xx411c7mD', title: '歌名', artist: '歌手', videoTitle: '视频原名', uploader: 'UP 主' };
  const cloud = { id: 2, name: '云端', tracks: [original] };
  const raw = normalizeTrack(original);
  assert.equal(raw.id, 'catalog-song-12');
  let state = updateTrackMetadata(createInitialState(), raw, { title: '修正歌名', artist: '修正歌手' });
  state = importPlaylist(state, cloud);
  state = setSearchResults(state, [raw]);
  state = addToQueue(state, raw);
  state = markRecentlyPlayed(state, raw);
  state = replaceQueue(state, [{ ...original, videoTitle: '', uploader: '' }]);
  state = hydrateState(state);
  for (const track of [state.queue[0], state.searchResults[0], getPlaylistTracks(state)[0], getRecentTracks(state)[0]]) {
    assert.equal(track.title, '修正歌名');
    assert.equal(track.artist, '修正歌手');
    assert.equal(track.videoTitle, '视频原名');
    assert.equal(track.uploader, 'UP 主');
  }
  assert.throws(() => updateTrackMetadata(state, raw.id, { title: ' ' }), /歌名/);
});

test('keeps local song details when the catalog switches source, without attaching stale video details', () => {
  const track = { songId: 12, bvid: 'BV1xx411c7mD', title: '歌名', artist: '歌手', videoTitle: '旧视频', uploader: 'UP 主' };
  const edited = updateTrackMetadata(createInitialState(), track, { title: '修正歌名', artist: '' });
  const newer = importPlaylist(edited, { id: 2, name: '云端', tracks: [{ songId: 12, bvid: 'BV2xx411c7mD', title: '新名称' }] });
  const [saved] = getPlaylistTracks(newer);
  assert.equal(saved.bvid, 'BV2xx411c7mD');
  assert.equal(saved.title, '修正歌名');
  assert.equal(saved.artist, '');
  assert.equal(saved.videoTitle, '');
  assert.equal(saved.uploader, '');
});

test('queueing a track next moves it without duplicating it or interrupting playback', () => {
  const tracks = [1, 2, 3, 4].map((n) => normalizeTrack({ id: 'av' + n, title: '歌曲' + n }));
  const selected = replaceQueue(createInitialState(), tracks.slice(0, 3), 'av2');
  const playing = { ...selected, isPlaying: true, playbackId: 'active', playbackPosition: 31 };
  const moved = queueTrackNext(playing, tracks[0]);
  assert.deepEqual(moved.queue.map((item) => item.id), ['av2', 'av1', 'av3']);
  const added = queueTrackNext(moved, tracks[3]);
  assert.deepEqual(added.queue.map((item) => item.id), ['av2', 'av4', 'av1', 'av3']);
  assert.equal(added.selectedTrackId, 'av2');
  assert.equal(added.isPlaying, true);
  assert.equal(added.playbackId, 'active');
  assert.equal(added.playbackPosition, 31);
  assert.equal(added.tracksById.av4.title, '歌曲4');
  assert.equal(queueTrackNext(added, tracks[1]), added);
  assert.deepEqual(playing.queue.map((item) => item.id), ['av1', 'av2', 'av3']);
});

test('queueing next in an empty queue selects the edited song without starting playback', () => {
  const edited = updateTrackMetadata(createInitialState(), rawTrack, { title: '修正歌名', artist: '歌手' });
  const state = queueTrackNext(edited, rawTrack);
  assert.equal(state.selectedTrackId, rawTrack.bvid);
  assert.equal(state.queue[0].title, '修正歌名');
  assert.equal(state.isPlaying, false);
});

test('source links only open the Bilibili video matching the track', () => {
  assert.equal(normalizeTrack({ ...rawTrack, url: 'https://other.example/?p=2' }).url, 'https://www.bilibili.com/video/BV1xx411c7mD');
  assert.equal(normalizeTrack({ ...rawTrack, url: 'javascript:alert(1)' }).url, 'https://www.bilibili.com/video/BV1xx411c7mD');
});
test('keeps playable raw ids before falling back to aid', () => {
  const track = normalizeTrack({
    id: 'BV9zz411c7mD',
    aid: 170001,
    title: 'Playable Id',
    author: 'Singer'
  });

  assert.equal(track.id, 'BV9zz411c7mD');
  assert.equal(track.url, 'https://www.bilibili.com/video/BV9zz411c7mD');
});

test('filters non-playable internal ids from search results', () => {
  const state = setSearchResults(createInitialState(), [
    { id: 12345, title: 'Internal Id Only', author: 'Singer' }
  ]);

  assert.deepEqual(state.searchResults, []);
});
test('filters malformed Bilibili id fields from search results', () => {
  const state = setSearchResults(createInitialState(), [
    { bvid: 'not-a-bvid', title: 'Bad BVID', author: 'Singer' },
    { aid: 'not-aid', title: 'Bad AID', author: 'Singer' }
  ]);

  assert.deepEqual(state.searchResults, []);
});
test('adds tracks to queue without duplicating ids', () => {
  const first = addToQueue(createInitialState(), normalizeTrack(rawTrack));
  const second = addToQueue(first, normalizeTrack(rawTrack));

  assert.equal(second.queue.length, 1);
  assert.equal(second.selectedTrackId, 'BV1xx411c7mD');
});

test('toggles favorite tracks by id', () => {
  const state = addToQueue(createInitialState(), normalizeTrack(rawTrack));
  const liked = toggleFavorite(state, 'BV1xx411c7mD');
  const unliked = toggleFavorite(liked, 'BV1xx411c7mD');

  assert.deepEqual(liked.favoriteIds, ['BV1xx411c7mD']);
  assert.deepEqual(unliked.favoriteIds, []);
});

test('selecting a track does not start playback by itself', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = addToQueue(addToQueue(createInitialState(), first), second);
  const selected = selectTrack(queued, second.id);

  assert.equal(selected.selectedTrackId, second.id);
  assert.equal(selected.isPlaying, false);
});

test('moves selection forward and backward through the queue', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = addToQueue(addToQueue(createInitialState(), first), second);

  assert.equal(nextTrack(queued).selectedTrackId, second.id);
  assert.equal(nextTrack(queued).isPlaying, false);
  assert.equal(nextTrack(setPlaying(queued, true)).isPlaying, true);
  assert.equal(previousTrack(selectTrack(queued, second.id)).selectedTrackId, first.id);
});

test('keeps recent tracks newest-first and unique', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const state = markRecentlyPlayed(markRecentlyPlayed(markRecentlyPlayed(createInitialState(), first), second), first);

  assert.deepEqual(state.recentTrackIds, [first.id, second.id]);
});

test('stores normalized search results', () => {
  const state = setSearchResults(createInitialState(), [rawTrack]);

  assert.equal(state.searchResults.length, 1);
  assert.equal(state.searchResults[0].title, 'Song Title');
});

test('sets explicit playback state without changing the selected track', () => {
  const queued = addToQueue(createInitialState(), normalizeTrack(rawTrack));

  assert.equal(setPlaying(queued, true).isPlaying, true);
  assert.equal(setPlaying({ ...queued, isPlaying: true }, false).selectedTrackId, 'BV1xx411c7mD');
});
test('removes non-selected tracks without changing playback', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = addToQueue(addToQueue(createInitialState(), first), second);
  const playing = setPlaying(selectTrack(queued, first.id), true);
  const updated = removeFromQueue(playing, second.id);

  assert.deepEqual(updated.queue.map((track) => track.id), [first.id]);
  assert.equal(updated.selectedTrackId, first.id);
  assert.equal(updated.isPlaying, true);
});

test('selects the next track when removing the selected track', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const third = normalizeTrack({ ...rawTrack, bvid: 'BV3zz411c7mD', title: 'Third' });
  const queued = addToQueue(addToQueue(addToQueue(createInitialState(), first), second), third);
  const updated = removeFromQueue(setPlaying(selectTrack(queued, second.id), true), second.id);

  assert.deepEqual(updated.queue.map((track) => track.id), [first.id, third.id]);
  assert.equal(updated.selectedTrackId, third.id);
  assert.equal(updated.isPlaying, true);
});

test('stops playback when removing the only selected track', () => {
  const queued = setPlaying(addToQueue(createInitialState(), normalizeTrack(rawTrack)), true);
  const updated = removeFromQueue(queued, rawTrack.bvid);

  assert.deepEqual(updated.queue, []);
  assert.equal(updated.selectedTrackId, null);
  assert.equal(updated.isPlaying, false);
});
test('clamps volume between silence and full volume', () => {
  assert.equal(createInitialState().volume, 0.8);
  assert.equal(setVolume(createInitialState(), -0.4).volume, 0);
  assert.equal(setVolume(createInitialState(), 1.8).volume, 1);
  assert.equal(setVolume(createInitialState(), 0.35).volume, 0.35);
});
test('normalizes the four playback modes into compatible repeat flags', () => {
  const initial = createInitialState();

  assert.equal(initial.playMode, 'sequence');
  assert.deepEqual(
    ['sequence', 'queue', 'one', 'shuffle'].map((mode) => {
      const next = setPlayMode(initial, mode);
      return [next.playMode, next.repeatQueue, next.repeatOne];
    }),
    [
      ['sequence', false, false],
      ['queue', true, false],
      ['one', false, true],
      ['shuffle', true, false]
    ]
  );
});

test('hydrates legacy repeat settings into playback modes', () => {
  assert.equal(hydrateState({ repeatQueue: true }).playMode, 'queue');
  assert.equal(hydrateState({ repeatOne: true }).playMode, 'one');
  assert.equal(hydrateState({ playMode: 'shuffle' }).playMode, 'shuffle');
});

test('creates, renames, selects, and removes local playlists', () => {
  const created = createPlaylist(createInitialState(), '学习音乐', 'playlist-study');
  const renamed = renamePlaylist(created, 'playlist-study', '专注学习');
  const second = createPlaylist(renamed, '通勤', 'playlist-commute');

  assert.equal(created.selectedPlaylistId, 'playlist-study');
  assert.equal(renamed.playlists[0].name, '专注学习');
  assert.equal(selectPlaylist(second, 'playlist-study').selectedPlaylistId, 'playlist-study');
  assert.equal(removePlaylist(second, 'playlist-commute').selectedPlaylistId, 'playlist-study');
});

test('adds and removes remembered tracks from a playlist without duplicates', () => {
  const created = createPlaylist(createInitialState(), '收藏集', 'playlist-favorites');
  const added = addTrackToPlaylist(created, 'playlist-favorites', rawTrack);
  const duplicated = addTrackToPlaylist(added, 'playlist-favorites', rawTrack);

  assert.deepEqual(duplicated.playlists[0].trackIds, ['BV1xx411c7mD']);
  assert.equal(getPlaylistTracks(duplicated)[0].title, 'Song Title');
  assert.deepEqual(removeTrackFromPlaylist(duplicated, 'playlist-favorites', 'BV1xx411c7mD').playlists[0].trackIds, []);
});

test('hydrates playlists with only valid remembered tracks', () => {
  const hydrated = hydrateState({
    playlists: [{ id: 'mix', name: '  混合歌单  ', trackIds: ['BV1xx411c7mD', 'missing', 'BV1xx411c7mD'] }],
    tracksById: { BV1xx411c7mD: rawTrack },
    selectedPlaylistId: 'mix'
  });

  assert.deepEqual(hydrated.playlists, [{ id: 'mix', name: '混合歌单', trackIds: ['BV1xx411c7mD'] }]);
  assert.equal(hydrated.selectedPlaylistId, 'mix');
});
test('clears favorites without removing queue or recent tracks', () => {
  const first = normalizeTrack(rawTrack);
  const queued = addToQueue(createInitialState(), first);
  const saved = markRecentlyPlayed(toggleFavorite(queued, first.id), first);
  const updated = clearFavoriteTracks(saved);

  assert.deepEqual(updated.favoriteIds, []);
  assert.equal(updated.queue[0].id, first.id);
  assert.deepEqual(updated.recentTrackIds, [first.id]);
  assert.equal(updated.tracksById[first.id].id, first.id);
});test('clears recent tracks without removing saved track details', () => {
  const first = normalizeTrack(rawTrack);
  const withRecent = markRecentlyPlayed(addToQueue(createInitialState(), first), first);
  const updated = clearRecentTracks(withRecent);

  assert.deepEqual(updated.recentTrackIds, []);
  assert.equal(updated.queue[0].id, first.id);
  assert.equal(updated.tracksById[first.id].id, first.id);
});test('clears the queue and stops playback while keeping history ids', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = addToQueue(addToQueue(createInitialState(), first), second);
  const withHistory = {
    ...setPlaying(selectTrack(queued, first.id), true),
    favoriteIds: [second.id],
    recentTrackIds: [first.id, second.id]
  };
  const updated = clearQueue(withHistory);

  assert.deepEqual(updated.queue, []);
  assert.equal(updated.selectedTrackId, null);
  assert.equal(updated.isPlaying, false);
  assert.deepEqual(updated.favoriteIds, [second.id]);
  assert.deepEqual(updated.recentTrackIds, [first.id, second.id]);
});
test('moves queue items while keeping the selected track id', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const third = normalizeTrack({ ...rawTrack, bvid: 'BV3zz411c7mD', title: 'Third' });
  const queued = selectTrack(addToQueue(addToQueue(addToQueue(createInitialState(), first), second), third), second.id);

  const movedUp = moveQueueItem(queued, second.id, -1);
  assert.deepEqual(movedUp.queue.map((track) => track.id), [second.id, first.id, third.id]);
  assert.equal(movedUp.selectedTrackId, second.id);

  const movedDown = moveQueueItem(queued, second.id, 1);
  assert.deepEqual(movedDown.queue.map((track) => track.id), [first.id, third.id, second.id]);
  assert.equal(movedDown.selectedTrackId, second.id);
});

test('shuffles queue order while keeping the selected track id', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const third = normalizeTrack({ ...rawTrack, bvid: 'BV3zz411c7mD', title: 'Third' });
  const queued = selectTrack(addToQueue(addToQueue(addToQueue(createInitialState(), first), second), third), second.id);
  const shuffled = shuffleQueue(queued, () => 0);

  assert.deepEqual(shuffled.queue.map((track) => track.id), [second.id, third.id, first.id]);
  assert.equal(shuffled.selectedTrackId, second.id);
  assert.deepEqual(queued.queue.map((track) => track.id), [first.id, second.id, third.id]);
});
test('does not move queue items beyond queue boundaries', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = addToQueue(addToQueue(createInitialState(), first), second);

  assert.deepEqual(moveQueueItem(queued, first.id, -1).queue.map((track) => track.id), [first.id, second.id]);
  assert.deepEqual(moveQueueItem(queued, second.id, 1).queue.map((track) => track.id), [first.id, second.id]);
});
test('advances to the next queued track when the selected track finishes', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = setPlaying(selectTrack(addToQueue(addToQueue(createInitialState(), first), second), first.id), true);
  const updated = finishSelectedTrack(queued);

  assert.equal(updated.selectedTrackId, second.id);
  assert.equal(updated.isPlaying, true);
});

test('repeats the selected track when repeat one is enabled', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = setRepeatOne(setPlaying(selectTrack(addToQueue(addToQueue(createInitialState(), first), second), second.id), true), true);
  const updated = finishSelectedTrack(queued);

  assert.equal(updated.selectedTrackId, second.id);
  assert.equal(updated.isPlaying, true);
});

test('repeats the queue from the first track when the final queued track finishes', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = setRepeatQueue(setPlaying(selectTrack(addToQueue(addToQueue(createInitialState(), first), second), second.id), true), true);
  const updated = finishSelectedTrack(queued);

  assert.equal(updated.selectedTrackId, first.id);
  assert.equal(updated.isPlaying, true);
});
test('keeps the final queued track selected for replay', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = setPlaying(selectTrack(addToQueue(addToQueue(createInitialState(), first), second), second.id), true);
  const updated = finishSelectedTrack(queued);

  assert.equal(updated.selectedTrackId, second.id);
  assert.equal(updated.isPlaying, false);
});
test('ignores stale finished-track events from an old playback tab', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = setPlaying(selectTrack(addToQueue(addToQueue(createInitialState(), first), second), first.id), true);
  const updated = finishSelectedTrack(queued, second.id);

  assert.equal(updated.selectedTrackId, first.id);
  assert.equal(updated.isPlaying, true);
});
test('keeps playback paused when removing a selected paused track', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = setPlaying(selectTrack(addToQueue(addToQueue(createInitialState(), first), second), first.id), false);
  const updated = removeFromQueue(queued, first.id);

  assert.equal(updated.selectedTrackId, second.id);
  assert.equal(updated.isPlaying, false);
});
test('keeps favorite and recent ids when removing a track from the queue', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = addToQueue(addToQueue(createInitialState(), first), second);
  const withSavedLists = {
    ...queued,
    favoriteIds: [second.id],
    recentTrackIds: [first.id, second.id]
  };
  const updated = removeFromQueue(withSavedLists, second.id);

  assert.deepEqual(updated.queue.map((track) => track.id), [first.id]);
  assert.deepEqual(updated.favoriteIds, [second.id]);
  assert.deepEqual(updated.recentTrackIds, [first.id, second.id]);
});
test('returns saved favorite and recent tracks after they leave the queue', () => {
  const first = normalizeTrack(rawTrack);
  const queued = addToQueue(createInitialState(), first);
  const saved = {
    ...markRecentlyPlayed(queued, first),
    favoriteIds: [first.id]
  };
  const removed = removeFromQueue(saved, first.id);

  assert.deepEqual(removed.queue, []);
  assert.equal(getFavoriteTracks(removed)[0].id, first.id);
  assert.equal(getRecentTracks(removed)[0].id, first.id);
});
test('hydrates persisted state by normalizing track collections', () => {
  const hydrated = hydrateState({
    queue: [
      null,
      { bvid: 'BV1xx411c7mD', title: '<em>Song</em>', author: 'Singer' },
      { id: 12345, title: 'Internal Only' }
    ],
    searchResults: [
      { aid: 170001, title: 'Old Song', author: 'Singer' }
    ],
    tracksById: {
      stale: null,
      BV2yy411c7mD: { bvid: 'BV2yy411c7mD', title: 'Saved Song', author: 'Singer' }
    },
    favoriteIds: ['BV2yy411c7mD', null, 17],
    recentTrackIds: [null, 'BV1xx411c7mD'],
    selectedTrackId: 'missing-track',
    isPlaying: true
  });

  assert.deepEqual(hydrated.queue.map((track) => track.id), ['BV1xx411c7mD']);
  assert.equal(hydrated.queue[0].title, 'Song');
  assert.deepEqual(hydrated.searchResults.map((track) => track.id), ['av170001']);
  assert.equal(hydrated.tracksById.BV2yy411c7mD.title, 'Saved Song');
  assert.deepEqual(hydrated.favoriteIds, ['BV2yy411c7mD']);
  assert.deepEqual(hydrated.recentTrackIds, ['BV1xx411c7mD']);
  assert.equal(hydrated.selectedTrackId, 'BV1xx411c7mD');
  assert.equal(hydrated.isPlaying, false);
});

test('short Bilibili clocks survive backup and older backups with a single-digit second can be restored', () => {
  const song = { id: 'av123', title: '短歌', duration: '3:5' };
  const backup = exportLibrary(toggleFavorite(addToQueue(createInitialState(), song), song.id));
  assert.equal(backup.tracks[0].duration, '03:05');
  for (const value of ['03:05', '3:5', '1:2:3']) {
    backup.tracks[0].duration = value;
    const restored = mergeLibrary(createInitialState(), backup);
    assert.equal(restored.tracksById.av123.duration, value === '1:2:3' ? '01:02:03' : '03:05');
  }
  backup.tracks[0].duration = '3:75';
  assert.throws(() => mergeLibrary(createInitialState(), backup), /备份/);
  assert.equal(normalizeTrack({ ...song, duration: '无时长' }).duration, '');
});

test('open-ended clips count only the remaining interval and remain stable after normalization', () => {
  const clip = normalizeTrack({ id: 'av123', title: '片段', duration: 163, startTime: 75 });
  assert.equal(clip.duration, '01:28');
  assert.equal(normalizeTrack(clip).duration, '01:28');
  assert.equal(hydrateState(addToQueue(createInitialState(), clip)).queue[0].duration, '01:28');
});
