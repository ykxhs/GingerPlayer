const audio = document.querySelector('#audioPlayer');

let track = null;
let startTime = 0;
let endTime = 0;
let endedSent = false;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target !== 'offscreen') return false;
  handleMessage(message).then(sendResponse).catch((error) => {
    sendResponse({ ok: false, error: error.message || '后台播放器操作失败' });
  });
  return true;
});

audio.addEventListener('play', () => notifyPlaybackState(true));
audio.addEventListener('pause', () => notifyPlaybackState(false));
audio.addEventListener('ended', finishTrack);
audio.addEventListener('timeupdate', () => {
  if (endTime > startTime && audio.currentTime >= endTime - 0.1) finishTrack();
  updateMediaPosition();
});
audio.addEventListener('error', () => {
  chrome.runtime.sendMessage({
    target: 'background',
    type: 'OFFSCREEN_PLAYBACK_ERROR',
    trackId: track?.id || null,
    error: audio.error?.message || '音频加载失败'
  }).catch(() => {});
});

async function handleMessage(message) {
  if (message.action === 'play') return playAudio(message);
  if (message.action === 'pause') {
    audio.pause();
    return status();
  }
  if (message.action === 'resume') {
    await audio.play();
    return status();
  }
  if (message.action === 'seekTo') {
    await seekTo(message.currentTime);
    return status();
  }
  if (message.action === 'setVolume') {
    setVolume(message.volume);
    return status();
  }
  if (message.action === 'getStatus') return status();
  throw new Error('未知的后台播放操作');
}

async function playAudio(message) {
  track = message.track || null;
  startTime = validTime(track?.startTime);
  const requestedEnd = validTime(track?.endTime);
  endTime = requestedEnd > startTime ? requestedEnd : Number(message.source?.duration) || 0;
  endedSent = false;
  setVolume(message.volume);
  updateMediaSession(message.source);

  audio.src = message.source?.audioUrl || '';
  if (!audio.src) throw new Error('没有可播放的音频地址');
  audio.load();
  await waitForMetadata();
  const relativeTime = Math.max(0, Number(message.currentTime) || 0);
  audio.currentTime = startTime + relativeTime;
  await audio.play();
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
    trackId: track.id
  }).catch(() => {});
}

function status() {
  return {
    ok: true,
    paused: audio.paused,
    trackId: track?.id || null,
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

function notifyPlaybackState(isPlaying) {
  updateMediaPlaybackState(isPlaying);
  chrome.runtime.sendMessage({
    target: 'background',
    type: 'OFFSCREEN_PLAYBACK_STATE',
    isPlaying,
    trackId: track?.id || null
  }).catch(() => {});
}

function updateMediaSession(source) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: source?.title || track?.title || 'GingerPlayer',
    artist: source?.artist || track?.artist || '哔哩哔哩',
    artwork: source?.cover ? [{ src: source.cover }] : []
  });
  navigator.mediaSession.setActionHandler('play', () => audio.play());
  navigator.mediaSession.setActionHandler('pause', () => audio.pause());
  navigator.mediaSession.setActionHandler('seekto', (details) => {
    seekTo(details.seekTime).catch(() => {});
  });
  navigator.mediaSession.setActionHandler('nexttrack', () => sendMediaCommand('next-track'));
  navigator.mediaSession.setActionHandler('previoustrack', () => sendMediaCommand('previous-track'));
}

function sendMediaCommand(command) {
  chrome.runtime.sendMessage({ target: 'background', type: 'MEDIA_SESSION_COMMAND', command }).catch(() => {});
}

function updateMediaPlaybackState(isPlaying) {
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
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
