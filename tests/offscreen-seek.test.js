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

  play() {
    this.paused = false;
    return Promise.resolve();
  }
}

test('offscreen seek waits until the audio reaches the requested position', async () => {
  const audio = new FakeAudio();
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
        sendMessage: () => Promise.resolve()
      }
    }
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });

  try {
    await import(`../src/offscreen.js?seek-test=${Date.now()}`);
    const response = await new Promise((resolve) => {
      messageListener({ target: 'offscreen', action: 'seekTo', currentTime: 126 }, {}, resolve);
    });

    assert.equal(audio.currentTime, 126);
    assert.equal(response.currentTime, 126);
  } finally {
    restoreGlobal('document', originalDocument);
    restoreGlobal('chrome', originalChrome);
    restoreGlobal('navigator', originalNavigator);
  }
});

function restoreGlobal(name, descriptor) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else delete globalThis[name];
}
