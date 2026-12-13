import test from 'node:test';
import assert from 'node:assert/strict';
import { addToQueue, createInitialState, createPlaylistWithTrack, toggleFavorite } from '../src/core/player-state.js';

const oldTrack = { id: 'BV1Old', title: '原队列' };
const cloudPlaylist = {
  id: 6,
  name: '录音室',
  tracks: [
    { songId: 10, bvid: 'BV1Cloud', title: '第一首', artist: '歌手' },
    { songId: 11, bvid: 'BV1Cloud', title: '第二首', artist: '歌手', startTime: 20, endTime: 50 }
  ]
};

test('cloud playback replaces the queue and ignores end events from earlier playbacks', async (t) => {
  const player = await openPlayer(t, addToQueue(createInitialState(), oldTrack));
  const [started, saved] = await Promise.all([
    player.request({ type: 'PLAY_COLLECTION', cloudPlaylist }),
    player.request({ type: 'UPDATE_LIBRARY', action: 'toggleFavorite', args: [oldTrack.id] })
  ]);
  assert.equal(started.ok, true);
  assert.equal(saved.ok, true);
  assert.deepEqual(player.state().queue.map((track) => track.title), ['第一首', '第二首']);
  assert.deepEqual(player.state().favoriteIds, [oldTrack.id]);
  assert.equal(player.state().selectedPlaylistId, null);
  assert.deepEqual(player.state().playlists, []);

  const first = started.status;
  player.finish();
  const polled = await player.request({ type: 'GET_PLAYBACK_STATUS' });
  assert.equal(polled.status.trackId, 'catalog-song-11');
  await player.request({ type: 'OFFSCREEN_TRACK_ENDED', trackId: first.trackId, playbackId: first.playbackId });
  assert.equal(player.state().playbackId, polled.status.playbackId);

  player.finish();
  await player.request({
    type: 'OFFSCREEN_TRACK_ENDED', trackId: polled.status.trackId, playbackId: polled.status.playbackId
  });
  assert.equal(player.state().isPlaying, false);
  assert.equal(player.state().selectedTrackId, 'catalog-song-11');

  const replayed = await player.request({ type: 'PLAYER_COMMAND', command: 'toggle-playback' });
  assert.equal(replayed.status.trackId, 'catalog-song-11');
  assert.notEqual(replayed.status.playbackId, polled.status.playbackId);
  await player.request({
    type: 'OFFSCREEN_TRACK_ENDED', trackId: replayed.status.trackId, playbackId: polled.status.playbackId
  });
  assert.equal(player.state().isPlaying, true);
});

test('a paused track resumes from its saved position after the audio document closes', async (t) => {
  const player = await openPlayer(t, toggleFavorite(addToQueue(createInitialState(), oldTrack), oldTrack.id));
  const idle = await player.request({ type: 'GET_PLAYBACK_STATUS' });
  assert.equal(idle.status, null);
  assert.equal(player.documentExists(), false);

  const played = await player.request({ type: 'PLAYER_COMMAND', command: 'toggle-playback' });
  await player.request({ type: 'SEEK_PLAYBACK', currentTime: 37, playbackId: played.status.playbackId });
  await player.request({ type: 'MEDIA_SESSION_COMMAND', command: 'pause' });
  assert.equal(player.state().playbackPosition, 37);
  player.closeDocument();

  const resumed = await player.request({ type: 'PLAYER_COMMAND', command: 'toggle-playback' });
  assert.equal(resumed.status.currentTime, 37);
  assert.notEqual(resumed.status.playbackId, played.status.playbackId);
  const cleared = await player.request({ type: 'CLEAR_QUEUE' });
  assert.equal(cleared.ok, true);
  assert.deepEqual(player.state().queue, []);
  assert.deepEqual(player.state().favoriteIds, [oldTrack.id]);
});

test('favoriting a library song stores it without queueing and preserves edits after toggling', async (t) => {
  const player = await openPlayer(t, createInitialState());
  const track = cloudPlaylist.tracks[0];
  const favorite = { type: 'UPDATE_LIBRARY', action: 'favoriteTrack', args: [track] };
  const added = await player.request(favorite);
  assert.equal(added.ok, true);
  assert.equal(added.addedCount, 0);
  assert.deepEqual(player.state().favoriteIds, ['catalog-song-10']);
  assert.deepEqual(player.state().queue, []);
  assert.equal(player.documentExists(), false);
  assert.equal(player.state().tracksById['catalog-song-10'].bvid, track.bvid);

  const fields = { title: '本地歌名', artist: '本地歌手' };
  const edited = await player.request({ type: 'UPDATE_LIBRARY', action: 'updateTrackMetadata', args: [track, fields] });
  assert.equal(edited.ok, true);
  await player.request(favorite);
  assert.deepEqual(player.state().favoriteIds, []);
  await player.request(favorite);
  const played = await player.request({ type: 'PLAY_COLLECTION', favorites: true });
  assert.equal(played.ok, true);
  assert.equal(played.status.trackId, 'catalog-song-10');
  assert.equal(player.state().queue[0].title, fields.title);
  assert.equal(player.state().queue[0].artist, fields.artist);
  assert.equal(player.state().queue[0].videoTitle, '视频标题');
});

test('direct collection playback respects the requested starting song and leaves personal playlists untouched', async (t) => {
  const initial = createPlaylistWithTrack(createInitialState(), '我的录音室', 'catalog-playlist-6', oldTrack);
  const player = await openPlayer(t, initial);
  const played = await player.request({
    type: 'PLAY_COLLECTION', tracks: [...cloudPlaylist.tracks, oldTrack, cloudPlaylist.tracks[0]],
    startTrackId: 'catalog-song-11'
  });
  assert.equal(played.ok, true);
  assert.equal(played.status.trackId, 'catalog-song-11');
  assert.deepEqual(player.state().queue.map((track) => track.id), ['catalog-song-10', 'catalog-song-11', oldTrack.id]);
  assert.equal(player.state().queue[1].duration, '00:30');
  assert.deepEqual(player.state().playlists, initial.playlists);
  assert.equal(player.state().selectedPlaylistId, initial.selectedPlaylistId);

  const failed = await player.request({ type: 'PLAY_COLLECTION', tracks: [{ title: '缺少源地址' }] });
  assert.equal(failed.ok, false);
  assert.equal(player.state().playbackId, played.status.playbackId);
  assert.deepEqual(player.state().playlists, initial.playlists);
});

test('editing the playing song updates the media session and persists through a fresh video lookup', async (t) => {
  const player = await openPlayer(t, createInitialState());
  const query = 'BV1xx411c7mD';
  const lookup = await player.request({ type: 'SEARCH_BILIBILI', query });
  const [track] = lookup.tracks;
  const played = await player.request({ type: 'PLAY_TRACK', track });
  const fields = { title: '真实歌名', artist: '歌手' };
  const edited = await player.request({ type: 'UPDATE_LIBRARY', action: 'updateTrackMetadata', args: [track, fields] });
  assert.equal(edited.ok, true);
  const notification = player.messages.at(-1);
  assert.equal(notification.action, 'updateMetadata');
  assert.equal(notification.playbackId, played.status.playbackId);
  assert.equal(notification.track.title, fields.title);
  assert.equal(notification.track.artist, fields.artist);
  assert.equal(player.state().isPlaying, true);
  assert.equal(player.state().playbackId, played.status.playbackId);
  const refreshed = await player.request({ type: 'SEARCH_BILIBILI', query });
  for (const saved of [refreshed.tracks[0], player.state().queue[0], player.state().tracksById[query]]) {
    assert.equal(saved.title, fields.title);
    assert.equal(saved.artist, fields.artist);
    assert.equal(saved.videoTitle, '视频标题');
  }
});

test('invalid favorite and metadata requests return user-facing errors without changing storage', async (t) => {
  const initial = addToQueue(createInitialState(), oldTrack);
  const player = await openPlayer(t, initial);
  const invalid = await player.request({ type: 'UPDATE_LIBRARY', action: 'favoriteTrack', args: [{}] });
  assert.equal(invalid.ok, false);
  assert.match(invalid.error, /无效歌曲/);
  const empty = await player.request({ type: 'UPDATE_LIBRARY', action: 'updateTrackMetadata', args: [oldTrack, { title: ' ' }] });
  assert.equal(empty.ok, false);
  assert.match(empty.error, /歌名/);
  assert.deepEqual(player.state(), initial);
});

test('batch queueing and playing next keep the existing playback and report only new additions', async (t) => {
  const player = await openPlayer(t, createInitialState());
  const played = await player.request({ type: 'PLAY_TRACK', track: oldTrack });
  const added = await player.request({
    type: 'UPDATE_LIBRARY', action: 'addTracks', args: [[oldTrack, ...cloudPlaylist.tracks]]
  });
  assert.equal(added.addedCount, 2);
  const moved = await player.request({ type: 'UPDATE_LIBRARY', action: 'queueTrackNext', args: [cloudPlaylist.tracks[1]] });
  assert.equal(moved.addedCount, 0);
  assert.equal(player.state().playbackId, played.status.playbackId);
  assert.equal(player.state().selectedTrackId, oldTrack.id);
  const next = await player.request({ type: 'PLAYER_COMMAND', command: 'next-track' });
  assert.equal(next.status.trackId, 'catalog-song-11');
});

const songs = ['BV1First', 'BV1Second', 'BV1Third', 'BV1Fourth', 'BV1Fifth'].map((id) => ({ id, title: id }));

test('Play All publishes favorites and stops the previous audio before lookup, then skips a missing first song', async (t) => {
  const previous = { songId: 16, bvid: 'BV1bogY6zEZo', title: '流年', artist: '王菲' };
  const favorites = [
    { songId: 46, bvid: 'BV1ry411z7m5', title: '勇气', artist: '梁静茹' },
    { songId: 43, bvid: 'BV1Sy4y1R75J', title: '江南', artist: '林俊杰' },
    { songId: 60, bvid: 'BV15G4y1g7o5', title: '红日', artist: '李克勤' }
  ];
  let atLookup;
  const player = await openPlayer(t, createInitialState(), {
    lookup(id) {
      if (id !== favorites[0].bvid) return;
      atLookup = {
        queue: player.state().queue.map((track) => track.title),
        selected: player.state().selectedTrackId,
        stopped: player.messages.some((message) => message.action === 'stop')
      };
      return Response.json({ code: -404, message: '视频不存在' });
    }
  });
  const old = await player.request({ type: 'PLAY_COLLECTION', tracks: [previous] });
  for (const track of favorites) await player.request({ type: 'UPDATE_LIBRARY', action: 'favoriteTrack', args: [track] });
  const result = await player.request({ type: 'PLAY_COLLECTION', favorites: true });
  assert.deepEqual(atLookup, { queue: ['勇气', '江南', '红日'], selected: 'catalog-song-46', stopped: true });
  assert.equal(result.ok, true);
  assert.equal(result.status.trackId, 'catalog-song-43');
  assert.deepEqual(player.lookups, [previous.bvid, favorites[0].bvid, favorites[1].bvid]);
  await player.request({ type: 'OFFSCREEN_TRACK_ENDED', ...old.status });
  await player.request({ type: 'OFFSCREEN_PLAYBACK_ERROR', ...old.status });
  await player.request({ type: 'OFFSCREEN_PLAYBACK_PROGRESS', ...old.status, currentTime: 120 });
  assert.deepEqual(player.state().queue.map((track) => track.id), player.state().favoriteIds);
  assert.deepEqual(player.state().queue.map((track) => track.title), ['勇气', '江南', '红日']);
  assert.equal(player.state().playbackId, result.status.playbackId);
  assert.equal(player.state().playbackPosition, 0);
  assert.equal(player.state().isPlaying, true);
});

test('a favorite pick uses the latest saved list and never substitutes its first song for a removed pick', async (t) => {
  const player = await openPlayer(t, createInitialState());
  const favorite = (track) => player.request({ type: 'UPDATE_LIBRARY', action: 'favoriteTrack', args: [track] });
  const pick = (track) => player.request({ type: 'PLAY_COLLECTION', favorites: true, startTrackId: track.id });
  await favorite(songs[0]);
  const [, chosen] = await Promise.all([favorite(songs[1]), pick(songs[1])]);
  assert.equal(chosen.status.trackId, songs[1].id);
  assert.deepEqual(player.state().queue.map(track => track.id), player.state().favoriteIds);
  await favorite(songs[1]);
  const stale = await pick(songs[1]);
  assert.equal(stale.ok, false);
  assert.equal(player.state().playbackId, chosen.status.playbackId);
  assert.deepEqual(player.lookups, [songs[1].id]);
});

test('Play All keeps the new queue paused on failure and bounds retries, including repeat-one', async (t) => {
  for (const playMode of ['sequence', 'one']) {
    await t.test(playMode, async (t) => {
      const player = await openPlayer(t, { ...createInitialState(), playMode }, {
        lookup(id) { if (id !== oldTrack.id) throw new Error('offline'); }
      });
      await player.request({ type: 'PLAY_COLLECTION', tracks: [oldTrack] });
      await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
      assert.deepEqual(player.state().queue.map((track) => track.id), songs.map((track) => track.id));
      assert.deepEqual(player.lookups.slice(1), songs.slice(0, playMode === 'one' ? 1 : 3).map((track) => track.id));
      assert.equal(player.state().isPlaying, false);
      assert.equal(player.state().playbackId, null);
      assert.ok(player.state().error);
      assert.equal(player.messages.filter((message) => message.action === 'play').length, 1);
    });
  }
});

test('manual picks stop the old song, never skip and can retry the selected track in the intended queue', async (t) => {
  for (const type of ['PLAY_COLLECTION', 'PLAY_TRACK']) {
    await t.test(type, async (t) => {
      const selected = songs[1];
      let fail = true, atLookup;
      const player = await openPlayer(t, createInitialState(), {
        lookup(id) {
          if (fail && id === selected.id) {
            atLookup = { selected: player.state().selectedTrackId, stopped: player.messages.some((m) => m.action === 'stop') };
            throw new Error('offline');
          }
        }
      });
      await player.request({ type: 'PLAY_COLLECTION', tracks: type === 'PLAY_TRACK' ? songs : [oldTrack] });
      const result = await player.request(type === 'PLAY_TRACK'
        ? { type, track: selected }
        : { type, tracks: songs, startTrackId: selected.id });
      assert.deepEqual(atLookup, { selected: selected.id, stopped: true });
      assert.equal(result.ok, false);
      assert.deepEqual(player.lookups.slice(1), [selected.id]);
      assert.deepEqual(player.state().queue.map((track) => track.id), songs.map((track) => track.id));
      assert.equal(player.state().selectedTrackId, selected.id);
      assert.equal(player.state().isPlaying, false);
      assert.equal(player.state().playbackId, null);
      assert.ok(player.state().error);
      fail = false;
      const retry = await player.request({ type: 'PLAYER_COMMAND', command: 'toggle-playback' });
      assert.equal(retry.status.trackId, selected.id);
      assert.equal(player.state().error, '');
    });
  }
});

function slowLookup(track) {
  const loading = Promise.withResolvers();
  return {
    started: loading.promise,
    lookup(id, signal) {
      if (id !== track.id) return;
      loading.resolve(signal);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(Response.json({ code: 0, data: { cid: 1 } })), 500);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(signal.reason);
        }, { once: true });
      });
    }
  };
}

test('a new collection cancels a pending manual lookup and the stale song cannot start', { timeout: 2000 }, async (t) => {
  const loading = slowLookup(oldTrack);
  const player = await openPlayer(t, createInitialState(), loading);
  const first = player.request({ type: 'PLAY_COLLECTION', tracks: [oldTrack], startTrackId: oldTrack.id });
  const signal = await loading.started;
  const latest = await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  await first;
  assert.equal(signal.aborted, true);
  assert.equal(latest.status.trackId, songs[0].id);
  assert.deepEqual(player.messages.filter((m) => m.action === 'play').map((m) => m.track.id), [songs[0].id]);
  assert.deepEqual(player.state().queue.map((track) => track.id), songs.map((track) => track.id));
});

test('pausing while the successor loads cannot undo removal of the playing song', { timeout: 2000 }, async (t) => {
  const loading = slowLookup(songs[1]);
  const player = await openPlayer(t, createInitialState(), loading);
  const old = await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  const removing = player.request({ type: 'REMOVE_QUEUE_TRACK', trackId: songs[0].id });
  const signal = await loading.started;
  const paused = await player.request({ type: 'PLAYER_COMMAND', command: 'pause' });
  assert.equal((await removing).ok, true);
  assert.equal(paused.ok, true);
  assert.equal(signal.aborted, true);
  await player.request({ type: 'OFFSCREEN_TRACK_ENDED', ...old.status });
  assert.deepEqual(player.state().queue.map((track) => track.id), songs.slice(1).map((track) => track.id));
  assert.equal(player.state().selectedTrackId, songs[1].id);
  assert.equal(player.state().isPlaying, false);
  assert.equal(player.state().playbackId, null);
});

test('Play All supersedes a previous next command still waiting for its storage read', async (t) => {
  const player = await openPlayer(t, createInitialState());
  await player.request({ type: 'PLAY_COLLECTION', tracks: songs.slice(0, 2) });
  await player.request({ type: 'UPDATE_LIBRARY', action: 'favoriteTrack', args: [songs[2]] });
  const next = player.request({ type: 'PLAYER_COMMAND', command: 'next-track' });
  const favorites = player.request({ type: 'PLAY_COLLECTION', favorites: true });
  await Promise.all([next, favorites]);
  assert.deepEqual(player.lookups, [songs[0].id, songs[2].id]);
  assert.deepEqual(player.state().queue.map((track) => track.id), [songs[2].id]);
  assert.equal(player.state().selectedTrackId, songs[2].id);
});

test('pause while the selection is waiting on storage keeps the requested queue silent', async (t) => {
  const player = await openPlayer(t, createInitialState());
  const old = await player.request({ type: 'PLAY_TRACK', track: oldTrack });
  const selected = songs[2];
  const selecting = player.request({ type: 'PLAY_COLLECTION', tracks: songs, startTrackId: selected.id });
  const pause = player.request({ type: 'PLAYER_COMMAND', command: 'pause' });
  assert.equal((await selecting).ok, true);
  assert.equal((await pause).ok, true);
  assert.deepEqual(player.lookups, [oldTrack.id]);
  assert.deepEqual(player.messages.filter(m => m.action === 'stop').map(m => m.playbackId), [old.status.playbackId]);
  assert.deepEqual(player.state().queue.map(track => track.id), songs.map(track => track.id));
  assert.equal(player.state().selectedTrackId, selected.id);
  assert.equal(player.state().playbackId, null);
  assert.equal(player.state().isPlaying, false);
  assert.deepEqual(player.state().recentTrackIds, [oldTrack.id]);
  const resumed = await player.request({ type: 'PLAYER_COMMAND', command: 'play' });
  assert.equal(resumed.status.trackId, selected.id);
});

test('a queued pause cancels a pending step or resume and cannot start an ended track’s successor', async (t) => {
  const player = await openPlayer(t, createInitialState());
  const first = await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  const pause = () => player.request({ type: 'MEDIA_SESSION_COMMAND', command: 'pause' });
  await Promise.all([player.request({ type: 'PLAYER_COMMAND', command: 'next-track' }), pause()]);
  await Promise.all([player.request({ type: 'PLAYER_COMMAND', command: 'play' }), pause()]);
  assert.equal(player.messages.some(m => m.action === 'resume'), false);
  assert.equal(player.state().playbackId, first.status.playbackId);
  assert.equal(player.state().isPlaying, false);
  await player.request({ type: 'PLAYER_COMMAND', command: 'play' });
  await Promise.all([end(player), player.request({ type: 'GET_PLAYBACK_STATUS' }), pause()]);
  assert.deepEqual(player.lookups, [songs[0].id]);
  assert.equal(player.state().isPlaying, false);
});

test('same-turn steps are applied in order and only resolve their final target', async (t) => {
  const player = await openPlayer(t, createInitialState());
  const step = (command) => player.request({ type: 'PLAYER_COMMAND', command });
  await Promise.all([
    player.request({ type: 'PLAY_COLLECTION', tracks: songs }),
    step('next-track'), step('next-track'), step('previous-track')
  ]);
  assert.deepEqual(player.lookups, [songs[1].id]);
  assert.equal(player.state().selectedTrackId, songs[1].id);
  await Promise.all([step('previous-track'), step('previous-track')]);
  assert.deepEqual(player.lookups, [songs[1].id, songs[4].id]);
  assert.equal(player.state().selectedTrackId, songs[4].id);
});

test('rapid next and previous step from the pending target, including a wraparound', { timeout: 3000 }, async (t) => {
  for (const [command, pending, expected] of [['next-track', 1, 2], ['previous-track', 4, 3]]) {
    await t.test(command, async (t) => {
      const loading = slowLookup(songs[pending]);
      const player = await openPlayer(t, createInitialState(), loading);
      await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
      const firstStep = player.request({ type: 'PLAYER_COMMAND', command });
      const signal = await loading.started;
      const result = await player.request({ type: 'MEDIA_SESSION_COMMAND', command });
      await firstStep;
      assert.equal(signal.aborted, true);
      assert.deepEqual(player.lookups, [songs[0].id, songs[pending].id, songs[expected].id]);
      assert.equal(result.status.trackId, songs[expected].id);
      assert.deepEqual(player.state().recentTrackIds, [songs[expected].id, songs[0].id]);
    });
  }
});

test('cancelling a step after it replaced the audio drops both retired playback IDs', { timeout: 2000 }, async (t) => {
  const waiting = Promise.withResolvers();
  const player = await openPlayer(t, createInitialState(), {
    play(track) {
      if (track.id !== songs[1].id) return;
      waiting.resolve();
      return new Promise(() => {});
    }
  });
  const first = await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  const step = player.request({ type: 'PLAYER_COMMAND', command: 'next-track' });
  await waiting.promise;
  const pending = player.messages.at(-1);
  const pause = await player.request({ type: 'PLAYER_COMMAND', command: 'pause' });
  await step;
  assert.equal(pause.status, null);
  assert.equal(player.messages.find(m => m.action === 'stop').playbackId, pending.playbackId);
  assert.equal(player.state().playbackId, null);
  assert.equal(player.state().isPlaying, false);
  await player.request({ type: 'OFFSCREEN_PLAYBACK_ERROR', ...first.status });
  await player.request({ type: 'OFFSCREEN_TRACK_ENDED', trackId: pending.track.id, playbackId: pending.playbackId });
  assert.equal(player.state().error, '');
  assert.equal(player.state().selectedTrackId, songs[0].id);
  assert.deepEqual(player.lookups, [songs[0].id, songs[1].id]);
});

test('same-turn selections resolve and play only the final choice, for both a track and a collection', async (t) => {
  const player = await openPlayer(t, createInitialState());
  const pick = (track) => player.request({ type: 'PLAY_TRACK', track });
  const list = (tracks) => player.request({ type: 'PLAY_COLLECTION', tracks });
  await Promise.all([list(songs), pick(songs[1]), list(songs.slice(2))]);
  assert.deepEqual(player.lookups, [songs[2].id]);
  assert.deepEqual(player.state().queue.map((track) => track.id), songs.slice(2).map((track) => track.id));
  await Promise.all([pick(songs[3]), list(songs), pick(songs[4])]);
  assert.deepEqual(player.lookups, [songs[2].id, songs[4].id]);
  assert.deepEqual(player.messages.filter((m) => m.action === 'play').map((m) => m.track.id), player.lookups);
  assert.equal(player.state().selectedTrackId, songs[4].id);
});

test('new selection interrupts an offscreen resume without restarting the old song', { timeout: 2000 }, async (t) => {
  const waiting = Promise.withResolvers();
  const release = Promise.withResolvers();
  let completed = false;
  const player = await openPlayer(t, createInitialState(), {
    async resume() {
      waiting.resolve();
      await release.promise;
      completed = true;
    }
  });
  const old = await player.request({ type: 'PLAY_COLLECTION', tracks: [oldTrack] });
  await player.request({ type: 'PLAYER_COMMAND', command: 'pause' });
  const resume = player.request({ type: 'PLAYER_COMMAND', command: 'play' });
  await waiting.promise;
  const timer = setTimeout(release.resolve, 500);
  try {
    const latest = await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
    assert.equal(completed, false, 'replacement must not wait for audio.play() to settle');
    assert.equal(latest.status.trackId, songs[0].id);
  } finally {
    clearTimeout(timer);
    release.resolve();
    await resume;
  }
  await player.request({ type: 'OFFSCREEN_PLAYBACK_ERROR', ...old.status });
  assert.deepEqual(player.lookups, [oldTrack.id, songs[0].id]);
  assert.equal(player.state().selectedTrackId, songs[0].id);
  assert.equal(player.state().isPlaying, true);
});

async function end(player) {
  const { playbackId, selectedTrackId: trackId } = player.state();
  player.finish();
  return player.request({ type: 'OFFSCREEN_TRACK_ENDED', playbackId, trackId });
}

test('automatic transition skips a missing source and a failed stream, without writing intermediate attempts', async (t) => {
  const player = await openPlayer(t, createInitialState(), {
    lookup(id) { if (id === 'BV1Second') return Response.json({ code: -404, message: '已下架' }); },
    play(track) { if (track.id === 'BV1Third') throw new Error('音频加载失败'); }
  });
  const first = await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  assert.equal(first.ok, true);
  const writes = player.writes();
  await end(player);
  assert.equal(player.writes(), writes + 1);
  assert.deepEqual(player.state().recentTrackIds, ['BV1Fourth', 'BV1First']);
  assert.deepEqual(player.state().queue.map((item) => item.id), songs.map((item) => item.id));
  assert.equal(player.state().selectedTrackId, 'BV1Fourth');
  assert.equal(player.state().isPlaying, true);
  assert.match(player.state().error, /已跳过 2 首/);
  const old = first.status;
  await player.request({ type: 'OFFSCREEN_TRACK_ENDED', ...old });
  await player.request({ type: 'OFFSCREEN_PLAYBACK_ERROR', ...old });
  assert.equal(player.state().selectedTrackId, 'BV1Fourth');
  assert.equal(player.writes(), writes + 1);
});

test('manual next or previous on an unavailable song leaves existing playback untouched', async (t) => {
  const player = await openPlayer(t, createInitialState(), {
    lookup(id) { if (id !== 'BV1First') throw new Error('offline'); }
  });
  const first = await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  const requested = await player.request({ type: 'PLAYER_COMMAND', command: 'next-track' });
  assert.equal(requested.ok, false);
  const previous = await player.request({ type: 'PLAYER_COMMAND', command: 'previous-track' });
  assert.equal(previous.ok, false);
  assert.deepEqual(player.lookups, ['BV1First', 'BV1Second', 'BV1Fifth']);
  assert.equal(player.state().playbackId, first.status.playbackId);
  assert.equal(player.state().isPlaying, true);
});

test('bounded automatic failure respects sequence, single repeat, queue repeat and shuffle', async (t) => {
  for (const [playMode, count, expected] of [
    ['sequence', 2, ['BV1Second']],
    ['one', 3, ['BV1First']],
    ['queue', 2, ['BV1Second', 'BV1First']],
    ['shuffle', 2, ['BV1Second', 'BV1First']],
    ['queue', 5, ['BV1Second', 'BV1Third', 'BV1Fourth']]
  ]) {
    await t.test(playMode + ' ' + count, async (t) => {
      let fail = false;
      const player = await openPlayer(t, { ...createInitialState(), playMode }, {
        lookup() { if (fail) throw new Error('offline'); }
      });
      await player.request({ type: 'PLAY_COLLECTION', tracks: songs.slice(0, count) });
      fail = true;
      await end(player);
      assert.equal(player.state().isPlaying, false);
      assert.equal(player.state().playbackId, null);
      assert.equal(player.state().playbackPosition, 0);
      assert.match(player.state().error, /自动播放已暂停/);
      assert.deepEqual(player.lookups.slice(1), expected);
      await player.request({ type: 'GET_PLAYBACK_STATUS' });
      assert.deepEqual(player.lookups.slice(1), expected);
      fail = false;
      const retry = await player.request({ type: 'PLAYER_COMMAND', command: 'toggle-playback' });
      assert.equal(retry.status.trackId, expected.at(-1));
    });
  }
});

test('pause cancels a pending automatic source lookup before another song is attempted', { timeout: 2000 }, async (t) => {
  const loading = Promise.withResolvers();
  const player = await openPlayer(t, createInitialState(), {
    lookup(id, signal) {
      if (id !== 'BV1Second') return;
      loading.resolve(signal);
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    }
  });
  await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  const pending = end(player);
  const signal = await loading.promise;
  const pause = await player.request({ type: 'PLAYER_COMMAND', command: 'toggle-playback' });
  await pending;
  assert.equal(pause.ok, true);
  assert.equal(signal.aborted, true);
  assert.deepEqual(player.lookups, ['BV1First', 'BV1Second']);
  assert.equal(player.state().isPlaying, false);
  assert.equal(player.state().error, '');
});

test('manual next cancels a stalled automatic media load and starts the next song once', { timeout: 2000 }, async (t) => {
  const loading = Promise.withResolvers();
  const player = await openPlayer(t, createInitialState(), {
    play(track) {
      if (track.id !== 'BV1Second') return;
      loading.resolve();
      return new Promise(() => {});
    }
  });
  await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  const pending = end(player);
  await loading.promise;
  const next = await player.request({ type: 'PLAYER_COMMAND', command: 'next-track' });
  await pending;
  assert.equal(next.status.trackId, 'BV1Third');
  assert.deepEqual(player.lookups, ['BV1First', 'BV1Second', 'BV1Third']);
  const plays = player.messages.filter((message) => message.action === 'play');
  assert.equal(player.messages.find((message) => message.action === 'stop').playbackId, plays[1].playbackId);
});

test('progress checkpoints survive document loss and ignore duplicate, paused and stale reports', async (t) => {
  const player = await openPlayer(t, createInitialState());
  const played = await player.request({ type: 'PLAY_COLLECTION', cloudPlaylist, startTrackId: 'catalog-song-11' });
  const { playbackId, trackId } = played.status;
  const progress = (currentTime, id = playbackId) => player.request({
    type: 'OFFSCREEN_PLAYBACK_PROGRESS', playbackId: id, trackId, currentTime
  });
  const writes = player.writes();
  player.setTime(4);
  await progress(4);
  await player.request({ type: 'GET_PLAYBACK_STATUS' });
  assert.equal(player.writes(), writes);
  player.setTime(12);
  await progress(12, 'stale');
  assert.equal(player.writes(), writes);
  await progress(12);
  await progress(12);
  await player.request({ type: 'GET_PLAYBACK_STATUS' });
  assert.equal(player.writes(), writes + 1);
  assert.equal(player.state().playbackPosition, 12);
  await player.request({ type: 'SEEK_PLAYBACK', playbackId, currentTime: 3 });
  await progress(23);
  assert.equal(player.state().playbackPosition, 3);
  player.setTime(15);
  await player.request({ type: 'GET_PLAYBACK_STATUS' });
  assert.equal(player.state().playbackPosition, 15);
  player.closeDocument();
  await player.request({ type: 'GET_PLAYBACK_STATUS' });
  const resumed = await player.request({ type: 'PLAYER_COMMAND', command: 'toggle-playback' });
  assert.equal(resumed.status.currentTime, 15);
  assert.notEqual(resumed.status.playbackId, playbackId);
  player.setTime(29);
  await progress(29);
  assert.equal(player.state().playbackPosition, 15);
  await player.request({ type: 'PLAYER_COMMAND', command: 'pause' });
  await progress(49, resumed.status.playbackId);
  assert.equal(player.state().playbackPosition, 29);
});

test('a failed initial queue write prevents any lookup or playback', async (t) => {
  const player = await openPlayer(t, createInitialState());
  player.failWrites(true);
  const first = await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  assert.equal(first.ok, false);
  assert.match(first.error, /存储写入失败/);
  assert.deepEqual(player.lookups, []);
  assert.ok(!player.messages.some((message) => message.action === 'play'));
  assert.equal(player.state().selectedTrackId, null);
});

test('storage failures after play and resume roll back only the matching audio without refetching', async (t) => {
  let failAfterStart = true;
  const player = await openPlayer(t, createInitialState(), {
    play() { if (failAfterStart) player.failWrites(true); }
  });
  const first = await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  assert.equal(first.ok, false);
  assert.match(first.error, /存储写入失败/);
  const actions = player.messages.filter((m) => ['play', 'stop'].includes(m.action));
  assert.deepEqual(actions.map((m) => m.action), ['play', 'stop']);
  assert.equal(actions[1].playbackId, actions[0].playbackId);
  failAfterStart = false;
  player.failWrites(false);
  const started = await player.request({ type: 'PLAY_COLLECTION', tracks: songs });
  await player.request({ type: 'PLAYER_COMMAND', command: 'pause' });
  player.failWrites(true);
  const resumed = await player.request({ type: 'PLAYER_COMMAND', command: 'play' });
  assert.equal(resumed.ok, false);
  assert.equal(player.messages.at(-1).action, 'pause');
  assert.equal(player.messages.at(-1).playbackId, started.status.playbackId);
  assert.equal(player.lookups.length, 2);
});

async function openPlayer(t, initialState, options = {}) {
  const storageKey = 'gingerPlayerState';
  const messages = [];
  let state = structuredClone(initialState);
  let listener;
  let offscreen = false;
  let status = null;
  let writes = 0;
  let failWrites = false;
  const lookups = [];

  const originalChrome = globalThis.chrome;
  t.after(() => {
    if (originalChrome) globalThis.chrome = originalChrome;
    else delete globalThis.chrome;
  });
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    if (url.pathname.endsWith('/view')) {
      const id = url.searchParams.get('bvid');
      lookups.push(id);
      return options.lookup?.(id, signal) ?? Response.json({ code: 0, data: { cid: 1, title: '视频标题', duration: 240 } });
    }
    return Response.json({ code: 0, data: { dash: { audio: [{ baseUrl: 'https://example.com/audio.m4a' }] } } });
  });
  globalThis.chrome = {
    runtime: {
      onMessage: { addListener(fn) { listener = fn; } },
      async sendMessage(message) {
        assert.equal(message.target, 'offscreen');
        assert.equal(offscreen, true);
        messages.push(structuredClone(message));
        switch (message.action) {
          case 'play':
            await options.play?.(message.track);
            status = { ok: true, trackId: message.track.id, playbackId: message.playbackId, paused: false, currentTime: message.currentTime };
            break;
          case 'pause':
            status.paused = true;
            break;
          case 'resume': {
            const previous = status;
            await options.resume?.();
            if (status === previous) status.paused = false;
            break;
          }
          case 'seekTo':
            status.currentTime = message.currentTime;
            break;
          case 'stop':
            status = { ok: true, paused: true };
            break;
        }
        return { ...status };
      }
    },
    offscreen: {
      async hasDocument() { return offscreen; },
      async createDocument() { offscreen = true; }
    },
    storage: {
      local: {
        async get() { return { [storageKey]: structuredClone(state) }; },
        async set(value) {
          if (failWrites) throw new Error('quota');
          writes++;
          state = structuredClone(value[storageKey]);
        }
      }
    }
  };
  await import(`../src/background.js?test=${encodeURIComponent(t.name)}`);
  return {
    messages,
    lookups,
    writes: () => writes,
    failWrites(value) { failWrites = value; },
    setTime(value) { status.currentTime = value; },
    request: (message) => new Promise((resolve) => listener(message, {}, resolve)),
    state: () => state,
    documentExists: () => offscreen,
    closeDocument() { offscreen = false; },
    finish() {
      status.paused = true;
      status.ended = true;
    }
  };
}
