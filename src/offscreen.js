const audio = document.querySelector('#audioPlayer');

let track = null;
let playbackId = null;
let startTime = 0;
let endTime = 0;
let endedSent = false;
let lastCheckpoint = 0;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target !== 'offscreen') return false;
  handleMessage(message).then(sendResponse).catch((error) => {
    sendResponse({ ok: false, error: error.message || '后台播放器操作失败' });
  });
  return true;
});

audio.addEventListener('play', () => updateMediaPlaybackState());
audio.addEventListener('pause', () => updateMediaPlaybackState());
audio.addEventListener('ended', () => {
  if (audio.ended) finishTrack();
});
audio.addEventListener('timeupdate', () => {
  if (!audio.paused && endTime > startTime && audio.currentTime >= endTime - 0.1) finishTrack();
  const currentTime = audio.currentTime - startTime;
  if (track && !audio.paused && !endedSent && !audio.ended && !audio.seeking && currentTime >= lastCheckpoint + 10) {
    lastCheckpoint = currentTime;
    chrome.runtime.sendMessage({
      target: 'background', type: 'OFFSCREEN_PLAYBACK_PROGRESS', trackId: track.id, playbackId, currentTime
    }).catch(() => {});
  }
  updateMediaPosition();
});
audio.addEventListener('error', () => {
  if (!track || !audio.error) return;
  chrome.runtime.sendMessage({
    target: 'background',
    type: 'OFFSCREEN_PLAYBACK_ERROR',
    trackId: track.id,
    playbackId,
    error: '音频加载失败，可重试或切换下一首'
  }).catch(() => {});
});

async function handleMessage(message) {
  if (message.action === 'play') return playAudio(message);
  if (message.playbackId && message.playbackId !== playbackId) return status();
  if (message.action === 'stop') return stopAudio();
  if (message.action === 'pause') {
    audio.pause();
    return status();
  }
  if (message.action === 'resume') {
    setVolume(message.volume);
    await playWithTimeout();
    return status();
  }
  if (message.action === 'seekTo') {
    await seekTo(message.currentTime);
    lastCheckpoint = status().currentTime;
    return status();
  }
  if (message.action === 'setVolume') {
    setVolume(message.volume);
    return status();
  }
  if (message.action === 'updateMetadata') {
    if (message.playbackId === playbackId && track?.id === message.track?.id) {
      track = message.track;
      updateMediaSession(track);
    }
    return status();
  }
  if (message.action === 'getStatus') return status();
  throw new Error('未知的后台播放操作');
}

async function playWithTimeout() {
  const id = playbackId;
  let timer;
  try {
    await Promise.race([audio.play(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('连接音频超时，请重试')), 12000);
    })]);
  } catch (error) {
    if (id === playbackId) audio.pause();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function playAudio(message) {
  const audioUrl = message.source?.audioUrl;
  if (!audioUrl) throw new Error('没有可播放的音频地址');
  track = message.track || null;
  playbackId = message.playbackId;
  startTime = validTime(track?.startTime);
  lastCheckpoint = validTime(message.currentTime);
  endTime = 0;
  endedSent = false;
  setVolume(message.volume);
  updateMediaSession(message.source);

  try {
    audio.src = audioUrl;
    audio.load();
    await waitForMetadata();
    if (playbackId !== message.playbackId) return status();
    const duration = validTime(audio.duration) || validTime(message.source.duration);
    if (duration && startTime >= duration) throw new Error('片段开始时间超出音频时长');
    const requestedEnd = validTime(track?.endTime);
    if (requestedEnd > startTime) endTime = Math.min(requestedEnd, duration || requestedEnd);
    if (startTime || message.currentTime) await seekTo(message.currentTime);
    if (playbackId !== message.playbackId) return status();
    await playWithTimeout();
    return status();
  } catch (error) {
    if (playbackId === message.playbackId) stopAudio();
    throw error;
  }
}

function stopAudio() {
  track = null;
  playbackId = null;
  startTime = 0;
  endTime = 0;
  endedSent = false;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  if (navigator.mediaSession) {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.setPositionState?.();
  }
  updateMediaPlaybackState();
  return status();
}

async function seekTo(relativeTime) {
  const duration = clipDuration();
  const clamped = Math.min(duration || Infinity, Math.max(0, Number(relativeTime) || 0));
  const targetTime = startTime + clamped;
  if (Math.abs(audio.currentTime - targetTime) < 0.15) return;
  if (!endTime || targetTime < endTime - 0.1) endedSent = false;

  await new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      const reachedTarget = Math.abs(audio.currentTime - targetTime) <= 1;
      settle(reachedTarget ? resolve : () => reject(new Error('音频暂时无法跳转到该位置')));
    }, 4000);
    const settle = (finish) => {
      clearTimeout(timeoutId);
      audio.removeEventListener('seeked', onSeeked);
      audio.removeEventListener('error', onError);
      finish();
    };
    const onSeeked = () => settle(resolve);
    const onError = () => settle(() => reject(new Error('音频跳转失败')));
    audio.addEventListener('seeked', onSeeked, { once: true });
    audio.addEventListener('error', onError, { once: true });
    try {
      audio.currentTime = targetTime;
      if (!audio.seeking) settle(resolve);
    } catch (error) {
      settle(() => reject(error));
    }
  });
  updateMediaPosition();
}

function setVolume(value) {
  const numeric = Number(value);
  if (Number.isFinite(numeric)) audio.volume = Math.min(1, Math.max(0, numeric));
}

function finishTrack() {
  if (endedSent || !track?.id) return;
  endedSent = true;
  audio.pause();
  chrome.runtime.sendMessage({
    target: 'background',
    type: 'OFFSCREEN_TRACK_ENDED',
    trackId: track.id,
    playbackId
  }).catch(() => {});
}

function status() {
  return {
    ok: true,
    paused: audio.paused,
    ended: endedSent || audio.ended,
    trackId: track?.id || null,
    playbackId,
    currentTime: Math.max(0, (Number(audio.currentTime) || 0) - startTime),
    duration: clipDuration(),
    volume: audio.volume
  };
}

function clipDuration() {
  if (endTime > startTime) return endTime - startTime;
  return Number.isFinite(audio.duration) ? Math.max(0, audio.duration - startTime) : 0;
}

function waitForMetadata() {
  if (audio.readyState >= 1) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => settle(() => reject(new Error('音频加载超时'))), 12000);
    const settle = (finish) => {
      clearTimeout(timeoutId);
      audio.removeEventListener('loadedmetadata', onReady);
      audio.removeEventListener('error', onError);
      finish();
    };
    const onReady = () => settle(resolve);
    const onError = () => settle(() => reject(new Error('音频加载失败')));
    audio.addEventListener('loadedmetadata', onReady, { once: true });
    audio.addEventListener('error', onError, { once: true });
  });
}

function validTime(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
}

function updateMediaSession(source) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track?.title || source?.title || 'GingerPlayer',
    artist: track?.artist || source?.artist || '未知歌手',
    artwork: source?.cover ? [{ src: source.cover }] : []
  });
  navigator.mediaSession.setActionHandler('play', () => sendMediaCommand('play'));
  navigator.mediaSession.setActionHandler('pause', () => sendMediaCommand('pause'));
  navigator.mediaSession.setActionHandler('seekto', (details) => {
    chrome.runtime.sendMessage({
      target: 'background', type: 'SEEK_PLAYBACK', currentTime: details.seekTime, playbackId
    }).catch(() => {});
  });
  navigator.mediaSession.setActionHandler('nexttrack', () => sendMediaCommand('next-track'));
  navigator.mediaSession.setActionHandler('previoustrack', () => sendMediaCommand('previous-track'));
}

function sendMediaCommand(command) {
  chrome.runtime.sendMessage({ target: 'background', type: 'MEDIA_SESSION_COMMAND', command }).catch(() => {});
}

function updateMediaPlaybackState() {
  if (navigator.mediaSession) navigator.mediaSession.playbackState = !track ? 'none' : audio.paused ? 'paused' : 'playing';
}

function updateMediaPosition() {
  if (!navigator.mediaSession?.setPositionState) return;
  const duration = clipDuration();
  if (!duration) return;
  navigator.mediaSession.setPositionState({
    duration,
    playbackRate: audio.playbackRate || 1,
    position: Math.min(duration, Math.max(0, audio.currentTime - startTime))
  });
}
