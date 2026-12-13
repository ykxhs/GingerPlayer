import test from 'node:test';
import assert from 'node:assert/strict';

class FakeAudio {
  constructor() {
    this.listeners = new Map();
    this._currentTime = 0;
    this.duration = 252;
    this.volume = 0.8;
    this.paused = false;
    this.readyState = 1;
    this.playbackRate = 1;
    this.seeking = false;
  }

  get currentTime() {
    return this._currentTime;
  }

  set currentTime(value) {
    this.seeking = true;
    setTimeout(() => {
      this._currentTime = value;
      this.seeking = false;
      this.emit('seeked');
    }, 10);
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type) {
    for (const listener of this.listeners.get(type) || []) listener();
  }

  pause() {
    this.paused = true;
  }

  load() {}
  removeAttribute(key) { delete this[key]; }

  play() {
    this.paused = false;
    return Promise.resolve();
  }
}

async function openOffscreen(t) {
  const audio = new FakeAudio();
  const messages = [];
  let messageListener = null;
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalChrome = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { querySelector: () => audio }
  });
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      runtime: {
        onMessage: { addListener(listener) { messageListener = listener; } },
        async sendMessage(message) { messages.push(message); }
      }
    }
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });

  t.after(() => {
    restoreGlobal('document', originalDocument);
    restoreGlobal('chrome', originalChrome);
    restoreGlobal('navigator', originalNavigator);
  });
  await import(`../src/offscreen.js?seek-test=${encodeURIComponent(t.name)}`);
  const send = (action, fields = {}) => new Promise((resolve) => {
    messageListener({ target: 'offscreen', action, ...fields }, {}, resolve);
  });
  return { audio, messages, send };
}

test('offscreen seek waits until the audio reaches the requested position', async (t) => {
  const { audio, send } = await openOffscreen(t);
  const response = await send('seekTo', { currentTime: 126 });
  assert.equal(audio.currentTime, 126);
  assert.equal(response.currentTime, 126);
});

test('offscreen sends sparse relative progress even with no popup, but never checkpoints the end or a paused clip', async (t) => {
  const { audio, messages, send } = await openOffscreen(t);
  const clip = { track: { id: 'BV1Clip', startTime: 50, endTime: 100 }, playbackId: 'clip', source: { audioUrl: 'https://example.com/a.m4a' } };
  await send('play', { ...clip, currentTime: 8 });
  const advance = (time) => {
    audio._currentTime = time;
    audio.emit('timeupdate');
  };
  advance(67);
  assert.equal(messages.length, 0);
  advance(68);
  advance(69);
  assert.deepEqual(messages, [{
    target: 'background', type: 'OFFSCREEN_PLAYBACK_PROGRESS', playbackId: 'clip', trackId: 'BV1Clip', currentTime: 18
  }]);
  await send('seekTo', { currentTime: 1 });
  advance(61);
  assert.equal(messages[1].currentTime, 11);
  await send('pause');
  advance(77);
  assert.equal(messages.length, 2);
  await send('resume');
  advance(100);
  advance(101);
  assert.equal(messages.length, 3);
  assert.equal(messages[2].type, 'OFFSCREEN_TRACK_ENDED');
});

test('a cancelled media load cannot resume or stop a newer playback', async (t) => {
  const { audio, send } = await openOffscreen(t);
  const source = { audioUrl: 'https://example.com/a.m4a' };
  audio.readyState = 0;
  const stalled = send('play', { track: { id: 'BV1Old', startTime: 40 }, source, playbackId: 'old' });
  await send('stop', { playbackId: 'old' });
  audio.readyState = 1;
  await send('play', { track: { id: 'BV1New' }, source, playbackId: 'new' });
  audio.emit('loadedmetadata');
  await stalled;
  await send('stop', { playbackId: 'old' });
  await send('pause', { playbackId: 'old' });
  const current = await send('getStatus');
  assert.equal(current.playbackId, 'new');
  assert.equal(current.currentTime, 0);
  assert.equal(current.paused, false);
});

function restoreGlobal(name, descriptor) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else delete globalThis[name];
}
