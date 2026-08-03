import { resolveBilibiliAudio } from './core/bilibili-audio.js';
import { createTrackFromInput, createTrackFromTab, mapBilibiliSearchResults } from './core/bilibili-search.js';
import { createInitialState, finishSelectedTrack, getSelectedTrack, hydrateState, markRecentlyPlayed, nextTrack, previousTrack, setPlaying } from './core/player-state.js';
import { loadState, saveState, subscribeState } from './core/storage.js';

let creatingOffscreenDocument = null;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target === 'offscreen') return false;
  handleMessage(message).then(sendResponse).catch((error) => {
    sendResponse({ ok: false, error: error.message || '操作失败' });
  });
  return true;
});

chrome.commands?.onCommand?.addListener((command) => {
  handleCommand(command).catch(() => {});
});

subscribeState((nextState) => updateActionBadge(hydrateState(nextState)), createInitialState());
chrome.runtime.onStartup?.addListener(() => refreshActionBadge().catch(() => {}));
chrome.runtime.onInstalled?.addListener(() => refreshActionBadge().catch(() => {}));
refreshActionBadge().catch(() => {});

async function handleMessage(message) {
  if (message.type === 'SEARCH_BILIBILI') return { ok: true, tracks: await searchBilibili(message.query) };
  if (message.type === 'GET_CURRENT_TAB_TRACK') return { ok: true, track: await getCurrentTabTrack() };
  if (message.type === 'OFFSCREEN_TRACK_ENDED') {
    await handleTrackEnded(message.trackId);
    return { ok: true };
  }
  if (message.type === 'OFFSCREEN_PLAYBACK_STATE') {
    await handlePlaybackState(message.isPlaying, message.trackId);
    return { ok: true };
  }
  if (message.type === 'OFFSCREEN_PLAYBACK_ERROR') {
    await handlePlaybackState(false, message.trackId);
    return { ok: true };
  }
  if (message.type === 'MEDIA_SESSION_COMMAND') {
    await handleCommand(message.command);
    return { ok: true };
  }
  if (message.type === 'PLAY_TRACK') return { ok: true, status: await playTrack(message.track, message.volume) };
  if (message.type === 'GET_PLAYBACK_STATUS') return { ok: true, status: await sendOffscreenMessage({ action: 'getStatus' }) };
  if (message.type === 'CONTROL_PLAYBACK') {
    return { ok: true, status: await controlPlayback(message) };
  }
  return { ok: false, error: '未知操作' };
}

async function controlPlayback(message) {
  const actions = {
    play: { action: 'resume' },
    pause: { action: 'pause' },
    seek: { action: 'seekTo', currentTime: message.currentTime },
    volume: { action: 'setVolume', volume: message.volume },
    status: { action: 'getStatus' }
  };
  const command = actions[message.action];
  if (!command) throw new Error('未知的播放控制');
  return sendOffscreenMessage(command);
}

async function handleCommand(command) {
  const currentState = hydrateState(await loadState(createInitialState()));
  if (command === 'toggle-playback') {
    const track = getSelectedTrack(currentState);
    if (!track) return;
    if (currentState.isPlaying) {
      await sendOffscreenMessage({ action: 'pause' });
      await saveState(setPlaying(currentState, false));
      return;
    }
    if (await resumeTrackIfCurrent(track)) {
      await saveState(setPlaying(markRecentlyPlayed(currentState, track), true));
      return;
    }
    await playTrack(track, currentState.volume);
    await saveState(setPlaying(markRecentlyPlayed(currentState, track), true));
    return;
  }
  if (command === 'next-track' || command === 'previous-track') {
    const nextState = (command === 'next-track' ? nextTrack : previousTrack)(currentState);
    const track = getSelectedTrack(nextState);
    if (!track) return;
    await playTrack(track, nextState.volume);
    await saveState(setPlaying(markRecentlyPlayed(nextState, track), true));
  }
}

async function resumeTrackIfCurrent(track) {
  try {
    const status = await sendOffscreenMessage({ action: 'getStatus' });
    if (status.trackId !== track.id) return false;
    await sendOffscreenMessage({ action: 'resume' });
    return true;
  } catch {
    return false;
  }
}

async function playTrack(track, volume) {
  if (!track?.id) throw new Error('没有可播放的哔哩哔哩视频');
  const source = await resolveBilibiliAudio(track);
  return sendOffscreenMessage({ action: 'play', source, track, volume, currentTime: 0 });
}

async function handleTrackEnded(trackId) {
  if (!trackId) return;
  const currentState = hydrateState(await loadState(createInitialState()));
  const nextState = finishSelectedTrack(currentState, trackId);
  const next = getSelectedTrack(nextState);
  if (!next) {
    await saveState(nextState);
    return;
  }
  try {
    await playTrack(next, nextState.volume);
    await saveState(setPlaying(markRecentlyPlayed(nextState, next), true));
  } catch (error) {
    await saveState(setPlaying(nextState, false));
    throw error;
  }
}

async function handlePlaybackState(isPlaying, trackId) {
  const currentState = hydrateState(await loadState(createInitialState()));
  if (trackId !== currentState.selectedTrackId) return;
  await saveState(setPlaying(currentState, isPlaying));
}

async function searchBilibili(query) {
  const keyword = String(query || '').trim();
  if (!keyword) return [];
  const directTrack = createTrackFromInput(keyword);
  if (directTrack) return [directTrack];

  const url = new URL('https://api.bilibili.com/x/web-interface/search/type');
  url.searchParams.set('search_type', 'video');
  url.searchParams.set('keyword', keyword);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: 'include' });
    if (!response.ok) throw new Error('哔哩哔哩搜索暂时不可用');
    return mapBilibiliSearchResults(await response.json());
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('哔哩哔哩搜索超时');
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function getCurrentTabTrack() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const track = createTrackFromTab(tabs[0]);
  if (!track) throw new Error('请先打开一个哔哩哔哩视频页面');
  return track;
}

async function sendOffscreenMessage(message) {
  await ensureOffscreenDocument();
  const response = await chrome.runtime.sendMessage({ target: 'offscreen', ...message });
  if (!response || response.ok === false) throw new Error(response?.error || '后台播放器无响应');
  return response;
}

async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  if (!creatingOffscreenDocument) {
    creatingOffscreenDocument = chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: '在扩展关闭弹窗后继续播放哔哩哔哩音频'
    }).finally(() => {
      creatingOffscreenDocument = null;
    });
  }
  await creatingOffscreenDocument;
}

async function hasOffscreenDocument() {
  if (chrome.offscreen.hasDocument) return chrome.offscreen.hasDocument();
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  return contexts.length > 0;
}

async function refreshActionBadge() {
  updateActionBadge(hydrateState(await loadState(createInitialState())));
}

function updateActionBadge(state) {
  if (!chrome.action) return;
  const queueCount = state.queue.length;
  chrome.action.setBadgeText({ text: queueCount ? String(queueCount) : '' });
  chrome.action.setBadgeBackgroundColor({ color: state.isPlaying ? '#fb7299' : '#667085' });
  chrome.action.setTitle({ title: `GingerPlayer - ${state.isPlaying ? '正在播放' : '已暂停'}` });
}
