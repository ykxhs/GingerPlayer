const MAX_RECENT_TRACKS = 20;
const PLAY_MODES = new Set(['sequence', 'queue', 'one', 'shuffle']);

export function createInitialState() {
  return {
    queue: [],
    favoriteIds: [],
    recentTrackIds: [],
    playlists: [],
    selectedPlaylistId: null,
    searchResults: [],
    tracksById: {},
    selectedTrackId: null,
    isPlaying: false,
    playMode: 'sequence',
    repeatQueue: false,
    repeatOne: false,
    volume: 0.8,
    error: ''
  };
}

export function hydrateState(rawState = {}) {
  const base = { ...createInitialState(), ...(isPlainObject(rawState) ? rawState : {}) };
  const queue = normalizeTrackList(base.queue);
  const searchResults = normalizeTrackList(base.searchResults);
  const savedTracks = normalizeTrackList(Object.values(isPlainObject(base.tracksById) ? base.tracksById : {}));
  const tracksById = rememberTracks({ tracksById: {} }, [...savedTracks, ...searchResults, ...queue]);
  const favoriteIds = normalizeIdList(base.favoriteIds).filter((id) => tracksById[id]);
  const recentTrackIds = normalizeIdList(base.recentTrackIds).filter((id) => tracksById[id]);
  const playlists = normalizePlaylists(base.playlists, tracksById);
  const selectedPlaylistId = playlists.some((playlist) => playlist.id === base.selectedPlaylistId)
    ? base.selectedPlaylistId
    : playlists[0]?.id || null;
  const selectedTrackId = queue.some((track) => track.id === base.selectedTrackId) ? base.selectedTrackId : null;
  const legacyMode = base.repeatOne ? 'one' : base.repeatQueue ? 'queue' : 'sequence';
  const playMode = PLAY_MODES.has(rawState?.playMode) ? rawState.playMode : legacyMode;

  return {
    ...base,
    queue,
    favoriteIds,
    recentTrackIds,
    playlists,
    selectedPlaylistId,
    searchResults,
    tracksById,
    selectedTrackId,
    playMode,
    repeatQueue: playMode === 'queue' || playMode === 'shuffle',
    repeatOne: playMode === 'one',
    isPlaying: Boolean(base.isPlaying && selectedTrackId)
  };
}

export function normalizeTrack(raw = {}) {
  raw = raw || {};
  const id = normalizeTrackId(raw);
  const title = stripHtml(raw.title || raw.name || '未命名歌曲');
  const artist = stripHtml(raw.artist || raw.author || raw.owner?.name || '哔哩哔哩');
  const cover = normalizeCover(raw.cover || raw.pic || raw.thumbnail || '');
  const startTime = normalizeSegmentTime(raw.startTime);
  const endTime = normalizeSegmentTime(raw.endTime);
  const hasSegment = Number.isFinite(startTime) || Number.isFinite(endTime);
  const segmentDuration = Number.isFinite(startTime) && Number.isFinite(endTime) && endTime > startTime ? endTime - startTime : null;
  const duration = segmentDuration ? normalizeDuration(segmentDuration) : normalizeDuration(raw.duration || raw.length || '');
  const url = raw.url || (id ? `https://www.bilibili.com/video/${id}` : '');
  const track = { id, title, artist, cover, duration, url };

  if (hasSegment) {
    if (Number.isFinite(startTime)) track.startTime = startTime;
    if (Number.isFinite(endTime) && (!Number.isFinite(startTime) || endTime > startTime)) track.endTime = endTime;
  }

  return track;
}


function normalizeSegmentTime(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;

  const raw = String(value).trim();
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.max(0, Math.floor(Number(raw)));

  const parts = raw.split(':').map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part) || part < 0) || parts.length < 2 || parts.length > 3) return null;

  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  return Math.floor(seconds);
}
function normalizeTrackId(raw) {
  const rawId = String(raw.id || '').trim();
  if (/^(BV[0-9A-Za-z]+|av\d+)$/i.test(rawId)) return normalizePlayableId(rawId);

  const bvid = normalizePlayableId(String(raw.bvid || '').trim());
  if (/^BV[0-9A-Za-z]+$/.test(bvid)) return bvid;

  const aid = String(raw.aid || '').replace(/^av/i, '').trim();
  if (/^\d+$/.test(aid)) return `av${aid}`;

  return '';
}

function normalizePlayableId(id) {
  const prefix = id.slice(0, 2).toLowerCase();
  if (prefix === 'bv') return `BV${id.slice(2)}`;
  if (prefix === 'av') return `av${id.slice(2)}`;
  return id;
}

export function addToQueue(state, rawTrack) {
  const track = normalizeTrack(rawTrack);
  if (!track.id) return state;

  const exists = state.queue.some((item) => item.id === track.id);
  const queue = exists ? state.queue : [...state.queue, track];

  return {
    ...state,
    queue,
    tracksById: rememberTracks(state, [track]),
    selectedTrackId: state.selectedTrackId || track.id,
    error: ''
  };
}

export function createPlaylist(state, name, id = `playlist-${Date.now()}`) {
  const playlist = {
    id: String(id || '').trim(),
    name: String(name || '').trim(),
    trackIds: []
  };
  if (!playlist.id || !playlist.name || state.playlists?.some((item) => item.id === playlist.id)) return state;

  return {
    ...state,
    playlists: [...(state.playlists || []), playlist],
    selectedPlaylistId: playlist.id
  };
}

export function renamePlaylist(state, playlistId, name) {
  const normalizedName = String(name || '').trim();
  if (!normalizedName || !state.playlists?.some((playlist) => playlist.id === playlistId)) return state;

  return {
    ...state,
    playlists: state.playlists.map((playlist) => (
      playlist.id === playlistId ? { ...playlist, name: normalizedName } : playlist
    ))
  };
}

export function removePlaylist(state, playlistId) {
  if (!state.playlists?.some((playlist) => playlist.id === playlistId)) return state;
  const playlists = state.playlists.filter((playlist) => playlist.id !== playlistId);
  return {
    ...state,
    playlists,
    selectedPlaylistId: state.selectedPlaylistId === playlistId
      ? playlists[0]?.id || null
      : state.selectedPlaylistId
  };
}

export function selectPlaylist(state, playlistId) {
  if (!state.playlists?.some((playlist) => playlist.id === playlistId)) return state;
  return { ...state, selectedPlaylistId: playlistId };
}

export function addTrackToPlaylist(state, playlistId, rawTrack) {
  const track = normalizeTrack(rawTrack);
  if (!track.id || !state.playlists?.some((playlist) => playlist.id === playlistId)) return state;

  return {
    ...state,
    playlists: state.playlists.map((playlist) => (
      playlist.id !== playlistId || playlist.trackIds.includes(track.id)
        ? playlist
        : { ...playlist, trackIds: [...playlist.trackIds, track.id] }
    )),
    tracksById: rememberTracks(state, [track])
  };
}

export function removeTrackFromPlaylist(state, playlistId, trackId) {
  if (!state.playlists?.some((playlist) => playlist.id === playlistId)) return state;
  return {
    ...state,
    playlists: state.playlists.map((playlist) => (
      playlist.id === playlistId
        ? { ...playlist, trackIds: playlist.trackIds.filter((id) => id !== trackId) }
        : playlist
    ))
  };
}

export function getPlaylistTracks(state, playlistId = state.selectedPlaylistId) {
  const playlist = state.playlists?.find((item) => item.id === playlistId);
  return playlist ? playlist.trackIds.map((id) => findTrackById(state, id)).filter(Boolean) : [];
}

export function moveQueueItem(state, trackId, direction) {
  const fromIndex = state.queue.findIndex((track) => track.id === trackId);
  if (fromIndex === -1) return state;

  const toIndex = fromIndex + Math.sign(Number(direction) || 0);
  if (toIndex < 0 || toIndex >= state.queue.length || toIndex === fromIndex) return state;

  const queue = [...state.queue];
  const [track] = queue.splice(fromIndex, 1);
  queue.splice(toIndex, 0, track);
  return { ...state, queue };
}

export function shuffleQueue(state, random = Math.random) {
  if (state.queue.length < 2) return state;

  const queue = [...state.queue];
  for (let index = queue.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [queue[index], queue[swapIndex]] = [queue[swapIndex], queue[index]];
  }

  return { ...state, queue };
}
export function clearFavoriteTracks(state) {
  return { ...state, favoriteIds: [] };
}

export function clearRecentTracks(state) {
  return { ...state, recentTrackIds: [] };
}

export function clearQueue(state) {
  return {
    ...state,
    queue: [],
    selectedTrackId: null,
    isPlaying: false,
    error: ''
  };
}
export function removeFromQueue(state, trackId) {
  const removeIndex = state.queue.findIndex((track) => track.id === trackId);
  if (removeIndex === -1) return state;

  const queue = state.queue.filter((track) => track.id !== trackId);
  if (state.selectedTrackId !== trackId) {
    return { ...state, queue };
  }

  const nextTrack = queue[removeIndex] || queue[removeIndex - 1] || null;
  return {
    ...state,
    queue,
    selectedTrackId: nextTrack?.id || null,
    isPlaying: state.isPlaying && Boolean(nextTrack)
  };
}
export function toggleFavorite(state, trackId) {
  const favoriteIds = state.favoriteIds.includes(trackId)
    ? state.favoriteIds.filter((id) => id !== trackId)
    : [...state.favoriteIds, trackId];

  return { ...state, favoriteIds };
}

export function selectTrack(state, trackId) {
  if (!state.queue.some((track) => track.id === trackId)) return state;
  return { ...state, selectedTrackId: trackId, error: '' };
}

export function nextTrack(state) {
  return selectRelativeTrack(state, 1);
}

export function previousTrack(state) {
  return selectRelativeTrack(state, -1);
}

export function markRecentlyPlayed(state, rawTrack) {
  const track = normalizeTrack(rawTrack);
  if (!track.id) return state;

  const queue = state.queue.some((item) => item.id === track.id)
    ? state.queue
    : [...state.queue, track];
  const recentTrackIds = [
    track.id,
    ...state.recentTrackIds.filter((id) => id !== track.id)
  ].slice(0, MAX_RECENT_TRACKS);

  return { ...state, queue, recentTrackIds, tracksById: rememberTracks(state, [track]) };
}

export function finishSelectedTrack(state, endedTrackId = null) {
  if (endedTrackId && endedTrackId !== state.selectedTrackId) return state;

  const currentIndex = state.queue.findIndex((track) => track.id === state.selectedTrackId);
  if (currentIndex === -1) return { ...state, selectedTrackId: null, isPlaying: false };
  if (state.repeatOne) return { ...state, selectedTrackId: state.selectedTrackId, isPlaying: state.isPlaying };

  const nextTrack = state.queue[currentIndex + 1] || (state.repeatQueue ? state.queue[0] : null);
  return {
    ...state,
    selectedTrackId: nextTrack?.id || null,
    isPlaying: state.isPlaying && Boolean(nextTrack)
  };
}
export function setSearchResults(state, rawResults) {
  const searchResults = rawResults.map(normalizeTrack).filter((track) => track.id);
  return {
    ...state,
    searchResults,
    tracksById: rememberTracks(state, searchResults),
    error: ''
  };
}

export function setPlaying(state, isPlaying) {
  return { ...state, isPlaying: Boolean(isPlaying) };
}

export function setPlayMode(state, mode) {
  const playMode = PLAY_MODES.has(mode) ? mode : 'sequence';
  return {
    ...state,
    playMode,
    repeatQueue: playMode === 'queue' || playMode === 'shuffle',
    repeatOne: playMode === 'one'
  };
}

export function setRepeatQueue(state, repeatQueue) {
  if (repeatQueue) return setPlayMode(state, 'queue');
  return setPlayMode(state, state.repeatOne ? 'one' : 'sequence');
}

export function setRepeatOne(state, repeatOne) {
  if (repeatOne) return setPlayMode(state, 'one');
  return setPlayMode(state, state.repeatQueue ? 'queue' : 'sequence');
}

export function setVolume(state, volume) {
  const numeric = Number(volume);
  if (!Number.isFinite(numeric)) return state;
  return { ...state, volume: Math.min(1, Math.max(0, numeric)) };
}

export function getSelectedTrack(state) {
  return state.queue.find((track) => track.id === state.selectedTrackId) || null;
}

export function getFavoriteTracks(state) {
  return state.favoriteIds
    .map((id) => findTrackById(state, id))
    .filter(Boolean);
}

export function getRecentTracks(state) {
  return state.recentTrackIds
    .map((id) => findTrackById(state, id))
    .filter(Boolean);
}

function findTrackById(state, id) {
  return state.queue.find((track) => track.id === id)
    || state.searchResults.find((track) => track.id === id)
    || state.tracksById?.[id]
    || null;
}

function rememberTracks(state, tracks) {
  return tracks.reduce((tracksById, track) => {
    if (track.id) tracksById[track.id] = track;
    return tracksById;
  }, { ...(state.tracksById || {}) });
}

function selectRelativeTrack(state, offset) {
  if (state.queue.length === 0) return state;

  const currentIndex = Math.max(
    0,
    state.queue.findIndex((track) => track.id === state.selectedTrackId)
  );
  const nextIndex = (currentIndex + offset + state.queue.length) % state.queue.length;

  return selectTrack(state, state.queue[nextIndex].id);
}

function stripHtml(value) {
  return decodeHtmlEntities(String(value).replace(/<[^>]*>/g, '')).trim();
}

function decodeHtmlEntities(value) {
  const entities = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    '#39': "'"
  };

  return value.replace(/&([a-z]+|#39);/gi, (match, entity) => entities[entity.toLowerCase()] || match);
}

function normalizeTrackList(values) {
  if (!Array.isArray(values)) return [];
  return values.map(normalizeTrack).filter((track) => track.id);
}

function normalizeIdList(values) {
  if (!Array.isArray(values)) return [];
  return values.filter((id) => typeof id === 'string' && id.trim());
}

function normalizePlaylists(values, tracksById) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();

  return values.flatMap((value) => {
    if (!isPlainObject(value)) return [];
    const id = String(value.id || '').trim();
    const name = String(value.name || '').trim();
    if (!id || !name || seen.has(id)) return [];
    seen.add(id);
    return [{
      id,
      name,
      trackIds: [...new Set(normalizeIdList(value.trackIds))].filter((trackId) => tracksById[trackId])
    }];
  });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeDuration(value) {
  const numeric = Number(value);
  if (Number.isFinite(numeric) && String(value).trim() !== '') {
    const seconds = Math.max(0, Math.floor(numeric));
    const minutes = Math.floor(seconds / 60);
    const remaining = seconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
  }
  return String(value || '').trim();
}
function normalizeCover(value) {
  const url = String(value || '').trim();
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  if (/^http:\/\/[^/]*hdslb\.com\//i.test(url)) return url.replace(/^http:/i, 'https:');
  return url;
}
