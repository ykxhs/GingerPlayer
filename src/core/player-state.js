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
    playbackId: null,
    playbackPosition: 0,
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
  // Old installations identified every part of a video by the same bare BV/av ID.
  // Resolve the queue selection independently from saved library references.
  const queueIds = new Map();
  const savedIds = new Map();
  const searchIds = new Map();
  const restoreTrack = (ids) => (raw) => {
    // Before song metadata was separate, a direct track's artist was the uploader.
    const legacy = raw?.url && !Object.hasOwn(raw, 'videoTitle') && raw.id === normalizeSourceId(raw);
    if (legacy) {
      raw = raw.metadataEdited ? { ...raw, videoTitle: '' } : {
        ...raw,
        videoTitle: raw.title === raw.id ? '' : raw.title,
        uploader: raw.artist === '哔哩哔哩' ? '' : raw.artist,
        artist: '',
        title: ''
      };
    }
    const track = normalizeTrack(raw);
    // Prefer an exact ID (the uncut first part), otherwise keep the first match.
    if (track.id) {
      ids.set(track.id, track.id);
      if (raw.id && !ids.has(raw.id)) ids.set(raw.id, track.id);
    }
    return track;
  };
  const searchResults = normalizeTrackList(base.searchResults, restoreTrack(searchIds));
  const savedTracks = normalizeTrackList(Object.values(isPlainObject(base.tracksById) ? base.tracksById : {}), restoreTrack(savedIds));
  const queue = normalizeTrackList(base.queue, restoreTrack(queueIds));
  const tracksById = rememberTracks({ tracksById: {} }, [...queue, ...searchResults, ...savedTracks]);
  const restoreId = (id) => savedIds.get(id) || queueIds.get(id) || searchIds.get(id) || id;
  const restoreIds = (ids) => [...new Set(normalizeIdList(ids).map(restoreId))].filter((id) => Object.hasOwn(tracksById, id));
  const favoriteIds = restoreIds(base.favoriteIds);
  const recentTrackIds = restoreIds(base.recentTrackIds);
  const playlists = normalizePlaylists(base.playlists, restoreIds);
  const selectedPlaylistId = playlists.some((playlist) => playlist.id === base.selectedPlaylistId)
    ? base.selectedPlaylistId
    : playlists[0]?.id || null;
  const selectedId = queueIds.get(base.selectedTrackId) || base.selectedTrackId;
  const selectedTrackId = queue.find((track) => track.id === selectedId)?.id;
  const legacyMode = base.repeatOne ? 'one' : base.repeatQueue ? 'queue' : 'sequence';
  const playMode = PLAY_MODES.has(rawState?.playMode) ? rawState.playMode : legacyMode;

  return {
    ...base,
    queue: queue.map((track) => tracksById[track.id]),
    favoriteIds,
    recentTrackIds,
    playlists,
    selectedPlaylistId,
    searchResults: searchResults.map((track) => tracksById[track.id]),
    tracksById,
    selectedTrackId: selectedTrackId || queue[0]?.id || null,
    playbackId: selectedTrackId && typeof base.playbackId === 'string' ? base.playbackId : null,
    playbackPosition: selectedTrackId && Number.isFinite(base.playbackPosition) ? Math.max(0, base.playbackPosition) : 0,
    playMode,
    repeatQueue: playMode === 'queue' || playMode === 'shuffle',
    repeatOne: playMode === 'one',
    isPlaying: Boolean(base.isPlaying && selectedTrackId)
  };
}

const RECORDING_PREFIX = /^(?:在)?(?:百万(?:级|豪装)?|专业|顶级)?录音(?:室|棚)(?:大声听|试听|听)?\s*/i;
const QUALITY_LABEL = /(?:hi[\s-]?res|音质|无损|录音[室棚]|音响|[48]k|杜比|高保真|纯享|歌词|重制|修复|official|\bmv\b|完整版|\blive\b|高码率)/i;

function cleanSongPart(value) {
  return value
    .replace(/【([^】]+)】|\[([^\]]+)\]|[（(]([^）)]+)[）)]/g,
      (full, square, ascii, parens) => QUALITY_LABEL.test(square || ascii || parens) ? '' : full)
    .trim()
    .replace(RECORDING_PREFIX, '')
    .replace(/\s+(?:official\s+)?(?:music\s+video|mv)\s*$/i, '')
    .replace(/^[\s·|丨:：—–-]+|[\s·|丨:：—–-]+$/g, '')
    .trim();
}

function artistCandidate(value, uploader) {
  const candidate = cleanSongPart(value)
    .replace(/^【[^】]+】\s*(?=\S)/, '')
    .replace(/^【([^】]+)】$/, '$1')
    .split(/\s*[丨|“「『｜]\s*|\s+[-—–]\s+|[-—–][“‘"「]/)[0]
    .trim();
  if (!candidate || candidate === uploader || candidate.length > 48) return '';
  if (QUALITY_LABEL.test(candidate) || /合集|盘点|推荐|听歌|音乐|单曲循环|翻唱|经典|这首|听过|演唱会|^吗$|[，,：:。！!？?《》【】]/.test(candidate)) return '';
  return candidate;
}

export function parseSongMetadata(videoTitle, uploader = '') {
  const text = stripHtml(videoTitle || '');
  const quoted = text.match(/《([^《》]+(?:《[^《》]+》[^《》]*)?)》/);
  if (quoted && !text.slice(quoted.index + quoted[0].length).includes('《')) {
    const before = text.slice(0, quoted.index);
    const after = text.slice(quoted.index + quoted[0].length);
    const artist = artistCandidate(before, uploader) || artistCandidate(after, uploader);
    const title = quoted[1].replace(/[（(]《[^》]+》[^）)]*曲[）)]$/, '').trim();
    return { title, artist };
  }
  const cleaned = cleanSongPart(text).replace(/^【([^】]+\s+[-–—]\s+[^】]+)】.*$/, '$1');
  const split = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (split) {
    const artist = artistCandidate(split[1], uploader);
    if (artist) return { title: cleanSongPart(split[2]), artist };
  }
  return { title: cleaned || text, artist: '' };
}

export function normalizeTrack(raw = {}) {
  raw = raw || {};
  const sourceId = normalizeSourceId(raw);
  const uploader = stripHtml(raw.uploader || raw.author || raw.owner?.name || '');
  const rawVideo = !Object.hasOwn(raw, 'videoTitle') && !raw.artist && (raw.author || raw.owner || /《/.test(raw.title));
  const videoTitle = stripHtml(raw.videoTitle ?? (rawVideo ? raw.title || '' : ''));
  const parsed = videoTitle && (rawVideo || !raw.title) ? parseSongMetadata(videoTitle, uploader) : null;
  const title = parsed?.title || stripHtml(raw.title || raw.name || sourceId || '未命名歌曲');
  const artist = stripHtml(raw.artist || parsed?.artist || '');
  const cover = normalizeCover(raw.cover || raw.pic || raw.thumbnail || '');
  const startTime = normalizeSegmentTime(raw.startTime);
  const endTime = normalizeSegmentTime(raw.endTime);
  const hasSegment = Number.isFinite(startTime) || Number.isFinite(endTime);
  const segmentDuration = Number.isFinite(startTime) && Number.isFinite(endTime) && endTime > startTime ? endTime - startTime : null;
  // API durations are seconds for the full video. Stored clock strings already describe the clip.
  const videoDuration = raw.duration || raw.length || '';
  const remaining = startTime && Number(videoDuration) > startTime
    ? Number(videoDuration) - startTime : videoDuration;
  const duration = normalizeDuration(segmentDuration || remaining);
  const page = getVideoPage(raw.url);
  const id = normalizeTrackId(raw, sourceId, page, startTime, endTime);
  const url = sourceId ? 'https://www.bilibili.com/video/' + sourceId + (page > 1 ? '?p=' + page : '') : '';
  const track = { id, title, artist, videoTitle, uploader, cover, duration, url };
  if (raw.metadataEdited) track.metadataEdited = true;

  if (id && sourceId && id !== sourceId) track.bvid = sourceId;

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
export function getVideoPage(value) {
  if (!String(value).includes('?')) return 1;
  try {
    const url = new URL(value, 'https://www.bilibili.com/');
    if (!/^https?:$/.test(url.protocol) || !/^(?:www\.|m\.)?bilibili\.com$/i.test(url.hostname)) return 1;
    const page = Number(url.searchParams.get('p'));
    return Number.isSafeInteger(page) && page > 1 ? page : 1;
  } catch {
    return 1;
  }
}

function normalizeTrackId(raw, sourceId, page, startTime, endTime) {
  if (!sourceId) return '';
  const songId = Number(raw.songId);
  if (Number.isSafeInteger(songId) && songId > 0) return 'catalog-song-' + songId;
  const rawId = String(raw.id || '').trim();
  const trackId = String(raw.trackId || (/^(BV[0-9A-Za-z]+|av\d+|\d+)$/i.test(rawId) ? '' : rawId)).trim();
  if (/^[A-Za-z0-9:_-]{1,160}$/.test(trackId) && !Object.hasOwn(Object.prototype, trackId)) return trackId;
  const pageId = page > 1 ? sourceId + ':p' + page : sourceId;
  const end = endTime > (startTime || 0) ? endTime : '';
  return startTime || end ? pageId + ':t' + (startTime || 0) + '-' + end : pageId;
}

function normalizeSourceId(raw) {
  const rawId = String(raw.id || '').trim();
  if (/^(BV[0-9A-Za-z]+|av\d+)$/i.test(rawId)) return normalizePlayableId(rawId);

  const bvid = normalizePlayableId(String(raw.bvid || '').trim());
  if (/^(BV[0-9A-Za-z]+|av\d+)$/i.test(bvid)) return bvid;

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
  const track = withLocalMetadata(state.tracksById, normalizeTrack(rawTrack));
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

export function queueTrackNext(state, rawTrack) {
  const track = withLocalMetadata(state.tracksById, normalizeTrack(rawTrack));
  if (!track.id || track.id === state.selectedTrackId) return state;
  if (!state.selectedTrackId) return addToQueue(state, track);
  const queue = state.queue.filter((item) => item.id !== track.id);
  const currentIndex = queue.findIndex((item) => item.id === state.selectedTrackId);
  queue.splice(currentIndex + 1, 0, track);
  return { ...state, queue, tracksById: rememberTracks(state, [track]), error: '' };
}

export function replaceQueue(state, tracks, startTrackId) {
  const uniqueTracks = new Map(normalizeTrackList(tracks).map((track) => [track.id, track]));
  const queue = [...uniqueTracks.values()].map((track) => withLocalMetadata(state.tracksById, track));
  const first = queue.find((track) => track.id === startTrackId) || queue[0];
  if (!first) return state;

  const next = {
    ...state,
    queue,
    tracksById: rememberTracks(state, queue),
    selectedTrackId: first.id,
    playbackId: null,
    playbackPosition: 0,
    isPlaying: false,
    error: ''
  };
  if (state.playMode !== 'shuffle') return next;

  const remaining = queue.filter((track) => track.id !== first.id);
  return { ...next, queue: [first, ...shuffleQueue({ queue: remaining }).queue] };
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

export function importPlaylist(state, rawPlaylist) {
  const remoteId = String(rawPlaylist?.id || '').trim();
  const id = 'catalog-playlist-' + remoteId;
  const name = String(rawPlaylist?.name || '').trim();
  if (!remoteId || !name || !Array.isArray(rawPlaylist.tracks)) return state;
  if (state.playlists.some((item) => item.id === id)) return state;

  const tracks = rawPlaylist.tracks.flatMap((track) => {
    const songId = Number(track?.songId);
    if (!Number.isSafeInteger(songId) || songId <= 0) return [];
    const normalized = normalizeTrack(track);
    return normalized.id && normalized.bvid ? [normalized] : [];
  });
  if (!tracks.length) return state;
  const playlist = {
    id,
    name,
    trackIds: [...new Set(tracks.map((track) => track.id))]
  };
  return {
    ...state,
    playlists: [...state.playlists, playlist],
    selectedPlaylistId: playlist.id,
    tracksById: rememberTracks(state, tracks)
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

export function createPlaylistWithTrack(state, name, id, track) {
  const next = createPlaylist(state, name, id);
  return next === state ? state : addTrackToPlaylist(next, id, track);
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
    playbackId: null,
    playbackPosition: 0,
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
    playbackId: null,
    playbackPosition: 0,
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
  return {
    ...state,
    selectedTrackId: trackId,
    playbackId: trackId === state.selectedTrackId ? state.playbackId : null,
    playbackPosition: trackId === state.selectedTrackId ? state.playbackPosition : 0,
    error: ''
  };
}

export function nextTrack(state) {
  return selectRelativeTrack(state, 1);
}

export function previousTrack(state) {
  return selectRelativeTrack(state, -1);
}

export function markRecentlyPlayed(state, rawTrack) {
  const track = withLocalMetadata(state.tracksById, normalizeTrack(rawTrack));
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
  if (!nextTrack) return { ...setPlaying(state, false), playbackPosition: 0 };
  return selectTrack(state, nextTrack.id);
}
export function setSearchResults(state, rawResults) {
  const searchResults = normalizeTrackList(rawResults).map((track) => withLocalMetadata(state.tracksById, track));
  return {
    ...state,
    searchResults,
    tracksById: rememberTracks(state, searchResults),
    error: ''
  };
}

export function updateTrackMetadata(state, trackOrId, fields) {
  const incoming = typeof trackOrId === 'string' ? null : normalizeTrack(trackOrId);
  const id = incoming?.id || trackOrId;
  const track = findTrackById(state, id) || incoming;
  if (!track?.id) throw new Error('找不到这首歌');
  const title = stripHtml(fields?.title || '');
  const artist = stripHtml(fields?.artist || '');
  if (!title) throw new Error('请输入歌名');
  if (title.length > 200 || artist.length > 120) throw new Error('歌名或歌手过长');
  const edited = { ...track, title, artist, metadataEdited: true };
  const replace = (item) => item.id === track.id ? edited : item;
  return {
    ...state,
    queue: state.queue.map(replace),
    searchResults: state.searchResults.map(replace),
    tracksById: { ...state.tracksById, [track.id]: edited }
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

function libraryTrackIds({ favoriteIds, playlists }) {
  const ids = new Set(favoriteIds);
  for (const list of playlists) {
    for (const id of list.trackIds) ids.add(id);
  }
  return ids;
}

export function compactState(state) {
  const ids = libraryTrackIds(state);
  for (const item of state.queue) ids.add(item.id);
  for (const item of state.searchResults) ids.add(item.id);
  for (const id of state.recentTrackIds) ids.add(id);
  if (state.selectedTrackId) ids.add(state.selectedTrackId);
  const entries = Object.entries(state.tracksById);
  const kept = entries.filter(([id, track]) => ids.has(id) || track.metadataEdited);
  return kept.length === entries.length ? state : { ...state, tracksById: Object.fromEntries(kept) };
}

const BACKUP_FORMAT = 'GingerPlayer';
const BACKUP_VERSION = 1;
const COVER_URL = /^https:\/\/(?:[a-z\d-]+\.)*(?:hdslb|biliimg)\.com\/[^\s\\]*$/i;

export function exportLibrary(state) {
  const { favoriteIds, playlists, tracksById } = hydrateState(state);
  const ids = libraryTrackIds({ favoriteIds, playlists });
  const tracks = Object.values(tracksById)
    .filter((track) => ids.has(track.id) || track.metadataEdited)
    .map((track) => COVER_URL.test(track.cover) ? track : { ...track, cover: '' });
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, favoriteIds, playlists, tracks };
}

function requireBackup(valid) {
  if (!valid) throw new Error('音乐库备份格式不正确或数据不完整');
}

function checkFields(value, allowed) {
  requireBackup(isPlainObject(value) && Object.keys(value).every((key) => allowed.includes(key)));
}

function readBackupTrack(raw) {
  checkFields(raw, ['id', 'bvid', 'url', 'title', 'artist', 'videoTitle', 'uploader', 'cover', 'duration',
    'startTime', 'endTime', 'metadataEdited']);
  for (const key of ['title', 'artist', 'videoTitle', 'uploader', 'duration', 'cover', 'url', 'id']) {
    requireBackup(typeof raw[key] === 'string' && raw[key].length <= 2048);
  }
  requireBackup(raw.title.trim() && (!raw.cover || COVER_URL.test(raw.cover)));
  requireBackup(!raw.duration || CLOCK_DURATION.test(raw.duration));
  requireBackup(raw.metadataEdited === undefined || typeof raw.metadataEdited === 'boolean');
  for (const time of [raw.startTime, raw.endTime]) {
    requireBackup(time === undefined || (Number.isSafeInteger(time) && time >= 0));
  }
  requireBackup(raw.endTime === undefined || raw.endTime > (raw.startTime || 0));

  // Rebuild the ID and video URL from source, page and clip rather than trusting aliases in a file.
  const source = raw.bvid ?? raw.id;
  requireBackup(typeof source === 'string' && /^(BV[0-9a-zA-Z]{2,32}|av\d{1,20})$/.test(source));
  const catalogId = /^catalog-song-([1-9]\d*)$/.exec(raw.id);
  const track = normalizeTrack({ ...raw, id: source, songId: catalogId?.[1] });
  // Older direct links can use the bare BV/av ID even for a part or clip.
  // Its canonical URL and source must still agree; never accept an arbitrary alias.
  const barePart = track.bvid === source && raw.id === source;
  requireBackup((track.id === raw.id || barePart) && track.url === raw.url && track.title);
  return track;
}

function readBackup(backup) {
  checkFields(backup, ['format', 'version', 'tracks', 'favoriteIds', 'playlists']);
  requireBackup(backup.format === BACKUP_FORMAT);
  if (backup.version !== BACKUP_VERSION) throw new Error('不支持此音乐库备份版本');
  requireBackup(Array.isArray(backup.tracks) && backup.tracks.length <= 30000);
  requireBackup(Array.isArray(backup.playlists) && backup.playlists.length <= 5000);
  const tracks = new Map();
  const renamed = new Map();
  for (const raw of backup.tracks) {
    const track = readBackupTrack(raw);
    requireBackup(!tracks.has(track.id));
    tracks.set(track.id, track);
    if (track.id !== raw.id) renamed.set(raw.id, renamed.has(raw.id) ? null : track.id);
  }
  const readIds = (ids) => {
    requireBackup(Array.isArray(ids) && ids.length <= tracks.size);
    const restored = ids.map((id) => tracks.has(id) ? id : renamed.get(id));
    requireBackup(restored.every((id) => tracks.has(id)) && new Set(restored).size === ids.length);
    return restored;
  };
  const favoriteIds = readIds(backup.favoriteIds);
  const seen = new Set();
  const playlists = backup.playlists.map((list) => {
    checkFields(list, ['id', 'name', 'trackIds']);
    const { id, name } = list;
    requireBackup(typeof id === 'string' && /^[\w:-]{1,160}$/.test(id) && !Object.hasOwn(Object.prototype, id) && !seen.has(id));
    requireBackup(typeof name === 'string' && name.trim() && name.length <= 200);
    seen.add(id);
    return { id, name: name.trim(), trackIds: readIds(list.trackIds) };
  });
  const referenced = libraryTrackIds({ favoriteIds, playlists });
  for (const track of tracks.values()) requireBackup(referenced.has(track.id) || track.metadataEdited);
  return { tracks, favoriteIds, playlists };
}

export function mergeLibrary(state, backup) {
  const incoming = readBackup(backup);
  const existingLists = new Set(state.playlists.map((list) => list.id));
  const playlists = [...state.playlists, ...incoming.playlists.filter((list) => !existingLists.has(list.id))];
  const favoriteIds = [...new Set([...state.favoriteIds, ...incoming.favoriteIds])];
  const referenced = libraryTrackIds({ favoriteIds, playlists });
  const tracksById = { ...state.tracksById };
  for (const track of incoming.tracks.values()) {
    const saved = tracksById[track.id];
    if (!saved && (referenced.has(track.id) || track.metadataEdited)) tracksById[track.id] = track;
    if (saved && !saved.metadataEdited && track.metadataEdited) {
      tracksById[track.id] = { ...saved, title: track.title, artist: track.artist, metadataEdited: true };
    }
  }
  const restored = (track) => tracksById[track.id] || track;
  return {
    ...state, favoriteIds, playlists, tracksById,
    selectedPlaylistId: state.selectedPlaylistId || playlists[0]?.id || null,
    queue: state.queue.map(restored),
    searchResults: state.searchResults.map(restored)
  };
}

function findTrackById(state, id) {
  return state.tracksById?.[id]
    || state.queue.find((track) => track.id === id)
    || state.searchResults.find((track) => track.id === id)
    || null;
}

function withLocalMetadata(tracksById, track) {
  const saved = tracksById[track.id];
  if (!saved) return track;
  if (saved.url === track.url) {
    if (track.title === (track.bvid || track.id) && !track.videoTitle && !track.metadataEdited) return saved;
    if (!track.videoTitle && saved.videoTitle) {
      track = { ...track, videoTitle: saved.videoTitle, uploader: track.uploader || saved.uploader, cover: track.cover || saved.cover };
    }
  }
  if (!saved.metadataEdited) return track;
  return { ...track, title: saved.title, artist: saved.artist, metadataEdited: true };
}

function rememberTracks(state, tracks) {
  return tracks.reduce((tracksById, track) => {
    if (track.id) tracksById[track.id] = withLocalMetadata(tracksById, track);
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

function normalizeTrackList(values, normalize = normalizeTrack) {
  if (!Array.isArray(values)) return [];
  return values.map(normalize).filter((track) => track.id);
}

function normalizeIdList(values) {
  if (!Array.isArray(values)) return [];
  return values.filter((id) => typeof id === 'string' && id.trim());
}

function normalizePlaylists(values, restoreIds) {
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
      trackIds: restoreIds(value.trackIds)
    }];
  });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

const CLOCK_DURATION = /^\d{1,6}:[0-5]?\d(?::[0-5]?\d)?$/;

function normalizeDuration(value) {
  const numeric = Number(value);
  if (Number.isFinite(numeric) && String(value).trim() !== '') {
    const seconds = Math.max(0, Math.floor(numeric));
    const minutes = Math.floor(seconds / 60);
    if (minutes > 999999) return '';
    const remaining = seconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
  }
  const clock = String(value || '').trim();
  return CLOCK_DURATION.test(clock) ? clock.split(':').map((part) => part.padStart(2, '0')).join(':') : '';
}
function normalizeCover(value) {
  const url = String(value || '').trim();
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  if (/^http:\/\/[^/]*hdslb\.com\//i.test(url)) return url.replace(/^http:/i, 'https:');
  return url;
}
