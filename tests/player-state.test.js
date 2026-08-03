import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addToQueue,
  addTrackToPlaylist,
  clearFavoriteTracks,
  clearQueue,
  clearRecentTracks,
  createInitialState,
  createPlaylist,
  finishSelectedTrack,
  getFavoriteTracks,
  getRecentTracks,
  getPlaylistTracks,
  hydrateState,
  markRecentlyPlayed,
  moveQueueItem,
  nextTrack,
  normalizeTrack,
  previousTrack,
  removeFromQueue,
  removePlaylist,
  removeTrackFromPlaylist,
  renamePlaylist,
  selectTrack,
  selectPlaylist,
  setPlaying,
  setPlayMode,
  setRepeatOne,
  setRepeatQueue,
  setSearchResults,
  shuffleQueue,
  setVolume,
  toggleFavorite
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
    artist: 'Singer',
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
  assert.equal(track.artist, 'Singer "A"');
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
test('stops playback when the final queued track finishes', () => {
  const first = normalizeTrack(rawTrack);
  const second = normalizeTrack({ ...rawTrack, bvid: 'BV2yy411c7mD', title: 'Second' });
  const queued = setPlaying(selectTrack(addToQueue(addToQueue(createInitialState(), first), second), second.id), true);
  const updated = finishSelectedTrack(queued);

  assert.equal(updated.selectedTrackId, null);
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
  assert.equal(hydrated.selectedTrackId, null);
  assert.equal(hydrated.isPlaying, false);
});
