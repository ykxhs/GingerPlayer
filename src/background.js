import { getBilibiliVideoTrack, resolveBilibiliAudio } from './core/bilibili-audio.js';
import { createTrackFromInput, createTrackFromTab, mapBilibiliSearchResults } from './core/bilibili-search.js';
import {
  addToQueue, addTrackToPlaylist, clearFavoriteTracks, clearQueue, clearRecentTracks,
  compactState, mergeLibrary, createInitialState, createPlaylist, createPlaylistWithTrack, finishSelectedTrack,
  getFavoriteTracks, getPlaylistTracks, getSelectedTrack, hydrateState, importPlaylist,
  markRecentlyPlayed, moveQueueItem, nextTrack, normalizeTrack, previousTrack, removeFromQueue,
  removePlaylist, removeTrackFromPlaylist, renamePlaylist, replaceQueue, selectPlaylist, selectTrack,
  setPlayMode, setPlaying, setSearchResults, setVolume, shuffleQueue, toggleFavorite, queueTrackNext, updateTrackMetadata
} from './core/player-state.js';
import { loadState, saveState } from './core/storage.js';

let creatingOffscreenDocument = null;
let pendingOperation = Promise.resolve();
const libraryActions = {
  mergeLibrary, queueTrackNext, updateTrackMetadata,
  favoriteTrack(state, raw) {
    const track = normalizeTrack(raw);
    if (!track.id) throw new Error('无效歌曲');
    const saved = state.tracksById[track.id];
    const tracksById = { ...state.tracksById, [track.id]: saved?.metadataEdited ? saved : track };
    return toggleFavorite({ ...state, tracksById }, track.id);
  },
  addTracks: (state, tracks) => tracks.reduce(addToQueue, state),
  addToQueue, clearFavoriteTracks, clearRecentTracks, createPlaylist,
  createPlaylistWithTrack, importPlaylist, moveQueueItem, removePlaylist, removeTrackFromPlaylist,
  renamePlaylist, selectPlaylist, setSearchResults, toggleFavorite,
  addTrackToPlaylist: (state, id, track) => selectPlaylist(addTrackToPlaylist(state, id, track), id),
  addSearchResults: (state) => state.searchResults.reduce(addToQueue, state),
  setPlayMode: (state, mode) => setPlayMode(mode === 'shuffle' ? shuffleQueue(state) : state, mode)
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.target === 'offscreen') return false;
  handleMessage(message).then(sendResponse).catch((error) => {
    sendResponse({ ok: false, error: error.message || '操作失败' });
  });
  return true;
});

chrome.commands?.onCommand?.addListener((command) => {
  enqueue((state) => handleCommand(state, command)).catch(() => {});
});

enqueue(async (state) => {
  updateActionBadge(state);
  await synchronizePlayback(state);
}).catch(() => {});

async function handleMessage(message) {
  if (message.type === 'SEARCH_BILIBILI') {
    const tracks = await searchBilibili(message.query);
    return enqueue(async (state) => {
      const next = setSearchResults(state, tracks);
      await persist(next);
      return { ok: true, tracks: next.searchResults };
    });
  }
  if (message.type === 'GET_CURRENT_TAB_TRACK') return { ok: true, track: await getCurrentTabTrack() };
  return enqueue(async (state) => ({ ok: true, ...await applyPlayerMessage(state, message) }));
}

function enqueue(operation) {
  const result = pendingOperation.then(async () => operation(hydrateState(await loadState(createInitialState(), { strict: true }))));
  pendingOperation = result.catch(() => {});
  return result;
}

async function applyPlayerMessage(state, message) {
  switch (message.type) {
    case 'UPDATE_LIBRARY': {
      if (!Object.hasOwn(libraryActions, message.action)) throw new Error('未知的曲目库操作');
      const next = libraryActions[message.action](state, ...message.args);
      await persist(next);
      if (message.action === 'updateTrackMetadata' && next.playbackId && await hasOffscreenDocument()) {
        await sendOffscreenMessage({
          action: 'updateMetadata', track: getSelectedTrack(next), playbackId: next.playbackId
        }).catch(() => {});
      }
      return { addedCount: next.queue.length - state.queue.length };
    }
    case 'PLAY_TRACK': {
      const track = normalizeTrack(message.track);
      if (!track.id) throw new Error('没有可播放的哔哩哔哩视频');
      return { status: await startTrack(selectTrack(addToQueue(state, track), track.id), state) };
    }
    case 'PLAY_COLLECTION': {
      const collection = message.tracks || message.cloudPlaylist?.tracks;
      const tracks = Array.isArray(collection) ? collection.filter((track) => normalizeTrack(track).id)
        : message.favorites ? getFavoriteTracks(state) : getPlaylistTracks(state, message.playlistId);
      if (!tracks.length) throw new Error('歌单没有可播放的歌曲');
      return { status: await startTrack(replaceQueue(state, tracks, message.startTrackId), state) };
    }
    case 'CLEAR_QUEUE':
      return changeQueue(state, clearQueue(state));
    case 'REMOVE_QUEUE_TRACK':
      return changeQueue(state, removeFromQueue(state, message.trackId));
    case 'PLAYER_COMMAND':
    case 'MEDIA_SESSION_COMMAND':
      return handleCommand(state, message.command);
    case 'SET_VOLUME': {
      const next = setVolume(state, message.volume);
      const status = await readPlaybackStatus(state);
      if (status) await sendOffscreenMessage({ action: 'setVolume', volume: next.volume });
      await persist(next);
      return;
    }
    case 'SEEK_PLAYBACK': {
      const status = await readPlaybackStatus(state);
      if (!status || status.playbackId !== message.playbackId) throw new Error('当前歌曲已切换');
      const seeked = await sendOffscreenMessage({ action: 'seekTo', currentTime: message.currentTime });
      if (seeked.paused) await persist({ ...state, playbackPosition: seeked.currentTime });
      return { status: seeked };
    }
    case 'GET_PLAYBACK_STATUS':
      return { status: await synchronizePlayback(state) };
    case 'OFFSCREEN_TRACK_ENDED':
      if (state.isPlaying && isCurrentPlayback(state, message)) await advanceAfterEnd(state);
      return;
    case 'OFFSCREEN_PLAYBACK_ERROR':
      if (isCurrentPlayback(state, message)) await savePlaybackError(state, message.error || '音频加载失败');
      return;
    default:
      throw new Error('未知操作');
  }
}

async function changeQueue(state, next) {
  if (next.selectedTrackId === state.selectedTrackId) {
    await persist(next);
    return;
  }
  const status = await readPlaybackStatus(state);
  if (status) await sendOffscreenMessage({ action: 'stop' });
  if (state.isPlaying && next.selectedTrackId) return { status: await startTrack(next) };
  await persist(setPlaying(next, false));
  return { status: null };
}

async function handleCommand(state, command) {
  const track = getSelectedTrack(state);
  if (!track) throw new Error('请先选择一首歌曲');
  if (command === 'next-track' || command === 'previous-track') {
    const next = (command === 'next-track' ? nextTrack : previousTrack)(state);
    return { status: await startTrack(next, state) };
  }

  const status = await readPlaybackStatus(state);
  if (command === 'pause' || (command === 'toggle-playback' && status?.paused === false)) {
    const paused = status ? await sendOffscreenMessage({ action: 'pause' }) : null;
    const playbackPosition = paused?.ended ? 0 : paused?.currentTime ?? state.playbackPosition;
    await persist({ ...setPlaying(state, false), playbackPosition });
    return { status: paused };
  }
  if (command !== 'play' && command !== 'toggle-playback') throw new Error('未知的播放控制');
  if (status?.paused === false) return { status };
  if (status && !status.ended) {
    try {
      const resumed = await sendOffscreenMessage({ action: 'resume', volume: state.volume });
      await persist(setPlaying({ ...markRecentlyPlayed(state, track), error: '' }, true));
      return { status: resumed };
    } catch {
      return { status: await startTrack(state, null, status.currentTime) };
    }
  }
  return { status: await startTrack(state, null, status?.ended ? 0 : state.playbackPosition) };
}

async function startTrack(state, previous = null, currentTime = 0) {
  const selected = getSelectedTrack(state);
  const track = state.tracksById[selected.id] || selected;
  let source;
  try {
    source = await resolveBilibiliAudio(track);
  } catch (error) {
    if (previous) await persist({ ...previous, error: error.message });
    else await savePlaybackError(state, error.message);
    throw error;
  }

  const playingTrack = normalizeTrack({
    ...track,
    title: source.title,
    artist: source.artist,
    videoTitle: source.videoTitle,
    uploader: source.uploader,
    cover: track.cover || source.cover,
    duration: track.duration || source.duration
  });
  const playbackId = crypto.randomUUID();
  try {
    const status = await sendOffscreenMessage({
      action: 'play', source, track: playingTrack, volume: state.volume, currentTime, playbackId
    });
    const queue = state.queue.map((item) => item.id === track.id ? playingTrack : item);
    const next = markRecentlyPlayed({ ...state, queue, playbackId, playbackPosition: currentTime, error: '' }, playingTrack);
    await persist(setPlaying(next, true));
    return status;
  } catch (error) {
    await savePlaybackError(state, error.message);
    throw error;
  }
}

function isCurrentPlayback(state, status) {
  return Boolean(state.playbackId && status?.playbackId === state.playbackId && status.trackId === state.selectedTrackId);
}

async function readPlaybackStatus(state) {
  if (!state.playbackId || !await hasOffscreenDocument()) return null;
  try {
    const status = await sendOffscreenMessage({ action: 'getStatus' });
    return isCurrentPlayback(state, status) ? status : null;
  } catch {
    return null;
  }
}

async function synchronizePlayback(state) {
  const status = await readPlaybackStatus(state);
  if (status?.ended && state.isPlaying) return (await advanceAfterEnd(state)) || status;
  const isPlaying = Boolean(status && !status.paused);
  const playbackId = status?.playbackId || null;
  if (state.isPlaying !== isPlaying || state.playbackId !== playbackId) {
    await persist({ ...setPlaying(state, isPlaying), playbackId, playbackPosition: status?.currentTime ?? state.playbackPosition });
  }
  return status;
}

async function advanceAfterEnd(state) {
  const next = finishSelectedTrack(state, state.selectedTrackId);
  if (next.isPlaying) return startTrack(next);
  await persist(next);
  return null;
}

async function savePlaybackError(state, error) {
  await persist({ ...setPlaying(state, false), playbackId: null, error });
}

async function persist(state) {
  if (!await saveState(compactState(state))) throw new Error('本地存储写入失败，请检查浏览器可用空间');
  updateActionBadge(state);
}

async function searchBilibili(query) {
  const keyword = String(query || '').trim();
  if (!keyword) return [];
  const directTrack = createTrackFromInput(keyword);
  if (directTrack) return [await getBilibiliVideoTrack(directTrack)];

  const url = new URL('https://api.bilibili.com/x/web-interface/search/type');
  url.searchParams.set('search_type', 'video');
  url.searchParams.set('keyword', keyword);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: 'include' });
    if (!response.ok) throw new Error('哔哩哔哩搜索暂不可用，可粘贴视频链接或在哔哩哔哩中搜索');
    return mapBilibiliSearchResults(await response.json(), keyword);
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
  if (message.action === 'play') await ensureOffscreenDocument();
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

function updateActionBadge(state) {
  if (!chrome.action) return;
  const queueCount = state.queue.length;
  chrome.action.setBadgeText({ text: queueCount ? String(queueCount) : '' });
  chrome.action.setBadgeBackgroundColor({ color: state.isPlaying ? '#fb7299' : '#667085' });
  chrome.action.setTitle({ title: `GingerPlayer - ${state.isPlaying ? '正在播放' : '已暂停'}` });
}
