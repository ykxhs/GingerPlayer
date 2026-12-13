import test from 'node:test';
import assert from 'node:assert/strict';

import { loadState, saveState, subscribeState } from '../src/core/storage.js';

test('falls back to memory when Chrome storage save fails', async () => {
  const state = { queue: [{ id: 'BV1xx411c7mD' }], selectedTrackId: 'BV1xx411c7mD' };
  const fallback = { queue: [], selectedTrackId: null };
  globalThis.chrome = {
    storage: {
      local: {
        async get() {
          throw new Error('storage get failed');
        },
        async set() {
          throw new Error('storage set failed');
        }
      }
    }
  };

  assert.equal(await saveState(state), false);

  assert.deepEqual(await loadState(fallback), state);
  await assert.rejects(loadState(fallback, { strict: true }), /无法读取本地音乐库/);
  delete globalThis.chrome;
});

test('strict loading supports first use and a successful Chrome write', async (t) => {
  const fallback = { queue: [], favoriteIds: [] };
  const state = { queue: [{ id: 'av123' }], favoriteIds: ['av123'] };
  let stored = {};
  globalThis.chrome = { storage: { local: {
    async get() { return stored; },
    async set(data) { stored = data; }
  } } };
  t.after(() => { delete globalThis.chrome; });
  assert.deepEqual(await loadState(fallback, { strict: true }), fallback);
  assert.equal(await saveState(state), true);
  assert.deepEqual(await loadState(fallback, { strict: true }), state);
});

test('falls back to default collection fields when stored state is corrupt', async () => {
  const fallback = {
    queue: [],
    favoriteIds: [],
    recentTrackIds: [],
    tracksById: {},
    selectedTrackId: null,
    isPlaying: false,
    volume: 0.8
  };
  globalThis.chrome = {
    storage: {
      local: {
        async get() {
          return {
            gingerPlayerState: {
              queue: null,
              favoriteIds: null,
              recentTrackIds: 'bad',
              tracksById: null,
              selectedTrackId: 'BV1xx411c7mD',
              volume: 0.5
            }
          };
        },
        async set() {}
      }
    }
  };

  const state = await loadState(fallback);

  assert.deepEqual(state.queue, []);
  assert.deepEqual(state.favoriteIds, []);
  assert.deepEqual(state.recentTrackIds, []);
  assert.deepEqual(state.tracksById, {});
  assert.equal(state.selectedTrackId, 'BV1xx411c7mD');
  assert.equal(state.volume, 0.5);
  delete globalThis.chrome;
});
test('normalizes in-memory fallback state when Chrome storage is absent', async () => {
  const fallback = { queue: [], favoriteIds: [], tracksById: {}, selectedTrackId: null };
  delete globalThis.chrome;

  assert.equal(await saveState({ queue: null, favoriteIds: null, tracksById: null, selectedTrackId: 'BV1xx411c7mD' }), true);
  const state = await loadState(fallback);

  assert.deepEqual(state.queue, []);
  assert.deepEqual(state.favoriteIds, []);
  assert.deepEqual(state.tracksById, {});
  assert.equal(state.selectedTrackId, 'BV1xx411c7mD');
});
test('normalizes subscribed state changes with fallback defaults', () => {
  const fallback = { queue: [], favoriteIds: [], tracksById: {}, selectedTrackId: null };
  let listener = null;
  globalThis.chrome = {
    storage: {
      onChanged: {
        addListener(callback) {
          listener = callback;
        },
        removeListener() {}
      }
    }
  };

  let received = null;
  const unsubscribe = subscribeState((state) => {
    received = state;
  }, fallback);

  listener({
    gingerPlayerState: {
      newValue: {
        queue: null,
        favoriteIds: null,
        tracksById: null,
        selectedTrackId: 'BV1xx411c7mD'
      }
    }
  }, 'local');

  assert.deepEqual(received.queue, []);
  assert.deepEqual(received.favoriteIds, []);
  assert.deepEqual(received.tracksById, {});
  assert.equal(received.selectedTrackId, 'BV1xx411c7mD');
  unsubscribe();
  delete globalThis.chrome;
});

test('progress notifications cannot hide a simultaneous library or playback update', (t) => {
  let receive;
  globalThis.chrome = { storage: { onChanged: { addListener(listener) { receive = listener; } } } };
  t.after(() => { delete globalThis.chrome; });
  const updates = [];
  subscribeState((value, positionOnly) => updates.push([value.playbackPosition, positionOnly]));
  const oldValue = { playbackId: 'abc', favoriteIds: [], playbackPosition: 5 };
  for (const patch of [{}, { favoriteIds: ['av123'] }, { playbackId: 'def' }]) {
    const newValue = { ...oldValue, playbackPosition: 15, ...patch };
    receive({ gingerPlayerState: { oldValue, newValue } }, 'local');
  }
  assert.deepEqual(updates, [[15, true], [15, false], [15, false]]);
});
