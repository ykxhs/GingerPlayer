import {
  addToQueue,
  addTrackToPlaylist,
  clearFavoriteTracks,
  clearQueue,
  clearRecentTracks,
  createInitialState,
  createPlaylist,
  getFavoriteTracks,
  getPlaylistTracks,
  getRecentTracks,
  getSelectedTrack,
  hydrateState,
  markRecentlyPlayed,
  moveQueueItem,
  nextTrack,
  previousTrack,
  removeFromQueue,
  removePlaylist,
  removeTrackFromPlaylist,
  renamePlaylist,
  selectPlaylist,
  selectTrack,
  setPlayMode,
  setPlaying,
  setSearchResults,
  shuffleQueue,
  setVolume,
  toggleFavorite
} from './core/player-state.js';
import { loadState, saveState, subscribeState } from './core/storage.js';

const DEFAULT_COVER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 160 160'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' x2='1' y1='0' y2='1'%3E%3Cstop stop-color='%23fb7299'/%3E%3Cstop offset='0.55' stop-color='%2300aeec'/%3E%3Cstop offset='1' stop-color='%23f6d365'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='160' height='160' rx='14' fill='url(%23g)'/%3E%3C/svg%3E";
const PLAY_MODES = {
  sequence: { label: '顺序播放', icon: '\u2192' },
  queue: { label: '队列循环', icon: '\u21bb' },
  one: { label: '单曲循环', icon: '\u21bb\u00b9' },
  shuffle: { label: '随机播放', icon: '\u21c4' }
};
const PLAY_MODE_ORDER = Object.keys(PLAY_MODES);

let state = createInitialState();
let activeTab = 'queue';
let isSearching = false;
let isPlaybackPending = false;
let playbackStatus = null;
let progressTimerId = null;
let isProgressScrubbing = false;
let progressCommitTimerId = null;
let progressSeekRequestId = 0;
let pendingPlaylistTrack = null;
let playlistEditingId = null;

const elements = {
  form: document.querySelector('#searchForm'),
  input: document.querySelector('#searchInput'),
  nowPlaying: document.querySelector('.now-playing'),
  cover: document.querySelector('#cover'),
  status: document.querySelector('#status'),
  title: document.querySelector('#title'),
  artist: document.querySelector('#artist'),
  message: document.querySelector('#message'),
  progressBar: document.querySelector('#progressBar'),
  progressElapsed: document.querySelector('#progressElapsed'),
  progressDuration: document.querySelector('#progressDuration'),
  searchButton: document.querySelector('#searchButton'),
  play: document.querySelector('#playButton'),
  prev: document.querySelector('#prevButton'),
  next: document.querySelector('#nextButton'),
  favorite: document.querySelector('#favoriteButton'),
  openTrack: document.querySelector('#openTrackButton'),
  repeat: document.querySelector('#repeatButton'),
  clearQueue: document.querySelector('#clearQueueButton'),
  clearSearch: document.querySelector('#clearSearchButton'),
  addAllSearch: document.querySelector('#addAllSearchButton'),
  clearFavorites: document.querySelector('#clearFavoritesButton'),
  clearRecent: document.querySelector('#clearRecentButton'),
  playlistCreateForm: document.querySelector('#playlistCreateForm'),
  playlistName: document.querySelector('#playlistNameInput'),
  playlistSave: document.querySelector('#playlistSaveButton'),
  playlistCancelEdit: document.querySelector('#playlistCancelEditButton'),
  playlistSelect: document.querySelector('#playlistSelect'),
  playPlaylist: document.querySelector('#playPlaylistButton'),
  renamePlaylist: document.querySelector('#renamePlaylistButton'),
  deletePlaylist: document.querySelector('#deletePlaylistButton'),
  playlistDialog: document.querySelector('#playlistDialog'),
  playlistTrackTitle: document.querySelector('#playlistTrackTitle'),
  playlistTarget: document.querySelector('#playlistTargetSelect'),
  playlistNewName: document.querySelector('#playlistNewName'),
  confirmPlaylistAdd: document.querySelector('#confirmPlaylistAddButton'),
  volumeButton: document.querySelector('#volumeButton'),
  volumePopover: document.querySelector('#volumePopover'),
  volume: document.querySelector('#volumeSlider'),
  volumeValue: document.querySelector('#volumeValue'),
  openBilibili: document.querySelector('#openBilibili'),
  addCurrentTab: document.querySelector('#addCurrentTabButton'),
  tabs: [...document.querySelectorAll('.tab')],
  counts: {
    queue: document.querySelector('#queueCount'),
    search: document.querySelector('#searchCount'),
    favorites: document.querySelector('#favoritesCount'),
    recent: document.querySelector('#recentCount'),
    playlists: document.querySelector('#playlistsCount')
  },
  panels: {
    queue: document.querySelector('#queuePanel'),
    search: document.querySelector('#searchPanel'),
    favorites: document.querySelector('#favoritesPanel'),
    recent: document.querySelector('#recentPanel'),
    playlists: document.querySelector('#playlistsPanel')
  },
  lists: {
    queue: document.querySelector('#queueList'),
    search: document.querySelector('#searchList'),
    favorites: document.querySelector('#favoritesList'),
    recent: document.querySelector('#recentList'),
    playlists: document.querySelector('#playlistList')
  }
};

init();

async function init() {
  state = hydrateState(await loadState(createInitialState()));
  bindEvents();
  subscribeState((nextState) => {
    state = hydrateState(nextState);
    render();
  }, createInitialState());
  render();
}

function bindEvents() {
  elements.form.addEventListener('submit', handleSearch);
  elements.play.addEventListener('click', togglePlayback);
  elements.prev.addEventListener('click', () => moveAndPlay(previousTrack));
  elements.next.addEventListener('click', () => moveAndPlay(nextTrack));
  elements.favorite.addEventListener('click', toggleSelectedFavorite);
  elements.openTrack.addEventListener('click', openSelectedTrack);
  elements.repeat.addEventListener('click', cycleRepeatMode);
  elements.clearQueue.addEventListener('click', clearQueuedTracks);
  elements.clearSearch.addEventListener('click', clearSearchResults);
  elements.addAllSearch.addEventListener('click', addAllSearchResults);
  elements.clearFavorites.addEventListener('click', clearFavorites);
  elements.clearRecent.addEventListener('click', clearRecentHistory);
  elements.playlistCreateForm.addEventListener('submit', handlePlaylistForm);
  elements.playlistCancelEdit.addEventListener('click', cancelPlaylistEdit);
  elements.playlistSelect.addEventListener('change', handlePlaylistSelection);
  elements.playPlaylist.addEventListener('click', playSelectedPlaylist);
  elements.renamePlaylist.addEventListener('click', startPlaylistRename);
  elements.deletePlaylist.addEventListener('click', deleteSelectedPlaylist);
  elements.confirmPlaylistAdd.addEventListener('click', confirmPlaylistAdd);
  elements.playlistDialog.addEventListener('close', resetPlaylistDialog);
  elements.volumeButton.addEventListener('click', toggleVolumePopover);
  elements.volume.addEventListener('input', handleVolumeInput);
  elements.progressBar.addEventListener('input', handleProgressPreview);
  elements.progressBar.addEventListener('change', handleProgressCommit);
  elements.openBilibili.addEventListener('click', openBilibiliSearch);
  elements.addCurrentTab.addEventListener('click', addCurrentBilibiliTab);
  document.addEventListener('keydown', handleKeyboardShortcuts);
  document.addEventListener('click', handleDocumentClick);

  elements.tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      activeTab = tab.dataset.tab;
      render();
    });
  });
}

async function handleKeyboardShortcuts(event) {
  if (event.key === 'Escape' && !elements.volumePopover.hidden) {
    closeVolumePopover();
    return;
  }
  if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if (isTypingTarget(event.target)) return;

  switch (event.key) {
    case ' ':
      if (elements.play.disabled) return;
      event.preventDefault();
      await togglePlayback();
      break;
    case 'ArrowLeft':
      if (elements.prev.disabled) return;
      event.preventDefault();
      await moveAndPlay(previousTrack);
      break;
    case 'ArrowRight':
      if (elements.next.disabled) return;
      event.preventDefault();
      await moveAndPlay(nextTrack);
      break;
  }
}

function isTypingTarget(target) {
  return Boolean(target?.closest?.('input, textarea, select, button, [contenteditable="true"]'));
}
async function handleSearch(event) {
  event.preventDefault();
  if (isSearching) return;

  const query = elements.input.value.trim();
  if (!query) return;

  isSearching = true;
  updateSearchBusy(true);
  setMessage('正在搜索...');

  try {
    const response = await sendMessage({ type: 'SEARCH_BILIBILI', query });
    if (!response.ok) {
      setMessage(response.error || '搜索失败');
      activeTab = 'search';
      render();
      return;
    }

    state = setSearchResults(state, response.tracks);
    activeTab = 'search';
    await persist();
    setMessage(response.tracks.length ? `找到 ${response.tracks.length} 首歌曲` : '没有找到结果');
  } finally {
    isSearching = false;
    updateSearchBusy(false);
  }
}

async function togglePlayback() {
  if (state.isPlaying) {
    await runPlaybackRequest(async () => {
      const response = await sendMessage({ type: 'CONTROL_PLAYBACK', action: 'pause' });
      if (!response.ok) {
        setMessage(response.error || '暂停失败');
        return;
      }

      updatePlaybackStatus(response);
      state = setPlaying(state, false);
      await persist();
      setMessage('已暂停');
    });
    return;
  }

  if (canResumeSelectedTrack()) {
    await resumeSelectedTrack();
    return;
  }

  await playSelectedTrack();
}

function canResumeSelectedTrack() {
  const track = getSelectedTrack(state);
  return Boolean(track && playbackStatus?.trackId === track.id);
}

async function resumeSelectedTrack() {
  const track = getSelectedTrack(state);
  if (!track) return;

  await runPlaybackRequest(async () => {
    const response = await sendMessage({ type: 'CONTROL_PLAYBACK', action: 'play' });
    if (!response.ok) {
      setMessage(response.error || '继续播放失败');
      return;
    }

    updatePlaybackStatus(response);
    state = setPlaying(markRecentlyPlayed(state, track), true);
    await persist();
    setMessage('已继续后台播放');
  });
}

async function playSelectedTrack(nextState = state) {
  const track = getSelectedTrack(nextState);
  if (!track) {
    setMessage('请先选择一首歌曲');
    return;
  }

  await runPlaybackRequest(async () => {
    const response = await sendMessage({ type: 'PLAY_TRACK', track, volume: nextState.volume });
    if (!response.ok) {
      if (nextState === state || !state.isPlaying) {
        state = setPlaying(nextState, false);
        await persist();
      }
      setMessage(response.error || '播放失败');
      return;
    }

    if (!updatePlaybackStatus(response, nextState)) {
      state = setPlaying(nextState, false);
      await persist();
      setMessage('后台播放状态与所选歌曲不一致');
      return;
    }

    state = setPlaying(markRecentlyPlayed(nextState, track), true);
    await persist();
    setMessage('已开始后台播放');
  });
}

async function runPlaybackRequest(callback) {
  if (isPlaybackPending) return false;

  isPlaybackPending = true;
  updatePlaybackBusy(true);
  try {
    await callback();
    return true;
  } finally {
    isPlaybackPending = false;
    updatePlaybackBusy(false);
  }
}

async function moveAndPlay(move) {
  await playSelectedTrack(move(state));
}

function openSelectedTrack() {
  openTrackSource(getSelectedTrack(state));
}

async function cycleRepeatMode() {
  const currentIndex = Math.max(0, PLAY_MODE_ORDER.indexOf(state.playMode));
  const nextMode = PLAY_MODE_ORDER[(currentIndex + 1) % PLAY_MODE_ORDER.length];
  const nextState = nextMode === 'shuffle' ? shuffleQueue(state) : state;
  state = setPlayMode(nextState, nextMode);
  await persist();
  setMessage(`播放模式：${PLAY_MODES[nextMode].label}`);
}

function toggleVolumePopover() {
  const shouldOpen = elements.volumePopover.hidden;
  elements.volumePopover.hidden = !shouldOpen;
  elements.volumeButton.setAttribute('aria-expanded', String(shouldOpen));
  if (shouldOpen) elements.volume.focus();
}

function closeVolumePopover() {
  elements.volumePopover.hidden = true;
  elements.volumeButton.setAttribute('aria-expanded', 'false');
}

function handleDocumentClick(event) {
  if (!event.target.closest('.volume-control')) closeVolumePopover();
}

async function toggleSelectedFavorite() {
  const track = getSelectedTrack(state);
  if (!track) return;
  state = toggleFavorite(state, track.id);
  await persist();
}

async function handleVolumeInput(event) {
  const nextState = setVolume(state, Number(event.target.value) / 100);
  let response = null;
  if (state.isPlaying) {
    response = await sendMessage({ type: 'CONTROL_PLAYBACK', action: 'volume', volume: nextState.volume });
    if (!response.ok) {
      render();
      setMessage(response.error || '音量调整失败');
      return;
    }
  }

  updatePlaybackStatus(response);
  state = nextState;
  await persist();
}

function handleProgressPreview(event) {
  const targetTime = progressTimeFromValue(event.target.value);
  if (targetTime === null) return;
  isProgressScrubbing = true;
  elements.progressElapsed.textContent = formatTime(targetTime);
  clearTimeout(progressCommitTimerId);
  progressCommitTimerId = setTimeout(() => {
    progressCommitTimerId = null;
    void commitProgressSeek(targetTime);
  }, 180);
}

async function handleProgressCommit(event) {
  clearTimeout(progressCommitTimerId);
  progressCommitTimerId = null;
  const targetTime = progressTimeFromValue(event.target.value);
  if (targetTime === null) {
    isProgressScrubbing = false;
    renderNowPlaying();
    return;
  }

  await commitProgressSeek(targetTime);
}

async function commitProgressSeek(targetTime) {
  const requestId = ++progressSeekRequestId;
  isProgressScrubbing = true;
  const response = await sendMessage({ type: 'CONTROL_PLAYBACK', action: 'seek', currentTime: targetTime });
  if (requestId !== progressSeekRequestId) return;
  isProgressScrubbing = false;
  if (!response.ok) {
    renderNowPlaying();
    setMessage(response.error || '进度跳转失败');
    return;
  }

  updatePlaybackStatus(response);
  renderNowPlaying();
  setMessage(`已跳转到 ${formatTime(response.status?.currentTime)}`);
}

function progressTimeFromValue(value) {
  const duration = playbackStatus?.duration;
  if (!Number.isFinite(duration) || duration <= 0) return null;
  return (Math.min(100, Math.max(0, Number(value) || 0)) / 100) * duration;
}
async function addCurrentBilibiliTab() {
  const response = await sendMessage({ type: 'GET_CURRENT_TAB_TRACK' });
  if (!response.ok) {
    setMessage(response.error || '请先打开一个哔哩哔哩视频页面');
    return;
  }
  state = addToQueue(state, response.track);
  activeTab = 'queue';
  await persist();
  setMessage('当前视频已加入播放队列');
}

async function chooseTrack(track, shouldPlay = false) {
  const nextState = selectTrack(addToQueue(state, track), track.id);
  if (shouldPlay) {
    await playSelectedTrack(nextState);
    return;
  }

  state = nextState;
  await persist();
}

async function clearFavorites() {
  if (!state.favoriteIds.length) return;
  state = clearFavoriteTracks(state);
  await persist();
  setMessage('收藏已清空');
}

async function clearRecentHistory() {
  if (!state.recentTrackIds.length) return;
  state = clearRecentTracks(state);
  await persist();
  setMessage('最近播放已清空');
}

async function handlePlaylistForm(event) {
  event.preventDefault();
  const name = elements.playlistName.value.trim();
  if (!name) return;

  if (playlistEditingId) {
    state = renamePlaylist(state, playlistEditingId, name);
    setMessage('歌单已重命名');
  } else {
    state = createPlaylist(state, name, createPlaylistId());
    setMessage('歌单已创建');
  }
  cancelPlaylistEdit();
  await persist();
}

function cancelPlaylistEdit() {
  playlistEditingId = null;
  elements.playlistCreateForm.reset();
  elements.playlistName.placeholder = '新建歌单名称';
  elements.playlistSave.textContent = '+';
  elements.playlistSave.title = '新建歌单';
  elements.playlistSave.setAttribute('aria-label', '新建歌单');
  elements.playlistCancelEdit.hidden = true;
}

async function handlePlaylistSelection(event) {
  state = selectPlaylist(state, event.target.value);
  await persist();
}

async function playSelectedPlaylist() {
  const tracks = getPlaylistTracks(state);
  if (!tracks.length) return;
  const nextState = tracks.reduce((current, track) => addToQueue(current, track), state);
  await playSelectedTrack(selectTrack(nextState, tracks[0].id));
}

function startPlaylistRename() {
  const playlist = state.playlists.find((item) => item.id === state.selectedPlaylistId);
  if (!playlist) return;
  playlistEditingId = playlist.id;
  elements.playlistName.value = playlist.name;
  elements.playlistName.placeholder = '输入新名称';
  elements.playlistSave.textContent = '\u2713';
  elements.playlistSave.title = '保存名称';
  elements.playlistSave.setAttribute('aria-label', '保存名称');
  elements.playlistCancelEdit.hidden = false;
  elements.playlistName.focus();
  elements.playlistName.select();
}

async function deleteSelectedPlaylist() {
  const playlist = state.playlists.find((item) => item.id === state.selectedPlaylistId);
  if (!playlist || !globalThis.confirm(`删除歌单“${playlist.name}”？`)) return;
  state = removePlaylist(state, playlist.id);
  cancelPlaylistEdit();
  await persist();
  setMessage('歌单已删除');
}

function openPlaylistDialog(track) {
  pendingPlaylistTrack = track;
  elements.playlistTrackTitle.textContent = track.title;
  elements.playlistNewName.value = '';
  fillPlaylistOptions(elements.playlistTarget);
  if (state.selectedPlaylistId) elements.playlistTarget.value = state.selectedPlaylistId;
  elements.playlistDialog.showModal();
}

async function confirmPlaylistAdd() {
  if (!pendingPlaylistTrack) return;
  const newName = elements.playlistNewName.value.trim();
  if (newName) state = createPlaylist(state, newName, createPlaylistId());
  const playlistId = newName ? state.selectedPlaylistId : elements.playlistTarget.value;
  if (!playlistId) {
    setMessage('请先选择或新建歌单');
    return;
  }
  state = addTrackToPlaylist(state, playlistId, pendingPlaylistTrack);
  activeTab = 'playlists';
  elements.playlistDialog.close();
  await persist();
  setMessage('已加入歌单');
}

function resetPlaylistDialog() {
  pendingPlaylistTrack = null;
  elements.playlistNewName.value = '';
}

function createPlaylistId() {
  return `playlist-${globalThis.crypto?.randomUUID?.() || Date.now()}`;
}

async function removeFromSelectedPlaylist(trackId) {
  state = removeTrackFromPlaylist(state, state.selectedPlaylistId, trackId);
  await persist();
  setMessage('已从歌单移除');
}

async function addAllSearchResults() {
  if (!state.searchResults.length) return;
  const initialQueueLength = state.queue.length;
  state = state.searchResults.reduce((nextState, track) => addToQueue(nextState, track), state);
  const addedCount = state.queue.length - initialQueueLength;
  activeTab = 'queue';
  await persist();
  setMessage(`已将 ${addedCount} 首歌曲加入播放队列`);
}

async function clearSearchResults() {
  if (!state.searchResults.length) return;
  state = setSearchResults(state, []);
  await persist();
  setMessage('搜索结果已清空');
}

async function clearQueuedTracks() {
  if (!state.queue.length) return;
  if (state.isPlaying) {
    const response = await sendMessage({ type: 'CONTROL_PLAYBACK', action: 'pause' });
    if (!response.ok) {
      setMessage(response.error || '清空播放队列失败');
      return;
    }
  }

  state = clearQueue(state);
  await persist();
  setMessage('播放队列已清空');
}
async function moveQueuedTrack(trackId, direction) {
  state = moveQueueItem(state, trackId, direction);
  await persist();
}
async function removeQueuedTrack(trackId) {
  const wasSelected = state.selectedTrackId === trackId;
  const wasPlaying = state.isPlaying;
  const nextState = removeFromQueue(state, trackId);

  if (wasSelected && wasPlaying) {
    const nextTrack = getSelectedTrack(nextState);
    if (nextTrack) {
      const response = await sendMessage({ type: 'PLAY_TRACK', track: nextTrack, volume: state.volume });
      if (!response.ok) {
        setMessage(response.error || '移除失败');
        return;
      }

      state = setPlaying(markRecentlyPlayed(nextState, nextTrack), true);
      await persist();
      setMessage('正在后台播放下一首');
      return;
    }

    const response = await sendMessage({ type: 'CONTROL_PLAYBACK', action: 'pause' });
    if (!response.ok) {
      setMessage(response.error || '移除失败');
      return;
    }
  }

  state = nextState;
  await persist();
  setMessage('已从播放队列移除');
}

async function queueTrack(track) {
  state = addToQueue(state, track);
  activeTab = 'queue';
  await persist();
  setMessage('已加入播放队列');
}

function openTrackSource(track) {
  if (!track?.url) return;
  globalThis.chrome?.tabs?.create({ url: track.url });
}

function openBilibiliSearch() {
  const query = elements.input.value.trim();
  const url = query
    ? `https://search.bilibili.com/all?keyword=${encodeURIComponent(query)}`
    : 'https://www.bilibili.com';
  globalThis.chrome?.tabs?.create({ url });
}

async function persist() {
  await saveState(state);
  render();
}

function render() {
  renderNowPlaying();
  renderTabs();
  renderTabCounts();
  renderListControls();
  renderList('queue', state.queue, '播放队列为空');
  renderList('search', state.searchResults, '可用关键词、BV/av号或链接搜索');
  renderList('favorites', getFavoriteTracks(state), '还没有收藏歌曲');
  renderList('recent', getRecentTracks(state), '还没有最近播放');
  renderList('playlists', getPlaylistTracks(state), '当前歌单还没有歌曲');
  renderPlaylistControls();
}

function renderNowPlaying() {
  const track = getSelectedTrack(state);
  const hasTrack = Boolean(track);
  const isActuallyPlaying = state.isPlaying && hasTrack;
  const queuePosition = formatQueuePosition(state, track);
  elements.nowPlaying.classList.toggle('is-playing', isActuallyPlaying);
  setImageSource(elements.cover, track?.cover);
  elements.title.textContent = track?.title || '选择一段哔哩哔哩视频作为音乐';
  elements.artist.textContent = track?.artist || '搜索并加入播放队列即可开始';
  elements.status.textContent = isActuallyPlaying ? `正在播放 ${queuePosition}` : hasTrack ? `已暂停 ${queuePosition}` : '就绪';
  elements.play.textContent = isActuallyPlaying ? '\u23f8' : '\u25b6';
  elements.play.setAttribute('aria-label', isActuallyPlaying ? '暂停' : '播放');
  elements.play.title = isActuallyPlaying ? '暂停' : '播放';
  elements.play.disabled = !hasTrack || isPlaybackPending;
  elements.favorite.textContent = track && state.favoriteIds.includes(track.id) ? '\u2665' : '\u2661';
  elements.favorite.disabled = !hasTrack;
  elements.openTrack.disabled = !hasTrack;
  const repeatMode = PLAY_MODES[state.playMode] ? state.playMode : 'sequence';
  const repeatPresentation = PLAY_MODES[repeatMode];
  elements.repeat.textContent = repeatPresentation.icon;
  elements.repeat.classList.toggle('is-active', repeatMode !== 'sequence');
  elements.repeat.setAttribute('aria-pressed', String(repeatMode !== 'sequence'));
  elements.repeat.setAttribute('aria-label', `播放模式：${repeatPresentation.label}`);
  elements.repeat.title = `播放模式：${repeatPresentation.label}`;
  elements.repeat.disabled = !hasTrack;
  elements.prev.disabled = state.queue.length < 2 || isPlaybackPending;
  elements.next.disabled = state.queue.length < 2 || isPlaybackPending;
  elements.clearQueue.disabled = state.queue.length === 0;
  elements.volume.value = Math.round((state.volume ?? 0.8) * 100);
  elements.volumeValue.textContent = `${elements.volume.value}%`;
  elements.volumeButton.textContent = state.volume === 0 ? '\ud83d\udd07\ufe0e' : state.volume <= 0.5 ? '\ud83d\udd09\ufe0e' : '\ud83d\udd0a\ufe0e';
  elements.volumeButton.title = `音量：${elements.volume.value}%`;
  elements.volumeButton.setAttribute('aria-label', elements.volumeButton.title);
  renderProgress(hasTrack);
  syncProgressPolling(isActuallyPlaying);
}

function formatQueuePosition(currentState, track) {
  if (!track) return '';
  const index = currentState.queue.findIndex((item) => item.id === track.id);
  return index === -1 ? '' : `第 ${index + 1} / ${currentState.queue.length} 首`;
}

function renderProgress(hasTrack) {
  const status = hasTrack && isSelectedPlaybackStatus(playbackStatus) ? playbackStatus : null;
  const currentTime = status?.currentTime;
  const duration = status?.duration;
  const hasDuration = Number.isFinite(duration) && duration > 0;
  elements.progressBar.disabled = !hasTrack || !hasDuration;
  elements.progressDuration.textContent = hasDuration ? formatTime(duration) : '0:00';
  if (isProgressScrubbing) return;
  const percent = hasDuration && Number.isFinite(currentTime) ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  elements.progressBar.value = String(percent);
  elements.progressElapsed.textContent = formatTime(currentTime);
}

function syncProgressPolling(shouldPoll) {
  if (shouldPoll && !progressTimerId) {
    progressTimerId = setInterval(refreshPlaybackStatus, 1000);
    return;
  }
  if (!shouldPoll && progressTimerId) {
    clearInterval(progressTimerId);
    progressTimerId = null;
  }
}

async function refreshPlaybackStatus() {
  const response = await sendMessage({ type: 'GET_PLAYBACK_STATUS' });
  if (!response.ok) {
    state = setPlaying(state, false);
    await persist();
    setMessage(response.error || '后台播放器不可用');
    return;
  }
  if (!updatePlaybackStatus(response)) {
    state = setPlaying(state, false);
    await persist();
    setMessage('后台播放器已切换到其他歌曲');
    return;
  }
  renderNowPlaying();
}
function updatePlaybackStatus(response, currentState = state) {
  if (!response?.status) return false;
  if (!isSelectedPlaybackStatus(response.status, currentState)) {
    playbackStatus = null;
    return false;
  }
  playbackStatus = response.status;
  return true;
}

function isSelectedPlaybackStatus(status, currentState = state) {
  const track = getSelectedTrack(currentState);
  return Boolean(status && track && status.trackId === track.id);
}

function formatTime(seconds) {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const minutes = Math.floor(total / 60);
  const rest = String(total % 60).padStart(2, '0');
  return `${minutes}:${rest}`;
}

function formatSegmentLabel(track) {
  const startTime = Number(track?.startTime);
  const endTime = Number(track?.endTime);
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) return '';
  return `片段 ${formatTime(startTime)}-${formatTime(endTime)}`;
}
function renderTabs() {
  elements.tabs.forEach((tab) => {
    const isActive = tab.dataset.tab === activeTab;
    tab.classList.toggle('is-active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
  });
  Object.entries(elements.panels).forEach(([name, panel]) => {
    panel.classList.toggle('is-active', name === activeTab);
    panel.hidden = name !== activeTab;
  });
}

function renderTabCounts() {
  elements.counts.queue.textContent = state.queue.length;
  elements.counts.search.textContent = state.searchResults.length;
  elements.counts.favorites.textContent = getFavoriteTracks(state).length;
  elements.counts.recent.textContent = getRecentTracks(state).length;
  elements.counts.playlists.textContent = state.playlists.length;
}

function renderPlaylistControls() {
  fillPlaylistOptions(elements.playlistSelect);
  if (state.selectedPlaylistId) elements.playlistSelect.value = state.selectedPlaylistId;
  const hasPlaylist = state.playlists.length > 0;
  const hasTracks = getPlaylistTracks(state).length > 0;
  elements.playlistSelect.disabled = !hasPlaylist;
  elements.playPlaylist.disabled = !hasTracks;
  elements.renamePlaylist.disabled = !hasPlaylist;
  elements.deletePlaylist.disabled = !hasPlaylist;
}

function fillPlaylistOptions(select) {
  select.textContent = '';
  if (!state.playlists.length) {
    select.append(new Option('还没有歌单', ''));
    return;
  }
  state.playlists.forEach((playlist) => select.append(new Option(`${playlist.name} (${playlist.trackIds.length})`, playlist.id)));
}

function renderListControls() {
  elements.clearSearch.disabled = state.searchResults.length === 0;
  elements.addAllSearch.disabled = state.searchResults.length === 0;
  elements.clearFavorites.disabled = state.favoriteIds.length === 0;
  elements.clearRecent.disabled = state.recentTrackIds.length === 0;
}

function renderList(name, tracks, emptyText) {
  const list = elements.lists[name];
  list.textContent = '';

  if (!tracks.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = emptyText;
    list.append(empty);
    return;
  }

  tracks.forEach((track, index) => list.append(createTrackCard(track, name, index, tracks)));
}

function createTrackCard(track, source, index, tracks) {
  const card = document.createElement('article');
  card.className = `track-card${source === 'queue' ? ' is-queue' : ''}${track.id === state.selectedTrackId ? ' is-selected' : ''}`;

  const image = document.createElement('img');
  image.alt = '';
  setImageSource(image, track.cover);

  const meta = document.createElement('button');
  meta.className = 'track-meta';
  meta.type = 'button';
  meta.addEventListener('click', () => chooseTrack(track, true));
  meta.innerHTML = `<strong></strong><span></span>`;
  meta.querySelector('strong').textContent = track.title;
  meta.querySelector('span').textContent = [track.artist, track.duration, formatSegmentLabel(track)].filter(Boolean).join(' - ');

  const actions = document.createElement('div');
  actions.className = 'track-actions';
  const queued = state.queue.some((item) => item.id === track.id);
  const favoriteButton = actionButton(state.favoriteIds.includes(track.id) ? '\u2665' : '\u2661', '收藏', async () => {
    state = toggleFavorite(state, track.id);
    await persist();
  });

  if (source === 'queue') {
    actions.append(
      actionButton('\u25b6', '播放', () => chooseTrack(track, true)),
      favoriteButton,
      createTrackMenu([
        { label: '加入歌单', onClick: () => openPlaylistDialog(track) },
        { label: '打开源视频', onClick: () => openTrackSource(track) },
        { label: '上移', disabled: index === 0, onClick: () => moveQueuedTrack(track.id, -1) },
        { label: '下移', disabled: index === tracks.length - 1, onClick: () => moveQueuedTrack(track.id, 1) },
        { label: '移除', danger: true, onClick: () => removeQueuedTrack(track.id) }
      ])
    );
  } else if (source === 'playlists') {
    actions.append(
      actionButton('\u25b6', '播放', () => chooseTrack(track, true)),
      favoriteButton,
      createTrackMenu([
        { label: '打开源视频', onClick: () => openTrackSource(track) },
        { label: '移出歌单', danger: true, onClick: () => removeFromSelectedPlaylist(track.id) }
      ])
    );
  } else {
    const addButton = actionButton('+', queued ? '已在播放队列中' : '加入播放队列', () => queueTrack(track));
    addButton.disabled = queued;
    actions.append(
      addButton,
      actionButton('\u266b', '加入歌单', () => openPlaylistDialog(track)),
      favoriteButton,
      actionButton('\u2197', '在哔哩哔哩中打开', () => openTrackSource(track))
    );
  }

  card.append(image, meta, actions);
  return card;
}

function createTrackMenu(items) {
  const menu = document.createElement('details');
  menu.className = 'track-menu';
  const summary = document.createElement('summary');
  summary.textContent = '\u22ef';
  summary.title = '更多操作';
  summary.setAttribute('aria-label', '更多操作');

  const panel = document.createElement('div');
  panel.className = 'track-menu-panel';
  items.forEach(({ label, disabled, danger, onClick }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.disabled = Boolean(disabled);
    button.classList.toggle('is-danger', Boolean(danger));
    button.addEventListener('click', async () => {
      menu.open = false;
      await onClick();
    });
    panel.append(button);
  });

  menu.append(summary, panel);
  return menu;
}

function actionButton(text, label, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', onClick);
  return button;
}

function updateSearchBusy(isBusy) {
  elements.searchButton.disabled = isBusy;
  elements.input.setAttribute('aria-busy', String(isBusy));
}

function updatePlaybackBusy(isBusy) {
  isPlaybackPending = isBusy;
  renderNowPlaying();
}
function setMessage(text) {
  elements.message.textContent = text || '';
}

function setImageSource(image, src) {
  image.src = src || DEFAULT_COVER;
}

function sendMessage(message) {
  if (!globalThis.chrome?.runtime?.sendMessage) {
    return Promise.resolve({ ok: false, error: '请在 Chrome 扩展中使用' });
  }
  return globalThis.chrome.runtime.sendMessage(message).catch((error) => ({
    ok: false,
    error: error?.message || '扩展后台服务不可用'
  }));
}
